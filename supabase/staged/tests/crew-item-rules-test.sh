#!/usr/bin/env bash
# Applies crew_item_rules + rollback to a throwaway local Postgres 16 with SYNTHETIC data only (never a
# real project). Item rules and access helpers are copied from the live schools project, Dec 31 2026.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SQL="$HERE/.."
BIN=/usr/lib/postgresql/16/bin; DIR="$(mktemp -d)"; PORT=55448
chmod 755 "$DIR"; chown postgres "$DIR" 2>/dev/null || true
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="env PGOPTIONS=-cclient_min_messages=warning psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
N=0
check(){ local got; got=$($P -c "begin; $1 rollback;" 2>&1 || true); if grep -q -- "$2" <<<"$got"; then echo "PASS  $3"; N=$((N+1)); else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }
u(){ printf '%08d-0000-4000-8000-000000000000' "$1"; }
D=$(u 1); R=$(u 2); O=$(u 3); X=$(u 4)     # programs: direct, review, off, and the crew member's own
OWNER=$(u 11); CREW=$(u 12); HOUSE=$(u 13); ADMIN=$(u 14); DIST=$(u 15); FAC=$(u 16); MUSICCREW=$(u 17)
ROLES="director co_director program_director stage_manager coordinator"; i=30; declare -A ID; for r in $ROLES; do ID[$r]=$(u $i); i=$((i+1)); done
$P <<EOF
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('t.uid', true), '')::uuid \$\$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
create table districts(id uuid primary key, owner_id uuid);
create table orgs(id uuid primary key, owner_id uuid, district_id uuid, student_uploads_mode text default 'direct');
create table org_members(org_id uuid, user_id uuid, role text, vertical text, unique(org_id, user_id));
create table district_members(district_id uuid, user_id uuid, role text);
create table platform_admins(id uuid);
create table storage_locations(id uuid primary key, org_id uuid);
create table items(id text primary key default gen_random_uuid()::text, org_id uuid references orgs(id) on delete cascade, name text not null, notes text, avail text default 'In Stock',
  mkt text default 'Not Listed', vertical text default 'theatre', review_status text not null default 'approved', location_id uuid references storage_locations(id) on delete set null, search_text text);
create function is_org_owner(p_org_id uuid) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM orgs WHERE id = p_org_id AND owner_id = auth.uid()); \$\$;
create function is_platform_admin() returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM platform_admins WHERE id = auth.uid()); \$\$;
create function is_district_admin_of_org(p_org_id uuid) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM orgs o JOIN districts d ON o.district_id = d.id WHERE o.id = p_org_id AND d.owner_id = auth.uid()); \$\$;
create function is_district_facilitator_of_org(p_org_id uuid) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM district_members dm JOIN orgs o ON o.district_id = dm.district_id WHERE o.id = p_org_id AND dm.user_id = auth.uid() AND dm.role = 'facilitator'); \$\$;
create function is_org_member_for_vertical(p_org_id uuid, p_vertical text) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM org_members WHERE org_id = p_org_id AND user_id = auth.uid() AND (vertical IS NULL OR vertical = p_vertical)); \$\$;
create function items_search_text() returns trigger language plpgsql as \$\$ begin new.search_text := lower(concat_ws(' ', new.name, new.notes)); return new; end \$\$;
create trigger items_search_text_trg before insert or update on items for each row execute function items_search_text();
alter table items enable row level security;
do \$\$ declare r text := '(is_org_owner(org_id) OR is_platform_admin() OR is_district_admin_of_org(org_id) OR is_district_facilitator_of_org(org_id) OR is_org_member_for_vertical(org_id, vertical))'; begin
  execute 'create policy items_select on items for select using '||r; execute 'create policy items_insert on items for insert with check '||r;
  execute 'create policy items_update on items for update using '||r||' with check '||r; execute 'create policy items_delete on items for delete using '||r; end \$\$;
insert into districts values ('$(u 90)', '$DIST'); insert into district_members values ('$(u 90)', '$FAC', 'facilitator'); insert into platform_admins values ('$ADMIN');
insert into orgs values ('$D','$OWNER','$(u 90)','direct'), ('$R','$OWNER','$(u 90)','review'), ('$O','$OWNER','$(u 90)','off'), ('$X','$CREW',null,'direct');
insert into storage_locations values ('$(u 70)','$R');
EOF
for o in "$D" "$R" "$O"; do
  $P -c "insert into org_members values ('$o','$CREW','crew',null), ('$o','$HOUSE','house',null), ('$o','$MUSICCREW','crew','music');"
  for r in $ROLES; do $P -c "insert into org_members values ('$o','${ID[$r]}','$r',null);"; done
done
$P -c "insert into items(id,org_id,name,review_status,location_id) values ('d-ok','$D','Hat','approved',null), ('r-ok','$R','Hat','approved','$(u 70)'), ('r-wait','$R','Draft','pending',null), ('o-ok','$O','Hat','approved',null), ('mine','$X','Mine','approved',null);"
as(){ echo "set local t.uid='$1'; set local role authenticated;"; }
STAFFONLY="Only staff can change"
check "$(as "$CREW") with x as (update items set review_status='approved' where id='r-wait' returning 1) select 'n='||count(*) from x;" "n=1" "BEFORE: crew really can approve a waiting item (the gap)"
BEFORE=$($P -c "select md5(string_agg(i::text,'|' order by id)) from items i")
$P -f "$SQL/20261231_crew_item_rules.sql"
[ "$BEFORE" = "$($P -c "select md5(string_agg(i::text,'|' order by id)) from items i")" ] && echo "PASS  applying changes no item" && N=$((N+1))

for who in "$CREW crew" "$HOUSE house"; do set -- $who; A="$(as "$1")"
  check "$A update items set review_status='approved' where id='r-wait';" "$STAFFONLY" "$2 cannot approve a waiting item"
  check "$A update items set review_status='approved', avail='Checked Out' where id='r-wait';" "$STAFFONLY" "$2 cannot approve one while checking it out"
  check "$A update items set avail='Checked Out' where id='r-wait';" "$STAFFONLY" "$2 cannot check out a waiting item"
  check "$A update items set name='x' where id='d-ok';" "$STAFFONLY" "$2 cannot rename an item, even with direct uploads"
  check "$A update items set mkt='For Sale' where id='d-ok';" "$STAFFONLY" "$2 cannot list an item for sale"
  check "$A update items set avail='Retired' where id='d-ok';" "$STAFFONLY" "$2 cannot retire an item"
  check "$A update items set avail='Checked Out', notes='x' where id='d-ok';" "$STAFFONLY" "$2 cannot slip an edit into a checkout"
  check "$A delete from items where id='d-ok';" "$STAFFONLY" "$2 cannot delete an item"
  check "$A update items set avail='Checked Out' where id='d-ok' returning avail;" "^Checked Out$" "$2 can check an item out"
  check "update items set avail='Checked Out' where id='d-ok'; $A update items set avail='In Stock' where id='d-ok' returning avail;" "^In Stock$" "$2 can check it back in"
  check "$A insert into items(org_id,name) values ('$D','New') returning review_status;" "^approved$" "$2 adds directly where the program allows it"
  check "$A insert into items(org_id,name,review_status) values ('$R','New','approved') returning review_status;" "^pending$" "$2's item waits for approval, whatever the request says"
  check "$A insert into items(org_id,name) values ('$O','New');" "Only staff can add" "$2 cannot add where the program is staff only"
done
check "$(as "$CREW") insert into items(id,org_id,name) values ('d-ok','$D','x') on conflict (id) do update set name='x';" "$STAFFONLY" "crew cannot overwrite an item by adding it again"
check "$(as "$CREW") update items set org_id='$X' where id='d-ok';" "$STAFFONLY" "crew cannot move an item to their own program"
check "$(as "$CREW") update items set org_id='$R' where id='mine';" "$STAFFONLY" "crew cannot skip approval by moving an item in"
check "$(as "$CREW") update items set name='y', review_status='approved' where id='mine' returning name;" "^y$" "someone who is crew elsewhere still runs their own program"
check "$(as "$MUSICCREW") insert into items(org_id,name,vertical) values ('$R','Tuba','music') returning review_status;" "^pending$" "department crew: held for approval too"
check "$(as "$MUSICCREW") insert into items(org_id,name,vertical) values ('$R','Hat','theatre');" "row-level security" "department crew: still only their department"
check "set local role anon; insert into items(org_id,name) values ('$D','x');" "row-level security" "signed out: still refused by the existing rules"

staff(){ local A; A="$(as "$1")"
  check "$A update items set name='z', review_status='approved', mkt='For Rent' where id='r-wait' returning name||review_status;" "^zapproved$" "$2 can still approve and edit"
  check "$A insert into items(org_id,name) values ('$O','New') returning review_status;" "^approved$" "$2 can still add in a staff-only program"
  check "$A insert into items(org_id,name) values ('$R','New') returning review_status;" "^approved$" "$2's items don't wait for approval"
  check "$A delete from items where id='d-ok' returning id;" "^d-ok$" "$2 can still delete, as today"; }
staff "$OWNER" owner; staff "$ADMIN" platform-admin; staff "$DIST" district-admin; staff "$FAC" district-facilitator
for r in $ROLES; do staff "${ID[$r]}" "$r"; done
check "set local role service_role; update items set name='srv' where id='r-wait' returning name;" "^srv$" "the server's own functions still work"
check "grant all on storage_locations to authenticated; $(as "$CREW") delete from storage_locations; reset role; select 'loc='||coalesce(location_id::text,'none') from items where id='r-ok';" "loc=none" "deleting a storage location still clears it from its items"
check "delete from orgs where id='$R'; select 'left='||count(*) from items where org_id='$R';" "left=0" "deleting a program still removes its items"
check "set local role anon; select student_uploads_mode_for_me('$D');" "permission denied" "the role check is closed to visitors"

$P -f "$SQL/rollback/20261231_crew_item_rules_rollback.sql"
check "$(as "$CREW") update items set name='q' where id='d-ok' returning name;" "^q$" "undo puts back today's behavior"
[ "$BEFORE" = "$($P -c "select md5(string_agg(i::text,'|' order by id)) from items i")" ] && echo "PASS  undo changes no item" && N=$((N+1))
$P -f "$SQL/20261231_crew_item_rules.sql"; check "$(as "$CREW") delete from items where id='d-ok';" "$STAFFONLY" "applying again after undo works"
echo "$N checks passed"

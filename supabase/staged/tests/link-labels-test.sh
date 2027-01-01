#!/usr/bin/env bash
# Applies link_labels + rollback to a throwaway local Postgres 16 with SYNTHETIC data only (never a real
# project). Access helpers, rules and grants are copied from the live schools project, Dec 31 2026.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SQL="$HERE/.."
BIN=/usr/lib/postgresql/16/bin; DIR="$(mktemp -d)"; PORT=55447
chmod 755 "$DIR"; chown postgres "$DIR" 2>/dev/null || true
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="env PGOPTIONS=-cclient_min_messages=warning psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
N=0
check(){ local got; got=$($P -c "$1" 2>&1 || true); if grep -q -- "$2" <<<"$got"; then echo "PASS  $3"; N=$((N+1)); else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }
uid(){ printf '%08d-0000-4000-8000-000000000000' "$1"; }
A=$(uid 1); B=$(uid 2)                       # programs A and B
OWNER=$(uid 11); OWNERB=$(uid 12); DIRECTOR=$(uid 13); CREW=$(uid 14); HOUSE=$(uid 15); MUSIC=$(uid 16); ADMIN=$(uid 17); DIST=$(uid 18); FAC=$(uid 19); STRANGER=$(uid 20); STAGE=$(uid 21)
$P <<EOF
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema auth; create schema extensions; grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as \$\$ select nullif(current_setting('t.uid', true), '')::uuid \$\$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create table districts(id uuid primary key, owner_id uuid);
create table orgs(id uuid primary key, name text, owner_id uuid, district_id uuid, label_prefix text);
create table org_members(org_id uuid, user_id uuid, role text, vertical text);
create table district_members(district_id uuid, user_id uuid, role text);
create table platform_admins(id uuid);
create table items(id text primary key, org_id uuid, name text, vertical text default 'theatre', display_id text);
create table label_pool(code text primary key, seq int not null unique, org_id uuid references orgs(id) on delete set null, order_id uuid,
  item_id text, status text default 'available', assigned_at timestamptz, claimed_at timestamptz, created_at timestamptz default now(),
  label_type text default 'sticky', org_seq int, legacy_code text);
create function is_org_owner(p_org_id uuid) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM orgs WHERE id = p_org_id AND owner_id = auth.uid()); \$\$;
create function is_platform_admin() returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM platform_admins WHERE id = auth.uid()); \$\$;
create function is_district_admin_of_org(p_org_id uuid) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM orgs o JOIN districts d ON o.district_id = d.id WHERE o.id = p_org_id AND d.owner_id = auth.uid()); \$\$;
create function is_district_facilitator_of_org(p_org_id uuid) returns boolean language sql stable security definer set search_path to 'public' as \$\$ SELECT EXISTS (SELECT 1 FROM district_members dm JOIN orgs o ON o.district_id = dm.district_id WHERE o.id = p_org_id AND dm.user_id = auth.uid() AND dm.role = 'facilitator'); \$\$;
alter table label_pool enable row level security;
create policy admin_all_labels on label_pool using (is_platform_admin()) with check (is_platform_admin());
create policy org_own_labels on label_pool for select using (is_org_owner(org_id));
insert into districts values ('$(uid 90)', '$DIST');
insert into district_members values ('$(uid 90)', '$FAC', 'facilitator');
insert into platform_admins values ('$ADMIN');
insert into orgs values ('$A','Program A','$OWNER','$(uid 90)','AAAA'), ('$B','Program B','$OWNERB',null,'BBBB');
insert into org_members values ('$A','$DIRECTOR','director',null), ('$A','$CREW','crew',null), ('$A','$HOUSE','house',null), ('$A','$MUSIC','director','music'), ('$A','$STAGE','stage_manager',null);
insert into items values ('shortid0001','$A','Hat','theatre','AAAA-COST-001'), ('shortid0002','$A','Cape','theatre','AAAA-COST-002'), ('$(uid 50)','$A','Tuba','music','AAAA-BRSS-003'), ('bitem000001','$B','Sword','theatre','BBBB-PROP-001');
insert into label_pool(code,seq,org_id,status,legacy_code) values ('AAAA-0001',1,'$A','assigned','T4U-000001'), ('AAAA-0002',2,'$A','assigned','T4U-000002'),
  ('AAAA-0003',3,'$A','assigned',null), ('AAAA-0004',4,'$A','assigned',null), ('BBBB-0001',5,'$B','assigned',null), ('T4U-000999',999,null,'available',null);
EOF
# Start from the live, unprotected function, exactly as the rollback file keeps it, open to everyone.
$P -c "create function unlink_item_labels(uuid,text) returns int language sql as 'select 1'; create function can_link_labels(uuid,text) returns int language sql as 'select 1';" 
$P -f "$SQL/rollback/20261231_link_labels_rollback.sql"
$P -c "grant execute on function claim_label_to_item(text,uuid,text) to public, anon, authenticated;"
as(){ echo "set t.uid='$1'; set role authenticated;"; }
link(){ echo "$(as "$1") select claim_label_to_item('$2','$3','$4');"; }
unlink(){ echo "$(as "$1") select unlink_item_labels('$2','$3');"; }
POOL="select md5(string_agg(l::text, '|' order by code)) from label_pool l"; ITEMS="select md5(string_agg(i::text, '|' order by id)) from items i"

check "begin; set role anon; select claim_label_to_item('AAAA-0001','$A','shortid0001'); rollback;" '"ok": true' "BEFORE: a visitor really can link anyone's label (the hole)"
check "$(as "$OWNER") with u as (update label_pool set status='claimed', item_id='shortid0001' where code='AAAA-0001' returning 1) select count(*) from u;" "^0$" "BEFORE: the owner's save from the app changes nothing and gives no error (the bug)"
RULES="select md5(string_agg(p::text, '|' order by policyname)) || (select relacl::text from pg_class where relname='label_pool') from pg_policies p where tablename='label_pool'"
RULES0=$($P -c "$RULES"); POOL0=$($P -c "$POOL"); ITEMS0=$($P -c "$ITEMS")
$P -f "$SQL/20261231_link_labels.sql"
[ "$RULES0" = "$($P -c "$RULES")" ] && [ "$POOL0" = "$($P -c "$POOL")" ] && echo "PASS  applying changes no label and no label_pool rule" && N=$((N+1))

# Refusals
check "set role anon; select claim_label_to_item('AAAA-0001','$A','shortid0001');" "permission denied" "signed-out visitor cannot link"
check "set role anon; select unlink_item_labels('$A','shortid0001');" "permission denied" "signed-out visitor cannot unlink"
check "set role authenticated; select claim_label_to_item('AAAA-0001','$A','shortid0001');" "signed_out" "a request with no user is refused"
check "set role authenticated; select unlink_item_labels('$A','shortid0001');" "not_allowed" "a request with no user cannot unlink"
check "$(as "$OWNER") select can_link_labels('$A','theatre');" "permission denied" "the permission check can't be called directly"
for who in "$CREW crew" "$HOUSE house" "$MUSIC other-department-director" "$STRANGER stranger" "$OWNERB other-program-owner"; do set -- $who
  check "$(link "$1" AAAA-0001 "$A" shortid0001)" "not_allowed" "$2 cannot link"; done
check "$(link "$OWNER" BBBB-0001 "$A" shortid0001)" "not_your_label" "another program's label, on my item"
check "$(link "$OWNER" AAAA-0001 "$A" bitem000001)" "not_allowed" "my label, on another program's item"
check "$(link "$OWNER" BBBB-0001 "$B" bitem000001)" "not_allowed" "another program's label on its own item"
check "$(link "$OWNER" AAAA-0001 "$B" bitem000001)" "not_allowed" "my label, claiming the other program"
check "$(link "$OWNER" T4U-000999 "$A" shortid0001)" "not_your_label" "a label not given to any program"
check "$(link "$OWNER" NOPE-0001 "$A" shortid0001)" "not_your_label" "a code that doesn't exist"
check "$(link "$OWNER" AAAA-0001 "$A" nosuchitem1)" "not_allowed" "an item that doesn't exist"
check "$(as "$OWNER") select claim_label_to_item(null,null,null);" "not_allowed" "empty values"
[ "$POOL0" = "$($P -c "$POOL")" ] && echo "PASS  after every refusal, no label has changed" && N=$((N+1))

# Allowed
check "$(link "$OWNER" ' aaaa-0001 ' "$A" shortid0001)" '"ok": true' "owner links (lower case and spaces are fine)"
check "select status||item_id||(claimed_at is not null) from label_pool where code='AAAA-0001';" "^claimedshortid0001true$" "the link is really saved"
[ "$ITEMS0" = "$($P -c "$ITEMS")" ] && echo "PASS  the item, and its item ID, are untouched" && N=$((N+1))
check "$(link "$OWNER" AAAA-0001 "$A" shortid0001)" '"ok": true' "trying the same link again is fine"
check "$(link "$OWNER" AAAA-0001 "$A" shortid0002)" "already_linked" "a label already linked is refused"
check "select item_id from label_pool where code='AAAA-0001';" "^shortid0001$" "and keeps its first item"
check "$(link "$CREW" AAAA-0001 "$A" shortid0002)" "not_allowed" "crew isn't told a label is linked"
check "$(link "$DIRECTOR" T4U-000002 "$A" shortid0002)" '"code": "AAAA-0002"' "director links using the older printed code"
check "$(link "$MUSIC" AAAA-0003 "$A" "$(uid 50)")" '"ok": true' "department director links in their own department"
for who in "$STAGE stage-manager" "$ADMIN platform-admin" "$DIST district-admin" "$FAC district-facilitator"; do set -- $who
  check "begin; $(link "$1" AAAA-0004 "$A" shortid0002) rollback;" '"ok": true' "$2 can link, as with editing items"; done
for who in "$CREW crew" "$MUSIC other-department-director" "$OWNERB other-program-owner"; do set -- $who
  check "$(unlink "$1" "$A" shortid0001)" "not_allowed" "$2 cannot unlink"; done
check "$(unlink "$OWNER" "$A" shortid0001)" '"unlinked": 1' "owner unlinks"
check "select status||coalesce(item_id,'-') from label_pool where code='AAAA-0001';" "^assigned-$" "the label is free again"
check "$(link "$OWNER" AAAA-0001 "$A" shortid0002)" '"ok": true' "and can be linked to another item"
$P -c "delete from items where id='shortid0002';"
check "$(link "$OWNER" AAAA-0001 "$A" shortid0001)" '"ok": true' "a label whose item was deleted can be reused"

# Two people at once: the first holds the label until it commits.
$P -c "insert into items values ('shortid0003','$A','Boot','theatre','AAAA-COST-004');"
$P -c "begin; $(link "$OWNER" AAAA-0004 "$A" shortid0001) select pg_sleep(2); commit;" >"$DIR.one" & sleep 0.7
check "$(link "$DIRECTOR" AAAA-0004 "$A" shortid0003)" "already_linked" "two people at once: the second is refused"; wait; rm -f "$DIR.one"
check "select item_id from label_pool where code='AAAA-0004';" "^shortid0001$" "and the first link stands"
check "$(as "$OWNER") with u as (update label_pool set item_id=null returning 1) select count(*) from u;" "^0$" "programs still can't change labels directly"

LINKS=$($P -c "$POOL"); $P -f "$SQL/rollback/20261231_link_labels_rollback.sql"
[ "$LINKS" = "$($P -c "$POOL")" ] && echo "PASS  undo keeps the links people made" && N=$((N+1))
check "select to_regprocedure('unlink_item_labels(uuid,text)') is null and to_regprocedure('can_link_labels(uuid,text)') is null;" "^t$" "undo removes the new functions"
check "$(link "$OWNER" AAAA-0004 "$A" shortid0001)" "permission denied" "undo does not reopen the hole"
$P -f "$SQL/20261231_link_labels.sql"; check "$(link "$OWNER" AAAA-0004 "$A" shortid0001)" '"ok": true' "applying again after undo works"
echo "$N checks passed"

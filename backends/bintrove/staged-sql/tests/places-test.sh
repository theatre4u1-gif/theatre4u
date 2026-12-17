#!/usr/bin/env bash
# Applies the staged storage-places migration + rollback to a throwaway local Postgres 16 cluster
# with SYNTHETIC data only (never a real project) and checks the results.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SQL="$HERE/.."
BIN=/usr/lib/postgresql/16/bin
DIR="$(mktemp -d)"; PORT=55434
chown postgres "$DIR" 2>/dev/null || true
chmod 755 "$DIR"
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="env PGOPTIONS=-cclient_min_messages=warning psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
PASSES=0
check(){ local got; got=$($P -c "$1"); if [ "$got" = "$2" ]; then echo "PASS  $3"; PASSES=$((PASSES+1)); else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }
# expect an error whose text contains $2
fails(){ local out; if out=$($P -c "$1" 2>&1); then echo "FAIL  $3 (no error)"; exit 1; fi
  if echo "$out" | grep -q "$2"; then echo "PASS  $3"; PASSES=$((PASSES+1)); else echo "FAIL  $3 ($out)"; exit 1; fi; }

$P -c "
  create role anon; create role authenticated;
  create table public.orgs(id uuid primary key, kind text not null default 'org', home_plan text);
  create table public.storage_locations(id uuid primary key default gen_random_uuid(), org_id uuid not null references public.orgs(id),
    name text, code text, vertical text, location_type text default 'named', rack_rows int, rack_cols int);
  create table public.items(id uuid primary key default gen_random_uuid(), org_id uuid references public.orgs(id), name text,
    location_id uuid references public.storage_locations(id) on delete set null);"
# Current production cap function + trigger (as read from BinTrove on 2026-12-09).
$P -f "$SQL/rollback/20261209_storage_places_rollback.sql" >/dev/null
$P -c "drop table public._bt_places_backup_20261209;
  create trigger trg_bintrove_home_caps_bins before insert on public.storage_locations for each row execute function public.bintrove_enforce_home_caps();
  create trigger trg_bintrove_home_caps_items before insert on public.items for each row execute function public.bintrove_enforce_home_caps();"

H1=11111111-1111-4111-8111-111111111111; H2=22222222-2222-4222-8222-222222222222
G=aaaaaaa1-0000-4000-8000-000000000001; R=aaaaaaa2-0000-4000-8000-000000000002
B1=aaaaaaa3-0000-4000-8000-000000000003; F=aaaaaaa9-0000-4000-8000-000000000009
$P -c "insert into public.orgs values ('$H1','home','free'),('$H2','home','free');
  insert into public.storage_locations(id,org_id,name,location_type) values ('$B1','$H1','Old bin','named'),('$F','$H2','Their garage','room');
  insert into public.items(org_id,name,location_id) values ('$H1','Drill','$B1');"

echo "-- before: today's rule (everything counts)"
$P -c "insert into public.storage_locations(org_id,name) values ('$H1','b2'),('$H1','b3')"
fails "insert into public.storage_locations(org_id,name,location_type) values ('$H1','Garage','room')" "BINTROVE_CAP:bins:free" "before migration a room hits the 3-bin limit"

echo "-- guard: refuses a schools-style database"
$P -c "insert into public.orgs values ('33333333-3333-4333-8333-333333333333','school',null)"
fails "\\i $SQL/20261209_storage_places.sql" "BinTrove-only" "migration aborts when non-home orgs exist"
check "select count(*) from information_schema.columns where table_name='storage_locations' and column_name='parent_id'" "0" "nothing changed on refusal"
$P -c "delete from public.orgs where kind='school'"

echo "-- apply (twice: re-runnable)"
$P -f "$SQL/20261209_storage_places.sql"
$P -f "$SQL/20261209_storage_places.sql"
check "select count(*) from public.storage_locations" "4" "no rows lost"
check "select location_id from public.items where name='Drill'" "$B1" "item links untouched"

check "with x as (insert into public.items(org_id,name) values ('$H1','After migration') returning 1) select count(*) from x" "1" "adding an item still works after the migration"
fails "insert into public.items(org_id,name) select '$H1','bulk '||g from generate_series(1,40) g" "BINTROVE_CAP:items:free" "item limit still enforced after the migration"
echo "-- caps: only bins count"
$P -c "insert into public.storage_locations(id,org_id,name,location_type) values ('$G','$H1','Garage','room'),('$R','$H1','Rack 2','rack')"
PASSES=$((PASSES+1)); echo "PASS  rooms/racks allowed with 3 bins on free"
fails "insert into public.storage_locations(org_id,name) values ('$H1','b4')" "BINTROVE_CAP:bins:free" "4th bin still blocked"
fails "insert into public.storage_locations(org_id,name,location_type) values ('$H1','b4',null)" "BINTROVE_CAP:bins:free" "null-type bin counts as a bin"
fails "update public.storage_locations set location_type='named' where id='$R'" "BINTROVE_CAP:bins:free" "turning a rack into a 4th bin is blocked"

echo "-- nesting rules"
$P -c "update public.storage_locations set parent_id='$G' where id='$R'"
$P -c "update public.storage_locations set parent_id='$R', parent_slot=' B-3 ' where id='$B1'"
check "select parent_slot from public.storage_locations where id='$B1'" "B-3" "bin on a rack keeps its (trimmed) slot"
$P -c "update public.storage_locations set parent_id='$G', parent_slot='Z-9' where name='b2'"
check "select coalesce(parent_slot,'null') from public.storage_locations where name='b2'" "null" "slot dropped when the parent is a room"
fails "update public.storage_locations set parent_id='$F' where id='$B1'" "BINTROVE_PLACE:parent" "can't put a bin in another household's room"
fails "update public.storage_locations set parent_id=gen_random_uuid() where id='$B1'" "violates foreign key\|BINTROVE_PLACE:parent" "can't point at a missing place"
fails "update public.storage_locations set parent_id='$B1' where name='b3'" "BINTROVE_PLACE:bin_container" "a bin can't go inside a bin"
fails "update public.storage_locations set parent_id='$R' where id='$G'" "BINTROVE_PLACE:room_top_level" "rooms stay top level"
fails "update public.storage_locations set parent_id='$R' where id='$R'" "BINTROVE_PLACE:self" "nothing inside itself"
$P -c "update public.orgs set home_plan='home' where id='$H1'"
fails "update public.storage_locations set location_type='named' where id='$G'" "BINTROVE_PLACE:has_contents" "a room holding things can't become a bin"
$P -c "update public.orgs set home_plan='free' where id='$H1'"
$P -c "insert into public.storage_locations(id,org_id,name,location_type) values ('aaaaaaa5-0000-4000-8000-000000000005','$H1','Rack 3','rack')"
fails "update public.storage_locations set parent_id='aaaaaaa5-0000-4000-8000-000000000005' where id='aaaaaaa5-0000-4000-8000-000000000005'" "BINTROVE_PLACE:self" "rack can't hold itself"
fails "update public.storage_locations set parent_id='$R' where name='Rack 3'" "BINTROVE_PLACE:rack_in_room" "racks go in rooms only"

echo "-- deleting a container keeps what was inside"
$P -c "delete from public.storage_locations where id='$R'"
check "select coalesce(parent_id::text,'null')||'/'||coalesce(parent_slot,'null') from public.storage_locations where id='$B1'" "null/null" "bin survives, link and slot cleared"
check "select location_id from public.items where name='Drill'" "$B1" "items in it untouched"

echo "-- rollback"
$P -c "update public.storage_locations set parent_id='$G' where id='$B1'"
$P -f "$SQL/rollback/20261209_storage_places_rollback.sql"
check "select count(*) from information_schema.columns where table_name='storage_locations' and column_name in ('parent_id','parent_slot')" "0" "columns removed"
check "select parent_id from public._bt_places_backup_20261209 where id='$B1'" "$G" "links saved in backup"
check "select relrowsecurity from pg_class where relname='_bt_places_backup_20261209'" "t" "backup has RLS on"
check "select count(*) from public.storage_locations" "6" "no locations deleted by rollback"
fails "insert into public.storage_locations(org_id,name,location_type) values ('$H1','Attic','room')" "BINTROVE_CAP:bins:free" "original cap rule restored"
echo "ALL PASS ($PASSES checks)"

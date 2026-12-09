#!/usr/bin/env bash
# Applies the staged bin-link backfill + rollback to a throwaway local Postgres 16 cluster with
# SYNTHETIC data only (never a real project) and checks the results.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
SQL="$HERE/.."
BIN=/usr/lib/postgresql/16/bin
DIR="$(mktemp -d)"; PORT=55433
chown postgres "$DIR" 2>/dev/null || true
chmod 755 "$DIR"
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
check(){ local got; got=$($P -c "$1"); if [ "$got" = "$2" ]; then echo "PASS  $3"; else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }

schema(){ $P -c "
  create table public.orgs(id uuid primary key, kind text not null default 'org');
  create table public.storage_locations(id uuid primary key, org_id uuid not null references public.orgs(id), name text, code text, vertical text);
  create table public.items(id uuid primary key, org_id uuid references public.orgs(id), name text, location text default '',
    location_id uuid references public.storage_locations(id) on delete set null, vertical text default 'theatre');"; }
schema
H1=11111111-1111-4111-8111-111111111111; H2=22222222-2222-4222-8222-222222222222
B1=aaaaaaa1-0000-4000-8000-000000000001; B2=aaaaaaa2-0000-4000-8000-000000000002
B3=aaaaaaa3-0000-4000-8000-000000000003; B4=aaaaaaa4-0000-4000-8000-000000000004
$P -c "insert into public.orgs values ('$H1','home'),('$H2','home');
  insert into public.storage_locations values
   ('$B1','$H1','Garage Shelf A','G1',null),          -- phone-made bin, no vertical
   ('$B2','$H1','Christmas','X1','home'),
   ('$B3','$H2','Garage Shelf A',null,'home'),        -- same name, other household
   ('$B4','$H2','garage shelf a',null,'home');        -- duplicate name in H2 → ambiguous
  insert into public.items(id,org_id,name,location,location_id,vertical) values
   ('00000000-0000-4000-8000-000000000001','$H1','Drill','  garage   shelf a ',null,'theatre'),  -- name match
   ('00000000-0000-4000-8000-000000000002','$H1','Lights','x1',null,'home'),                    -- code match
   ('00000000-0000-4000-8000-000000000003','$H1','Tent','Attic',null,'home'),                   -- no bin
   ('00000000-0000-4000-8000-000000000004','$H1','Tree','Garage Shelf A','$B2','home'),         -- already linked: keep
   ('00000000-0000-4000-8000-000000000005','$H2','Saw','Garage Shelf A',null,'home');           -- ambiguous"

echo "-- preview (read-only)"
PREV=$($P -f "$SQL/20261209_bin_link_preview.sql" | tr '|' ',')
[ "$PREV" = "0,1,1,2,1,4" ] && echo "PASS  preview counts ($PREV)" || { echo "FAIL  preview counts ($PREV)"; exit 1; }
check "select count(*) from public.items where location_id is not null" "1" "preview changed nothing"

echo "-- backfill"
$P -f "$SQL/20261209_bin_link_backfill.sql"
check "select location_id from public.items where name='Drill'" "$B1" "name match links (case/space-insensitive)"
check "select location_id from public.items where name='Lights'" "$B2" "label-code match links"
check "select coalesce(location_id::text,'null') from public.items where name='Tent'" "null" "no matching bin → untouched"
check "select location_id from public.items where name='Tree'" "$B2" "existing link kept"
check "select coalesce(location_id::text,'null') from public.items where name='Saw'" "null" "ambiguous → untouched"
check "select count(*) from public.items where vertical<>'home'" "0" "items tagged home"
check "select count(*) from public.storage_locations where vertical is distinct from 'home'" "0" "bins tagged home"
check "select column_default from information_schema.columns where table_name='items' and column_name='vertical'" "'home'::text" "items default home"
check "select relrowsecurity from pg_class where relname='_bt_bin_link_backup_20261209'" "t" "backup table has RLS on"

echo "-- user re-files Lights after the backfill, then rollback"
$P -c "update public.items set location_id='$B1' where name='Lights'"
$P -f "$SQL/rollback/20261209_bin_link_backfill_rollback.sql"
check "select coalesce(location_id::text,'null') from public.items where name='Drill'" "null" "rollback unlinks backfilled item"
check "select location_id from public.items where name='Lights'" "$B1" "rollback keeps a bin the user chose later"
check "select vertical from public.items where name='Drill'" "theatre" "rollback restores item vertical"
check "select coalesce(vertical,'null') from public.storage_locations where id='$B1'" "null" "rollback restores bin vertical"
check "select column_default from information_schema.columns where table_name='items' and column_name='vertical'" "'theatre'::text" "rollback restores items default"
check "select count(*) from pg_class where relname='_bt_bin_link_backup_20261209'" "0" "backup table dropped"

echo "-- refuses to run on a schools-style database"
$P -c "insert into public.orgs values ('33333333-3333-4333-8333-333333333333','org')"
if $P -f "$SQL/20261209_bin_link_backfill.sql" 2>/dev/null; then echo "FAIL  ran on schools db"; exit 1; else echo "PASS  refuses when non-home orgs exist"; fi
check "select count(*) from pg_class where relname='_bt_bin_link_backup_20261209'" "0" "nothing created on refusal"
echo "ALL PASS"

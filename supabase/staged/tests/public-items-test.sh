#!/usr/bin/env bash
# Applies the staged item-visibility policy change + its rollback to a throwaway
# local Postgres 16 cluster with SYNTHETIC data only (never a real project).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SQL="$HERE/.."
BIN=/usr/lib/postgresql/16/bin; DIR="$(mktemp -d)"; PORT=55441
chmod 755 "$DIR"; chown postgres "$DIR" 2>/dev/null || true
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="env PGOPTIONS=-cclient_min_messages=warning psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
N=0
check(){ local got; got=$($P -c "$1"); if [ "$got" = "$2" ]; then echo "PASS  $3"; N=$((N+1)); else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }

$P <<'SQL'
create role anon nologin; create role authenticated nologin;
create table orgs(id text primary key, profile_public bool, marketplace_enabled bool);
create table items(id text primary key, org_id text, mkt text, vertical text default 'theatre',
  review_status text not null default 'approved', name text);
-- Stand-ins for the real helper functions: the "current user" is the GUC test.org.
create function is_org_owner(o text) returns bool language sql stable as $$ select o = current_setting('test.org', true) $$;
create function is_platform_admin() returns bool language sql stable as $$ select false $$;
create function is_district_admin_of_org(o text) returns bool language sql stable as $$ select false $$;
create function is_district_facilitator_of_org(o text) returns bool language sql stable as $$ select false $$;
create function is_org_member_for_vertical(o text, v text) returns bool language sql stable as $$ select false $$;
alter table items enable row level security;
grant select on orgs to anon, authenticated; grant select on items to anon, authenticated;
insert into orgs values ('pub', true, false), ('mkt', false, true), ('priv', false, false);
insert into items values
 ('pub-ok','pub','For Rent','theatre','approved','gown'),
 ('pub-pend','pub','For Rent','theatre','pending','student gown'),
 ('pub-unl','pub','Not Listed','theatre','approved','private gown'),
 ('mkt-ok','mkt','For Sale','theatre','approved','lamp'),
 ('mkt-pend','mkt','For Sale','theatre','pending','student lamp'),
 ('priv-ok','priv','For Rent','theatre','approved','hidden');
SQL
# Recreate the Dec 15 2026 production policies (from the rollback file = current state).
$P -f "$SQL/rollback/20261215120000_public_items_hide_unapproved_rollback.sql"
q_anon="set role anon; select string_agg(id, ',' order by id) from items;"
q_other="set role authenticated; set test.org='someone-else'; select string_agg(id, ',' order by id) from items;"
q_owner="set role authenticated; set test.org='pub'; select string_agg(id, ',' order by id) from items;"
check "$q_anon"  "mkt-ok,mkt-pend,pub-ok,pub-pend" "BEFORE: visitors can see pending student items (the gap)"
check "$q_other" "mkt-ok,mkt-pend" "BEFORE: other programs see pending items of marketplace programs"

$P -f "$SQL/20261215120000_public_items_hide_unapproved.sql"
check "$q_anon"  "mkt-ok,pub-ok" "AFTER: visitors see only approved listed items"
check "$q_other" "mkt-ok"        "AFTER: other programs see only approved listed items"
check "$q_owner" "mkt-ok,pub-ok,pub-pend,pub-unl" "AFTER: owner still sees own pending + unlisted items"
check "set role anon; select count(*) from items where org_id='priv';" "0" "AFTER: private program stays hidden"

$P -f "$SQL/rollback/20261215120000_public_items_hide_unapproved_rollback.sql"
check "$q_anon"  "mkt-ok,mkt-pend,pub-ok,pub-pend" "ROLLBACK restores the previous rules exactly"
$P -f "$SQL/20261215120000_public_items_hide_unapproved.sql"
check "$q_anon"  "mkt-ok,pub-ok" "Re-applying after rollback works (idempotent)"
echo "$N checks passed"

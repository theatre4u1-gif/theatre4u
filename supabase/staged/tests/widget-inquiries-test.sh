#!/usr/bin/env bash
# Applies the staged widget_inquiries table + rollback to a throwaway local
# Postgres 16 cluster with SYNTHETIC data only (never a real project).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; SQL="$HERE/.."
BIN=/usr/lib/postgresql/16/bin; DIR="$(mktemp -d)"; PORT=55442
chmod 755 "$DIR"; chown postgres "$DIR" 2>/dev/null || true
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="env PGOPTIONS=-cclient_min_messages=warning psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
N=0
check(){ local got; got=$($P -c "$1" 2>&1 || true); if echo "$got" | grep -q -- "$2"; then echo "PASS  $3"; N=$((N+1)); else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }
$P -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create table orgs(id uuid primary key); insert into orgs values ('11111111-1111-4111-8111-111111111111');
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  grant usage on schema public to anon, authenticated, service_role;"
$P -f "$SQL/20261215130000_widget_inquiries.sql"
$P -c "grant all on public.widget_inquiries to service_role;"
check "set role service_role; insert into widget_inquiries(org_id,item_id,ip_hash) values ('11111111-1111-4111-8111-111111111111','i1','h'); select count(*) from widget_inquiries;" "^1$" "edge function role can log and count"
check "set role anon; select count(*) from widget_inquiries;" "permission denied" "visitors cannot read the log"
check "set role anon; insert into widget_inquiries(org_id,item_id,ip_hash) values ('11111111-1111-4111-8111-111111111111','i','h');" "permission denied" "visitors cannot write the log"
check "set role authenticated; select count(*) from widget_inquiries;" "permission denied" "signed-in users cannot read the log"
check "select string_agg(column_name, ',' order by ordinal_position) from information_schema.columns where table_name='widget_inquiries';" "^id,org_id,item_id,ip_hash,created_at$" "stores no names, emails or messages"
check "delete from orgs; select count(*) from widget_inquiries;" "^0$" "rows go away when the program is deleted"
$P -f "$SQL/rollback/20261215130000_widget_inquiries_rollback.sql"
check "select to_regclass('public.widget_inquiries') is null;" "^t$" "rollback removes the table"
$P -f "$SQL/20261215130000_widget_inquiries.sql"
check "select to_regclass('public.widget_inquiries') is not null;" "^t$" "re-apply after rollback works"
echo "$N checks passed"

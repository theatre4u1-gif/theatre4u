#!/usr/bin/env bash
# Tests feature_interest on a throwaway local Postgres. Never point this at a live database.
# Usage: PSQL="psql -h /tmp -U postgres" bash feature-interest-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."; PSQL=${PSQL:-psql}; DB=feature_interest_test; fails=0; F=20261229_feature_interest.sql
run() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $DB "$@"; }
is() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (got '$2', wanted '$3')"; fails=$((fails+1)); fi; }
u() { printf '00000000-0000-4000-8000-0000000000%02d' "$1"; }
as() { run -At -c "set role authenticated" -c "set request.uid='$(u $1)'" -c "$2" 2>/dev/null && echo OK || echo REFUSED; }
say() { as $1 "insert into feature_interest(org_id,feature,answer) values('$(u $2)','${4:-garage_sale_bin}','$3')"; }
$PSQL -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
run <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
alter default privileges in schema public grant all on tables to anon, authenticated;
create table orgs(id uuid primary key, owner_id uuid, kind text default 'home', email text, is_internal boolean default false);
create table signup_events(org_id uuid, utm_source text);
alter table orgs enable row level security;
create policy orgs_select on orgs for select to authenticated using (id = auth.uid() or owner_id = auth.uid());
insert into orgs(id, owner_id) select x, x from (select ('00000000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid x from generate_series(1,7) n) z;
update orgs set is_internal = true where id::text like '%05'; update orgs set email = 'demo@bintrove.com' where id::text like '%07';
insert into signup_events select id, 'userbrain' from orgs where id::text like '%06';
SQL
run -f $F; run -f $F 2>/dev/null
is "owner's answer is saved" "$(say 1 1 seen)/$(say 1 1 want)" OK/OK
is "a second tap adds nothing" "$(say 1 1 want)" REFUSED
is "yes then no: the first answer stands" "$(say 1 1 no)" REFUSED
is "can't answer for another home" "$(say 1 2 want)" REFUSED
is "other answers and features are refused" "$(say 2 2 maybe)/$(say 2 2 want other)" REFUSED/REFUSED
is "can't backdate" "$(as 2 "insert into feature_interest(org_id,feature,answer,created_at) values('$(u 2)','garage_sale_bin','want','2020-01-01')")" REFUSED
is "reads only their own" "$(as 1 'select count(*) from feature_interest' | head -1)/$(as 2 'select count(*) from feature_interest' | head -1)" 2/0
is "can't change or delete" "$(as 1 "update feature_interest set answer='no'")/$(as 1 'delete from feature_interest')" REFUSED/REFUSED
is "signed-out visitors get nothing" "$(run -At -c 'set role anon' -c 'select count(*) from feature_interest' 2>/dev/null || echo REFUSED)" REFUSED
say 2 2 seen >/dev/null; say 3 3 seen >/dev/null; say 3 3 no >/dev/null; say 5 5 seen >/dev/null; say 5 5 want >/dev/null; say 6 6 seen >/dev/null; say 6 6 want >/dev/null; say 7 7 want >/dev/null
is "count: shown, want, no, without our own or the testers" "$(run -At -f feature_interest_count.sql)" "3|1|1"
run -c "delete from orgs where id='$(u 1)'"; is "removing a home removes its answers" "$(run -At -c "select count(*) from feature_interest where org_id='$(u 1)'")" 0
run -f rollback/20261229_feature_interest_rollback.sql; is "undo removes the table" "$(run -At -c "select to_regclass('public.feature_interest') is null")" t
run -c "insert into orgs(id,kind) values('$(u 9)','school')"; is "refuses the schools database" "$(run -f $F >/dev/null 2>&1 && echo ran || echo refused)" refused
$PSQL -X -q -d postgres -c "drop database $DB"
[ $fails = 0 ] && echo "All passed" || { echo "$fails failed"; exit 1; }

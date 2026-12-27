#!/usr/bin/env bash
# Tests the Move pass SQL on a throwaway local Postgres. Never point this at a live database.
# Usage: PSQL="psql -h /tmp -U postgres" bash move-pass-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."; PSQL=${PSQL:-psql}; DB=move_pass_test; fails=0
run() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $DB "$@"; }
val() { run -At -c "$1"; }
is() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (got '$2', wanted '$3')"; fails=$((fails+1)); fi; }
job() { run -c "$(val "select command from cron.job where jobname='bintrove-move-expiry'")"; }

setup() {
  $PSQL -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
  run <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
-- Stand-in for pg_cron: records jobs, runs nothing by itself.
create schema cron; create table cron.job(jobname text primary key, schedule text, command text);
create function cron.schedule(n text, s text, c text) returns bigint language sql as $$ insert into cron.job values(n,s,c) on conflict(jobname) do update set schedule=s, command=c; select 1::bigint $$;
create function cron.unschedule(n text) returns boolean language sql as $$ delete from cron.job where jobname=n; select true $$;
create table orgs(id int primary key, kind text not null default 'org', owner_id uuid, plan text default 'free', home_plan text, plan_expires_at timestamptz, stripe_subscription_id text,
  constraint orgs_home_plan_check check (home_plan is null or home_plan = any(array['free','starter','home','home_plus'])));
create table items(id serial, org_id int); create table storage_locations(id serial, org_id int);
grant all on orgs, items, storage_locations to authenticated, service_role; grant usage on all sequences in schema public to authenticated, service_role;
-- Copy of the live limit rule (read Dec 27 2026).
create function bintrove_enforce_home_caps() returns trigger language plpgsql security definer set search_path to 'public','pg_temp' as $$
DECLARE v_kind text; v_plan text; v_cap int; v_count int;
BEGIN
  SELECT kind, home_plan INTO v_kind, v_plan FROM public.orgs WHERE id = NEW.org_id;
  IF v_kind IS DISTINCT FROM 'home' THEN RETURN NEW; END IF;
  v_plan := COALESCE(v_plan,'free');
  IF TG_TABLE_NAME = 'items' THEN v_cap := CASE v_plan WHEN 'free' THEN 30 WHEN 'starter' THEN 100 WHEN 'home' THEN 300 ELSE NULL END;
  ELSE v_cap := CASE v_plan WHEN 'free' THEN 3 WHEN 'starter' THEN 10 WHEN 'home' THEN 30 ELSE NULL END; END IF;
  IF v_cap IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'items' THEN SELECT count(*) INTO v_count FROM public.items WHERE org_id = NEW.org_id;
  ELSE SELECT count(*) INTO v_count FROM public.storage_locations WHERE org_id = NEW.org_id; END IF;
  IF v_count >= v_cap THEN RAISE EXCEPTION 'BINTROVE_CAP:%:%', TG_TABLE_NAME, v_plan; END IF;
  RETURN NEW;
END $$;
create trigger a before insert on items for each row execute function bintrove_enforce_home_caps();
create trigger b before insert on storage_locations for each row execute function bintrove_enforce_home_caps();
insert into orgs(id,kind,home_plan,plan_expires_at,stripe_subscription_id) values
 (1,'home','free',null,null),(2,'home','home_plus','2099-12-31',null),(3,'home','starter',now()-interval '1 day','sub_x'),(4,'home','free','2027-11-24',null);
SQL
}
grant_pass() { run -c "set role service_role; update orgs set home_plan='move', plan_expires_at=now()+interval '30 days' where id=1"; }
refused() { if run -c "$1" 2>/dev/null; then echo allowed; else echo refused; fi; }

suite() {
  grant_pass; is "$1: payment handler can turn the pass on" "$(val 'select home_plan from orgs where id=1')" move
  run -c "insert into items(org_id) select 1 from generate_series(1,200)" -c "insert into storage_locations(org_id) select 1 from generate_series(1,40)"
  is "$1: 200 items and 40 bins fit during the pass" "$(val 'select count(*) from items where org_id=1')/$(val 'select count(*) from storage_locations where org_id=1')" 200/40
  others=$(val "select md5(string_agg(o::text,'|' order by id)) from orgs o where id<>1")
  job; is "$1: a pass with days left is kept" "$(val 'select home_plan from orgs where id=1')" move
  run -c "update orgs set plan_expires_at=now()-interval '1 minute' where id=1"; job
  is "$1: a finished pass returns to Free" "$(val "select home_plan||coalesce(plan_expires_at::text,'') from orgs where id=1")" free
  is "$1: everything catalogued is kept" "$(val 'select count(*) from items where org_id=1')" 200
  is "$1: Free limit applies again" "$(refused 'insert into items(org_id) values(1)')" refused
  is "$1: yearly, comped and free homes untouched by the job" "$(val "select md5(string_agg(o::text,'|' order by id)) from orgs o where id<>1")" "$others"
  is "$1: made-up plan names still refused" "$(refused "update orgs set home_plan='gold' where id=1")" refused
}

setup; is "before: the live rule refuses the pass" "$(refused "update orgs set home_plan='move' where id=1")" refused
b=$(val "select md5(string_agg(o::text,'|' order by id)) from orgs o")
run -f 20261227_move_pass.sql >/dev/null; is "applying it leaves every row identical" "$(val "select md5(string_agg(o::text,'|' order by id)) from orgs o")" "$b"
suite "after"
run -f 20261227_move_pass.sql >/dev/null; is "running it twice leaves one job" "$(val 'select count(*) from cron.job')" 1
grant_pass; if run -f rollback/20261227_move_pass_rollback.sql >/dev/null 2>&1; then r=ran; else r=stopped; fi
is "undo stops while someone holds a pass" "$r $(val 'select count(*) from cron.job')" "stopped 1"
run -c "update orgs set home_plan='free' where id=1"; run -f rollback/20261227_move_pass_rollback.sql >/dev/null
is "undo restores the old rule and removes the job" "$(refused "update orgs set home_plan='move' where id=1") $(val 'select count(*) from cron.job')" "refused 0"

$PSQL -X -q -d postgres -c "drop database $DB"
[ $fails = 0 ] && echo "ALL PASSED" || { echo "$fails FAILED"; exit 1; }

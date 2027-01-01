#!/usr/bin/env bash
# Tests the item number fix on a throwaway local Postgres. Never point this at a live database.
# Usage: PSQL="psql -h /tmp -U postgres" bash item-numbers-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."; PSQL=${PSQL:-psql}; DB=item_numbers_test; fails=0
FIX=20261231_item_numbers_past_999.sql; UNDO=rollback/20261231_item_numbers_past_999_rollback.sql
LIVE=e876994f3227b910014c3e8491fb785f # md5 of the live function, read Dec 31 2026
run() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $DB "$@"; }
val() { run -At -c "set statement_timeout='8s'" -c "$1"; }
is() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (got '$2', wanted '$3')"; fails=$((fails+1)); fi; }
sum() { val "select md5(pg_get_functiondef('generate_item_display_id(uuid,text)'::regprocedure))"; }
about() { val "select concat_ws('|',proacl,prosecdef,proconfig,provolatile,proowner::regrole) from pg_proc where proname='generate_item_display_id'"; }
# add <home> <category> [how many]: the last number given out
add() { val "with x as (insert into items(org_id,category) select id,$2 from orgs, generate_series(1,${3:-1}) where k=$1 returning id,display_id) select display_id from x order by id desc limit 1" 2>&1 | grep -v CONTEXT | head -1; }

$PSQL -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
run <<'S'
create table orgs(k int unique, id uuid primary key default gen_random_uuid(), label_prefix text, kind text default 'home', home_plan text);
create table items(id serial primary key, org_id uuid references orgs(id), category text, display_id text, item_number int);
create unique index items_org_display_id_unique on items(org_id,display_id);
-- The live BinTrove triggers that run on an add (read Dec 31 2026).
create function next_item_number(p_org_id uuid) returns integer language sql security definer set search_path to 'public' as $$ SELECT COALESCE(MAX(item_number),0)+1 FROM items WHERE org_id = p_org_id; $$;
create function assign_item_number() returns trigger language plpgsql security definer set search_path to 'public' as $$ BEGIN IF NEW.item_number IS NULL THEN NEW.item_number := next_item_number(NEW.org_id); END IF; RETURN NEW; END $$;
create function assign_item_display_id() returns trigger language plpgsql security definer set search_path to 'public' as $$ BEGIN IF NEW.display_id IS NULL OR NEW.display_id = '' THEN NEW.display_id := generate_item_display_id(NEW.org_id, NEW.category); END IF; RETURN NEW; END $$;
create function bintrove_enforce_home_caps() returns trigger language plpgsql security definer set search_path to 'public','pg_temp' as $$
DECLARE v_plan text; v_cap int; v_count int;
BEGIN
  SELECT COALESCE(home_plan,'free') INTO v_plan FROM orgs WHERE id = NEW.org_id;
  v_cap := CASE v_plan WHEN 'free' THEN 30 WHEN 'starter' THEN 100 WHEN 'home' THEN 300 ELSE NULL END;
  IF v_cap IS NULL THEN RETURN NEW; END IF;
  SELECT count(*) INTO v_count FROM items WHERE org_id = NEW.org_id;
  IF v_count >= v_cap THEN RAISE EXCEPTION 'BINTROVE_CAP:items:%', v_plan; END IF;
  RETURN NEW;
END $$;
insert into orgs(k,label_prefix,home_plan) values(1,null,'home_plus'),(2,'SMITH','home_plus'),(3,null,'free'),(4,'','move'),(5,null,'home_plus');
S
run -f $UNDO
run <<'S'
create trigger items_assign_number before insert on items for each row execute function assign_item_number();
create trigger items_display_id_trigger before insert on items for each row execute function assign_item_display_id();
create trigger trg_bintrove_home_caps_items before insert on items for each row execute function bintrove_enforce_home_caps();
insert into items(org_id,category,display_id) select id,'holiday','BIN-HOLI-'||lpad(g::text,3,'0') from orgs,generate_series(1,999) g where k=1;
insert into items(org_id,category,display_id) select id,'kitchen','SMITH-KTCH-'||lpad(g::text,3,'0') from orgs,generate_series(1,990) g where k=2;
S
is "the undo file is exactly the live function" "$(sum)" "$LIVE"; before=$(about)
is "before: an add past 999 times out" "$(add 1 "'holiday'")" "ERROR:  canceling statement due to statement timeout"
run -c "create table was as select * from items"
run -f $FIX
is "same owner, access and settings as before" "$(about)" "$before"
is "after: the same add gets 1000" "$(add 1 "'holiday'")" "BIN-HOLI-1000"
is "then 30 at once end at 1030" "$(add 1 "'holiday'" 30)" "BIN-HOLI-1030"
is "another category carries on from the home's count" "$(add 1 "'toys'")" "BIN-TOYS-1031"
is "20 at once cross 999" "$(add 2 "'kitchen'" 20)" "SMITH-KTCH-1010"
is "a new home starts at 001" "$(add 3 "'garage'")" "BIN-GRGE-001"
is "no category" "$(add 3 null)" "BIN-ITEM-002"
is "a blank prefix" "$(add 4 "'tools'")" "BIN-TOOL-001"
is "crossing 9,999" "$(add 5 "'tools'" 10001)" "BIN-TOOL-10001"
is "the free plan still stops at 30" "$(add 3 "'garage'" 29)" "ERROR:  BINTROVE_CAP:items:free"
is "existing items changed" "$(val "select count(*) from was w left join items i using(id) where i is distinct from w and to_jsonb(i) is distinct from to_jsonb(w)")" 0
run -f $UNDO; is "the undo puts the live function back" "$(sum)" "$LIVE"
run -f $FIX; echo "INFO  md5 to expect after release: $(sum)"
$PSQL -X -q -d postgres -c "drop database $DB"
[ $fails = 0 ] && echo "all passed" || { echo "$fails failed"; exit 1; }

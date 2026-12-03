#!/usr/bin/env bash
# Applies migration 20261203120000 to a throwaway local Postgres 16 cluster (synthetic data only)
# and checks the atomic claim semantics, including 25 concurrent claimers.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MIG="$HERE/../../supabase/migrations/20261203120000_email_sequence_tracking.sql"
BIN=/usr/lib/postgresql/16/bin
DIR="$(mktemp -d)"; PORT=55432
chown postgres "$DIR" 2>/dev/null || true
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
$P -c "create role anon; create role authenticated; create role service_role;
       create table public.orgs(id uuid primary key);
       insert into public.orgs values ('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');"
$P -f "$MIG"
O1=11111111-1111-4111-8111-111111111111; O2=22222222-2222-4222-8222-222222222222
check(){ local got; got=$($P -c "$1"); if [ "$got" = "$2" ]; then echo "PASS  $3"; else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }
check "select claimed||':'||status||':'||attempts from claim_email_sequence('$O1',1)" "true:claimed:1" "first claim wins"
check "select claimed||':'||status from claim_email_sequence('$O1',1)" "false:claimed" "second claim while in progress loses"
$P -c "update email_sequence set status='sent', sent_at=now(), resend_id='re_x' where org_id='$O1' and email_num=1"
check "select claimed||':'||status from claim_email_sequence('$O1',1)" "false:sent" "sent row is never re-claimed"
check "select claimed::text from claim_email_sequence('$O1',2)" "true" "claim email 2"
$P -c "update email_sequence set status='failed', last_error='Resend 500' where org_id='$O1' and email_num=2"
check "select claimed||':'||attempts from claim_email_sequence('$O1',2)" "true:2" "failed row re-claimed (attempt 2)"
check "select coalesce(last_error,'null') from email_sequence where org_id='$O1' and email_num=2" "null" "re-claim clears last_error"
$P -c "update email_sequence set status='failed' where org_id='$O1' and email_num=2"
check "select claimed||':'||attempts from claim_email_sequence('$O1',2)" "true:3" "attempt 3"
$P -c "update email_sequence set status='failed' where org_id='$O1' and email_num=2"
check "select claimed||':'||status||':'||attempts from claim_email_sequence('$O1',2)" "false:failed:3" "exhausted after 3 attempts"
$P -c "insert into email_sequence(org_id,email_num,status) values ('$O1',3,'skipped_catchup')"
check "select claimed||':'||status from claim_email_sequence('$O1',3)" "false:skipped_catchup" "skipped stage is never sent"
check "select (select count(*) from email_sequence where status='sent' and resend_id is null)::text" "0" "no 'sent' row without a provider id in this test"
if $P -c "insert into email_sequence(org_id,email_num,status) values ('$O1',7,'sent')" 2>/dev/null; then echo "FAIL  email_num check"; exit 1; else echo "PASS  email_num outside 1-6 rejected"; fi
if $P -c "insert into email_sequence(org_id,email_num,status) values ('$O1',4,'delivered?')" 2>/dev/null; then echo "FAIL  status check"; exit 1; else echo "PASS  unknown status rejected"; fi
check "select has_function_privilege('anon','claim_email_sequence(uuid,int,int)','execute')::text || has_function_privilege('authenticated','claim_email_sequence(uuid,int,int)','execute')::text || has_function_privilege('service_role','claim_email_sequence(uuid,int,int)','execute')::text" "falsefalsetrue" "only service_role can claim"
check "select has_table_privilege('anon','email_sequence','select')::text || has_table_privilege('authenticated','email_sequence','insert')::text" "falsefalse" "anon/authenticated have no table access"
# Concurrency: 25 parallel sessions race for the same (org, email)
for i in $(seq 1 25); do $P -c "select claimed from claim_email_sequence('$O2',4)" > "$DIR/c$i" & done; wait
WINS=$(cat "$DIR"/c* | grep -c '^t$' || true)
if [ "$WINS" = 1 ]; then echo "PASS  25 concurrent claimers -> exactly 1 winner"; else echo "FAIL  concurrent winners=$WINS"; exit 1; fi
# Team welcome dedup
$P -c "insert into team_welcome_log(recipient,org_key) values ('m@example.com','11111111-1111-4111-8111-111111111111')"
if $P -c "insert into team_welcome_log(recipient,org_key) values ('m@example.com','Org Name From Trigger')" 2>/dev/null; then echo "FAIL  team dedup"; exit 1; else echo "PASS  team welcome sent once per recipient, whatever org key the caller uses"; fi
echo "ALL SQL CHECKS PASSED"

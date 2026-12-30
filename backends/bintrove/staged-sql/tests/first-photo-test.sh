#!/usr/bin/env bash
# Tests first_steps and weekend_reminders on a throwaway local Postgres. Never point this at a live database.
# Usage: PSQL="psql -h /tmp -U postgres" bash first-photo-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."; PSQL=${PSQL:-psql}; DB=first_photo_test; fails=0; S=20261230_first_steps.sql R=20261230_weekend_reminders.sql
run() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $DB "$@"; }
is() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (got '$2', wanted '$3')"; fails=$((fails+1)); fi; }
u() { printf '00000000-0000-4000-8000-0000000000%02d' "$1"; }
as() { run -At -c "set role authenticated" -c "set request.uid='$(u $1)'" -c "$2" 2>/dev/null && echo OK || echo REFUSED; }
step() { as $1 "insert into first_steps(org_id,step) values('$(u $2)','$3')"; }
ask() { run -At -c "set role authenticated" -c "set request.uid='$(u $1)'" -c "select remind_me_this_weekend('$(u $2)')" 2>&1 | grep -o 'BINTROVE_[A-Z_]*\|^20[0-9-]*\|permission denied' | head -1; }
$PSQL -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
run <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema auth; grant usage on schema auth, public to anon, authenticated, service_role;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
alter default privileges in schema public grant all on tables to anon, authenticated;
create table orgs(id uuid primary key, owner_id uuid, kind text default 'home', email text, is_internal boolean default false, email_opt_out boolean default false, account_status text default 'active');
create table signup_events(org_id uuid, utm_source text);
create table email_sequence(id bigint generated always as identity primary key, org_id uuid not null references orgs(id) on delete cascade, email_num int not null, status text not null, sent_at timestamptz, unique(org_id, email_num),
  constraint email_sequence_email_num_check check (email_num >= 1 and email_num <= 6));
alter table orgs enable row level security;
create policy orgs_select on orgs for select to authenticated using (id = auth.uid() or owner_id = auth.uid());
insert into orgs(id, owner_id, email) select x, x, 'h'||right(x::text,2)||'@example.com' from (select ('00000000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid x from generate_series(1,9) n) z;
update orgs set is_internal = true where id::text like '%05'; update orgs set email = 'demo@bintrove.com' where id::text like '%07';
insert into orgs(id, owner_id, email) values ('2146e88a-3c68-4eb0-9ae1-d9f2717a62de','2146e88a-3c68-4eb0-9ae1-d9f2717a62de','family@example.com');
insert into signup_events select id, 'userbrain' from orgs where id::text like '%06';
update orgs set email_opt_out = true where id::text like '%03'; update orgs set account_status = 'closed' where id::text like '%04'; update orgs set email = ' ' where id::text like '%08';
insert into email_sequence(org_id,email_num,status) select id, 1, 'sent' from orgs where id::text like '%01';
SQL
run -f $S; run -f $S 2>/dev/null; run -f $R 2>/dev/null; run -f $R 2>/dev/null
is "a step is kept for your own home" "$(step 1 1 first_screen_shown)" OK
is "the same step twice adds nothing" "$(step 1 1 first_screen_shown)" REFUSED
is "not for another home" "$(step 1 2 camera_opened)" REFUSED
is "free text is refused" "$(step 1 1 'Red Tree Skirt')" REFUSED
is "nobody can read, change or remove steps from the app" "$(as 1 'select step from first_steps')/$(as 1 "update first_steps set step='items_saved'")/$(as 1 'delete from first_steps')" REFUSED/REFUSED/REFUSED
is "can't backdate" "$(as 2 "insert into first_steps(org_id,step,created_at) values('$(u 2)','camera_opened','2020-01-01')")" REFUSED
is "signed-out visitors get nothing" "$(run -At -c 'set role anon' -c "insert into first_steps(org_id,step) values('$(u 1)','camera_opened')" 2>/dev/null || echo REFUSED)" REFUSED
step 1 1 camera_opened >/dev/null; step 2 2 first_screen_shown >/dev/null; step 3 3 items_saved >/dev/null; for n in 5 6 7; do step $n $n first_screen_shown >/dev/null; step $n $n camera_opened >/dev/null; done
run -c "insert into first_steps(org_id,step) values('2146e88a-3c68-4eb0-9ae1-d9f2717a62de','first_screen_shown')"
is "count: new homes only, without our own or the testers" "$(run -At -f first_steps_count.sql | grep -v '|0' | tr '\n' ' ')" "first_screen_shown|2 camera_opened|1 "
day() { run -At -c "select to_char(weekend_reminder_day('$1'),'Dy YYYY-MM-DD')"; }
is "Wednesday: this Saturday" "$(day '2026-12-30 14:00-08')" "Sat 2027-01-02"
is "late Friday in California: tomorrow" "$(day '2027-01-01 23:30-08')" "Sat 2027-01-02"
is "Saturday: Sunday" "$(day '2027-01-02 07:00-08')" "Sun 2027-01-03"
is "Sunday: next Saturday" "$(day '2027-01-03 12:00-08')" "Sat 2027-01-09"
WANT=$(run -At -c "select weekend_reminder_day(now())")
is "asking sets the day" "$(ask 1 1)" "$WANT"
is "asking twice is still one reminder" "$(ask 1 1)/$(run -At -c 'select count(*) from weekend_reminders')" "$WANT/1"
is "not for another home" "$(ask 1 2)" BINTROVE_NO_REMINDER
is "opted out: refused, and says why" "$(ask 3 3)" BINTROVE_OPTED_OUT
is "closed account or no address: refused" "$(ask 4 4)/$(ask 8 8)" BINTROVE_NO_REMINDER/BINTROVE_NO_REMINDER
is "signed-out visitors can't ask" "$(run -At -c 'set role anon' -c "select remind_me_this_weekend('$(u 1)')" 2>/dev/null || echo REFUSED)" REFUSED
is "can't write a reminder directly" "$(as 2 "insert into weekend_reminders(org_id,send_on) values('$(u 2)','2027-01-02')")" REFUSED
is "reads only their own" "$(as 1 'select send_on from weekend_reminders' | wc -l)/$(as 2 'select send_on from weekend_reminders' | wc -l)" 2/1
is "the sender can work with it" "$(run -At -c 'set role service_role' -c "update weekend_reminders set status='sent' returning status")" sent
run -c "insert into email_sequence(org_id,email_num,status,sent_at) values('$(u 1)',0,'sent',now())"; is "a sent reminder can be noted for the follow-ups" "$(run -At -c 'select count(*) from email_sequence')" 2
is "other numbers are still refused" "$(run -c "insert into email_sequence(org_id,email_num,status) values('$(u 2)',7,'sent')" 2>/dev/null && echo ran || echo refused)" refused
run -f rollback/20261230_weekend_reminders_rollback.sql; run -f rollback/20261230_first_steps_rollback.sql
is "undo removes both tables and keeps the follow-ups" "$(run -At -c "select to_regclass('public.first_steps') is null, to_regclass('public.weekend_reminders') is null, (select string_agg(email_num::text,',') from email_sequence)")" "t|t|1"
is "and the old rule is back" "$(run -c "insert into email_sequence(org_id,email_num,status) values('$(u 2)',0,'sent')" 2>/dev/null && echo ran || echo refused)" refused
run -c "update orgs set kind='school' where id='$(u 9)'"; is "both refuse the schools database" "$(run -f $S >/dev/null 2>&1 && echo ran || echo refused)/$(run -f $R >/dev/null 2>&1 && echo ran || echo refused)" refused/refused
$PSQL -X -q -d postgres -c "drop database $DB"
[ $fails = 0 ] && echo "All passed" || { echo "$fails failed"; exit 1; }

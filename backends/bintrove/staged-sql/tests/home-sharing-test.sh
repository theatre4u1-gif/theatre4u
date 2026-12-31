#!/usr/bin/env bash
# Tests household sharing on a throwaway local Postgres. Never point this at a live database.
# Usage: PSQL="psql -h /tmp -U postgres" bash home-sharing-test.sh
set -euo pipefail
cd "$(dirname "$0")/.."; PSQL=${PSQL:-psql}; DB=home_sharing_test; fails=0
run() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $DB "$@"; }
val() { run -At -c "$1"; }
is() { if [ "$2" = "$3" ]; then echo "PASS  $1"; else echo "FAIL  $1 (got '$2', wanted '$3')"; fails=$((fails+1)); fi; }
u() { printf '00000000-0000-4000-8000-0000000000%02d' "$1"; }
# as <person> <sql>: run as a signed-in person, the way the website does. Prints the result or REFUSED.
as() { run -At -c "set role authenticated" -c "set request.uid='$(u $1)'" -c "$2" 2>/dev/null || echo REFUSED; }
anon() { run -At -c "set role anon" -c "$1" 2>/dev/null || echo REFUSED; }
invite() { as $1 "select create_home_invite('$(u $1)','x')->>'token'"; }
join() { as $1 "select coalesce(accept_home_invite('$2')->>'error','ok')"; }

setup() {
  $PSQL -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
  run <<'SQL'
do $$ begin create role anon; exception when duplicate_object then null; end $$;
do $$ begin create role authenticated; exception when duplicate_object then null; end $$;
do $$ begin create role service_role bypassrls; exception when duplicate_object then null; end $$;
create schema auth; create schema storage;
grant usage on schema auth, storage, public to anon, authenticated, service_role;
create table auth.users(id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text); alter table storage.objects enable row level security;
create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n,'/'))[1:array_length(string_to_array(n,'/'),1)-1] $$;
grant all on storage.objects to authenticated;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
-- The live tables, trimmed to the columns that matter here (read Dec 27 2026).
create table orgs(id uuid primary key references auth.users(id) on delete cascade, owner_id uuid, name text default '', director_name text default '', email text default '',
  kind text default 'home', org_type text default 'home', plan text default 'free', home_plan text default 'free', plan_expires_at timestamptz, vertical text default 'home',
  verticals_enabled text[] default array['home'], label_prefix text, scan_enabled boolean default true, item_fields jsonb default '[]', category_labels jsonb, vertical_labels jsonb,
  deleted_at timestamptz, account_status text default 'active', account_locked boolean default false, stripe_customer_id text, admin_notes text, unsubscribe_token uuid default gen_random_uuid(),
  inventory_share_token uuid, created_at timestamptz default now());
create table storage_locations(id uuid primary key default gen_random_uuid(), org_id uuid references orgs(id) on delete cascade, name text, share_token uuid);
create table items(id text primary key default gen_random_uuid()::text, org_id uuid references orgs(id) on delete cascade, name text, location_id uuid references storage_locations(id) on delete set null);
create table org_categories(id uuid primary key default gen_random_uuid(), org_id uuid references orgs(id) on delete cascade, label text);
create table ai_scan_log(id uuid primary key default gen_random_uuid(), org_id uuid, status text);
create table org_members(id uuid primary key default gen_random_uuid(), org_id uuid not null references orgs(id) on delete cascade, user_id uuid references auth.users(id) on delete cascade,
  email text not null, role text not null default 'crew' check (role in ('director','stage_manager','crew','house','program_director')), invited_by uuid, joined_at timestamptz default now(),
  created_at timestamptz default now(), vertical text, unique(org_id,email), unique(org_id,user_id));
do $$ declare t text; w text := '(org_id in (select orgs.id from orgs where orgs.id = auth.uid() or orgs.owner_id = auth.uid()))'; begin
  foreach t in array array['items','storage_locations','org_categories','ai_scan_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy %I on %I for all to authenticated using %s with check %s', t||'_all', t, w, w);
  end loop;
  alter table orgs enable row level security; alter table org_members enable row level security;
  create policy orgs_select on orgs for select to authenticated using (id = auth.uid() or owner_id = auth.uid());
  create policy orgs_update on orgs for update to authenticated using (id = auth.uid() or owner_id = auth.uid());
  execute 'create policy org_members_write on org_members for all to authenticated using '||w||' with check '||w;
  execute 'create policy org_members_select on org_members for select to authenticated using (user_id = auth.uid() or '||w||')';
end $$;
create policy item_photos_upload on storage.objects for insert to authenticated with check (bucket_id='item-photos' and (storage.foldername(name))[1] = auth.uid()::text);
-- Copy of the live plan limit, items only.
create function bintrove_enforce_home_caps() returns trigger language plpgsql security definer set search_path to 'public','pg_temp' as $$
declare v_plan text; v_cap int; begin select home_plan into v_plan from orgs where id=new.org_id;
  v_cap := case v_plan when 'free' then 30 when 'starter' then 100 when 'home' then 300 end;
  if v_cap is not null and (select count(*) from items where org_id=new.org_id) >= v_cap then raise exception 'BINTROVE_CAP:items:%', v_plan; end if; return new; end $$;
create trigger caps before insert on items for each row execute function bintrove_enforce_home_caps();
-- 1 Home, 2 Home Plus, 3 Move, 4 Starter, 5 Free owners; 11-19 other people, each with a free home of their own.
insert into auth.users select ('00000000-0000-4000-8000-0000000000'||lpad(n::text,2,'0'))::uuid, 'p'||n||'@example.com' from unnest(array[1,2,3,4,5,11,12,13,14,15,16,17,18,19]) n;
insert into orgs(id,owner_id,name,director_name,email,stripe_customer_id,admin_notes) select id,id,'Home of '||email,'Name '||email,email,'cus_secret','private note' from auth.users;
update orgs set home_plan='home' where id::text like '%01'; update orgs set home_plan='home_plus' where id::text like '%02';
update orgs set home_plan='move' where id::text like '%03'; update orgs set home_plan='starter' where id::text like '%04';
insert into storage_locations(id,org_id,name) select md5('bin'||id)::uuid, id, 'Bin' from orgs; insert into items(id,org_id,name,location_id) select 'i'||right(id::text,2), id, 'Lamp', md5('bin'||id)::uuid from orgs;
SQL
}
setup; F=20261227_home_sharing.sql
before=$(val "select md5(string_agg(o::text,'|' order by id)) from orgs o")
run -f $F 2>/dev/null; run -f $F 2>/dev/null
is "running the file twice is safe and touches no home" "$(val "select md5(string_agg(o::text,'|' order by id)) from orgs o")" "$before"

echo "— joining"
T=$(invite 1)
is "invite secret isn't stored" "$(val "select count(*) from home_invites i where i::text like '%$T%'")" 0
is "signed-out visitor with the link sees whose home it is, and only that" "$(anon "select home_invite_info('$T')")" '{"ok": true, "home": "Home of p1@example.com", "owner": "Name p1@example.com"}'
is "a guessed link says nothing" "$(anon "select home_invite_info('nope')")" '{"ok": false, "error": "not_found"}'
is "before joining, a stranger sees nothing" "$(as 11 "select count(*) from items where org_id='$(u 1)'")" 0
is "owner can't join their own home" "$(join 1 $T)" own_home
is "signed-out visitor can't join" "$(anon "select accept_home_invite('$T')")" REFUSED
is "first person joins" "$(join 11 $T)" ok
is "opening the same link again is harmless for them" "$(join 11 $T)" ok
is "the link doesn't work for anyone else" "$(join 12 $T)" used
is "used link says so" "$(anon "select home_invite_info('$T')->>'error'")" used
T2=$(invite 1); run -c "update home_invites set expires_at=now()-interval '1 second' where accepted_at is null"
is "expired link refused" "$(join 12 $T2)" expired
T3=$(invite 1); is "cancelled by a stranger: nothing happens" "$(as 13 "select cancel_home_invite('$(val "select id from home_invites where accepted_at is null and expires_at>now()")')")" f
is "cancelled by the owner" "$(as 1 "select cancel_home_invite('$(val "select id from home_invites where accepted_at is null and expires_at>now()")')")" t
is "cancelled link refused" "$(join 12 $T3)" not_found

echo "— what a joined person can do"
is "sees that home's items plus their own" "$(as 11 "select string_agg(id,',' order by id) from items")" "i01,i11"
is "sees bins" "$(as 11 "select count(*) from storage_locations where org_id='$(u 1)'")" 1
is "adds an item" "$(as 11 "insert into items(id,org_id,name) values('new','$(u 1)','Ladder') returning name")" Ladder
is "owner sees it" "$(as 1 "select name from items where id='new'")" Ladder
is "edits an item" "$(as 11 "update items set name='Tall lamp' where id='i01' returning name")" "Tall lamp"
is "adds and removes a bin" "$(as 11 "insert into storage_locations(org_id,name) values('$(u 1)','B2') returning name")/$(as 11 "delete from storage_locations where org_id='$(u 1)' and name='B2' returning name")" "B2/B2"
is "removes an item" "$(as 11 "delete from items where id='new' returning id")" new
is "uploads a photo to that home" "$(as 11 "insert into storage.objects(bucket_id,name) values('item-photos','$(u 1)/1.jpg') returning 1")" 1
is "can't upload to a stranger's home" "$(as 11 "insert into storage.objects(bucket_id,name) values('item-photos','$(u 2)/1.jpg') returning 1")" REFUSED
is "can't read the owner's account row (billing, notes, email)" "$(as 11 "select count(*) from orgs where id='$(u 1)'")" 0
is "the home details they get leave out billing, notes, email and link secrets" "$(as 11 "select string_agg(key,',' order by key) from jsonb_object_keys(my_shared_homes()->0) key")" "active,category_labels,created_at,home_plan,id,item_fields,kind,label_prefix,name,org_type,owner_name,plan,plan_expires_at,scan_enabled,vertical,vertical_labels,verticals_enabled"
is "can't rename the home or change its plan" "$(as 11 "update orgs set name='x' where id='$(u 1)' returning 1")" ""
is "can't invite others" "$(as 11 "select create_home_invite('$(u 1)')->>'error'")" not_owner
is "can't see who else is there or remove the owner's guests" "$(as 11 "select get_home_sharing('$(u 1)') is null")" t
is "can't move the home's items into their own" "$(as 11 "update items set org_id='$(u 11)' where id='i01' returning 1")" REFUSED
is "can't move bins either" "$(as 11 "update storage_locations set org_id='$(u 11)' where org_id='$(u 1)' returning 1")" REFUSED
is "can't publish a bin with a public link" "$(as 11 "update storage_locations set share_token=gen_random_uuid() where org_id='$(u 1)' returning 1")" REFUSED
is "nor a new bin" "$(as 11 "insert into storage_locations(org_id,name,share_token) values('$(u 1)','x',gen_random_uuid()) returning 1")" REFUSED
is "owner still can" "$(as 1 "update storage_locations set share_token=gen_random_uuid() where org_id='$(u 1)' returning 1")" 1
is "and can in their own home" "$(as 11 "update storage_locations set share_token=gen_random_uuid() where org_id='$(u 11)' returning 1")" 1
is "renames a bin that has a public link" "$(as 11 "update storage_locations set name='Attic' where org_id='$(u 1)' returning name")" Attic
is "owner can't see the other person's own home" "$(as 1 "select count(*) from items where org_id='$(u 11)'")" 0
run -c "insert into items(org_id,name) select '$(u 1)','x' from generate_series(1,299)"
is "the home's plan limit applies to them" "$(as 11 "insert into items(org_id,name) values('$(u 1)','over') returning 1")" REFUSED

echo "— strangers and shortcuts"
is "stranger sees none of it" "$(as 13 "select count(*) from items where org_id<>'$(u 13)'")" 0
is "can't add yourself to a home" "$(as 13 "insert into org_members(org_id,user_id,email) values('$(u 1)','$(u 13)','x') returning 1")" REFUSED
is "owner can't attach someone without their say" "$(as 1 "insert into org_members(org_id,user_id,email) values('$(u 1)','$(u 13)','x') returning 1")" REFUSED
is "can't keep a place by changing the join date" "$(as 11 "update org_members set joined_at='2000-01-01' returning 1")" ""
is "invites can't be listed" "$(as 13 "select count(*) from home_invites")/$(anon "select count(*) from home_invites")/$(as 1 "select count(*) from home_invites")" REFUSED/REFUSED/REFUSED
is "can't ask which homes another person uses" "$(as 13 "select count(*) from shared_homes_for('$(u 11)')")/$(anon "select my_shared_homes()")" REFUSED/REFUSED
is "stranger can't remove someone" "$(as 13 "select remove_home_member('$(u 1)','$(u 11)')")" f
is "stranger can't make an invite" "$(as 13 "select create_home_invite('$(u 1)')->>'error'")" not_owner

echo "— plan limits"
is "Free and Starter can't share" "$(as 5 "select create_home_invite('$(u 5)')->>'error'")/$(as 4 "select create_home_invite('$(u 4)')->>'error'")" plan/plan
is "Home: second person joins" "$(join 12 $(invite 1))" ok
is "Home: no third invite" "$(as 1 "select create_home_invite('$(u 1)')->>'error'")" full
fill() { for p in 13 14 15 16 17; do join $p $(invite $1); done | sort | uniq -c | tr -s ' '; }
is "Home Plus: five join" "$(fill 2)" " 5 ok"; is "Home Plus: no sixth" "$(as 2 "select create_home_invite('$(u 2)')->>'error'")" full
is "Move pass: five join" "$(fill 3)" " 5 ok"
sees() { local n=0; for p in 13 14 15 16 17; do n=$((n+$(as $p "select count(*) from items where id='i$1'"))); done; echo $n; }
run -c "update orgs set home_plan='home' where id='$(u 2)'"; is "Home Plus to Home: first two keep access, three pause" "$(sees 02)/$(as 13 "select count(*) from items where id='i02'")$(as 14 "select count(*) from items where id='i02'")" 2/11
is "paused person is told, without details" "$(as 17 "select string_agg(key,',' order by key) from jsonb_array_elements(my_shared_homes()) h, jsonb_object_keys(h) key where h->>'active'='false'")" active,id,name,owner_name
run -c "update orgs set home_plan='free' where id='$(u 3)'"; is "Move pass ends: everyone pauses, nobody is removed" "$(sees 03)/$(val "select count(*) from org_members where org_id='$(u 3)'")" 0/5
run -c "update orgs set home_plan='home_plus' where id='$(u 3)'"; is "plan bought again: everyone is back" "$(sees 03)" 5
run -c "update orgs set account_locked=true where id='$(u 3)'"; is "locked home: no access" "$(sees 03)" 0
run -c "update orgs set home_plan='home_plus' where id='$(u 2)'" -c "delete from org_members where org_id='$(u 2)' and user_id<>'$(u 13)'"
A=$(invite 2); B=$(invite 2); run -c "update orgs set home_plan='home' where id='$(u 2)'"
( join 18 $A > /tmp/hs_a & join 19 $B > /tmp/hs_b & wait ); is "two people race for the last place: one gets it" "$(cat /tmp/hs_a /tmp/hs_b | sort | tr '\n' ' ')" "full ok "

echo "— leaving"
is "person leaves" "$(as 12 "select remove_home_member('$(u 1)','$(u 12)')")/$(as 12 "select count(*) from items where org_id='$(u 1)'")" t/0
is "owner removes someone; access ends at once" "$(as 1 "select remove_home_member('$(u 1)','$(u 11)')")/$(as 11 "select count(*) from items where org_id='$(u 1)'")" t/0
is "their old link doesn't let them back in" "$(join 11 $T)" used
is "closing a home clears its invites and people" "$(invite 1 >/dev/null; run -c "delete from auth.users where id='$(u 1)'"; val "select (select count(*) from home_invites where org_id='$(u 1)')+(select count(*) from org_members where org_id='$(u 1)')")" 0
is "photo scans can check access" "$(run -At -c 'set role service_role' -c "select count(*) from shared_homes_for('$(u 13)')")" 1

run -f rollback/20261227_home_sharing_rollback.sql 2>/dev/null
is "after undo: people lose access, owners keep everything" "$(as 13 "select count(*) from items where id='i02'")/$(as 2 "select count(*) from items where id='i02'")" 0/1
run -f $F 2>/dev/null; is "running it again brings people back" "$(as 13 "select count(*) from items where id='i02'")" 1
$PSQL -X -q -d postgres -c "drop database $DB"
[ $fails = 0 ] && echo "All passed" || { echo "$fails failed"; exit 1; }

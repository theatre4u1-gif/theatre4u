#!/usr/bin/env bash
# Applies migration 20261203120100 (and its rollback) against stubbed net/vault/auth schemas
# on a throwaway local Postgres 16 cluster, and checks the header sent by the trigger and sweep.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
MIG="$HERE/../../supabase/migrations/20261203120100_internal_caller_header.sql"
RB="$HERE/../../supabase/rollback/20261203120100_restore_original_callers.sql"
BIN=/usr/lib/postgresql/16/bin; DIR="$(mktemp -d)"; PORT=55433
chown postgres "$DIR" 2>/dev/null || true
run(){ if [ "$(id -u)" = 0 ]; then su postgres -c "$*"; else bash -c "$*"; fi; }
run "$BIN/initdb -D $DIR/data -A trust -U postgres >/dev/null"
run "$BIN/pg_ctl -D $DIR/data -o '-p $PORT -k $DIR' -l $DIR/log start -w >/dev/null"
trap 'run "$BIN/pg_ctl -D $DIR/data stop -m fast >/dev/null"; rm -rf "$DIR"' EXIT
P="psql -h $DIR -p $PORT -U postgres -v ON_ERROR_STOP=1 -qtA"
$P <<'SQL'
create role anon; create role authenticated; create role service_role;
create schema extensions; create schema net; create schema vault; create schema auth;
create table net.calls(url text, body jsonb, headers jsonb);
create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds int default 0) returns bigint
  language sql as $$ insert into net.calls values (url, body, headers); select 1::bigint $$;
create table vault.decrypted_secrets(name text, decrypted_secret text);
create table auth.users(id uuid primary key, raw_user_meta_data jsonb);
create table public.orgs(id uuid primary key, name text, email text, plan text, created_at timestamptz default now());
create table public.org_members(user_id uuid, role text, joined_at timestamptz);
create table public.signup_notifications(org_id uuid unique, org_name text, org_email text, plan text, notified boolean default false, created_at timestamptz default now());
SQL
$P -f "$MIG"
$P -c "create trigger on_org_created_notify after insert on public.orgs for each row execute function public.trigger_signup_notify();"
check(){ local got; got=$($P -c "$1"); if [ "$got" = "$2" ]; then echo "PASS  $3"; else echo "FAIL  $3 (got '$got', want '$2')"; exit 1; fi; }
# No secret configured yet -> empty header (function will answer 401; row stays pending for the sweep)
$P -c "insert into auth.users values ('11111111-1111-4111-8111-111111111111','{}'); insert into public.orgs(id,name,email) values ('11111111-1111-4111-8111-111111111111','Home A','a@example.com');"
check "select headers->>'x-internal-secret' from net.calls" "" "no Vault secret -> empty header, signup still inserted"
check "select notified::text from signup_notifications" "false" "durable pending row kept for the sweep"
$P -c "insert into vault.decrypted_secrets values ('internal_hook_secret','S3cret-for-local-test-only-0123456789'); delete from net.calls;"
$P -c "insert into auth.users values ('22222222-2222-4222-8222-222222222222','{}'); insert into public.orgs(id,name,email) values ('22222222-2222-4222-8222-222222222222','Home B','b@example.com');"
check "select headers->>'x-internal-secret' from net.calls" "S3cret-for-local-test-only-0123456789" "trigger sends Vault secret"
check "select (body->>'org_id') from net.calls" "22222222-2222-4222-8222-222222222222" "trigger body unchanged"
$P -c "delete from net.calls; update signup_notifications set created_at = now() - interval '10 minutes'; select public.sweep_pending_signup_notifications();"
check "select count(*)::text from net.calls where headers->>'x-internal-secret'='S3cret-for-local-test-only-0123456789'" "2" "sweep retries both pending rows with the secret"
check "select has_function_privilege('anon','public.sweep_pending_signup_notifications()','execute')::text" "false" "anon can no longer run the sweep"
$P -f "$RB"
$P -c "delete from net.calls; select public.sweep_pending_signup_notifications();"
check "select count(*)::text from net.calls where headers ? 'x-internal-secret'" "0" "rollback restores the original header-less calls"
check "select has_function_privilege('anon','public.sweep_pending_signup_notifications()','execute')::text" "false" "rollback keeps the sweep revoke (Quality F1)"
echo "ALL CALLER-HEADER CHECKS PASSED"

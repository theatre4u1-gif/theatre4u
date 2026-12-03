#!/usr/bin/env bash
# Starts each proposed function entry under Deno, with no database and no email provider reachable,
# and checks the caller-authorization responses over HTTP. Nothing can be sent: SUPABASE_URL points
# at a closed local port and RESEND_API_KEY is fake. Uses port 8000 (Deno.serve default).
# Usage: DENO_BIN=/path/to/deno [DENO_IMPORT_MAP=map.json] bash tests/deno-smoke.sh
# If esm.sh is blocked, pass an import map that maps
#   https://esm.sh/@supabase/supabase-js@2  ->  npm:@supabase/supabase-js@2
D=${DENO_BIN:-deno}; MAP=${DENO_IMPORT_MAP:-}
HERE="$(cd "$(dirname "$0")" && pwd)"
F="$HERE/../supabase/functions"; [ -d "$F" ] || F="$HERE/../proposed/supabase/functions"
# DENO_NO_PACKAGE_JSON: the repo root has a package.json; Supabase bundles these functions without it.
export DENO_NO_PACKAGE_JSON=1 NO_COLOR=1 SUPABASE_URL=http://127.0.0.1:9 SUPABASE_SERVICE_ROLE_KEY=svc-test-key-0123456789abcdef RESEND_API_KEY=re_fake \
  INTERNAL_HOOK_SECRET=hook-secret-for-local-smoke-test-0123 INTERNAL_CRON_SECRET=cron-secret-for-local-smoke-test-0123
PID=""
stop(){ if [ -n "$PID" ]; then pkill -9 -P "$PID" 2>/dev/null; kill -9 "$PID" 2>/dev/null; wait "$PID" 2>/dev/null; PID=""; fi
  for k in $(seq 1 30); do curl -s -o /dev/null --noproxy "*" http://127.0.0.1:8000 || return 0; sleep 1; done; echo "port 8000 still busy"; }
start(){ stop; "$D" run --no-lock --quiet ${MAP:+--import-map "$MAP"} --allow-env --allow-net "$F/$1/index.ts" >/dev/null 2>&1 & PID=$!
  for k in $(seq 1 30); do curl -s -o /dev/null --noproxy '*' http://127.0.0.1:8000 && return 0; sleep 1; done; echo "server did not start: $1"; }
trap stop EXIT
c(){ curl -s --noproxy '*' -X POST http://127.0.0.1:8000 -H 'Content-Type: application/json' "$@"; }
code(){ curl -s --noproxy '*' -o /dev/null -w "%{http_code}" -X POST http://127.0.0.1:8000 -H 'Content-Type: application/json' "$@"; }
ok=0; bad=0
expect(){ if [ "$2" = "$3" ]; then echo "PASS  $1 -> $2"; ok=$((ok+1)); else echo "FAIL  $1 -> got $2, want $3"; bad=$((bad+1)); fi; }
ORG='"org_id":"11111111-2222-4333-8444-555555555555"'
start send-sequence-email
expect "send-sequence-email anonymous" "$(code -d "{$ORG,\"email_num\":1}")" 401
expect "send-sequence-email anon-key bearer" "$(code -H 'Authorization: Bearer some-anon-jwt' -d "{$ORG,\"email_num\":1}")" 401
expect "send-sequence-email email 0 as service" "$(code -H 'Authorization: Bearer svc-test-key-0123456789abcdef' -d '{"email_num":0,"lead_email":"x@example.com"}')" 410
expect "send-sequence-email monthly as service" "$(c -H 'Authorization: Bearer svc-test-key-0123456789abcdef' -d "{$ORG,\"monthly\":true}")" '{"ok":true,"skipped":"monthly disabled"}'
start signup-notify
expect "signup-notify anonymous team relay" "$(code -d '{"is_team_member":true,"org_email":"victim@example.com","team_org_name":"x"}')" 401
expect "signup-notify wrong secret" "$(code -H 'x-internal-secret: hook-secret-for-local-smoke-test-012X' -d "{$ORG}")" 401
start email-sequence-scheduler
expect "scheduler anonymous" "$(code -d '{}')" 401
expect "scheduler bearer only" "$(code -H 'Authorization: Bearer svc-test-key-0123456789abcdef' -d '{}')" 401
expect "scheduler wrong secret" "$(code -H 'x-internal-secret: cron-secret-for-local-smoke-test-012X' -d '{}')" 401
expect "scheduler right secret, DB unreachable (fails closed)" "$(code -H 'x-internal-secret: cron-secret-for-local-smoke-test-0123' -d '{"dry_run":true}')" 500
stop
echo "smoke: $ok passed, $bad failed"; [ "$bad" = 0 ]

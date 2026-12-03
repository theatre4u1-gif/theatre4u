# BinTrove email repair: plan, changes and test evidence (round 2)

**Prepared by:** Product & Platform. Round 1: December 3, 2026, about 2:00–2:40 PM Pacific. Round 2: about 2:15–2:55 PM Pacific, after the Quality review and Bob's decisions.
**Target:** the BinTrove Supabase project `mdwuholylehviwezmadf` only. The only contact with the schools project (`ldmmphwivnnboyhlxipl`) was one read-only listing of its function metadata (section 0).
**Status:** proposal on a **local, unpushed** git branch. Nothing has been deployed, migrated, scheduled, pushed or sent. No secrets or permissions were created or changed, and the vault is untouched.
**Out of scope:** payment receipts, Move-pass expiry, unsubscribe page branding, and the schools backend.

## Bob's decisions (December 3, about 2:11 PM Pacific)
- **Missed follow-ups:** send only the current-stage email, paced. This is the code default (`SEQUENCE_CATCHUP_POLICY` unset or `latest_only`).
- **Monthly tips:** off for now, possibly later. Both functions now refuse monthly sends unless `MONTHLY_ENABLED` is exactly `true`, and it is not set.
- **New secrets:** approved. They are created only at the rollout step, after Bob approves the deploy.
- **Repo:** connected, and read-only cloning works (section 0).

## 0. Sources, repo reconciliation and callers

| What | How it was established | Status |
|---|---|---|
| Deployed BinTrove functions: `send-sequence-email` v11, `signup-notify` v11, `email-sequence-scheduler` v2 | Read-only `get_edge_function`; exact copies in `baseline/` | Verified live, Dec 3 |
| **Repo `main` (HEAD `64c9719`) matches deployed BinTrove code** | Byte-for-byte diff of `baseline/` against `main:supabase/functions/{send-sequence-email,signup-notify,email-sequence-scheduler,unsubscribe}/index.ts`: all **identical** | Verified, Dec 3 |
| **`supabase/functions/` is shared with the schools project** | `supabase/README.md` calls it a snapshot of the schools project. Schools' deployed `send-sequence-email` and `signup-notify` have the **same code hash** as BinTrove's (read-only metadata listing). | Verified, Dec 3 |
| Frontend callers of `send-sequence-email` | `grep` of `src/`, public pages and native folders: **none**. Only the functions themselves call it. | Verified in repo |
| BinTrove frontend callers of `signup-notify` | `src/core/bintrove-auth.jsx:83` (password signup) and `src/core/app-root.jsx:383` (BinTrove social sign-in) call it with **no Authorization header**, fire-and-forget. `app-root.jsx:426` (OAuth path) is the same. | Verified in repo |
| Schools-only callers | `src/public/join.html`, `src/public/invite.html` and `src/core/auth.jsx` call the schools URL. They are not affected. | Verified in repo |
| Other live facts (tables, Vault, cron, counts) | Unchanged from round 1 and confirmed by Quality | See QUALITY-REVIEW.md |

**Consequences**
1. **The fix lives in a BinTrove-only folder.** Editing the shared `supabase/functions/<slug>` files would ship the change to schools on the next schools deploy, and schools has no `email_sequence` claim function or the new secrets, so its welcomes would break. The branch therefore adds `backends/bintrove/supabase/...`, with its own `config.toml` that keeps `verify_jwt=false`. Deploys use `--workdir backends/bintrove` plus the explicit BinTrove project ref. The shared files are untouched.
2. **BinTrove's browser calls to `signup-notify` will get 401 after the deploy.** That is harmless: the call is fire-and-forget and never blocks signup. The welcome and the admin alert still go out through the database trigger, which fires on the org insert those same pages perform, with the 5-minute sweep as backstop. No frontend change is proposed. A later cleanup could remove those calls or add the user's session token.
3. **Schools has the same open relay.** Its `send-sequence-email` and `signup-notify` are identical to BinTrove's v11. This is **outside this assignment** and not inspected further. It is flagged for a separate decision.

## 1. What changes and why

1. **send-sequence-email serves only internal callers.** It requires the service-role bearer token, which its two real callers already send. Email 0, which sent to any caller-supplied address, is retired with a 410 response. Monthly sends are refused unless monthly tips are enabled.
2. **signup-notify requires a known caller.** The trigger and sweep must present `x-internal-secret` from Vault, or the caller must be a signed-in user acting on their own org or membership. On the team path, a user can only receive their own email, with org details read from the database. Each recipient address gets it **once** (fixes Quality F3).
3. **Tracking.** A new `email_sequence` table with a unique (org, email) key. The atomic `claim_email_sequence()` runs before every send.
4. **Errors and retries.** A provider error marks the row `failed`, never `sent`, and it is retried up to 3 attempts. A row whose outcome is unknown stays `claimed`, is never resent, and is now logged as an error (Quality F4). Each send carries a Resend `Idempotency-Key`. Missing tracking fails closed.
5. **Scheduler.** Server-to-server auth via `x-internal-secret` is mandatory. If history cannot be read, nothing is sent. `dry_run` mode is available. The email 0 pass is removed.
6. **Paced catch-up (Bob's choice).** At most one onboarding email per org per run, at least 2 days apart, 10 per run (hard maximum 25), oldest signups first. Only the current stage is sent; missed earlier stages are recorded as `skipped_catchup`. Policy parsing fails closed: any value other than unset, `latest_only` or `none` behaves as `none` and logs a warning (Quality F7). The skip list keeps the old `...@daretodreamtheatre.orh` entry and adds the `.org` spelling.
7. **Monthly tips off.** `MONTHLY_ENABLED` must be exactly `true`. Neither the scheduler nor `send-sequence-email` runs or sends monthly tips otherwise (Quality F2).
8. **Hardening.** Anon and authenticated users can no longer run the signup sweep through the REST endpoint. The rollback keeps this restriction (Quality F1).

## 2. Affected items

| Kind | Item | Change |
|---|---|---|
| Edge function | `send-sequence-email` | v12: auth, claim/track, idempotency, email 0 retired, monthly gated |
| Edge function | `signup-notify` | v12: caller checks, team path restricted and deduplicated per recipient |
| Edge function | `email-sequence-scheduler` | v5: secret auth in code, paced catch-up, monthly gated, `verify_jwt=false` |
| Shared | `_shared/internal-auth.ts` | New: constant-time checks |
| Table / function | `email_sequence`, `team_welcome_log` (keyed on recipient), `claim_email_sequence()` | New. RLS on, service role only |
| DB functions | `trigger_signup_notify`, `sweep_pending_signup_notifications` | Add Vault secret header; sweep execute revoked from public |
| Cron | `bintrove-email-sequence` | Adds the secret header. Separate migration, applied only on Bob's go-ahead |
| Secrets (Bob approved; created at rollout) | Vault `internal_hook_secret` + edge `INTERNAL_HOOK_SECRET`; Vault `internal_cron_secret` + edge `INTERNAL_CRON_SECRET` | Random, at least 32 characters |
| Edge env (not secrets) | `MONTHLY_ENABLED` | Leave unset (off) |
| Edge env (not secrets) | `SEQUENCE_CATCHUP_POLICY` | Leave unset (latest_only) |
| Frontend | none | BinTrove's browser call to signup-notify becomes a harmless 401 (section 0) |

## 3. How welcomes keep working

The welcome path is: org insert → trigger (sends the Vault secret) → signup-notify → send-sequence-email (service-role bearer). The sweep retries every 5 minutes.
- A missing or wrong secret causes delay, not loss.
- The rollout order puts the tables before the code that needs them, and the secrets before the code that requires them.
- The browser's own call is redundant today, because signup-notify already de-duplicates, so its 401 changes nothing.

## 4. Tests (December 3, local container, synthetic data only)

| Suite | Command (repo layout: run from `backends/bintrove`) | Result |
|---|---|---|
| Unit: auth, claim/track, failures, retries, concurrency, opt-outs, pacing, policy parsing, monthly switch, held logging | `node --test tests/*.nodetest.ts` | **42/42 pass** (was 35) |
| Quality's adversarial tests, against the new code | `node --test qa/*.test.ts` (project folder) | **11/11 pass** |
| Claim function on real Postgres 16 | `bash tests/sql/claim-test.sh` | **16/16 pass** (team dedup now per recipient) |
| Caller-header migration and corrected rollback, stubbed net/vault/auth | `bash tests/sql/caller-header-test.sh` | **10/10 pass** (rollback keeps the revoke) |
| **New:** each `index.ts` runs under Deno 2.1.4 with no DB and a fake Resend key, checked over HTTP | `DENO_BIN=... DENO_IMPORT_MAP=... bash tests/deno-smoke.sh` | **10/10 pass**. Anonymous, anon-key and wrong-secret calls get 401 on all three. Email 0 gets 410. Monthly is refused. Correct secret with no DB gets 500 and sends nothing. |
| **New:** `deno check` of the three `index.ts` | (supabase-js mapped to npm because esm.sh is blocked here) | Clean except 2 errors in **unchanged** template lines, which are also present in deployed v11 |
| Strict `tsc` of handlers | | Clean |

The test files are named `*.nodetest.ts` in the repo so the frontend's `vitest run` does not pick them up.

**Still not tested:**
- Real pg_net, Vault and pg_cron.
- The Supabase gateway and the CLI `--workdir` deploy.
- Real Resend, including idempotency.
- An end-to-end signup on a real or staging project.
- The monthly path when enabled.
- Concurrent scheduler runs for monthly tips (monthly is off).

## 5. Risks and recovery

**Risks**
- *Future redeploy from the shared folder:* if someone later deploys `supabase/functions/<slug>` to BinTrove, it would reinstall the vulnerable v11. The branch adds a warning to `supabase/README.md`.
- *Stuck claims:* by design they are never resent. Check them with the query in rollout step 11.
- *Failed welcome:* not retried once stage 2 is due (Quality F6, accepted).
- *Idempotency window:* Resend's key covers about 24 hours; the database claim is the primary protection (F5, accepted).
- *Rows written by v11 between rollout steps 2 and 5 have no `sent_at`* (F9). Keep those steps close together.
- *`net` schema exposure* (F10): confirm in Dashboard → API settings that only `public`/`graphql_public` are exposed before creating secrets.

**Recovery ladder (Quality F1, adopted). Use the lowest rung that fixes the problem.**
1. **Follow-up problem:** pause the cron with `select cron.alter_job((select jobid from cron.job where jobname='bintrove-email-sequence'), active := false);`. Nothing else changes.
2. **Welcome 401s after the signup-notify deploy:** almost certainly the Vault value and the edge value don't match. Bob or an approved operator re-sets the secret. Pending signups deliver on the next sweep. **Do not roll back code.**
3. **Real v12 bug:** redeploy only the affected baseline function (temporary insecure state; record it). If, and only if, signup-notify was rolled back, then apply `rollback/20261203120100_restore_original_callers.sql`. Order: **functions first, then callers**. The rollback keeps the sweep revoke. The tracking tables stay.
4. **Cron command:** pausing (rung 1) is preferred over `rollback/20261203120200_restore_original_cron.sql`.

## 6. Production rollout (each step needs Bob's deploy approval; the cron step needs a separate go-ahead)

All commands target **BinTrove only**: `--project-ref mdwuholylehviwezmadf`, `--workdir backends/bintrove`. Never deploy these to the schools project (Quality F8).
1. Quality re-check of this branch. Then push the branch and open a PR. **Not done; awaiting instruction.**
2. Apply `20261203120000_email_sequence_tracking.sql`. It is additive, and v11 keeps working.
3. Confirm the `net` schema is not exposed through the API (F10). Create the two secret pairs (Vault plus edge), each a fresh random value of at least 32 characters, and never paste them into chat. Leave `MONTHLY_ENABLED` and `SEQUENCE_CATCHUP_POLICY` unset.
4. Apply `20261203120100_internal_caller_header.sql`.
5. Run `supabase --workdir backends/bintrove functions deploy send-sequence-email --project-ref mdwuholylehviwezmadf`. Check that an anonymous POST for a **non-existent** org gets 401.
6. Deploy `signup-notify` the same way. Check: anonymous POST gets 401. After two sweeps, `select count(*) from signup_notifications where not notified` is 0, and `net._http_response` shows 200s, not 401s.
7. Watch the next real signup: the admin alert arrives, and `email_sequence` has email 1 as `sent` with a resend_id.
8. Deploy `email-sequence-scheduler` the same way (`verify_jwt=false` via `config.toml`). The old cron still sends no secret, so it gets 401 and sends nothing.
9. Dry run: POST `{"dry_run":true}` with the cron secret from an operator tool. Confirm `plan.sends` is 10 or fewer, `held` is empty, and `monthly` is `{"disabled":true}`. Review with Bob.
10. **Only on Bob's explicit go-ahead:** apply `20261203120200_cron_internal_auth.sql`. The first run is at 17:00 UTC (9 AM Pacific).
11. After the first run, and weekly after that, run: `select count(*) from email_sequence where status='claimed' and claimed_at < now() - interval '1 hour';` (should be 0). Also check Resend delivery for the sent rows.

## 7. Where things are
- Project folder `/mnt/project-files/bintrove-email-repair/`: `proposed/` (same content as the branch), `baseline/`, `tests/`, `qa/` (Quality's), `QUALITY-REVIEW.md`, `proposed-functions.diff`, `branch/` (patch of the local commit).
- Local branch `bintrove-email-repair` in the container clone of `theatre4u1-gif/theatre4u`, one commit on top of `64c9719`. **Not pushed.** The container is temporary, so the patch in `branch/` is the durable copy.

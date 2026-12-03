// send-sequence-email request handling, separated from the email templates (index.ts) so the
// authorization, claim/track and retry logic can be unit-tested with mocks.
//
// Changes from deployed v11:
//  1. Caller authorization: only callers presenting the service-role key are served
//     (the scheduler and signup-notify already send it). Everyone else gets 401 before
//     the body is read. Gateway verify_jwt stays false, as today, because the check is here.
//  2. Email 0 (school-era beta_leads path that sent to any caller-supplied address) is retired: 410.
//  3. Tracking: each onboarding send is claimed atomically in email_sequence BEFORE sending
//     (unique org_id+email_num). A second caller gets "already claimed/sent" and sends nothing.
//  4. Errors: a provider failure marks the row 'failed' (never 'sent') and returns 502.
//     A failed row can be re-claimed up to MAX_ATTEMPTS times; a row stuck in 'claimed'
//     (send outcome unknown) is never retried automatically.
//  5. Provider idempotency: every send carries a stable Idempotency-Key, so a retry of the same
//     logical email inside the provider's idempotency window cannot be delivered twice.
//  6. Monthly tips are refused unless monthlyEnabled is true (MONTHLY_ENABLED='true'; off by default).
import { isServiceCaller, UUID_RE } from '../_shared/internal-auth.ts';

export const MAX_ATTEMPTS = 3;

export type Org = {
  id: string; email: string | null; name?: string | null; email_opt_out?: boolean | null;
  account_status?: string | null; deleted_at?: string | null; [k: string]: unknown;
};

export type ClaimResult = { claimed: boolean; status: string | null; attempts: number };

export interface SeqDeps {
  serviceKey: string | undefined;
  resendKey: string | undefined;
  getOrg(orgId: string): Promise<Org | null>;
  /** Atomic claim via public.claim_email_sequence(). Throws if tracking is unavailable. */
  claim(orgId: string, emailNum: number): Promise<ClaimResult>;
  markSent(orgId: string, emailNum: number, resendId: string | null): Promise<void>;
  markFailed(orgId: string, emailNum: number, error: string): Promise<void>;
  /** Renders and sends onboarding email N; returns the provider message id. */
  sendOnboarding(org: Org, emailNum: number, idempotencyKey: string): Promise<string | null>;
  /** Monthly tips are sent only when true (default off). */
  monthlyEnabled?: boolean;
  /** Existing monthly re-engagement path (unchanged apart from auth + idempotency key). */
  sendMonthly(orgId: string): Promise<Record<string, unknown>>;
  log?(msg: string): void;
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export const isMailable = (o: Org) =>
  !o.email_opt_out && !o.deleted_at && !['closed', 'deleted'].includes(String(o.account_status || ''));

export const idempotencyKeyFor = (orgId: string, emailNum: number) => `bintrove-seq-${orgId}-${emailNum}`;

export async function handleSequenceRequest(req: Request, d: SeqDeps): Promise<Response> {
  const log = d.log || (() => {});
  if (req.method === 'OPTIONS') return new Response(null, { status: 200, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!isServiceCaller(req, d.serviceKey)) return json({ error: 'unauthorized' }, 401);
  if (!d.resendKey) return json({ error: 'email provider not configured' }, 500);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'invalid json' }, 400); }
  const { org_id, email_num, monthly } = body || {};

  if (monthly) {
    if (d.monthlyEnabled !== true) return json({ ok: true, skipped: 'monthly disabled' });
    if (typeof org_id !== 'string' || !UUID_RE.test(org_id)) return json({ error: 'org_id required for monthly' }, 400);
    try { return json(await d.sendMonthly(org_id)); }
    catch (e) { log(`monthly send failed for ${org_id}: ${String(e)}`); return json({ ok: false, error: 'send_failed' }, 502); }
  }

  if (email_num === 0) return json({ error: 'email 0 (beta leads) is retired' }, 410);
  if (typeof org_id !== 'string' || !UUID_RE.test(org_id)) return json({ error: 'org_id required' }, 400);
  if (!Number.isInteger(email_num) || email_num < 1 || email_num > 6) return json({ error: 'email_num must be 1-6' }, 400);

  const org = await d.getOrg(org_id);
  if (!org) return json({ error: 'org not found' }, 404);
  if (!isMailable(org)) return json({ ok: true, skipped: 'opted out or closed' });

  let c: ClaimResult;
  try { c = await d.claim(org_id, email_num); }
  catch (e) {
    // Fail closed: without tracking we cannot guarantee a single send.
    log(`claim failed for ${org_id}/${email_num}: ${String(e)}`);
    return json({ ok: false, error: 'tracking_unavailable' }, 503);
  }
  if (!c.claimed) return json({ ok: true, skipped: `already ${c.status ?? 'claimed'}` });

  let rid: string | null;
  try {
    rid = await d.sendOnboarding(org, email_num, idempotencyKeyFor(org_id, email_num));
  } catch (e) {
    const msg = String(e).slice(0, 500);
    try { await d.markFailed(org_id, email_num, msg); } catch (e2) { log(`markFailed error: ${String(e2)}`); }
    log(`send failed ${org_id}/${email_num} attempt ${c.attempts}: ${msg}`);
    return json({ ok: false, error: 'send_failed', attempts: c.attempts, retryable: c.attempts < MAX_ATTEMPTS }, 502);
  }

  try { await d.markSent(org_id, email_num, rid); }
  catch (e) {
    // The email went out but the 'sent' mark failed. The row stays 'claimed', which blocks any
    // automatic resend; it is reported for manual review instead.
    log(`markSent failed ${org_id}/${email_num}: ${String(e)}`);
    return json({ ok: true, email_num, resend_id: rid, tracking_error: true });
  }
  return json({ ok: true, email_num, resend_id: rid });
}

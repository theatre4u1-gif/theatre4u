// Unit tests for send-sequence-email request handling (mocks only; no network, no database).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleSequenceRequest, idempotencyKeyFor, type SeqDeps, type Org } from '../supabase/functions/send-sequence-email/handler.ts';

const SERVICE = 'service-role-key-for-tests-only-0123456789';
const ORG = '11111111-2222-4333-8444-555555555555';

// In-memory email_sequence with the same claim semantics as public.claim_email_sequence().
function fakeDeps(over: Partial<SeqDeps> = {}, org: Partial<Org> = {}) {
  const rows = new Map<string, { status: string; attempts: number; resend_id?: string | null }>();
  const sent: { orgId: string; num: number; key: string }[] = [];
  let failNext = 0;
  const d: SeqDeps & { rows: typeof rows; sent: typeof sent; failSends(n: number): void } = {
    rows, sent, failSends(n) { failNext = n; },
    serviceKey: SERVICE, resendKey: 're_test',
    async getOrg(id) { return id === ORG ? { id: ORG, email: 'customer@example.com', name: 'Test Home', ...org } : null; },
    async claim(o, n) {
      const k = `${o}:${n}`; const r = rows.get(k);
      if (!r) { rows.set(k, { status: 'claimed', attempts: 1 }); return { claimed: true, status: 'claimed', attempts: 1 }; }
      if (r.status === 'failed' && r.attempts < 3) { r.status = 'claimed'; r.attempts++; return { claimed: true, status: 'claimed', attempts: r.attempts }; }
      return { claimed: false, status: r.status, attempts: r.attempts };
    },
    async markSent(o, n, rid) { const r = rows.get(`${o}:${n}`)!; if (r.status === 'claimed') { r.status = 'sent'; r.resend_id = rid; } },
    async markFailed(o, n) { const r = rows.get(`${o}:${n}`)!; if (r.status === 'claimed') r.status = 'failed'; },
    async sendOnboarding(o, n, key) {
      await new Promise(r => setTimeout(r, 5));
      if (failNext > 0) { failNext--; throw new Error('Resend 500: provider down'); }
      sent.push({ orgId: o.id, num: n, key }); return `re_${sent.length}`;
    },
    async sendMonthly() { return { ok: true, monthly: true }; },
    ...over,
  };
  return d;
}

const req = (body: unknown, auth?: string, method = 'POST') =>
  new Request('http://localhost/send-sequence-email', {
    method, headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
    body: method === 'POST' ? JSON.stringify(body) : undefined,
  });

test('rejects calls without the service-role key and touches nothing', async () => {
  for (const auth of [undefined, 'Bearer anon-public-key', 'Bearer ' + SERVICE + 'x', 'Basic ' + SERVICE, 'Bearer ']) {
    const d = fakeDeps();
    const r = await handleSequenceRequest(req({ org_id: ORG, email_num: 1 }, auth), d);
    assert.equal(r.status, 401, String(auth));
    assert.equal(d.sent.length, 0); assert.equal(d.rows.size, 0);
  }
});

test('unauthenticated monthly and email-0 calls are also rejected', async () => {
  const d = fakeDeps();
  assert.equal((await handleSequenceRequest(req({ org_id: ORG, monthly: true }), d)).status, 401);
  assert.equal((await handleSequenceRequest(req({ email_num: 0, lead_email: 'victim@example.com', lead_name: '<a href=x>' }), d)).status, 401);
});

test('email 0 (send to arbitrary address) is retired even for the service caller', async () => {
  const d = fakeDeps();
  const r = await handleSequenceRequest(req({ email_num: 0, lead_email: 'anyone@example.com' }, `Bearer ${SERVICE}`), d);
  assert.equal(r.status, 410); assert.equal(d.sent.length, 0);
});

test('legitimate welcome (email 1) from signup-notify sends once, tracked, with idempotency key', async () => {
  const d = fakeDeps();
  const r = await handleSequenceRequest(req({ org_id: ORG, email_num: 1 }, `Bearer ${SERVICE}`), d);
  assert.equal(r.status, 200);
  const b = await r.json(); assert.equal(b.ok, true); assert.equal(b.resend_id, 're_1');
  assert.deepEqual(d.sent, [{ orgId: ORG, num: 1, key: idempotencyKeyFor(ORG, 1) }]);
  assert.equal(d.rows.get(`${ORG}:1`)!.status, 'sent');
});

test('duplicate request does not send again', async () => {
  const d = fakeDeps();
  await handleSequenceRequest(req({ org_id: ORG, email_num: 2 }, `Bearer ${SERVICE}`), d);
  const r2 = await handleSequenceRequest(req({ org_id: ORG, email_num: 2 }, `Bearer ${SERVICE}`), d);
  assert.equal((await r2.json()).skipped, 'already sent');
  assert.equal(d.sent.length, 1);
});

test('concurrent duplicate requests send exactly once', async () => {
  const d = fakeDeps();
  const rs = await Promise.all(Array.from({ length: 10 }, () => handleSequenceRequest(req({ org_id: ORG, email_num: 3 }, `Bearer ${SERVICE}`), d)));
  assert.equal(d.sent.length, 1);
  assert.equal(rs.filter(r => r.status === 200).length, 10);
});

test('provider failure is marked failed (never sent) and can be retried up to 3 attempts', async () => {
  const d = fakeDeps(); d.failSends(3);
  const call = () => handleSequenceRequest(req({ org_id: ORG, email_num: 4 }, `Bearer ${SERVICE}`), d);
  const r1 = await call(); assert.equal(r1.status, 502);
  assert.equal(d.rows.get(`${ORG}:4`)!.status, 'failed'); assert.equal(d.sent.length, 0);
  assert.equal((await r1.json()).retryable, true);
  const r2 = await call(); assert.equal(r2.status, 502);
  const r3 = await call(); assert.equal(r3.status, 502); assert.equal((await r3.json()).retryable, false);
  const r4 = await call(); assert.equal((await r4.json()).skipped, 'already failed');
  assert.equal(d.sent.length, 0);
});

test('retry after one failure succeeds with the same idempotency key', async () => {
  const d = fakeDeps(); d.failSends(1);
  const call = () => handleSequenceRequest(req({ org_id: ORG, email_num: 5 }, `Bearer ${SERVICE}`), d);
  await call(); const r = await call();
  assert.equal(r.status, 200); assert.equal(d.sent.length, 1);
  assert.equal(d.sent[0].key, idempotencyKeyFor(ORG, 5));
  assert.equal(d.rows.get(`${ORG}:5`)!.attempts, 2);
});

test('if the sent-mark fails, the row stays claimed and is never resent', async () => {
  const d = fakeDeps({ async markSent() { throw new Error('db down'); } });
  const r = await handleSequenceRequest(req({ org_id: ORG, email_num: 6 }, `Bearer ${SERVICE}`), d);
  assert.equal((await r.json()).tracking_error, true);
  assert.equal(d.rows.get(`${ORG}:6`)!.status, 'claimed');
  const r2 = await handleSequenceRequest(req({ org_id: ORG, email_num: 6 }, `Bearer ${SERVICE}`), d);
  assert.equal((await r2.json()).skipped, 'already claimed');
  assert.equal(d.sent.length, 1);
});

test('tracking unavailable fails closed (no send)', async () => {
  const d = fakeDeps({ async claim() { throw new Error('relation "email_sequence" does not exist'); } });
  const r = await handleSequenceRequest(req({ org_id: ORG, email_num: 1 }, `Bearer ${SERVICE}`), d);
  assert.equal(r.status, 503); assert.equal(d.sent.length, 0);
});

test('opted-out, closed and deleted orgs are skipped before any claim', async () => {
  for (const o of [{ email_opt_out: true }, { account_status: 'closed' }, { deleted_at: '2026-11-01T00:00:00Z' }]) {
    const d = fakeDeps({}, o);
    const r = await handleSequenceRequest(req({ org_id: ORG, email_num: 2 }, `Bearer ${SERVICE}`), d);
    assert.equal((await r.json()).skipped, 'opted out or closed');
    assert.equal(d.rows.size, 0); assert.equal(d.sent.length, 0);
  }
});

test('input validation', async () => {
  const d = fakeDeps();
  for (const b of [{ org_id: 'not-a-uuid', email_num: 1 }, { org_id: ORG, email_num: 7 }, { org_id: ORG, email_num: '1' }, { org_id: ORG }]) {
    assert.equal((await handleSequenceRequest(req(b, `Bearer ${SERVICE}`), d)).status, 400, JSON.stringify(b));
  }
  assert.equal((await handleSequenceRequest(req({ org_id: '99999999-2222-4333-8444-555555555555', email_num: 1 }, `Bearer ${SERVICE}`), d)).status, 404);
  assert.equal(d.sent.length, 0);
});

test('monthly tips are refused unless enabled, even for the service caller', async () => {
  let called = 0;
  const d = fakeDeps({ async sendMonthly() { called++; return { ok: true }; } });
  const r = await handleSequenceRequest(req({ org_id: ORG, monthly: true }, `Bearer ${SERVICE}`), d);
  assert.equal((await r.json()).skipped, 'monthly disabled'); assert.equal(called, 0);
  const d2 = fakeDeps({ monthlyEnabled: true, async sendMonthly() { called++; return { ok: true }; } });
  await handleSequenceRequest(req({ org_id: ORG, monthly: true }, `Bearer ${SERVICE}`), d2);
  assert.equal(called, 1);
});

test('missing service key configuration fails closed', async () => {
  const d = fakeDeps({ serviceKey: undefined });
  assert.equal((await handleSequenceRequest(req({ org_id: ORG, email_num: 1 }, 'Bearer undefined'), d)).status, 401);
});

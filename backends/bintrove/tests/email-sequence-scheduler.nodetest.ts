// Unit tests for the scheduler's plan and run logic (synthetic orgs; mocks only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planSequenceRun, handleSchedulerRequest, parsePolicy, parseMonthlyEnabled, type SchedOrg, type SeqRow, type SchedDeps } from '../supabase/functions/email-sequence-scheduler/handler.ts';

const NOW = new Date('2026-12-05T17:00:00Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86400000 - 3600000).toISOString();
const org = (id: string, age: number, extra: Partial<SchedOrg> = {}): SchedOrg => ({ id, email: `${id}@example.com`, created_at: daysAgo(age), ...extra });
const SECRET = 'cron-secret-for-tests-0123456789abcdef0123';

test('normal daily run: one due stage -> one send, nothing skipped', () => {
  const p = planSequenceRun([org('a', 2)], [], NOW);
  assert.deepEqual(p.sends, [{ org_id: 'a', email_num: 2, reason: 'due' }]);
  assert.equal(p.skips.length, 0);
});

test('backlog: org 25 days old with no history gets ONE email (latest stage); earlier stages recorded as skipped, not sent', () => {
  const p = planSequenceRun([org('a', 25)], [], NOW);
  assert.deepEqual(p.sends, [{ org_id: 'a', email_num: 6, reason: 'due' }]);
  assert.deepEqual(p.skips.map(s => s.email_num), [2, 3, 4, 5]);
});

test("catch-up policy 'none' sends nothing for missed stages", () => {
  const p = planSequenceRun([org('a', 25)], [], NOW, { policy: 'none' });
  assert.equal(p.sends.length, 0);
  assert.deepEqual(p.skips.map(s => s.email_num), [2, 3, 4, 5, 6]);
  // ...but a fresh org on schedule is still served
  assert.equal(planSequenceRun([org('b', 2)], [], NOW, { policy: 'none' }).sends.length, 1);
});

test('restart with 17 backlogged orgs is capped (10 by default, hard max 25)', () => {
  const orgs = Array.from({ length: 17 }, (_, i) => org('o' + String(i).padStart(2, '0'), 3 + i));
  const p = planSequenceRun(orgs, [], NOW);
  assert.equal(p.sends.length, 10);
  assert.equal(p.deferred.filter(d => d.why === 'run_cap').length, 7);
  // deferred orgs get no skip rows yet (decided when they are actually served)
  assert.equal(new Set(p.skips.map(s => s.org_id)).size <= 10, true);
  assert.equal(planSequenceRun(orgs, [], NOW, { maxSends: 500 }).sends.length, 17 > 25 ? 25 : 17);
  assert.equal(planSequenceRun(Array.from({ length: 40 }, (_, i) => org('x' + i, 5)), [], NOW, { maxSends: 500 }).sends.length, 25);
});

test('at most one email per org per run and a 2-day minimum gap', () => {
  const rows: SeqRow[] = [{ org_id: 'a', email_num: 3, status: 'sent', attempts: 1, sent_at: new Date(NOW.getTime() - 86400000).toISOString() }];
  const p = planSequenceRun([org('a', 10)], rows, NOW);
  assert.equal(p.sends.length, 0);
  assert.deepEqual(p.deferred, [{ org_id: 'a', email_num: 4, why: 'min_gap' }]);
});

test('opted-out, closed, deleted, internal and email-less orgs are never planned', () => {
  const orgs = [org('a', 5, { email_opt_out: true }), org('b', 5, { account_status: 'closed' }), org('c', 5, { deleted_at: daysAgo(1) }),
    org('d', 5, { email: 'rzickjr@gmail.com' }), org('e', 5, { email: null })];
  const p = planSequenceRun(orgs, [], NOW);
  assert.equal(p.sends.length + p.skips.length + p.deferred.length, 0);
});

test("a 'claimed' row (outcome unknown) blocks the org and is reported, never resent", () => {
  const p = planSequenceRun([org('a', 6)], [{ org_id: 'a', email_num: 3, status: 'claimed', attempts: 1 }], NOW);
  assert.equal(p.sends.length, 0);
  assert.deepEqual(p.held, [{ org_id: 'a', email_num: 3, status: 'claimed' }]);
});

test('failed send is retried; exhausted or superseded failures are not', () => {
  const failed = (n: number, attempts: number): SeqRow => ({ org_id: 'a', email_num: n, status: 'failed', attempts });
  assert.deepEqual(planSequenceRun([org('a', 6)], [failed(3, 1)], NOW).sends, [{ org_id: 'a', email_num: 3, reason: 'retry' }]);
  assert.equal(planSequenceRun([org('a', 6)], [failed(3, 3)], NOW).sends.length, 0);
  // email 3 failed, but email 4 is now due: send 4, leave 3 failed
  assert.deepEqual(planSequenceRun([org('a', 11)], [failed(3, 1)], NOW).sends, [{ org_id: 'a', email_num: 4, reason: 'due' }]);
});

test('previously sent and skipped stages are not repeated', () => {
  const rows: SeqRow[] = [2, 3].map(n => ({ org_id: 'a', email_num: n, status: n === 2 ? 'skipped_catchup' : 'sent', attempts: 1, sent_at: daysAgo(4) }));
  const p = planSequenceRun([org('a', 10)], rows, NOW);
  assert.deepEqual(p.sends, [{ org_id: 'a', email_num: 4, reason: 'due' }]);
});

function deps(over: Partial<SchedDeps> = {}) {
  const calls = { sends: [] as [string, number][], skips: 0, monthly: [] as boolean[] };
  const d: SchedDeps = {
    internalSecret: SECRET, now: () => NOW, pause: async () => {}, policy: 'latest_only',
    loadOrgs: async () => [org('a', 25), org('b', 2)], loadRows: async () => [],
    recordSkips: async (s) => { calls.skips += s.length; },
    send: async (o, n) => { calls.sends.push([o, n]); return { ok: true }; },
    runMonthly: async (dry) => { calls.monthly.push(dry); return []; },
    ...over,
  };
  return { d, calls };
}
const call = (d: SchedDeps, body: unknown = {}, h: Record<string, string> = { 'x-internal-secret': SECRET }) =>
  handleSchedulerRequest(new Request('http://x/email-sequence-scheduler', { method: 'POST', headers: h, body: JSON.stringify(body) }), d);

test('scheduler requires the server-to-server secret', async () => {
  for (const h of [{}, { Authorization: 'Bearer anon-key' }, { 'x-internal-secret': 'wrong' }]) {
    const { d, calls } = deps();
    assert.equal((await call(d, {}, h as any)).status, 401);
    assert.equal(calls.sends.length + calls.skips + calls.monthly.length, 0);
  }
  const { d } = deps({ internalSecret: undefined });
  assert.equal((await call(d, {}, { 'x-internal-secret': '' })).status, 401);
});

test('unreadable history aborts the run with no sends', async () => {
  const { d, calls } = deps({ loadRows: async () => { throw new Error('relation "email_sequence" does not exist'); } });
  const r = await call(d);
  assert.equal(r.status, 500); assert.equal(calls.sends.length, 0); assert.equal(calls.skips, 0);
});

test('dry run plans but claims, records and sends nothing', async () => {
  const { d, calls } = deps();
  const b = await (await call(d, { dry_run: true })).json();
  assert.equal(b.dry_run, true); assert.equal(b.plan.sends.length, 2);
  assert.equal(calls.sends.length, 0); assert.equal(calls.skips, 0);
  assert.deepEqual(calls.monthly, []); assert.deepEqual(b.monthly, { disabled: true });
});

test('monthly tips are off by default: neither dry run nor real run touches the monthly pass', async () => {
  const { d, calls } = deps();
  const b = await (await call(d)).json();
  assert.deepEqual(calls.monthly, []); assert.deepEqual(b.monthly, { disabled: true });
});

test('monthly tips run only when explicitly enabled', async () => {
  const { d, calls } = deps({ monthlyEnabled: true });
  await call(d, { dry_run: true }); await call(d);
  assert.deepEqual(calls.monthly, [true, false]);
});

test('MONTHLY_ENABLED parsing: only the exact value true enables', () => {
  for (const v of [undefined, null, '', 'false', 'TRUE', '1', 'yes', 'tru']) assert.equal(parseMonthlyEnabled(v as any), false, String(v));
  assert.equal(parseMonthlyEnabled('true'), true); assert.equal(parseMonthlyEnabled(' true '), true);
});

test('catch-up policy parsing fails closed on unknown values', () => {
  assert.deepEqual(parsePolicy(undefined), { policy: 'latest_only' });
  assert.deepEqual(parsePolicy(''), { policy: 'latest_only' });
  assert.deepEqual(parsePolicy('latest_only'), { policy: 'latest_only' });
  assert.deepEqual(parsePolicy('none'), { policy: 'none' });
  for (const v of ['latest-only', 'LATEST_ONLY', 'all', 'nnoe']) {
    const p = parsePolicy(v); assert.equal(p.policy, 'none', v); assert.ok(p.warning);
  }
});

test('handler with no policy supplied sends nothing for missed stages', async () => {
  const { d, calls } = deps({ policy: undefined });
  await call(d);
  assert.deepEqual(calls.sends, [['b', 2]]); // fresh org still served; 25-day org's missed stages skipped
});

test('held claimed rows are logged', async () => {
  const logs: string[] = [];
  const { d } = deps({ loadRows: async () => [{ org_id: 'a', email_num: 3, status: 'claimed', attempts: 1 }], log: (m) => logs.push(m) });
  await call(d);
  assert.equal(logs.length, 1); assert.match(logs[0], /held in 'claimed'/);
});

test('real run: records skips, sends planned emails one at a time, reports failures', async () => {
  let n = 0;
  const { d, calls } = deps({ send: async (o, e) => { calls.sends.push([o, e]); return ++n === 1 ? { ok: false, error: 'send_failed', status: 502 } : { ok: true }; } });
  const b = await (await call(d)).json();
  assert.deepEqual(calls.sends, [['a', 6], ['b', 2]]);
  assert.equal(calls.skips, 4);
  assert.equal(b.sent[0].outcome, 'error:send_failed'); assert.equal(b.sent[1].outcome, 'sent');
});

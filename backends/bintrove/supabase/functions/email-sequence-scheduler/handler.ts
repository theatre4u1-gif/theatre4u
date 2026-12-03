// email-sequence-scheduler planning + run logic (proposed v5), separated for unit tests.
//
// Changes from deployed v4 (function version 2):
//  1. Server-to-server auth stays mandatory: the daily cron must present x-internal-secret
//     (read from Vault). Anonymous and anon-key calls get 401. (v4 relied on gateway verify_jwt,
//     and the cron sent no Authorization header, so every run since Nov 23 was rejected.)
//  2. If sent-history (email_sequence) cannot be read, the run aborts and sends nothing.
//     v4 ignored that error and would have treated every org as never emailed.
//  3. At most ONE onboarding email per org per run, a minimum gap between emails to the same
//     org, and a global per-run cap, so a restart cannot release a backlog burst.
//  4. Missed stages: only the most current due stage is sent; earlier missed stages are recorded
//     as 'skipped_catchup' (never 'sent'). Policy 'none' sends nothing for missed stages.
//  5. Failed sends are retried (max attempts) unless a later email has already gone out or is due.
//     Rows stuck in 'claimed' (outcome unknown) are reported, never resent automatically.
//  6. dry_run returns the plan without claiming, recording or sending anything.
//  7. Email 0 / beta_leads pass removed (school-era; the table does not exist on BinTrove).
//  8. Monthly tip emails are OFF unless MONTHLY_ENABLED is exactly 'true' (Bob, 2026-12-03).
//  9. Catch-up policy parsing fails closed: unset -> 'latest_only' (Bob's decision);
//     exactly 'none' -> 'none'; any other value -> 'none' (sends nothing for missed stages).
// 10. Rows held in 'claimed' are logged as errors so they show in the function logs.
import { hasInternalSecret } from '../_shared/internal-auth.ts';

export const SCHEDULE: Record<number, number> = { 2: 2, 3: 5, 4: 10, 5: 16, 6: 22 };
export const WINDOW_DAYS = 36;
export const DEFAULT_MAX_SENDS = 10;
export const HARD_MAX_SENDS = 25;
export const MIN_GAP_DAYS = 2;
export const MAX_ATTEMPTS = 3;
// '...orh' is carried over from v4 as-is; the '.org' spelling is added alongside (Quality F7).
export const SKIP_EMAILS = ['hello@theatre4u.org', 'rzick@hbuhsd.edu', 'theatre4u1@gmail.com', 'rzickjr@gmail.com', 'rachel@daretodreamtheatre.orh', 'rachel@daretodreamtheatre.org'];

/** Parse SEQUENCE_CATCHUP_POLICY. Unknown values fail closed to 'none'. */
export function parsePolicy(raw: string | undefined | null): { policy: CatchupPolicy; warning?: string } {
  const v = (raw ?? '').trim();
  if (v === '' || v === 'latest_only') return { policy: 'latest_only' };
  if (v === 'none') return { policy: 'none' };
  return { policy: 'none', warning: `unknown SEQUENCE_CATCHUP_POLICY '${v.slice(0, 40)}'; using 'none'` };
}

/** MONTHLY_ENABLED must be exactly 'true' to send monthly tips. */
export const parseMonthlyEnabled = (raw: string | undefined | null) => (raw ?? '').trim() === 'true';

export type CatchupPolicy = 'latest_only' | 'none';
export type SchedOrg = { id: string; email: string | null; name?: string | null; created_at: string; email_opt_out?: boolean | null; account_status?: string | null; deleted_at?: string | null };
export type SeqRow = { org_id: string; email_num: number; status: string; attempts: number; sent_at?: string | null };
export type Planned = { org_id: string; email_num: number; reason: 'due' | 'retry' };
export type Plan = {
  sends: Planned[];
  skips: { org_id: string; email_num: number }[];
  deferred: { org_id: string; email_num: number; why: 'min_gap' | 'run_cap' }[];
  held: { org_id: string; email_num: number; status: string }[];
};

const DAY = 86400000;
export const mailable = (o: SchedOrg) =>
  !!o.email && !SKIP_EMAILS.includes(o.email.toLowerCase()) && !o.email_opt_out && !o.deleted_at &&
  !['closed', 'deleted'].includes(String(o.account_status || ''));

export function planSequenceRun(orgs: SchedOrg[], rows: SeqRow[], now: Date,
  opts: { maxSends?: number; policy?: CatchupPolicy } = {}): Plan {
  const maxSends = Math.min(Math.max(1, opts.maxSends ?? DEFAULT_MAX_SENDS), HARD_MAX_SENDS);
  const policy = opts.policy ?? 'latest_only';
  const plan: Plan = { sends: [], skips: [], deferred: [], held: [] };
  const byOrg = new Map<string, SeqRow[]>();
  for (const r of rows) { const a = byOrg.get(r.org_id) || []; a.push(r); byOrg.set(r.org_id, a); }

  // Oldest signups first so a capped run is fair and deterministic.
  const sorted = [...orgs].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  for (const org of sorted) {
    if (!mailable(org)) continue;
    const mine = byOrg.get(org.id) || [];
    const has = new Map(mine.map(r => [r.email_num, r]));
    for (const r of mine) if (r.status === 'claimed') plan.held.push({ org_id: org.id, email_num: r.email_num, status: r.status });
    if (mine.some(r => r.status === 'claimed')) continue; // outcome unknown: do nothing more for this org

    const days = Math.floor((now.getTime() - new Date(org.created_at).getTime()) / DAY);
    const allDue = Object.entries(SCHEDULE).map(([n, t]) => [Number(n), t] as const)
      .filter(([n, t]) => days >= t && !has.has(n)).map(([n]) => n).sort((a, b) => a - b);
    // Never send an earlier stage after a later one has been handled: those are missed stages.
    const highestRow = Math.max(0, ...mine.map(r => r.email_num));
    const behind = allDue.filter(n => n < highestRow);
    const due = allDue.filter(n => n > highestRow);
    const maxSentOrDue = Math.max(0, ...mine.filter(r => r.status === 'sent' || r.status === 'skipped_catchup').map(r => r.email_num), ...due);
    const retry = mine.filter(r => r.status === 'failed' && r.attempts < MAX_ATTEMPTS && r.email_num >= maxSentOrDue)
      .sort((a, b) => a.email_num - b.email_num)[0];

    let pick: Planned | null = null;
    let skips: number[] = [...behind];
    if (retry) pick = { org_id: org.id, email_num: retry.email_num, reason: 'retry' };
    else if (due.length) {
      const latest = due[due.length - 1];
      // A stage is "missed" when the next stage is already due too. Normal daily runs see one due stage.
      if (due.length > 1 && policy === 'none') { skips.push(...due); pick = null; }
      else { pick = { org_id: org.id, email_num: latest, reason: 'due' }; skips.push(...due.slice(0, -1)); }
    }
    if (!pick) { for (const n of skips) plan.skips.push({ org_id: org.id, email_num: n }); continue; }

    const lastSent = Math.max(0, ...mine.filter(r => r.status === 'sent' && r.sent_at).map(r => new Date(r.sent_at!).getTime()));
    if (lastSent && now.getTime() - lastSent < MIN_GAP_DAYS * DAY) { plan.deferred.push({ org_id: org.id, email_num: pick.email_num, why: 'min_gap' }); continue; }
    if (plan.sends.length >= maxSends) { plan.deferred.push({ org_id: org.id, email_num: pick.email_num, why: 'run_cap' }); continue; }
    plan.sends.push(pick);
    for (const n of skips) plan.skips.push({ org_id: org.id, email_num: n });
  }
  return plan;
}

export interface SchedDeps {
  internalSecret: string | undefined;
  now(): Date;
  loadOrgs(sinceIso: string): Promise<SchedOrg[]>;            // throws on error
  loadRows(orgIds: string[]): Promise<SeqRow[]>;              // throws on error
  recordSkips(skips: { org_id: string; email_num: number }[]): Promise<void>; // insert, ignore duplicates
  send(orgId: string, emailNum: number): Promise<{ ok?: boolean; skipped?: string; error?: string; status?: number }>;
  runMonthly(dryRun: boolean): Promise<unknown>;
  pause(ms: number): Promise<void>;
  policy?: CatchupPolicy;
  /** Monthly tips run only when true. Default off. */
  monthlyEnabled?: boolean;
  log?(msg: string): void;
}

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });

export async function handleSchedulerRequest(req: Request, d: SchedDeps): Promise<Response> {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
  if (!hasInternalSecret(req, d.internalSecret)) return json({ error: 'unauthorized' }, 401);
  const body = await req.json().catch(() => ({} as any));
  const dryRun = body?.dry_run === true;
  const maxSends = Number.isInteger(body?.max_sends) ? body.max_sends : DEFAULT_MAX_SENDS;
  const now = d.now();
  let orgs: SchedOrg[], rows: SeqRow[];
  try {
    orgs = await d.loadOrgs(new Date(now.getTime() - WINDOW_DAYS * DAY).toISOString());
    rows = orgs.length ? await d.loadRows(orgs.map(o => o.id)) : [];
  } catch (e) {
    return json({ ok: false, error: 'history_unavailable', detail: String((e as any)?.message ?? e).slice(0, 300) }, 500);
  }
  const plan = planSequenceRun(orgs, rows, now, { maxSends, policy: d.policy ?? 'none' });
  const monthlyOn = d.monthlyEnabled === true;
  if (plan.held.length) (d.log || (() => {}))(`email_sequence: ${plan.held.length} row(s) held in 'claimed' (send outcome unknown): ${JSON.stringify(plan.held)}`);
  if (dryRun) return json({ ok: true, dry_run: true, plan, monthly: monthlyOn ? await d.runMonthly(true) : { disabled: true } });

  if (plan.skips.length) await d.recordSkips(plan.skips);
  const results: { org_id: string; email_num: number; outcome: string }[] = [];
  for (const s of plan.sends) {
    try {
      const r = await d.send(s.org_id, s.email_num);
      results.push({ ...s, outcome: r.ok ? (r.skipped ? `skipped:${r.skipped}` : 'sent') : `error:${r.error || r.status || 'unknown'}` });
    } catch (e) { results.push({ ...s, outcome: `error:${String(e).slice(0, 200)}` }); }
    await d.pause(600);
  }
  const monthly = monthlyOn ? await d.runMonthly(false) : { disabled: true };
  return json({ ok: true, sent: results, skipped: plan.skips, deferred: plan.deferred, held: plan.held, monthly });
}

// The weekend reminder, using the real function with the database and email faked. Nothing is contacted.
// Usage: node tests/bintrove/weekend-reminder.check.mjs [path to the scheduler's handler.ts, to check follow-ups wait]
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
const compile = (p) => transformSync(readFileSync(p, "utf8").replace(/^import .*$/gm, ""), { loader: "ts" }).code;
const js = compile("supabase/functions/weekend-reminder/index.ts"), SECRET = "s".repeat(40);
let pass = 0, failed = 0;
const ok = (c, m, extra) => { console.log((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : " " + JSON.stringify(extra))); c ? pass++ : failed++; };
const la = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date(Date.now() + offset * 86400000));
const home = (id, more = {}) => ({ id, kind: "home", email: id + "@example.com", email_opt_out: false, account_status: "active", deleted_at: null, unsubscribe_token: "tok-" + id, ...more });
const ask = (org_id, more = {}) => ({ org_id, send_on: la(), status: "waiting", attempts: 0, claimed_at: null, sent_at: null, resend_id: null, last_error: null, ...more });

function world({ orgs, asks, mail = () => [200, { id: "re_1" }], url = "https://mdwuholylehviwezmadf.supabase.co", seqBroken = false }) {
  const w = { db: { orgs, weekend_reminders: asks, email_sequence: [] }, mail: [] };
  const from = (t) => {
    const tests = []; let patch = null, up = null;
    const run = () => { if (up) { if (seqBroken) return { data: null, error: { message: "boom" } }; w.db[t].push(up); return { data: [up], error: null }; }
      const hit = w.db[t].filter((r) => tests.every((f) => f(r))); const data = structuredClone(hit); if (patch) hit.forEach((r) => Object.assign(r, patch)); return { data, error: null }; };
    const add = (f) => (tests.push(f), q);
    const q = { select: () => q, order: () => q, limit: () => q, update: (p) => { patch = p; return q; }, upsert: (r) => { up = r; return q; }, eq: (k, v) => add((r) => r[k] === v), in: (k, v) => add((r) => v.includes(r[k])), lte: (k, v) => add((r) => r[k] <= v), lt: (k, v) => add((r) => r[k] < v),
      maybeSingle: async () => { const { data } = run(); return { data: data[0] ?? null, error: null }; }, then: (y, n) => Promise.resolve(run()).then(y, n) };
    return q;
  };
  const env = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: "k", RESEND_API_KEY: "r", INTERNAL_CRON_SECRET: SECRET }; let handler;
  const fakeFetch = async (u, o) => { w.mail.push({ u, key: o.headers["Idempotency-Key"], ...JSON.parse(o.body) }); const r = mail(w.mail.length); if (!r) throw new Error("down"); return new Response(JSON.stringify(r[1]), { status: r[0] }); };
  new Function("Deno", "createClient", "fetch", "console", "setTimeout", js)({ env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => ({ from }), fakeFetch, { error() {}, log() {} }, (f) => f());
  w.call = async (body = {}, secret = SECRET) => { const r = await handler(new Request("https://x/", { method: "POST", headers: { "x-internal-secret": secret }, body: JSON.stringify(body) })); return { http: r.status, ...(await r.json()) }; };
  return w;
}
{ const w = world({ orgs: [home("a")], asks: [ask("a")] });
  ok((await w.call({}, "nope")).http === 401 && !w.mail.length, "a stranger can't call it");
  const dry = await w.call({ dry_run: true }); ok(dry.due === 1 && !w.mail.length && w.db.weekend_reminders[0].status === "waiting", "a dry run only counts", dry);
  const r = await w.call(), m = w.mail[0]; ok(r.sent === 1 && w.mail.length === 1 && m.to[0] === "a@example.com" && w.db.weekend_reminders[0].status === "sent", "sends one email", r);
  ok(m.from.includes("hello@bintrove.com") && m.html.includes("https://bintrove.com/?photo=1") && m.text.includes("https://bintrove.com/?photo=1"), "from BinTrove, with the camera link");
  ok(m.html.includes("/unsubscribe/tok-a") && m.headers["List-Unsubscribe"].includes("/unsubscribe/tok-a") && m.html.includes("10441 Stanford") && !/theatre4u|artstracker\.org/i.test(m.html), "has unsubscribe and the address, no school brand");
  ok(w.db.email_sequence[0].email_num === 0 && w.db.email_sequence[0].status === "sent", "tells the follow-ups to wait");
  await w.call(); ok(w.mail.length === 1, "running again sends nothing"); }
{ const w = world({ orgs: [home("opt", { email_opt_out: true }), home("shut", { account_status: "closed" }), home("gone", { deleted_at: "x" }), home("blank", { email: "" }), home("school", { kind: "org" })], asks: ["opt", "shut", "gone", "blank", "school", "nobody"].map((x) => ask(x)) });
  const r = await w.call(); ok(r.skipped === 6 && !w.mail.length, "never to someone who unsubscribed, closed, or has no address", r); }
{ const w = world({ orgs: [home("a"), home("b"), home("c")], asks: [ask("a", { send_on: la(2) }), ask("b", { send_on: la(-1) }), ask("c", { send_on: la(-9) })] });
  const r = await w.call(); ok(r.sent === 1 && w.mail[0].to[0] === "b@example.com" && r.expired === 1 && w.db.weekend_reminders[0].status === "waiting", "not early; a day late is sent; nine days late is dropped", r); }
{ const w = world({ orgs: [home("a")], asks: [ask("a")], mail: () => [500, {}] }); for (let i = 0; i < 5; i++) await w.call();
  ok(w.mail.length === 3 && w.db.weekend_reminders[0].status === "failed" && new Set(w.mail.map((m) => m.key)).size === 1, "tries three times at most, with the same key", w.mail.length); }
{ const w = world({ orgs: [home("a")], asks: [ask("a", { status: "claimed", attempts: 1, claimed_at: new Date().toISOString() })] }); await w.call(); ok(!w.mail.length, "leaves alone what another run is sending");
  w.db.weekend_reminders[0].claimed_at = new Date(Date.now() - 20 * 60000).toISOString(); await w.call(); ok(w.mail.length === 1, "picks it up if that run died"); }
{ const w = world({ orgs: [home("a")], asks: [ask("a")], seqBroken: true }); const r = await w.call(); await w.call(); ok(r.sent === 1 && w.mail.length === 1, "never sends twice if the note to the follow-ups fails"); }
{ const w = world({ orgs: [home("a")], asks: [ask("a")], url: "https://ldmmphwivnnboyhlxipl.supabase.co" }); ok((await w.call()).http === 400 && !w.mail.length, "refuses to run on the schools project"); }
if (process.argv[2]) {
  const code = compile(process.argv[2]).replace(/^export \{[\s\S]*?\};?$/gm, "").replace(/^export /gm, "");
  const plan = new Function(code + "\nreturn planSequenceRun;")();
  const now = new Date("2027-01-02T17:00:00Z"), org = { ...home("a"), name: "A", created_at: "2026-12-30T20:00:00Z", org_type: "home" };
  const zero = (hoursAgo) => [{ org_id: "a", email_num: 0, status: "sent", attempts: 1, sent_at: new Date(now - hoursAgo * 3600000).toISOString() }];
  const n = (rows, at = now) => { const p = plan([org], rows, at, "current"); return JSON.stringify([p.sends?.map((s) => s.email_num), p.deferred?.map((s) => s.email_num)]); };
  const before = n([]), after = n(zero(1)), later = n([{ ...zero(1)[0] }], new Date(+now + 2 * 86400000));
  console.log("      follow-up plan  without:", before, " an hour after the reminder:", after, " two days on:", later);
  ok(JSON.parse(before)[0].length === 1 && JSON.parse(after)[0].length === 0 && JSON.parse(after)[1].length === 1, "the follow-up due that morning waits");
  ok(JSON.parse(later)[0].length === 1 && JSON.parse(later)[0][0] === JSON.parse(before)[0][0], "and the same one goes out two days later");
}
console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

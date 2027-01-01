// Runs the real stripe-webhook code with signed, made-up events against an in-memory account table.
// No Stripe, database or email is contacted. Usage: node tests/bintrove/move-pass-webhook.check.mjs [index.ts]
import { build } from "esbuild";
import { createHmac } from "node:crypto";
const SRC = process.argv[2] || "supabase/functions/stripe-webhook/index.ts";
const { outputFiles } = await build({ entryPoints: [SRC], bundle: true, write: false, format: "esm", logLevel: "error",
  plugins: [{ name: "jsr", setup(b) {
    b.onResolve({ filter: /^jsr:/ }, a => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createClient = () => globalThis.fakeDb;" }));
  } }] });

const SECRET = "whsec_test", PASS_TIME = 1798390000; let rows, allowed, readFails, mails, handler;
globalThis.fakeDb = { rpc: async () => ({}), from(table) {
  let patch, col, val, returning = false;
  const run = () => {
    if (table !== "orgs") return { data: null, error: { message: "no such table" } }; // stripe_payments is missing on BinTrove today
    const hit = rows.filter(r => r[col] === val);
    if (!patch) return hit.length === 1 && !readFails ? { data: { ...hit[0] }, error: null } : { data: null, error: { message: "read failed" } };
    if (patch.home_plan && !allowed.includes(patch.home_plan)) return { data: null, error: { message: 'violates check constraint "orgs_home_plan_check"' } };
    hit.forEach(r => Object.assign(r, patch)); return { data: returning ? hit : null, error: null };
  };
  const q = { select() { returning = true; return q; }, update(p) { patch = p; return q; }, upsert: async () => run(), eq(c, v) { col = c; val = v; return q; }, single: async () => run(), then: (a, b) => Promise.resolve(run()).then(a, b) };
  return q;
} };
globalThis.fetch = async (u, o) => { if (String(u).includes("resend.com")) mails.push(JSON.parse(o.body)); return new Response("{}"); };
async function load(ref) {
  globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: `https://${ref}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: "x", STRIPE_WEBHOOK_SECRET: SECRET, RESEND_API_KEY: "x" })[k] }, serve: f => { handler = f; } };
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text + `\n//${ref}`).toString("base64"));
}
async function buy(org, { customer = null, ref = "me", plans = ["free", "starter", "home", "home_plus", "move"], broken = false } = {}) {
  rows = [{ id: "me", name: "Home", email: "me@example.com", home_plan: "free", plan_expires_at: null, stripe_customer_id: null, stripe_subscription_id: null, ...org }];
  allowed = plans; readFails = false; mails = [];
  const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed", created: PASS_TIME, data: { object: { mode: "payment", metadata: { type: "bintrove_move" }, customer, client_reference_id: ref, amount_total: 2900, customer_details: { email: "other@example.com" } } } });
  const send = async () => { const t = Math.floor(Date.now() / 1000), v1 = createHmac("sha256", SECRET).update(`${t}.${body}`).digest("hex"); return (await handler(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${v1}` } }))).status; };
  if (broken) { const f = fakeDb.from; let n = 0; fakeDb.from = t => { if (++n > 1) readFails = true; return f(t); }; await send(); fakeDb.from = f; return { row: rows[0], mails }; }
  return { status: await send(), row: rows[0], mails, send };
}
let fails = 0; const is = (m, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : `  got ${JSON.stringify(a)}`)); if (!ok) fails++; };
const kind = m => m.map(x => /not delivered/.test(x.subject) ? "problem" : /NEW PAYMENT/.test(x.subject) ? "paid" : /no matching org/.test(x.subject) ? "no-account" : x.subject);
const END = new Date((PASS_TIME + 30 * 86400) * 1000).toISOString();

await load("mdwuholylehviwezmadf");
let r = await buy({});
is("free home: pass on, ends 30 days after purchase", [r.status, r.row.home_plan, r.row.plan_expires_at, kind(r.mails)], [200, "move", END, ["paid"]]);
await r.send(); is("same event sent again adds no days", r.row.plan_expires_at, END);
r = await buy({ stripe_customer_id: "cus_old" }); is("checkout without a Stripe customer keeps the saved one", r.row.stripe_customer_id, "cus_old");
r = await buy({}, { customer: "cus_new" }); is("checkout with a Stripe customer saves it", r.row.stripe_customer_id, "cus_new");
r = await buy({}, { plans: ["free", "starter", "home", "home_plus"] });
is("today's database rule: Bob is told it was not delivered", [r.row.home_plan, kind(r.mails)], ["free", ["problem"]]);
for (const p of ["starter", "home", "home_plus"]) for (const sub of ["sub_1", null]) {
  r = await buy({ home_plan: p, stripe_subscription_id: sub, plan_expires_at: "2099-12-31" });
  is(`${sub ? "yearly" : "comped"} ${p}: plan kept, Bob is told`, [r.row.home_plan, r.row.plan_expires_at, kind(r.mails)], [p, "2099-12-31", ["problem"]]);
}
r = await buy({}, { broken: true }); is("account can't be read: nothing changed, Bob is told", [r.row.home_plan, kind(r.mails)], ["free", ["problem"]]);
r = await buy({}, { ref: "nobody" }); is("no matching account: Bob is told", [r.row.home_plan, kind(r.mails)], ["free", ["no-account"]]);
await load("ldmmphwivnnboyhlxipl");
r = await buy({}); is("Theatre4u handler ignores the pass", [r.row.home_plan, r.mails.length], ["free", 0]);
console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);

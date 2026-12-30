// Someone pays for a BinTrove plan: they get it when their account can be found, and when it can't, Bob is told who paid.
// Runs the real stripe-webhook code with signed, made-up events. No Stripe, database or email is contacted.
// Usage: node tests/bintrove/unmatched-plan.check.mjs [index.ts]
import { build } from "esbuild";
import { createHmac } from "node:crypto";
const { outputFiles } = await build({ entryPoints: [process.argv[2] || "supabase/functions/stripe-webhook/index.ts"], bundle: true, write: false, format: "esm", logLevel: "error",
  plugins: [{ name: "jsr", setup(b) {
    b.onResolve({ filter: /^jsr:/ }, a => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createClient = () => globalThis.fakeDb;" }));
  } }] });
let orgs, failReads, saved, mails, handler, price;
globalThis.setTimeout = f => { queueMicrotask(f); return 0; }; // no real waiting
globalThis.fakeDb = { rpc: async () => ({}), from(table) {
  let patch, col, val;
  const run = () => {
    if (patch) { if (table === "orgs") saved.push([val, patch]); return { data: null, error: null }; }
    if (failReads > 0) { failReads--; return { data: null, error: { message: "database unavailable" } }; }
    const hit = orgs.filter(o => o[col] === val);
    return hit.length === 1 ? { data: hit[0], error: null } : { data: null, error: { message: "none" } };
  };
  const q = { select: () => q, update(p) { patch = p; return q; }, upsert(p) { patch = p; return run(); }, eq(c, v) { col = c; val = v; return q; }, single: async () => run(), then: (a, b) => Promise.resolve(run()).then(a, b) };
  return q;
} };
globalThis.fetch = async (u, o) => {
  if (String(u).includes("resend.com")) mails.push(JSON.parse(o.body));
  if (String(u).includes("/subscriptions/")) return new Response(JSON.stringify({ id: "sub_9", items: { data: [{ price: { id: price, unit_amount: 5900 }, current_period_end: 1830000000 }] } }));
  return new Response("{}");
};
async function load(ref) {
  globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: `https://${ref}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: "x", STRIPE_WEBHOOK_SECRET: "s", RESEND_API_KEY: "x", STRIPE_SECRET_KEY: "x" })[k] }, serve: f => { handler = f; } };
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text + `\n//${ref}`).toString("base64"));
}
const HOME = "price_1UPn6fBRkceXoRsJCKN8IGLT", SCHOOL = "price_1TPSjgBRkceXoRsJLTvsknvy";
const account = { id: "acct-1", name: "A Home", email: "me@example.com", vertical: "home", stripe_customer_id: null };
async function buy({ accounts = [], email = "buyer@example.com", ref = null, name = "Pat Buyer", reads = 0, p = HOME } = {}) {
  orgs = accounts; failReads = reads; saved = []; mails = []; price = p;
  const object = { id: "cs_1", mode: "subscription", customer: "cus_9", subscription: "sub_9", client_reference_id: ref, customer_details: { email, name }, amount_total: 5900, metadata: {} };
  const body = JSON.stringify({ id: "evt_9", type: "checkout.session.completed", created: 1798390000, data: { object } }), t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "s").update(`${t}.${body}`).digest("hex");
  await handler(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
  return { saved, mails, text: mails.map(m => m.subject + "\n" + m.html).join("\n") };
}
let fails = 0; const is = (m, ok, got) => { console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : `  got ${JSON.stringify(got)}`)); if (!ok) fails++; };
await load("mdwuholylehviwezmadf"); // BinTrove
let r = await buy();
is("no account: one alert, to Bob only", r.mails.length === 1 && r.mails[0].to.join() === "theatre4u1@gmail.com", r.mails.map(m => m.to));
is("no account: the alert says what happened, not 'handler error'", /no matching account/.test(r.mails[0]?.subject), r.mails[0]?.subject);
for (const [what, s] of [["buyer's email", "buyer@example.com"], ["buyer's name", "Pat Buyer"], ["amount", "$59.00"], ["plan", "home plan (annual)"], ["Stripe customer", "cus_9"], ["Stripe link", "dashboard.stripe.com/subscriptions/sub_9"]]) is(`no account: the alert has the ${what}`, r.text.includes(s), r.mails[0]?.html?.slice(-900));
is("no account: no account is changed", r.saved.length === 0, r.saved);
r = await buy({ ref: "gone-1" });
is("deleted account: the alert names the account the payment carried", r.text.includes("gone-1"), r.mails[0]?.subject);
r = await buy({ email: "", name: null });
is("no email on the payment: still a clear alert", r.mails.length === 1 && r.text.includes("no email given"), r.mails[0]?.subject);
r = await buy({ name: "<b>x</b>" });
is("a name can't put code in the alert", !r.text.includes("<b>x</b>"), "");
const got = r => r.saved.length === 1 && r.saved[0][0] === "acct-1" && r.saved[0][1].home_plan === "home" && r.saved[0][1].stripe_subscription_id === "sub_9";
r = await buy({ accounts: [account], ref: "acct-1" });
is("paid with another email, account id on the payment: plan is on", got(r) && /NEW PAYMENT/.test(r.text) && r.mails.length === 1, r.saved);
r = await buy({ accounts: [account], email: "Me@Example.com" });
is("no account id, same email in capitals: plan is on", got(r), r.saved);
r = await buy({ accounts: [account], ref: "acct-1", reads: 3 });
is("the database misses the first look: plan is still on", got(r) && !/no matching/.test(r.text), r.mails[0]?.subject);
await load("ldmmphwivnnboyhlxipl"); // Theatre4u + ArtsTracker
r = await buy({ p: SCHOOL });
is("schools: a paid plan with no program gets the same alert as before", r.mails.length === 1 && r.mails[0].subject === "⚠️ Stripe webhook: paid subscription with no matching org" && r.text.includes("buyer@example.com"), r.mails[0]?.subject);
is("schools: a BinTrove purchase is still ignored", (await buy()).mails.length === 0, mails[0]?.subject);
console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);

// Payment alerts to Bob must name the right brand, and must go only to him.
// Runs the real stripe-webhook code with signed, made-up events. No Stripe, database or email is contacted.
// Usage: node tests/bintrove/alert-brand.check.mjs [index.ts]
import { build } from "esbuild";
import { createHmac } from "node:crypto";
const { outputFiles } = await build({ entryPoints: [process.argv[2] || "supabase/functions/stripe-webhook/index.ts"], bundle: true, write: false, format: "esm", logLevel: "error",
  plugins: [{ name: "jsr", setup(b) {
    b.onResolve({ filter: /^jsr:/ }, a => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createClient = () => globalThis.fakeDb;" }));
  } }] });
let orgs, writes, mails, handler;
globalThis.fakeDb = { rpc: async () => ({}), from(table) {
  let patch, col, val;
  const run = () => {
    if (patch) { writes.push([table, patch]); return { data: null, error: null }; }
    const hit = orgs.filter(o => o[col] === val);
    return hit.length === 1 ? { data: hit[0], error: null } : { data: null, error: { message: "none" } };
  };
  const q = { select: () => q, update(p) { patch = p; return q; }, upsert(p) { patch = p; return run(); }, eq(c, v) { col = c; val = v; return q; }, single: async () => run(), then: (a, b) => Promise.resolve(run()).then(a, b) };
  return q;
} };
globalThis.fetch = async (u, o) => { if (String(u).includes("resend.com")) mails.push(JSON.parse(o.body)); return new Response("{}"); };
async function load(ref) {
  globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: `https://${ref}.supabase.co`, SUPABASE_SERVICE_ROLE_KEY: "x", STRIPE_WEBHOOK_SECRET: "s", RESEND_API_KEY: "x" })[k] }, serve: f => { handler = f; } };
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text + `\n//${ref}`).toString("base64"));
}
const HOME = "price_1UPn6fBRkceXoRsJCKN8IGLT", SCHOOL = "price_1TPSjgBRkceXoRsJLTvsknvy";
const lineNew = p => ({ pricing: { price_details: { price: p } } });
const invoice = (...lines) => ({ customer: "cus_1", customer_email: "buyer@example.com", number: "INV-1", total: 1500, amount_due: 1500, billing_reason: "subscription_cycle", lines: { data: lines } });
const org = vertical => ({ id: "o1", name: "Org", email: "owner@example.com", vertical, stripe_customer_id: "cus_1", signup_domain: "" });
async function send(type, object, accounts = []) {
  orgs = accounts; writes = []; mails = [];
  const body = JSON.stringify({ id: "evt_1", type, created: 1798390000, data: { object } }), t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "s").update(`${t}.${body}`).digest("hex");
  await handler(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
  return mails.filter(m => /Alerts/.test(m.from) || m.to.includes("theatre4u1@gmail.com"));
}
let fails = 0; const is = (m, ok, got) => { console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : `  got ${JSON.stringify(got)}`)); if (!ok) fails++; };
const buy = (price, email) => ({ id: "cs_1", mode: "subscription", customer: "cus_1", subscription: "sub_1", customer_email: email, customer_details: { email }, amount_total: 300, metadata: { price_id: price, home_plan: price === HOME ? "home" : undefined } });
const EVENTS = (price, vertical) => [
  ["renewal", "invoice.paid", invoice(lineNew(price)), [org(vertical)]],
  ["failed payment", "invoice.payment_failed", invoice(lineNew(price)), [org(vertical)]],
  ["payment that hits a problem", "checkout.session.completed", buy(price, "nobody@example.com"), []],
];
async function check(brand, other, price, vertical, sender, tag) {
  for (const [name, type, object, accounts] of EVENTS(price, vertical)) {
    const got = await send(type, object, accounts), text = got.map(m => m.subject + m.html).join("");
    is(`${brand}: ${name} sends Bob one alert`, got.length === 1 && got[0].to.join() === "theatre4u1@gmail.com", got.map(m => m.to));
    is(`${brand}: ${name} alert is from ${sender}`, got[0]?.from === sender, got[0]?.from);
    is(`${brand}: ${name} alert names only ${brand}`, text.includes(brand) && !text.includes(other), got[0]?.subject);
    is(`${brand}: ${name} subject ${tag ? "says BinTrove" : "is unchanged"}`, /BinTrove/.test(got[0]?.subject) === tag, got[0]?.subject);
  }
}
await load("mdwuholylehviwezmadf");
await check("BinTrove", "Theatre4u", HOME, "home", "BinTrove Alerts <hello@bintrove.com>", true);
await load("ldmmphwivnnboyhlxipl");
await check("Theatre4u", "BinTrove", SCHOOL, "theatre", "Theatre4u Alerts <hello@theatre4u.org>", false);
console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);

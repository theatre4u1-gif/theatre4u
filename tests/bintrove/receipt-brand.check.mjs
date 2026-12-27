// Each brand's payment handler must ignore the other brand's subscriptions and invoices.
// Runs the real stripe-webhook code with signed, made-up events. No Stripe, database or email is contacted.
// Usage: node tests/bintrove/receipt-brand.check.mjs [index.ts]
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
const HOME = "price_1UPn6fBRkceXoRsJCKN8IGLT", SCHOOL = "price_1TPSjgBRkceXoRsJLTvsknvy", FOUNDING = "price_1U4muQBRkceXoRsJLMWSwfZE", ARTS = "price_1TfrzJBRkceXoRsJYNg2Qrsp", UNKNOWN = "price_old";
const lineNew = p => ({ pricing: { price_details: { price: p } } }), lineOld = p => ({ price: { id: p } }), linePlan = p => ({ plan: { id: p } });
const invoice = (...lines) => ({ customer: "cus_1", customer_email: "buyer@example.com", number: "INV-1", total: 1500, amount_due: 1500, billing_reason: "subscription_cycle", lines: { data: lines } });
const sub = p => ({ id: "sub_1", customer: "cus_1", status: "active", items: { data: [{ price: { id: p }, current_period_end: 1800000000 }] }, cancellation_details: { reason: "payment_failure" } });
const org = vertical => ({ id: "o1", name: "Org", email: "owner@example.com", vertical, stripe_customer_id: "cus_1", signup_domain: "" });
async function send(type, object, accounts = []) {
  orgs = accounts; writes = []; mails = [];
  const body = JSON.stringify({ id: "evt_1", type, created: 1798390000, data: { object } }), t = Math.floor(Date.now() / 1000);
  const v1 = createHmac("sha256", "s").update(`${t}.${body}`).digest("hex");
  const res = await handler(new Request("http://x", { method: "POST", body, headers: { "stripe-signature": `t=${t},v1=${v1}` } }));
  return { status: res.status, customer: mails.filter(m => m.to[0] !== "theatre4u1@gmail.com").map(m => m.subject.split(" — ")[0]), mails: mails.length, writes: writes.length };
}
let fails = 0; const is = (m, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : `  got ${JSON.stringify(a)}`)); if (!ok) fails++; };
const NOTHING = { status: 200, customer: [], mails: 0, writes: 0 };

await load("mdwuholylehviwezmadf"); // BinTrove
for (const [n, p] of [["Pro", SCHOOL], ["founding", FOUNDING], ["ArtsTracker", ARTS]]) is(`BinTrove: ${n} payment sends and changes nothing`, await send("invoice.paid", invoice(lineNew(p))), NOTHING);
is("BinTrove: older invoice shape, same", await send("invoice.paid", invoice(lineOld(SCHOOL))), NOTHING);
is("BinTrove: oldest invoice shape, same", await send("invoice.paid", invoice(linePlan(SCHOOL))), NOTHING);
is("BinTrove: unlisted price with no BinTrove account sends no receipt", (await send("invoice.paid", invoice(lineNew(UNKNOWN)))).customer, []);
is("BinTrove: invoice with no price sends no receipt", (await send("invoice.paid", invoice())).customer, []);
for (const t of ["customer.subscription.updated", "customer.subscription.deleted"]) is(`BinTrove: school ${t} changes nothing, even for a customer it knows`, await send(t, sub(SCHOOL), [org("home")]), NOTHING);
is("BinTrove: failed school payment changes nothing, even for a customer it knows", await send("invoice.payment_failed", invoice(lineNew(SCHOOL)), [org("home")]), NOTHING);
is("BinTrove: first BinTrove payment still gets a BinTrove receipt", (await send("invoice.paid", invoice(lineNew(HOME)))).customer, ["Your BinTrove payment receipt"]);
is("BinTrove: renewal for a known home gets one BinTrove receipt", (await send("invoice.paid", invoice(lineNew(HOME)), [org("home")])).customer, ["Your BinTrove payment receipt"]);
is("BinTrove: failed BinTrove payment still warns the customer", (await send("invoice.payment_failed", invoice(lineNew(HOME)), [org("home")])).customer, ["Your BinTrove payment didn't go through"]);
is("BinTrove: ended BinTrove plan still handled", (await send("customer.subscription.deleted", sub(HOME), [org("home")])).writes, 2);
await load("ldmmphwivnnboyhlxipl"); // Theatre4u + ArtsTracker
is("Schools: BinTrove payment sends and changes nothing", await send("invoice.paid", invoice(lineNew(HOME))), NOTHING);
is("Schools: ended BinTrove plan leaves a known school alone", await send("customer.subscription.deleted", sub(HOME), [org("theatre")]), NOTHING);
is("Schools: Pro payment gets one Theatre4u receipt", (await send("invoice.paid", invoice(lineNew(SCHOOL)), [org("theatre")])).customer, ["Your Theatre4u payment receipt"]);
is("Schools: music program gets an ArtsTracker receipt", (await send("invoice.paid", invoice(lineNew(ARTS)), [org("music")])).customer, ["Your ArtsTracker payment receipt"]);
is("Schools: unlisted price still gets a receipt", (await send("invoice.paid", invoice(lineNew(UNKNOWN)))).customer, ["Your Theatre4u payment receipt"]);
is("Schools: failed Pro payment still warns the customer", (await send("invoice.payment_failed", invoice(lineNew(SCHOOL)), [org("theatre")])).customer, ["Your Theatre4u payment didn't go through"]);
is("Schools: plan change still saved", (await send("customer.subscription.updated", sub(SCHOOL), [org("theatre")])).writes, 2);
console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);

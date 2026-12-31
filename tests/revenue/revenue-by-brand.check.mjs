// Every Stripe payment is counted once, under the right brand. Usage: node tests/revenue/revenue-by-brand.check.mjs
import { readFileSync } from "node:fs";
import { loadReconcile } from "./fake-services.mjs";
let fails = 0; const is = (m, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : `  got ${JSON.stringify(a)}, wanted ${JSON.stringify(b)}`)); if (!ok) fails++; };
const now = Math.floor(Date.now() / 1000), ago = d => now - d * 86400;
const stripe = { products: [
  { id: "p_t4u", name: "Theatre4u™ Pro", metadata: {} }, { id: "p_art", name: "ArtsTracker Pro", metadata: {} }, { id: "p_bin", name: "Home (monthly)", metadata: { brand: "bintrove" } },
  { id: "p_lab", name: "Theatre4u QR Labels", metadata: {} }, { id: "p_odd", name: "Consulting", metadata: {} }], invoices: [], balance_transactions: [], payouts: [], "checkout/sessions": [] };
const db = { orgs: [
  { id: "o1", name: "Lakeside Drama", stripe_customer_id: "c_t4u", vertical: "theatre", signup_domain: "theatre4u.org" },
  { id: "o2", name: "Hillview Music", stripe_customer_id: "c_mus", vertical: "music", signup_domain: "theatre4u.org" }], stripe_payments: [], stripe_money: [] };
let n = 0;
function pay(product, customer, cents, days, { invoice = true, payout } = {}) {
  const k = ++n, pi = `pi_${k}`, fee = Math.round(cents * .03) + 30;
  if (invoice) stripe.invoices.push({ id: `in_${k}`, customer, customer_email: `buyer${k}@example.com`, amount_paid: cents, created: ago(days), lines: { data: [{ pricing: { price_details: { product } } }] }, payments: { data: [{ payment: { payment_intent: pi } }] } });
  else if (product) stripe["checkout/sessions"].push({ id: `cs_${k}`, payment_intent: pi, line_items: { data: [{ price: { product } }] } });
  stripe.balance_transactions.push({ id: `txn_${k}`, reporting_category: "charge", amount: cents, fee, net: cents - fee, currency: "usd", created: ago(days), in_payout: payout, source: { payment_intent: pi, customer } });
  return k;
}
const back = (k, cents, days, customer, kind = "refund", payout) => stripe.balance_transactions.push({ id: `txn_${kind}_${++n}`, reporting_category: kind, amount: -cents, fee: 0, net: -cents, currency: "usd", created: ago(days), in_payout: payout, source: { payment_intent: `pi_${k}`, customer } });
// The kinds that count as revenue, read from the SQL so this check can't drift from it.
const KINDS = readFileSync(new URL("../../supabase/staged/20261231_llc_revenue.sql", import.meta.url), "utf8").match(/where kind in \(([^)]+)\)/)[1].replace(/'/g, "").split(",");
const lines = () => { const by = {}; db.stripe_money.filter(r => KINDS.includes(r.kind)).forEach(r => { by[r.brand] = (by[r.brand] || 0) + r.amount_cents; }); return by; };

pay("p_t4u", "c_t4u", 1500, 20, { payout: "po_1" });
pay("p_t4u", "c_mus", 1500, 20, { payout: "po_1" });                       // joined as a music program: ArtsTracker
pay("p_art", "c_t4u", 5900, 19, { payout: "po_1" });                       // a theatre on the ArtsTracker plan
const home = pay("p_bin", "c_home", 700, 19, { payout: "po_1" });
pay("p_bin", null, 2900, 18, { invoice: false });                          // Move pass: one-time, no invoice, no customer
pay("p_lab", null, 2499, 18, { invoice: false });                          // labels
back(home, 700, 2, "c_home");
stripe.balance_transactions.push({ id: "txn_fee", reporting_category: "fee", amount: -14, fee: 0, net: -14, currency: "usd", created: ago(17), in_payout: "po_1", source: null });
stripe.balance_transactions.push({ id: "txn_po", reporting_category: "payout", amount: -9000, fee: 0, net: -9000, currency: "usd", created: ago(16), source: {} });
stripe.payouts.push({ id: "po_1", amount: 9000, created: ago(16), arrival_date: ago(15), reconciliation_status: "completed" });
const s = await loadReconcile(stripe, db);

const first = await s.run();
is("each brand gets its own payments, less refunds", lines(), { Theatre4u: 3999, ArtsTracker: 7400, BinTrove: 2900 });
is("the bank payout itself is not revenue", db.stripe_money.some(r => r.kind === "payout"), false);
is("Stripe's own fee belongs to the company, not a brand", db.stripe_money.find(r => r.id === "txn_fee").brand, "Shared / LLC");
is("the deposit knows what was in it", db.stripe_money.filter(r => r.payout_id === "po_1").map(r => r.id).sort(), ["txn_1", "txn_2", "txn_3", "txn_4", "txn_fee"]);
is("no buyer name or email is copied, and no program for BinTrove", [JSON.stringify(db.stripe_money).includes("@"), db.stripe_money.filter(r => r.brand === "BinTrove").every(r => r.org_id === null)], [false, true]);
is("BinTrove payments never enter the schools payment log", db.stripe_payments.map(r => r.stripe_customer_id).sort(), ["c_mus", "c_t4u", "c_t4u"]);
is("the public reply names nobody", /buyer|Lakeside|example/.test(first.text), false);
is("Bob's email leaves BinTrove out of the missing list", [s.mails.length, /Lakeside/.test(s.mails[0].html), /\$7\.00/.test(s.mails[0].html)], [1, true, false]);

const before = JSON.stringify([lines(), db.stripe_money.length, db.stripe_payments.length, db.stripe_money.filter(r => r.payout_id).length]), again = await s.run();
is("running it again changes no total", [again.status, JSON.stringify([lines(), db.stripe_money.length, db.stripe_payments.length, db.stripe_money.filter(r => r.payout_id).length])], [200, before]);
is("and sends no email when all is well", s.mails.length, 0);
s.page = 2; await s.run(); is("same when Stripe answers in small pages", JSON.stringify(lines()), JSON.stringify(JSON.parse(before)[0])); s.page = null;

pay("p_bin", "c_new", 300, 1); await s.run();
is("a BinTrove payment counts the next morning, with no 'missing' email", [lines().BinTrove, s.mails.length], [3200, 0]);
pay("p_t4u", "c_t4u", 1500, 1); await s.run();
is("a school payment missing from the log is still reported", [s.mails.length, /may still send/.test(s.mails[0].html)], [1, true]);
db.stripe_payments.push({ stripe_invoice_id: stripe.invoices.at(-1).id });
const old = pay("p_t4u", "c_t4u", 15000, 300); back(old, 15000, 0, "c_t4u"); await s.run();
is("a yearly plan refunded 10 months later comes off the right brand", lines().Theatre4u, 5499);
const d = pay("p_art", "c_t4u", 5900, 40); back(d, 5900, 1, null, "dispute"); await s.run();
is("a dispute comes off too, even with no customer named", lines().ArtsTracker, 7400);
pay("p_odd", "c_odd", 5000, 10); db.stripe_payments.push({ stripe_invoice_id: stripe.invoices.at(-1).id }); await s.run();
is("something we can't place is in the total, marked, and Bob is told", [lines().Unsorted, /brand could not be told/.test(s.mails[0]?.html)], [5000, true]);
pay("p_odd", "c_mus", 100, 10); db.stripe_payments.push({ stripe_invoice_id: stripe.invoices.at(-1).id }); await s.run();
is("an unknown product bought by a known program uses the program's brand", lines().ArtsTracker, 7500);

const claw = pay("p_t4u", "c_t4u", 1000, 9, { payout: "po_2" }); stripe.payouts.push({ id: "po_2", amount: 940, created: ago(8), arrival_date: ago(8), reconciliation_status: "completed" });
db.stripe_payments.push({ stripe_invoice_id: stripe.invoices.at(-1).id });
db.stripe_money.forEach(r => { r.payout_id ??= "older"; });
back(claw, 1000, 7, "c_t4u"); stripe.payouts.push({ id: "po_3", amount: -1000, created: ago(6), arrival_date: ago(6), reconciliation_status: "not_applicable" }); await s.run();
is("money Stripe takes back from the bank is tied to the refund", db.stripe_money.filter(r => r.payout_id === "po_3").map(r => r.amount_cents), [-1000]);
// Stripe also lists that refund inside the next ordinary payout; it must stay with the deposit it was taken back in.
pay("p_t4u", "c_t4u", 1500, 5, { payout: "po_4" }); db.stripe_payments.push({ stripe_invoice_id: stripe.invoices.at(-1).id });
stripe.balance_transactions.find(t => t.reporting_category === "refund" && t.created === ago(7)).in_payout = "po_4";
stripe.payouts.push({ id: "po_4", amount: 1440, created: ago(4), arrival_date: ago(4), reconciliation_status: "completed" });
const split = () => ["po_3", "po_4"].map(id => db.stripe_money.filter(r => r.payout_id === id).map(r => r.amount_cents));
await s.run(); is("a refund Stripe lists under two payouts stays with the first", split(), [[-1000], [1500]]);
await s.run(); is("and still does on the next run", split(), [[-1000], [1500]]);
const held = lines().Theatre4u, fail = pay("p_t4u", "c_t4u", 15000, 3); db.stripe_payments.push({ stripe_invoice_id: stripe.invoices.at(-1).id });
back(fail, 15000, 2, "c_t4u", "charge_failure"); await s.run();
is("a bank payment that fails later comes off", lines().Theatre4u, held);

const total = JSON.stringify(lines());
s.broken = "balance_transactions"; const bad = await s.run();
is("if Stripe fails, the totals stay and Bob is told", [bad.status, JSON.stringify(lines()) === total, /failed/.test(s.mails[0].subject), bad.text], [500, true, true, bad.text]);
s.broken = "invoices"; const worse = await s.run();
is("same if the invoices can't be read", [worse.status, JSON.stringify(lines()) === total, s.mails.length], [500, true, 1]);
console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);

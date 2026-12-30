// Looking at, changing and canceling a BinTrove plan, using the real home-plan code with sign-in, the
// database and Stripe all faked. Nothing is contacted. Usage: node tests/bintrove/home-plan.check.mjs
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
const js = transformSync(readFileSync("supabase/functions/home-plan/index.ts", "utf8").replace(/^import .*createClient.*$/m, ""), { loader: "ts" }).code;
const ID = { "starter monthly": "price_1Us4raBRkceXoRsJBdDiCYMs", "home monthly": "price_1Us4raBRkceXoRsJmFgiGE7T", "home_plus monthly": "price_1Us4rbBRkceXoRsJb9hkblu7", "starter annual": "price_1UPn5uBRkceXoRsJ1KDkvxb9", "home annual": "price_1UPn6fBRkceXoRsJCKN8IGLT", "home_plus annual": "price_1UPn6UBRkceXoRsJTZUcCOOg" };
let pass = 0, failed = 0;
const ok = (c, m, extra) => { console.log((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : " " + JSON.stringify(extra))); c ? pass++ : failed++; };
const END = 1800000000;

function world({ on = "starter monthly", org = {}, sub = {}, due = 2150, card = 200, stripeDown = false, url = "https://mdwuholylehviwezmadf.supabase.co", key = "sk" } = {}) {
  const w = { due, calls: [], orgs: [{ id: "me", owner_id: "me", kind: "home", account_status: "active", home_plan: "starter", stripe_customer_id: "cus", stripe_subscription_id: "sub1", ...org }, { id: "other", owner_id: "other", kind: "home", account_status: "active", home_plan: "home", stripe_customer_id: "cus9", stripe_subscription_id: "sub9" }] };
  w.sub = { id: "sub1", customer: "cus", status: "active", cancel_at: null, cancel_at_period_end: false, items: { data: [{ id: "si_1", price: { id: ID[on] || on }, current_period_end: END }] }, ...sub };
  const from = () => { const t = []; let patch; const run = () => { const hit = w.orgs.filter((o) => t.every(([k, v]) => o[k] === v)); if (patch) hit.forEach((o) => Object.assign(o, patch)); return { data: hit[0] ?? null, error: null }; };
    const q = { select: () => q, update: (p) => { patch = p; return q; }, eq: (k, v) => { t.push([k, v]); return q; }, maybeSingle: async () => run(), then: (y, n) => Promise.resolve(run()).then(y, n) }; return q; };
  const client = { from, auth: { getUser: async (t) => (w.orgs.some((o) => o.id === t) ? { data: { user: { id: t } } } : { data: { user: null }, error: {} }) } };
  const fakeFetch = async (u, o = {}) => {
    const path = u.replace("https://api.stripe.com/v1/", ""), form = Object.fromEntries(new URLSearchParams(o.body || "")); w.calls.push({ path, form, method: o.method, key: o.headers["Idempotency-Key"] });
    const send = (b, s = 200) => new Response(JSON.stringify(b), { status: s });
    if (stripeDown) return send({}, 503);
    if (path === "billing_portal/sessions") return send({ url: "https://billing.stripe.com/session/" + form.customer });
    if (path === "invoices/create_preview") return send({ amount_due: w.due });
    if (path !== "subscriptions/sub1") return send({ error: { code: "resource_missing" } }, 404);
    if (o.method === "POST") { if (card !== 200) return send({ error: { code: "card_declined" } }, card); w.sub.items.data[0].price.id = form["items[0][price]"]; }
    return send(w.sub);
  };
  let handler; const env = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: "k", STRIPE_SECRET_KEY: key };
  new Function("Deno", "createClient", "fetch", "console", js)({ env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => client, fakeFetch, { log() {}, error() {} });
  w.call = async (body, { as = "me", origin } = {}) => { const r = await handler(new Request("https://x/", { method: "POST", headers: { ...(as ? { Authorization: "Bearer " + as } : {}), ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) })); return { http: r.status, ...(await r.json()) }; };
  w.charged = () => w.calls.filter((c) => c.method === "POST" && c.path.startsWith("subscriptions/"));
  return w;
}
const HOME_Y = { plan: "home", interval: "annual" };
let w, r;

// Who
w = world(); r = await w.call({ action: "status" }, { as: null }); ok(r.http === 401 && !w.calls.length, "nobody signed in: refused");
w = world(); r = await w.call({ action: "status" }, { as: "stranger" }); ok(r.http === 401, "a bad sign-in: refused");
w = world({ url: "https://ldmmphwivnnboyhlxipl.supabase.co" }); r = await w.call({ action: "status" }); ok(r.http === 403, "does nothing on the schools project");
w = world({ org: { owner_id: "other" } }); r = await w.call({ action: "portal" }); ok(r.http === 404 && !w.calls.length, "a home owned by someone else: refused");
w = world({ org: { account_status: "closed" } }); r = await w.call({ action: "status" }); ok(r.http === 404, "a closed account: refused");
w = world(); r = await w.call({ action: "portal", org_id: "other", customer: "cus9", id: "other" }); ok(r.url.endsWith("/cus"), "naming someone else still opens only your own billing", r);
w = world({ sub: { customer: "cus9" } }); r = await w.call({ action: "status" }); ok(r.http === 500 && !r.plan, "a subscription that belongs to another customer is never shown");
w = world({ on: "price_1TPSjgBRkceXoRsJLTvsknvy" }); r = await w.call({ action: "status" }); ok(r.http === 500 && !r.plan, "nor a Theatre4u one");
w = world(); r = await w.call({ action: "refund" }); ok(r.http === 400, "an unknown action: refused");

// Status and what can be moved to
const list = (x) => x.moves.map((m) => `${m.plan} ${m.interval}`).join(", ");
for (const [on, want] of [["starter monthly", "home monthly, home_plus monthly, starter annual, home annual, home_plus annual"], ["home monthly", "home_plus monthly, home annual, home_plus annual"], ["home_plus monthly", "home_plus annual"], ["starter annual", "home annual, home_plus annual"], ["home annual", "home_plus annual"], ["home_plus annual", ""]]) {
  w = world({ on }); r = await w.call({ action: "status" }); ok(r.ok && `${r.plan} ${r.interval}` === on && r.renews_at === END && !r.ends_at && list(r) === want, `${on}: right plan, renewal date and choices`, r);
}
w = world({ sub: { cancel_at_period_end: true } }); r = await w.call({ action: "status" }); ok(r.ends_at === END && !r.moves.length, "a canceled plan shows its last day and no changes");
w = world({ sub: { cancel_at: END - 5 } }); r = await w.call({ action: "status" }); ok(r.ends_at === END - 5, "so does one with an end date");
w = world({ sub: { status: "past_due" } }); r = await w.call({ action: "status" }); ok(r.past_due && !r.moves.length, "a failed payment is said, and has to be fixed first");
for (const [what, o] of [["free or gifted", { org: { stripe_subscription_id: null } }], ["already over", { sub: { status: "canceled" } }], ["gone from Stripe", { org: { stripe_subscription_id: "sub_gone" } }]]) { w = world(o); r = await w.call({ action: "status" }); ok(r.ok && r.plan === null, `${what}: no paid plan`); }
for (const [what, o] of [["Stripe is down", { stripeDown: true }], ["there is no Stripe key", { key: "" }]]) { w = world(o); r = await w.call({ action: "status" }); ok(r.http === 500 && r.message, `${what}: says so, and never says "no plan"`); }

// Changing
w = world(); r = await w.call({ action: "preview", ...HOME_Y }); const p = w.calls.at(-1).form;
ok(r.due_cents === 2150 && !w.charged().length, "a preview gives Stripe's price and charges nothing", r);
ok(p.subscription === "sub1" && p.customer === "cus" && p["subscription_details[items][0][id]"] === "si_1" && p["subscription_details[items][0][price]"] === ID["home annual"] && p["subscription_details[proration_behavior]"] === "always_invoice" && p["subscription_details[proration_date]"] === String(r.at), "for this exact change", p);
const shown = { due_cents: r.due_cents, at: r.at }; r = await w.call({ action: "change", ...HOME_Y, ...shown }); const c = w.charged()[0];
ok(r.ok && w.orgs[0].home_plan === "home" && w.orgs[1].home_plan === "home" && w.charged().length === 1, "the change is made once and saved", r);
ok(c.path === "subscriptions/sub1" && c.form["items[0][id]"] === "si_1" && c.form["items[0][price]"] === ID["home annual"], "on the subscription they have, replacing its plan, so there is never a second one", c);
ok(c.form.proration_date === String(shown.at) && c.form.payment_behavior === "error_if_incomplete" && c.form.proration_behavior === "always_invoice" && !!c.key, "at the price shown, and only if the card is accepted", c);
r = await w.call({ action: "change", ...HOME_Y, ...shown }); ok(r.http === 409 && w.charged().length === 1, "tapping twice doesn't charge twice", r);
const refused = async (what, opts, body, http) => { const x = world(opts), now = Math.floor(Date.now() / 1000), a = await x.call({ action: "change", ...HOME_Y, due_cents: 2150, at: now, ...body }); ok(a.http === http && !(x.charged().length && http !== 402) && x.orgs[0].home_plan === "starter" && a.message, what, a); };
const now = Math.floor(Date.now() / 1000);
await refused("the price moved since it was shown: refused", { due: 2151 }, {}, 409);
await refused("a price of zero made up by the caller: refused", {}, { due_cents: 0 }, 409);
await refused("no price: refused", {}, { due_cents: undefined }, 409);
await refused("an old price: refused", {}, { at: now - 3600 }, 409);
await refused("a price dated in the future: refused", {}, { at: now + 3600 }, 409);
await refused("card declined: nothing changes", { card: 402 }, {}, 402);
await refused("yearly to monthly: refused", { on: "starter annual" }, { plan: "home", interval: "monthly" }, 409);
await refused("a smaller plan: refused", { on: "home_plus monthly" }, {}, 409);
await refused("the plan they have: refused", {}, { plan: "starter", interval: "monthly" }, 409);
await refused("a made-up plan: refused", {}, { plan: "move" }, 409);
await refused("a canceled plan: refused", { sub: { cancel_at_period_end: true } }, {}, 409);
await refused("no paid plan: refused", { org: { stripe_subscription_id: null } }, {}, 409);
await refused("Stripe is down: refused", { stripeDown: true }, {}, 500);

// Canceling is on Stripe's page
for (const [origin, back] of [["https://bintrove.com", "https://bintrove.com"], ["https://evil.example", "https://app.bintrove.com"], [undefined, "https://app.bintrove.com"]]) { w = world(); r = await w.call({ action: "portal" }, { origin }); ok(r.ok && w.calls[0].form.return_url === back, `billing page opened from ${origin || "the app"} returns to BinTrove`); }
w = world({ org: { stripe_customer_id: null, stripe_subscription_id: null } }); r = await w.call({ action: "portal" }); ok(r.http === 409, "no billing page for someone who never paid");

console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

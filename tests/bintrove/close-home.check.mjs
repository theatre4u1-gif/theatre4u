// "Close my account" on BinTrove, using the real close-home code with the database, Stripe, photo
// storage and email all faked. Nothing is contacted. Usage: node tests/bintrove/close-home.check.mjs
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
const js = transformSync(readFileSync("supabase/functions/close-home/index.ts", "utf8").replace(/^import .*createClient.*$/m, ""), { loader: "ts" }).code;
const ME = "me", OTHER = "other", SECRET = "s".repeat(40), STARTER = "price_1UPn5uBRkceXoRsJ1KDkvxb9";
let pass = 0, failed = 0;
const ok = (c, m, extra) => { console.log((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : " " + JSON.stringify(extra))); c ? pass++ : failed++; };
const ago = (d) => new Date(Date.now() - d * 86400000).toISOString();
const home = (id, more = {}) => ({ id, owner_id: id, kind: "home", name: id + " home", email: id + "@x", home_plan: "free", account_status: "active", deleted_at: null, deletion_scheduled_at: null, closed_by: null, stripe_customer_id: null, stripe_subscription_id: null, inventory_share_token: "tok", ...more });
const closed = (id, dueIn, more = {}) => home(id, { account_status: "closed", closed_by: "owner", deleted_at: ago(29), deletion_scheduled_at: ago(-dueIn), ...more });

function world({ orgs = [home(ME), home(OTHER)], subs = {}, stripeDown = false, cancelFails = false, key = "sk", url = "https://mdwuholylehviwezmadf.supabase.co", secret = SECRET, breakOn = null, beforeClaim = null } = {}) {
  const w = { db: { orgs: structuredClone(orgs), storage_locations: orgs.map((o) => ({ id: "bin-" + o.id, org_id: o.id, share_token: "t" })), org_members: [{ org_id: OTHER, user_id: ME }, { org_id: ME, user_id: "guest" }], ai_scan_log: orgs.map((o) => ({ org_id: o.id })) },
    photos: { "item-photos": orgs.flatMap((o) => [...Array(o.id === "big" ? 2300 : 2)].map((_, i) => `${o.id}/p${i}.jpg`)).concat("me/deep/er/x.jpg", "me2/keep.jpg"), "room-photos": orgs.map((o) => o.id + "/room.jpg") },
    users: orgs.map((o) => o.id), stripe: [], mail: [], subs: structuredClone(subs), order: [] };
  const from = (t) => {
    const tests = []; let op = "select", patch, max = Infinity;
    const run = () => {
      if (breakOn === t + "." + op) return { data: null, error: { message: "boom" } };
      if (t === "orgs" && op === "update" && patch.account_status === "removing" && beforeClaim) beforeClaim(w);
      const hit = w.db[t].filter((r) => tests.every((f) => f(r))).slice(0, max);
      if (op === "update") { hit.forEach((r) => Object.assign(r, patch)); w.order.push(t + ":" + (patch.account_status || "update")); }
      if (op === "delete") { w.db[t] = w.db[t].filter((r) => !hit.includes(r)); w.order.push("delete " + t); }
      return { data: structuredClone(hit), error: null };
    };
    const q = { select: () => q, update: (p) => { op = "update"; patch = p; return q; }, delete: () => { op = "delete"; return q; }, order: () => q, limit: (n) => { max = n; return q; },
      eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; }, not: (k, _o, v) => { tests.push((r) => r[k] !== v); return q; }, lte: (k, v) => { tests.push((r) => r[k] != null && r[k] <= v); return q; },
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; }, then: (y, n) => Promise.resolve(run()).then(y, n) };
    return q;
  };
  const bucket = (b) => ({
    list: async (dir, { limit, offset }) => {
      const names = new Map(); for (const p of w.photos[b]) if (p.startsWith(dir + "/")) { const [n, ...rest] = p.slice(dir.length + 1).split("/"); names.set(n, rest.length ? null : "id"); }
      return { data: [...names].map(([name, id]) => ({ name, id })).slice(offset, offset + limit), error: null };
    },
    remove: async (paths) => { if (breakOn === "photos") return { error: { message: "boom" } }; w.photos[b] = w.photos[b].filter((p) => !paths.includes(p)); w.order.push("photos " + b); return { error: null }; },
  });
  const client = { from, storage: { from: bucket }, auth: { getUser: async (t) => (w.users.includes(t) ? { data: { user: { id: t, email: t + "@signin" } } } : { data: { user: null }, error: {} }),
    admin: { deleteUser: async (id) => { if (breakOn === "user") return { error: { message: "boom" } }; w.users = w.users.filter((u) => u !== id); w.db.orgs = w.db.orgs.filter((o) => o.id !== id); w.order.push("user " + id); return { error: null }; } } } };
  const fakeFetch = async (u, o = {}) => {
    if (u.includes("resend.com")) { w.mail.push(JSON.parse(o.body)); return new Response("{}"); }
    const p = u.replace("https://api.stripe.com/v1/", ""); w.stripe.push((o.method || "GET") + " " + p);
    if (stripeDown) return new Response("{}", { status: 503 });
    const missing = () => new Response('{"error":{"code":"resource_missing"}}', { status: 404 });
    if (p.startsWith("subscriptions?")) { const c = new URLSearchParams(p.split("?")[1]).get("customer"); return new Response(JSON.stringify({ data: Object.values(w.subs).filter((s) => s.customer === c && s.status !== "canceled") })); }
    const s = w.subs[p.split("/")[1]]; if (!s) return missing();
    if (o.method === "DELETE") { if (cancelFails) return new Response("{}", { status: 500 }); s.status = "canceled"; w.order.push("cancel " + s.id); }
    return new Response(JSON.stringify(s));
  };
  let handler; const env = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: "k", STRIPE_SECRET_KEY: key, RESEND_API_KEY: "r", INTERNAL_CRON_SECRET: secret };
  const quiet = { log() {}, error() {} };
  new Function("Deno", "createClient", "fetch", "console", js)({ env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, () => client, fakeFetch, quiet);
  w.call = async (body, { as = ME, headers = {} } = {}) => { const r = await handler(new Request("https://x/", { method: "POST", headers: { ...(as ? { Authorization: "Bearer " + as } : {}), ...headers }, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
  w.close = (o) => w.call({ action: "close", confirm: "CLOSE" }, o); w.purge = (b = {}) => w.call({ action: "purge", ...b }, { as: null, headers: { "x-internal-secret": SECRET } });
  w.org = (id = ME) => w.db.orgs.find((o) => o.id === id);
  return w;
}
const sub = (id, customer, price = STARTER, status = "active") => ({ id, customer, status, items: { data: [{ price: { id: price } }] } });
const paid = (more = {}) => [home(ME, { home_plan: "starter", stripe_customer_id: "cus", stripe_subscription_id: "sub1", ...more }), home(OTHER)];
let w, r;

// Who can do what
w = world(); r = await w.close({ as: null }); ok(r.status === 401 && w.org().account_status === "active", "nobody signed in: refused");
w = world(); r = await w.close({ as: "stranger" }); ok(r.status === 401, "a bad sign-in: refused");
w = world(); r = await w.call({ action: "close" }); ok(r.status === 400 && w.org().account_status === "active", "without CLOSE: refused");
w = world(); r = await w.call({ action: "close", confirm: "CLOSE", org_id: OTHER, id: OTHER, user_id: OTHER }); ok(r.ok && w.org(OTHER).account_status === "active" && w.org().account_status === "closed", "naming someone else's home still closes only your own");
w = world({ orgs: [home(ME, { owner_id: OTHER }), home(OTHER)] }); r = await w.close(); ok(r.status === 404 && w.org().account_status === "active", "a home owned by someone else: refused");
w = world({ orgs: [home(ME, { kind: "org" })] }); r = await w.close(); ok(r.status === 404, "not a household: refused");
w = world({ url: "https://ldmmphwivnnboyhlxipl.supabase.co" }); r = await w.close(); ok(r.status === 403 && w.org().account_status === "active", "does nothing on the schools project");
w = world({ url: "https://ldmmphwivnnboyhlxipl.supabase.co", orgs: [closed(ME, -1)] }); r = await w.purge(); ok(r.status === 403 && w.org(), "and removes nothing there");
w = world(); r = await w.call({ action: "hard_delete" }); ok(r.status === 400, "an unknown action: refused");

// Closing
w = world(); r = await w.close(); const days = (new Date(w.org().deletion_scheduled_at) - Date.now()) / 86400000;
ok(r.ok && w.org().account_status === "closed" && days > 28.9 && days <= 29, "closes with a 29-day hold", days);
ok(w.users.includes(ME) && w.photos["item-photos"].includes("me/p0.jpg"), "nothing is deleted yet"); ok(w.stripe.length === 0, "a free home never contacts Stripe");
ok(w.org().inventory_share_token === null && w.db.storage_locations.find((b) => b.org_id === ME).share_token === null && w.db.storage_locations.find((b) => b.org_id === OTHER).share_token === "t", "own public links stop, nobody else's");
ok(!w.db.org_members.some((m) => m.user_id === ME) && w.db.org_members.some((m) => m.org_id === ME), "leaves shared homes; own guests are kept for a reopen");
ok(w.mail[0].to[0] === "me@signin" && /Reopen my account/.test(w.mail[0].html), "tells the person how to undo it");
const first = w.org().deletion_scheduled_at; r = await w.close(); ok(r.ok && r.already && w.org().deletion_scheduled_at === first && w.mail.length === 2, "closing twice changes nothing");

// Paid plans
w = world({ orgs: paid(), subs: { sub1: sub("sub1", "cus") } }); r = await w.close(); ok(r.ok && w.subs.sub1.status === "canceled" && w.org().home_plan === "free" && !w.org().stripe_subscription_id, "a yearly plan is canceled");
ok(w.order[0] === "cancel sub1", "and before anything else", w.order);
for (const [what, opts] of [["Stripe is down", { stripeDown: true }], ["the cancel fails", { cancelFails: true }], ["there is no Stripe key", { key: "" }]]) {
  w = world({ orgs: paid(), subs: { sub1: sub("sub1", "cus") }, ...opts }); r = await w.close(); ok(r.status === 502 && w.org().account_status === "active" && w.org().inventory_share_token === "tok" && w.org().home_plan === "starter", what + ": the account stays open, and says so");
}
w = world({ orgs: paid({ stripe_subscription_id: null }), subs: { m: sub("m", "cus", "price_1Us4raBRkceXoRsJBdDiCYMs") } }); r = await w.close(); ok(r.ok && w.subs.m.status === "canceled" && !/yearly/.test(w.mail[0].html), "so is a monthly plan");
w = world({ orgs: paid(), subs: { sub1: sub("sub1", "cus", STARTER, "canceled") } }); r = await w.close(); ok(r.ok, "already canceled: closes");
w = world({ orgs: paid() }); r = await w.close(); ok(r.ok, "Stripe no longer knows it: closes");
w = world({ orgs: paid({ stripe_subscription_id: null }), subs: { s2: sub("s2", "cus", STARTER, "past_due"), school: sub("school", "cus", "price_school"), else: sub("else", "cus9") } }); r = await w.close();
ok(r.ok && w.subs.s2.status === "canceled", "finds a BinTrove plan the home didn't record"); ok(w.subs.school.status === "active" && w.subs.else.status === "active", "never touches a school subscription or another customer");
w = world({ orgs: [home(ME, { home_plan: "home_plus" })] }); await w.close(); ok(w.org().home_plan === "home_plus", "a gifted plan is kept for a reopen");
w = world({ orgs: [home(ME, { home_plan: "move", stripe_customer_id: "cus" })] }); await w.close(); ok(w.org().home_plan === "move", "so is a Move pass");
w = world({ breakOn: "orgs.update" }); r = await w.close(); ok(r.status === 500 && w.org().account_status === "active", "a failed save says the account is still open");

// Reopening
w = world({ orgs: [closed(ME, 5), home(OTHER)] }); r = await w.call({ action: "reopen" }); ok(r.ok && w.org().account_status === "active" && !w.org().deleted_at && !w.org().deletion_scheduled_at, "reopens during the hold");
r = await w.purge(); ok(r.due === 0 && w.org(), "and the job then leaves it alone");
w = world({ orgs: [closed(ME, 5, { account_status: "removing" })] }); r = await w.call({ action: "reopen" }); ok(r.status === 409 && w.org().account_status === "removing", "not once removal has started");
w = world({ orgs: [closed(ME, 5, { closed_by: "admin" })] }); r = await w.call({ action: "reopen" }); ok(r.status === 409, "not when we closed it");

// The daily job
const due = () => [closed(ME, -1), closed("me2", 3), home(OTHER), closed("admin-closed", -1, { closed_by: "admin" }), closed("odd", -1, { owner_id: OTHER }), closed("school", -1, { kind: "org" }), home("active-past", { deletion_scheduled_at: ago(1), closed_by: "owner" })];
for (const [what, headers] of [["no secret", {}], ["a wrong secret", { "x-internal-secret": "x".repeat(40) }]]) { w = world({ orgs: due() }); r = await w.call({ action: "purge" }, { headers }); ok(r.status === 401 && w.org(), "the job with " + what + ": refused, even signed in"); }
w = world({ orgs: due(), secret: "" }); r = await w.call({ action: "purge" }, { as: null }); ok(r.status === 401 && w.org(), "the job with no secret set up: refused");
w = world({ orgs: due() }); r = await w.purge({ dry_run: true }); ok(r.due === 1 && w.org() && w.order.length === 0, "a dry run counts one and changes nothing", r);
r = await w.purge(); ok(r.ok && r.removed === 1 && !w.org() && !w.users.includes(ME), "removes the account whose hold is over");
ok(w.db.orgs.length === 6 && w.users.length === 6, "and no other", w.db.orgs.map((o) => o.id)); ok(!Object.values(w.photos).flat().some((p) => p.startsWith("me/")), "with every photo, folders included");
ok(w.photos["item-photos"].includes("me2/keep.jpg") && w.photos["item-photos"].includes("me2/p0.jpg"), "but not a home whose id starts the same way"); ok(!w.db.ai_scan_log.some((l) => l.org_id === ME) && w.db.ai_scan_log.length === 6, "and its scan records");
ok(w.order.indexOf("photos item-photos") < w.order.indexOf("user me") && w.order[0] === "orgs:removing", "photos go before the sign-in, so a failure can be retried", w.order);
w = world({ orgs: [closed("big", -1)] }); r = await w.purge(); ok(r.removed === 1 && !w.photos["item-photos"].some((p) => p.startsWith("big/")), "2,300 photos are all removed");
for (const b of ["photos", "user", "ai_scan_log.delete"]) { w = world({ orgs: [closed(ME, -1), closed("me2", -2)], breakOn: b }); r = await w.purge(); ok(!r.ok && r.failed === 2 && w.org()?.account_status === "removing" && w.users.includes(ME) && w.mail.length === 1, b + " fails: the home is kept for tomorrow, and we're told"); }
w = world({ orgs: [closed(ME, -1, { account_status: "removing" })] }); r = await w.purge(); ok(r.removed === 1, "tomorrow's run finishes it");
w = world({ orgs: [closed(ME, -1)], beforeClaim: (x) => Object.assign(x.org(), { account_status: "active", deletion_scheduled_at: null }) }); r = await w.purge(); ok(r.removed === 0 && w.org().account_status === "active" && w.photos["item-photos"].includes("me/p0.jpg"), "reopened at the last second: nothing is removed");
w = world({ orgs: [closed(ME, -1, { stripe_customer_id: "cus" })], subs: { late: sub("late", "cus") }, stripeDown: true }); r = await w.purge(); ok(r.failed === 1 && w.org() && w.photos["item-photos"].includes("me/p0.jpg"), "a plan it can't check: nothing is removed");

console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

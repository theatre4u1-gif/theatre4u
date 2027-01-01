// Auto-categorize (every site) and Invoices, using the real sort-items and list-invoices code with the
// database, Stripe and the category helper faked. Nothing is contacted. Usage: node tests/bintrove/sort-items.check.mjs
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
let pass = 0, failed = 0;
const ok = (c, m, extra) => { console.log((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : " " + JSON.stringify(extra))); c ? pass++ : failed++; };
const load = (fn) => transformSync(readFileSync(`supabase/functions/${fn}/index.ts`, "utf8").replace(/^import .*createClient.*$/m, ""), { loader: "ts" }).code;
const HOME = "https://mdwuholylehviwezmadf.supabase.co", SCHOOLS = "https://ldmmphwivnnboyhlxipl.supabase.co";

function world(fn, { orgs = [{ id: "me", owner_id: "me" }, { id: "friend", owner_id: "friend" }, { id: "stranger", owner_id: "stranger" }], url = HOME, log = [], answer = '{"1":"tools","2":"kitchen"}', aiStatus = 200, setting, invoices = [], stripeStatus = 200, breakOn, member = [] } = {}) {
  const w = { sent: [], db: { orgs, ai_scan_log: log, app_settings: setting ? [{ key: "ai_scan", value: setting }] : [],
    items: [{ id: "a", org_id: "me", name: "Hammer", notes: "", category: "other" }, { id: "n", org_id: "me", name: "Wrench", notes: "", category: null }, { id: "c", org_id: "me", name: "Heirloom", notes: "", category: "keepsakes" }, { id: "b", org_id: "me", name: "Pan", notes: "cast iron", category: "" }, { id: "f", org_id: "friend", name: "Tent", notes: "", category: "other" }, { id: "s", org_id: "stranger", name: "Secret", notes: "", category: "other" }] } };
  const from = (t, who) => {
    const tests = who ? [(r) => r.org_id === who || (who === "me" && (r.org_id === "friend" || member.includes(r.org_id)))] : [];
    let head = false; // "tests" starts with what the database lets this person see
    const run = () => { if (breakOn === t) return { data: null, count: null, error: { message: "boom" } }; const hit = w.db[t].filter((r) => tests.every((f) => f(r))); return { data: head ? null : structuredClone(hit), count: hit.length, error: null }; };
    const q = { select: (_c, o) => { head = !!o?.head; return q; }, eq: (k, v) => { tests.push((r) => r[k] === v); return q; }, in: (k, v) => { tests.push((r) => v.includes(r[k])); return q; }, or: (f) => { if (f !== "category.is.null,category.eq.,category.eq.other") throw new Error(f); tests.push((r) => !r.category || r.category === "other"); return q; }, gte: (k, v) => { tests.push((r) => r[k] >= v); return q; },
      insert: async (row) => { w.db[t].push({ created_at: new Date().toISOString(), ...row }); return { error: null }; },
      update: () => { throw new Error("must not write"); }, delete: () => { throw new Error("must not write"); },
      maybeSingle: async () => { const { data, error } = run(); return { data: data?.[0] ?? null, error }; }, then: (y, n) => Promise.resolve(run()).then(y, n) };
    return q;
  };
  const client = { from: (t) => { if (t === "items") throw new Error("items must be read with the person's own access"); return from(t); }, rpc: async (n, { p_user }) => ({ data: n === "shared_homes_for" && p_user === "me" ? ["friend"] : [] }), auth: { getUser: async (t) => t === "bad" ? { data: { user: null }, error: {} } : { data: { user: { id: t } } } } };
  const fakeFetch = async (u, o = {}) => { w.sent.push([u, o.body ? JSON.parse(o.body) : null]);
    return u.includes("stripe") ? new Response(JSON.stringify({ data: invoices }), { status: stripeStatus }) : new Response(JSON.stringify({ content: [{ text: answer }] }), { status: aiStatus }); };
  let handler; const env = { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: "k", SUPABASE_ANON_KEY: "anon", ANTHROPIC_API_KEY: "a", STRIPE_SECRET_KEY: "s" };
  new Function("Deno", "createClient", "fetch", "console", load(fn))({ env: { get: (k) => env[k] }, serve: (h) => { handler = h; } }, (_u, key, o) => key === "k" ? client : { from: (t) => from(t, o.global.headers.Authorization.slice(7)), rpc: async (n, a) => ({ data: n === "is_org_member" && member.includes(a.p_org_id) }) }, fakeFetch, { log() {}, error() {} });
  w.call = async (body, as = "me") => { const r = await handler(new Request("https://x/", { method: "POST", headers: as ? { Authorization: "Bearer " + as } : {}, body: JSON.stringify(body) })); return { status: r.status, ...(await r.json()) }; };
  return w;
}
const CATS = ["tools", "kitchen", "keepsakes", "other"].map((id) => ({ id, label: id }));
const sort = (o) => { const w = world("sort-items", o), call = w.call; w.call = (b, as) => call({ categories: CATS, ...b }, as); return w; };
let w, r;

w = sort(); r = await w.call({ ids: ["a", "b"] }); ok(r.categories.a === "tools" && r.categories.b === "kitchen", "suggests a category for each item", r);
ok(w.db.ai_scan_log.length === 1 && w.db.ai_scan_log[0].status !== "ok", "doesn't use up a photo scan", w.db.ai_scan_log);
w = sort(); r = await w.call({ ids: ["a"] }, null); ok(r.status === 401 && !w.sent.length, "nobody signed in: refused");
w = sort(); r = await w.call({ ids: ["a"] }, "bad"); ok(r.status === 401 && !w.sent.length, "a bad sign-in: refused");
w = sort(); r = await w.call({ ids: ["s", "f"] }); ok(!w.sent.length && !Object.keys(r.categories).length, "other people's items are never read or sent", r);
w = sort(); r = await w.call({ ids: ["a", "s"], org_id: "me" }); ok(!JSON.stringify(w.sent).includes("Secret") && !r.categories.s, "mixed in with your own, theirs are left out");
w = sort(); r = await w.call({ ids: ["s"], org_id: "stranger" }); ok(r.status === 403 && !w.sent.length, "someone else's home: refused");
w = sort(); r = await w.call({ ids: ["f"], org_id: "friend" }); ok(r.categories.f === "tools", "a home shared with you works", r);
w = sort({ orgs: [{ id: "me", owner_id: "me", account_status: "closed" }] }); r = await w.call({ ids: ["a"] }); ok(r.status === 403 && !w.sent.length, "a closed account: refused");
w = sort(); r = await w.call({ ids: ["c"] }); ok(!w.sent.length && !Object.keys(r.categories).length, "an item with a chosen category is never read or sent", r);
w = sort({ answer: '{"1":"tools","2":"tools","3":"tools"}' }); r = await w.call({ ids: ["c", "a", "n"] }); ok(!r.categories.c && r.categories.a && r.categories.n && !JSON.stringify(w.sent).includes("Heirloom"), "mixed in with others, it is left out", r);
w = sort({ url: SCHOOLS }); r = await w.call({ ids: ["a"] }); ok(r.categories.a === "tools" && w.db.ai_scan_log[0].brand === "school", "works on the schools project too", r);
w = sort({ url: SCHOOLS, member: ["stranger"] }); r = await w.call({ ids: ["s"], org_id: "stranger" }); ok(r.categories.s === "tools", "for a school you belong to", r);
w = sort({ url: SCHOOLS }); r = await w.call({ ids: ["s"], org_id: "stranger" }); ok(r.status === 403 && !w.sent.length, "and not for one you don't");
w = sort({ url: SCHOOLS }); r = await w.call({ ids: ["f"], org_id: "friend" }); ok(r.status === 403 && !w.sent.length, "BinTrove sharing means nothing there");
const renamed = [{ id: "me", owner_id: "me", category_labels: { "theatre:other": "Puppets" } }];
w = sort({ url: SCHOOLS, orgs: renamed }); r = await w.call({ ids: ["a", "n"], vertical: "theatre" }); ok(!r.categories.a && r.categories.n === "tools" && r.other_renamed === true && !JSON.stringify(w.sent).includes("Hammer"), "where Other was renamed, what's in it was put there on purpose", r);
w = sort({ url: SCHOOLS, orgs: renamed }); r = await w.call({ ids: ["a"], vertical: "music" }); ok(r.categories.a === "tools" && r.other_renamed === false, "but only in that department", r);
w = sort({ url: SCHOOLS }); w.db.items.find((i) => i.id === "a").vertical = "music"; r = await w.call({ ids: ["a", "n"], vertical: "theatre" }); ok(!r.categories.a && r.categories.n === "tools", "another department's item isn't sorted with this one's categories", r);
w = sort(); r = await w.call({ ids: ["a"], categories: [] }); ok(r.status === 400 && !w.sent.length, "no categories to choose from: refused");
w = sort({ setting: { enabled: false } }); r = await w.call({ ids: ["a"] }); ok(r.status === 503 && !w.sent.length, "the off switch works");
const busy = (n, h) => [...Array(n)].map(() => ({ org_id: "me", mode: "sort", created_at: new Date(Date.now() - h * 3600000).toISOString() }));
w = sort({ log: busy(40, 1) }); r = await w.call({ ids: ["a"] }); ok(r.status === 429 && !w.sent.length, "a daily limit");
w = sort({ log: busy(40, 25) }); r = await w.call({ ids: ["a"] }); ok(r.status === 200, "that resets");
w = sort({ breakOn: "ai_scan_log" }); r = await w.call({ ids: ["a"] }); ok(r.status === 500 && !w.sent.length, "can't check the limit: stops");
w = sort({ breakOn: "items" }); r = await w.call({ ids: ["a"] }); ok(r.status === 500 && !r.categories, "can't read the items: says so");
w = sort({ answer: '```json\n{"1":"weapons","2":"kitchen","9":"tools","toString":"x"}\n```' }); r = await w.call({ ids: ["a", "b"] }); ok(JSON.stringify(r.categories) === '{"b":"kitchen"}', "made-up categories are dropped", r);
w = sort({ answer: '{"1":"constructor"}' }); r = await w.call({ ids: ["a"] }); ok(!r.categories.a, "even odd ones");
w = sort({ answer: "Sorry, I can't." }); r = await w.call({ ids: ["a"] }); ok(r.status === 502 && !r.categories, "an unreadable answer is an error, not a success");
w = sort({ aiStatus: 529 }); r = await w.call({ ids: ["a"] }); ok(r.status === 502 && !r.categories && w.db.ai_scan_log.length === 1, "so is no answer");
w = sort(); r = await w.call({ ids: "a" }); ok(r.status === 400, "nothing picked: refused");
const inv = (o) => world("list-invoices", { orgs: [{ id: "me", owner_id: "me", stripe_customer_id: "cus_me" }, { id: "stranger", owner_id: "stranger", stripe_customer_id: "cus_x" }, { id: "free", owner_id: "free" }], ...o });
w = inv({ invoices: [{ id: "in_1", status: "paid", total: 3900, created: 1 }, { id: "in_2", status: "draft" }, { id: "in_3", status: "open", total: 5 }] }); r = await w.call({ org_id: "me" });
ok(r.invoices.length === 2 && r.invoices[0].paid && !r.invoices[1].paid && r.invoices[0].amount_cents === 3900, "Invoices: lists yours, paid ones marked paid", r);
ok(w.sent[0][0].includes("customer=cus_me"), "asks for your own payments only");
w = inv(); r = await w.call({ org_id: "stranger" }); ok(r.status === 403 && !w.sent.length, "Invoices: someone else's are refused");
w = inv(); r = await w.call({ org_id: "free" }, "free"); ok(r.invoices.length === 0 && !w.sent.length, "Invoices: never paid means an empty list");
w = inv({ stripeStatus: 500 }); r = await w.call({ org_id: "me" }); ok(r.status === 502 && !r.invoices, "Invoices: trouble is an error, not an empty list");
console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);

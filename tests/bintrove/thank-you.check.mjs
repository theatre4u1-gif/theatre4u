// Runs supabase/functions/thank-you-2026 with a faked database and faked Resend. node tests/bintrove/thank-you.check.mjs
import fs from "node:fs"; import os from "node:os"; import path from "node:path";
const src = fs.readFileSync(new URL("../../supabase/functions/thank-you-2026/index.ts", import.meta.url), "utf8")
  .replace(/import \{ createClient \}.*\n/, "const createClient = globalThis.fakeClient;\n");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ty-")); fs.writeFileSync(path.join(dir, "fn.ts"), src);
let pass = 0, fail = 0;
const ok = (n, c) => { c ? pass++ : fail++; if (!c) console.log("FAIL", n); };

const tok = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let n = 0;
const org = (o) => ({ id: "o" + ++n, email: `p${n}@school.org`, director_name: "Dana Lee", vertical: "theatre", signup_domain: "theatre4u.org", unsubscribe_token: tok(n), email_opt_out: false, account_status: "active", deleted_at: null, kind: null, org_type: null, is_internal: false, ...o });
const good = Array.from({ length: 1050 }, () => org({}));
const no = [{ email_opt_out: true }, { is_internal: true }, { account_status: "closed" }, { account_status: "deleted" }, { deleted_at: "x" }, { kind: "home" }, { org_type: "home" }, { vertical: "music" },
  { signup_domain: "www.artstracker.org" }, { email: "a@hbuhsd.edu" }, { email: "a@student.hbuhsd.edu" }, { email: "a@g.coppellisd.com" }, { email: "theatre4u1+x@gmail.com" }, { email: "rzickjr@gmail.com" }, { email: "hello@theatre4u.org" },
  { email: "a@b.orh" }, { email: "bad" }, { email: null }, { email: 'a"<b@c.org' }, { unsubscribe_token: null },
  { email: "kid1@gmail.com", owner_id: "u1" }, { email: "kid2@gmail.com" }, { email: "a@stu.x.org" }, { email: "a@students.x.k12.ca.us" }].map(org);
// Not students: has items, pays, is a teacher elsewhere, or uses a listed staff address.
const adults = [["crew"], ["house"], ["crew", "teacher"], ["crew"], ["crew"]].map((roles, i) => ({ roles, o: org([{ email: "items@gmail.com" }, { plan: "pro" }, {}, { email: "t@coppellisd.com" }, { email: "own@gmail.com" }][i]) }));
const members = [{ user_id: "u1", org_id: "else", role: "crew" }, { user_id: no.at(-3).id, org_id: "else", role: "house" }, { user_id: no.at(-3).id, org_id: no.at(-3).id, role: "owner" },
  ...adults.slice(0, 4).flatMap(({ roles, o }) => roles.map((role) => ({ user_id: o.id, org_id: "else", role }))), { user_id: adults[4].o.id, org_id: adults[4].o.id, role: "crew" }];
const filler = Array.from({ length: 1000 }, (_, i) => ({ user_id: "z" + i, org_id: "a", role: "owner" }));
const twice = [org({ email: "Same@x.org", director_name: "" }), org({ email: " same@x.org ", director_name: "kim" })];
const outTwin = [org({ email: "out@x.org", email_opt_out: true }), org({ email: "OUT@x.org" })];
const orgs = [...good, ...adults.map((a) => a.o), ...no, ...twice, ...outTwin];
let seq = new Map(), calls = [], mode = "ok", photo = true, membersDown = false;

globalThis.fakeClient = () => ({ storage: {}, from: (t) => {
  if (t === "orgs") { const q = { select: () => q, order: () => q, range: async (a, b) => ({ data: orgs.slice(a, b + 1), error: null }) }; return q; }
  if (t === "org_members") { const q = { select: () => q, order: () => q, range: async (a, b) => membersDown ? { data: null, error: { message: "x" } } : { data: [...filler, ...members].slice(a, b + 1), error: null } }; return q; }
  if (t === "items") return { select: () => ({ eq: async (_c, id) => ({ count: id === adults[0].o.id ? 3 : 0, error: null }) }) };
  return {
    select: () => ({ eq: () => ({ limit: async () => ({ data: [...seq.keys()].map((org_id) => ({ org_id })), error: null }) }) }),
    upsert: (rows, o) => { const fresh = []; for (const r of rows) { if (o.ignoreDuplicates && seq.has(r.org_id)) continue; seq.set(r.org_id, r); fresh.push(r); } const p = Promise.resolve({ error: null }); p.select = async () => ({ data: fresh, error: null }); return p; },
    update: (v) => ({ eq: () => ({ in: async (_c, ids) => { ids.forEach((i) => seq.set(i, { ...seq.get(i), ...v })); return { error: null }; } }) }),
  };
} });
let handler, now = 0;
Date.now = () => now;
globalThis.setTimeout = (f) => { queueMicrotask(f); return 0; };
globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: "https://ldmmphwivnnboyhlxipl.supabase.co", RESEND_API_KEY: "k", SUPABASE_SERVICE_ROLE_KEY: "s" })[k] }, serve: (h) => { handler = h; } };
globalThis.fetch = async (u, o) => {
  if (String(u).includes("/storage/")) return { ok: photo };
  const list = JSON.parse(o.body); calls.push({ list, headers: o.headers });
  if (mode === "down") return { ok: false, status: 500 };
  const errors = mode === "one bad" ? [{ index: 1, message: "x" }] : [];
  return { ok: true, json: async () => ({ data: list.filter((_, i) => !errors.some((e) => e.index === i)).map((m) => ({ id: "r-" + m.to[0] })), errors }) };
};
console.error = () => {};
const m = await import(path.join(dir, "fn.ts"));
const go = async (step, method = "POST") => { const r = await handler(new Request("https://x/", method === "POST" ? { method, body: JSON.stringify({ step }) } : { method })); return { status: r.status, body: await r.json() }; };
const reset = () => { seq = new Map(); calls = []; mode = "ok"; photo = true; };
const open = Date.parse("2027-01-01T02:00:30Z");

for (const t of ["2026-12-31T21:10:00Z", "2027-01-01T01:58:59Z", "2027-01-01T05:00:01Z", "2028-01-01T02:00:00Z"]) { now = Date.parse(t); const r = await go("send"); ok("closed " + t, r.status === 403 && !calls.length && !seq.size); }
now = open;
ok("GET refused", (await go("send", "GET")).status === 405 && !calls.length);
ok("unknown step", (await go("x")).status === 400 && !calls.length);
const c = await go("count"); ok("count sends nothing", c.body.ready === 1056 && !calls.length && !seq.size); ok("no address in answer", !JSON.stringify(c.body).includes("@"));
membersDown = true; ok("roles unreadable, no send", (await go("send")).status === 500 && !calls.length && !seq.size); membersDown = false;
photo = false; ok("no photo, no send", (await go("send")).status === 500 && !calls.length && !seq.size); photo = true;
let r = await go("send"); const all = calls.flatMap((x) => x.list);
ok("all sent", r.body.sent === 1056 && r.body.failed === 0 && all.length === 1056);
ok("one per address", new Set(all.map((x) => x.to[0])).size === 1056 && all.every((x) => x.to.length === 1));
ok("nobody excluded got one", !all.some((x) => /hbuhsd|g\.coppell|kid|theatre4u1|rzick|orh$|^out@/.test(x.to[0])) && !no.some((o) => o.email && all.some((x) => x.to[0] === o.email)));
ok("twin uses the named one", all.find((x) => x.to[0] === "same@x.org").text.startsWith("Hi Kim,"));
ok("own unsubscribe link", all.every((x) => { const o = orgs.find((y) => String(y.email).trim().toLowerCase() === x.to[0]); const t = x.html.match(/unsubscribe\/([0-9a-f-]+)"/)[1]; return x.headers["List-Unsubscribe"].includes(t) && x.text.includes(t) && (o.unsubscribe_token === t || x.to[0] === "same@x.org"); }));
ok("ids logged", [...seq.values()].every((s) => s.status === "sent" && s.resend_id));
calls = []; r = await go("send"); ok("second run sends none", r.body.sent === 0 && !calls.length);
reset(); const two = await Promise.all([go("send"), go("send")]); ok("two at once", two[0].body.sent + two[1].body.sent === 1056 && new Set(calls.flatMap((x) => x.list.map((y) => y.to[0]))).size === calls.flatMap((x) => x.list).length);
reset(); mode = "one bad"; r = await go("send"); const bad = [...seq.values()].filter((s) => s.status === "error").length;
ok("one bad address per group", r.body.failed === bad && bad === 22 && [...seq.values()].filter((s) => s.status === "sent").every((s) => s.resend_id === "r-" + String(orgs.find((o) => o.id === s.org_id).email).trim().toLowerCase()));
reset(); mode = "down"; r = await go("send"); ok("Resend down", r.body.sent === 0 && r.body.failed === 1056);
for (const [a, b] of [["Dana Lee", "Hi Dana,"], ["angela x", "Hi Angela,"], ["WILLIAM", "Hi William,"], ["C", "Hi,"], ["", "Hi,"], [null, "Hi,"], ["Mr. Smith", "Hi,"], ["Dr Smith", "Hi,"], ["Artstracker LLC", "Hi,"], ["<b>x", "Hi,"], ["Jo Ann", "Hi Jo,"], ["O'Neil", "Hi O'Neil,"], ["McKay", "Hi McKay,"]]) ok("greeting " + a, m.greeting(a) === b);
const sample = m.message({ org: "o", email: "a@b.org", hi: "Hi Dana,", unsub: "https://ldmmphwivnnboyhlxipl.supabase.co/functions/v1/unsubscribe/" + tok(1) });
if (process.argv[2]) fs.writeFileSync(process.argv[2], sample.html);
console.log(`${pass} passed, ${fail} failed`); process.exitCode = fail ? 1 : 0;

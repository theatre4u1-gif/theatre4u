// Students must not get program-owner emails; teachers and program owners must.
// Runs the real scheduler and sender code together, in memory. No database or email is contacted.
// Usage: node tests/emails/student-emails.check.mjs
import { build } from "esbuild";
async function bundle(slug) {
  const { outputFiles } = await build({ entryPoints: [`supabase/functions/${slug}/index.ts`], bundle: true, write: false, format: "esm", logLevel: "error",
    plugins: [{ name: "esm-sh", setup(b) {
      b.onResolve({ filter: /^https:/ }, a => ({ path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createClient = () => globalThis.fakeDb;" }));
    } }] });
  let handler; globalThis.Deno = { env: { get: k => k === "SUPABASE_URL" ? "https://db" : "x" }, serve: f => { handler = f; } };
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
  return handler;
}
let db, mails, broken;
globalThis.fakeDb = { from(table) {
  const tests = []; let row, count = false;
  const run = () => {
    if (broken === table) return { data: null, count: null, error: { message: "down" } };
    if (row) { db[table].push({ sent_at: new Date().toISOString(), ...row }); return { error: null }; }
    const hit = (db[table] || []).filter(r => tests.every(t => t(r)));
    return { data: hit, count: count ? hit.length : null, error: null };
  };
  const q = { select(_, o) { count = !!o?.count; return q; }, insert(r) { row = r; return q; }, update: () => q, order: () => q, or: () => q,
    eq(c, v) { tests.push(r => r[c] === v); return q; }, neq(c, v) { tests.push(r => r[c] !== v); return q; }, is(c, v) { tests.push(r => (r[c] ?? null) === v); return q; },
    in(c, v) { tests.push(r => v.includes(r[c])); return q; }, gte(c, v) { tests.push(r => r[c] >= v); return q; }, lte(c, v) { tests.push(r => r[c] <= v); return q; },
    not: () => q, gt: () => q, single: async () => ({ ...run(), data: run().data?.[0] ?? null }), maybeSingle: async () => ({ data: run().data?.[0] ?? null }),
    then: (a, b) => Promise.resolve(run()).then(a, b) };
  return q;
} };
const sender = await bundle("send-sequence-email"), scheduler = await bundle("email-sequence-scheduler");
let onWait; const realTimeout = globalThis.setTimeout; globalThis.setTimeout = f => { onWait?.(); return realTimeout(f, 0); };
globalThis.fetch = async (u, o) => {
  if (String(u).includes("resend.com")) { mails.push(JSON.parse(o.body)); return new Response('{"id":"r1"}'); }
  return sender(new Request(u, o));
};
const ago = d => new Date(Date.now() - d * 864e5).toISOString();
function set(email, { days = 20, roles = [], items = 0, plan = "free", vertical = "theatre", sent = [1, 2, 3, 4], leads = [] } = {}) {
  broken = null; onWait = null; mails = [];
  db = { orgs: [{ id: "o", name: "Org", email, created_at: ago(days), plan, vertical, owner_id: "o", account_status: "active", deleted_at: null, email_opt_out: false, unsubscribe_token: "t" }],
    org_members: roles.map((role, i) => ({ user_id: "o", org_id: "host" + i, role })), items: Array.from({ length: items }, () => ({ id: "i", org_id: "o" })),
    email_sequence: sent.map(n => ({ org_id: "o", email_num: n, sent_at: ago(1) })), email_monthly_log: [], beta_leads: leads };
}
const daily = async () => { mails = []; await scheduler(new Request("http://x", { method: "POST" })); return mails.length; };
const one = async body => { mails = []; const r = await sender(new Request("http://x", { method: "POST", body: JSON.stringify({ org_id: "o", ...body }) })); return [r.status, mails.length]; };
let fails = 0; const is = (m, a, b) => { const ok = JSON.stringify(a) === JSON.stringify(b); console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : `  got ${JSON.stringify(a)}`)); if (!ok) fails++; };

for (const e of ["a@student.hbuhsd.edu", "a@Student.HBUHSD.edu", "a@students.example.org", "a@stu.example.k12.ca.us", "a@mail.student.example.edu", "a@g.coppellisd.com"]) { set(e); is(`student address ${e}: no follow-up`, await daily(), 0); }
set("kid@gmail.com", { roles: ["crew"] }); is("joined as crew, empty account, any address: no follow-up", await daily(), 0);
set("kid@gmail.com", { roles: ["house", "crew"] }); is("house and crew only: no follow-up", await daily(), 0);
set("owner@example.org"); is("program owner: gets the follow-up", await daily(), 1);
is("  and it is the funding tracker one", mails[0].subject, "The funding tracker that does your paperwork for you");
set("teacher@hbuhsd.edu", { roles: ["crew"] }); is("HBUHSD staff who joined with the crew code: still gets it", await daily(), 1);
set("teacher@example.org", { roles: ["crew", "coordinator"] }); is("coordinator who is also crew: still gets it", await daily(), 1);
set("teacher@example.org", { roles: ["director"] }); is("invited director: still gets it", await daily(), 1);
set("owner@example.org", { roles: ["crew"], items: 3 }); is("crew elsewhere but has items of their own: still gets it", await daily(), 1);
set("owner@example.org", { roles: ["crew"], plan: "pro" }); is("crew elsewhere but pays for a plan: still gets it", await daily(), 1);
for (const e of ["a@studentaffairs.edu", "a@stu.edu", "a@costumestudent.com", "a@studio.example.com"]) { set(e); is(`${e} is not a student address`, await daily(), 1); }
set("owner@example.org", { sent: [] }); is("overdue emails go one a day, not all at once", [await daily(), await daily()], [1, 1]);
set("kid@gmail.com", { roles: ["crew"], days: 60 }); is("monthly: student skipped", await daily(), 0);
is("  and marked, so not retried for 28 days", db.email_monthly_log.map(r => r.status), ["skipped_student"]);
set("owner@example.org", { days: 60 }); is("monthly: program owner still gets it", await daily(), 1);
set("kid@student.hbuhsd.edu", { sent: [] }); is("welcome: student address gets none", await one({ email_num: 1 }), [200, 0]);
set("kid@gmail.com", { sent: [] }); onWait = () => { db.org_members = [{ user_id: "o", org_id: "host", role: "crew" }]; };
is("welcome: join lands just after sign-up, none sent", await one({ email_num: 1 }), [200, 0]);
set("owner@example.org", { sent: [] }); is("welcome: program owner still gets it", await one({ email_num: 1 }), [200, 1]);
set("home@example.com", { sent: [], vertical: "home", roles: ["crew"] }); is("BinTrove home: unaffected", await one({ email_num: 1 }), [200, 1]);
set("kid@gmail.com", { roles: ["crew"] }); broken = "org_members"; is("roles can't be read: nothing sent", (await one({ email_num: 5 }))[1], 0);
set("x@y.org", { days: 99 }); is("beta lead with a student address: no email", (await one({ email_num: 0, lead_email: "a@student.hbuhsd.edu" }))[1], 0);
console.log(fails ? `${fails} FAILED` : "ALL PASSED"); process.exit(fails ? 1 : 0);

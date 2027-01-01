// Runs the real reconcile-stripe code against a made-up Stripe and an in-memory database. Contacts nothing.
import { build } from "esbuild";
export async function loadReconcile(stripe, tables) {
  const { outputFiles } = await build({ entryPoints: ["supabase/functions/reconcile-stripe/index.ts"], bundle: true, write: false, format: "esm", logLevel: "error",
    plugins: [{ name: "jsr", setup(b) {
      b.onResolve({ filter: /^jsr:/ }, a => ({ path: a.path, namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export const createClient = () => globalThis.fakeDb;" }));
    } }] });
  const state = { mails: [], broken: null, calls: 0 };
  globalThis.fakeDb = { from(name) {
    const t = (tables[name] ??= []), tests = []; let patch, put, conflict, max = 1000, span;
    const run = () => {
      if (put) { for (const r of [put].flat()) { const old = t.find(x => x[conflict] === r[conflict]); if (old) Object.assign(old, r); else t.push({ payout_id: null, ...r }); } return { data: null, error: null }; }
      let hit = t.filter(r => tests.every(f => f(r)));
      if (patch) { hit.forEach(r => Object.assign(r, patch)); return { data: null, error: null }; }
      if (span) hit = hit.slice(span[0], span[1] + 1);
      return { data: structuredClone(hit.slice(0, max)), error: null };
    };
    const where = f => (tests.push(f), q);
    const q = { select: () => q, order: () => q, update: p => (patch = p, q), upsert: (p, o) => (put = p, conflict = o.onConflict, q),
      eq: (c, v) => where(r => r[c] === v), in: (c, v) => where(r => v.includes(r[c])), is: (c, v) => where(r => (r[c] ?? null) === v), not: (c, _o, v) => where(r => (r[c] ?? null) !== v),
      gte: (c, v) => where(r => Date.parse(r[c]) >= Date.parse(v)), lte: (c, v) => where(r => Date.parse(r[c]) <= Date.parse(v)),
      limit: n => (max = n, q), range: (a, b) => (span = [a, b], q), then: (a, b) => Promise.resolve(run()).then(a, b) };
    return q;
  } };
  globalThis.fetch = async (u, o) => {
    const url = new URL(u);
    if (url.host === "api.resend.com") { state.mails.push(JSON.parse(o.body)); return new Response("{}"); }
    state.calls++;
    const what = url.pathname.replace("/v1/", ""), p = url.searchParams;
    if (state.broken === what) return new Response(JSON.stringify({ error: { message: "Stripe is down" } }), { status: 500 });
    let list = stripe[what] ?? [];
    if (p.get("payout")) list = list.filter(t => t.in_payout === p.get("payout"));
    if (p.get("payment_intent")) list = list.filter(s => s.payment_intent === p.get("payment_intent"));
    if (p.get("created[gte]")) list = list.filter(x => x.created >= +p.get("created[gte]"));
    const from = p.get("starting_after") ? list.findIndex(x => x.id === p.get("starting_after")) + 1 : 0, size = state.page ?? +p.get("limit");
    return new Response(JSON.stringify({ data: list.slice(from, from + size), has_more: from + size < list.length }));
  };
  let handler;
  globalThis.Deno = { env: { get: k => ({ SUPABASE_URL: "x", SUPABASE_SERVICE_ROLE_KEY: "x", STRIPE_SECRET_KEY: "x", RESEND_API_KEY: "x" })[k] }, serve: f => { handler = f; } };
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].text).toString("base64"));
  const log = console.log, err = console.error;
  state.run = async () => { state.mails = []; console.log = console.error = () => {}; try { const r = await handler(new Request("http://x")); return { status: r.status, text: await r.text() }; } finally { console.log = log; console.error = err; } };
  return state;
}

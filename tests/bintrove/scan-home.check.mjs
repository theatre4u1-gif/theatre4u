// Which home a photo scan is charged to, using the real scan-item code with everything outside it faked.
// Nothing is contacted. Usage: node tests/bintrove/scan-home.check.mjs
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
const ME = "me", SHARED = "shared-home", STRANGER = "stranger-home";
let handler, logged, asked, rpcResult;
const table = (name) => {
  const q = { select: () => q, eq: (k, v) => { if (name === "orgs") asked.push(v); return q; }, gte: () => q, maybeSingle: async () => ({ data: name === "orgs" ? { home_plan: "home", vertical: "home" } : null }),
    insert: async (r) => { logged.push(r); return {}; }, then: (ok) => ok({ count: 0, data: [] }) };
  return q;
};
const client = { auth: { getUser: async () => ({ data: { user: { id: ME } } }) }, from: table, rpc: async (fn, a) => (fn === "shared_homes_for" && a.p_user === ME ? rpcResult : { data: null, error: {} }) };
const src = readFileSync("supabase/functions/scan-item/index.ts", "utf8").replace(/^import .*createClient.*$/m, "");
const js = transformSync(src, { loader: "ts" }).code;
const Deno = { env: { get: () => "x" }, serve: (h) => { handler = h; } };
const fakeFetch = async () => new Response(JSON.stringify({ content: [{ text: '{"name":"Lamp","category":"decor","condition":"Good"}' }] }));
new Function("Deno", "createClient", "fetch", js)(Deno, () => client, fakeFetch);
let failed = 0;
for (const [what, org_id, rpc, want] of [
  ["no home named (today's apps)", undefined, { data: [SHARED] }, ME],
  ["their own home", ME, { data: [SHARED] }, ME],
  ["a home shared with them", SHARED, { data: [SHARED] }, SHARED],
  ["a stranger's home", STRANGER, { data: [SHARED] }, ME],
  ["a stranger's home, nothing shared", STRANGER, { data: [] }, ME],
  ["the schools project, without the function", SHARED, { data: null, error: { message: "no function" } }, ME],
  ["junk instead of an id", { a: 1 }, { data: [SHARED] }, ME],
]) {
  logged = []; asked = []; rpcResult = rpc;
  const res = await handler(new Request("https://x/", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ url: "https://x/a.jpg", vertical: "home", org_id }) }));
  const good = res.status === 200 && asked.every((o) => o === want) && asked.length > 0 && logged.length === 1 && logged[0].org_id === want;
  console.log((good ? "PASS  " : "FAIL  ") + what + " → " + want + (good ? "" : " " + JSON.stringify({ s: res.status, asked, logged })));
  if (!good) failed++;
}
process.exit(failed ? 1 : 0);

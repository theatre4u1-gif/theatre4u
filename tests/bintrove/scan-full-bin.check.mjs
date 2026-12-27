// A very full bin, and every way a photo scan can fail, using the real scan-item code with everything
// outside it faked. Nothing is contacted. Usage: node tests/bintrove/scan-full-bin.check.mjs
import { readFileSync } from "node:fs";
import { transformSync } from "esbuild";
let handler, logged, sent, reply;
const table = (name) => {
  const q = { select: () => q, eq: () => q, gte: () => q, maybeSingle: async () => ({ data: name === "orgs" ? { home_plan: "free", vertical: "home" } : null }),
    insert: async (r) => { logged.push(r); return {}; }, then: (ok) => ok({ count: 0, data: [] }) };
  return q;
};
const client = { auth: { getUser: async () => ({ data: { user: { id: "me" } } }) }, from: table, rpc: async () => ({ data: [] }) };
const src = readFileSync("supabase/functions/scan-item/index.ts", "utf8").replace(/^import .*createClient.*$/m, "");
const Deno = { env: { get: () => "x" }, serve: (h) => { handler = h; } };
const fakeFetch = async (_u, o) => { sent = JSON.parse(o.body); return reply(); };
new Function("Deno", "createClient", "fetch", "console", transformSync(src, { loader: "ts" }).code)(Deno, () => client, fakeFetch, { ...console, error() {} });

const item = (i) => ({ name: `Ornament "${i}" {red}`, category: "holiday", condition: "Good", quantity: 1, est_value: 5, notes: "glass, [boxed]", confidence: "high", box: [0.1, 0.2, 0.3, 0.4] });
const list = (n) => JSON.stringify({ items: Array.from({ length: n }, (_, i) => item(i + 1)) }, null, 2);
const ai = (text, stop_reason = "end_turn") => () => new Response(JSON.stringify({ stop_reason, content: [{ text }] }));
const half = list(20).slice(0, list(20).indexOf('Ornament \\"16\\"') + 4); // stops inside the 16th entry
let failed = 0;
for (const [what, mode, r, want] of [
  ["13 items", "batch", ai(list(13)), { status: 200, items: 13, log: "ok" }],
  ["reply cut off in the 16th item", "batch", ai(half, "max_tokens"), { status: 200, items: 15, partial: true, log: "ok" }],
  ["more than 20 items", "batch", ai(list(24)), { status: 200, items: 20, partial: true, log: "ok" }],
  ["wrapped in ```json", "batch", ai("```json\n" + list(3) + "\n```"), { status: 200, items: 3, log: "ok" }],
  ["cut off before the first item ends", "batch", ai('{"items":[{"name":"Tr', "max_tokens"), { status: 502, log: "error:cut_off" }],
  ["a sentence instead of a list", "batch", ai("Sorry, I can't tell."), { status: 502, log: "error:unreadable_reply" }],
  ["an empty list", "batch", ai('{"items":[]}'), { status: 502, log: "error:no_items_seen" }],
  ["the service says no", "batch", () => new Response("busy", { status: 529 }), { status: 502, log: "error:ai_http_529" }],
  ["the service can't be reached", "batch", () => { throw new Error("down"); }, { status: 502, log: "error:ai_unreachable" }],
  ["a garbled reply from the service", "batch", () => new Response("<html>oops"), { status: 500, log: "error:crash" }],
  ["one item", "single", ai(JSON.stringify(item(1))), { status: 200, log: "ok" }],
]) {
  logged = []; reply = r;
  const res = await handler(new Request("https://x/", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ url: "https://x/a.jpg", vertical: "home", mode }) }));
  const d = await res.json();
  const got = { status: res.status, items: d.suggestions?.length, partial: d.partial, log: logged.map((l) => l.status).join() };
  const good = Object.keys(got).every((k) => got[k] === want[k]) && (res.status === 200 || !!d.message) && logged[0].brand === "bintrove" && sent.max_tokens === (mode === "batch" ? 4000 : 300);
  console.log((good ? "PASS  " : "FAIL  ") + what + (good ? "" : " " + JSON.stringify({ got, want, max: sent.max_tokens })));
  if (!good) failed++;
}
process.exit(failed ? 1 : 0);

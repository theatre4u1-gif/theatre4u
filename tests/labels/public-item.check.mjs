// Scanning a pre-printed label must open the linked item. Runs the real public-item function against a
// fake database (no network, no real accounts). Usage: node tests/labels/public-item.check.mjs
import { readFileSync } from "node:fs";
import { transform } from "esbuild";
const A = "00000001-0000-4000-8000-000000000000", B = "00000002-0000-4000-8000-000000000000";
const db = {
  orgs: [{ id: A, name: "Program A", qr_privacy: "contact", label_prefix: "4TH-", email: "a@example.com" }, { id: B, name: "Program B", qr_privacy: "public", label_prefix: "BBBB" }],
  items: [{ id: "9f4s7huo3gi", org_id: A, name: "Hat", location: "Attic", display_id: "OVHS-PROP-1000", review_status: "approved" },
    { id: "pendingitem1", org_id: A, name: "Draft", location: "Attic", review_status: "pending" }, { id: "bitem000001", org_id: B, name: "Sword", location: "Bin 2", review_status: "approved" }],
  label_pool: [
    { code: "4TH--0001", legacy_code: "T4U-000001", org_id: A, item_id: "9f4s7huo3gi", status: "claimed" }, { code: "AAAA-0002", org_id: A, item_id: null, status: "assigned" },
    { code: "AAAA-0003", org_id: A, item_id: "deleteditem", status: "claimed" }, { code: "AAAA-0004", org_id: A, item_id: "pendingitem1", status: "claimed" },
    { code: "BBBB-0001", org_id: B, item_id: "bitem000001", status: "claimed" }, { code: "BBBB-0002", org_id: B, item_id: "9f4s7huo3gi", status: "claimed" }, { code: "T4U-000999", org_id: null, item_id: null, status: "available" }],
};
db.orgs[1].label_prefix = "OVHS"; db.items.push({ id: "xitem000001", org_id: B, name: "Item 1000", display_id: "OVHS-PROP-1000", review_status: "approved" });
globalThis.fetch = async (url) => {
  const u = new URL(url), t = u.pathname.split("/").pop();
  if (!db[t]) return new Response("[]", { status: 404 });
  let rows = db[t];
  for (const [k, v] of u.searchParams) {
    if (k === "or") { const alts = v.slice(1, -1).split(",").map((x) => x.split(".eq.")); rows = rows.filter((r) => alts.some(([c, w]) => r[c] === w)); }
    else if (/^(eq|ilike)\./.test(v)) rows = rows.filter((r) => String(r[k]) === v.replace(/^\w+\./, ""));
  }
  return Response.json(rows);
};
let handler; globalThis.Deno = { env: { get: () => "server-key" }, serve: (h) => { handler = h; } };
const src = readFileSync(new URL("../../supabase/functions/public-item/index.ts", import.meta.url), "utf8");
await import("data:text/javascript," + encodeURIComponent((await transform(src, { loader: "ts" })).code));
const scan = async (id) => { const r = await handler(new Request("https://x/?id=" + encodeURIComponent(id))); return { status: r.status, ...(await r.json()) }; };
let failed = 0;
const check = (ok, m, got) => { if (!ok) failed++; console.log((ok ? "PASS  " : "FAIL  ") + m + (ok ? "" : "  → " + JSON.stringify(got))); };
let r = await scan("BBBB-0001"); check(r.item?.name === "Sword" && r.access === "full", "a linked label opens its item", r);
r = await scan("T4U-000001"); check(r.item?.name === "Hat" && r.label_code === "4TH--0001", "a label printed with the older code opens its item", r);
check(r.access === "contact" && !("location" in r.item), "a stranger still sees only what the program allows", r);
r = await scan("4th--0001"); check(r.item?.name === "Hat", "lower case works, and so do unusual prefixes", r);
r = await scan("AAAA-0004"); check(r.access === "restricted" && !r.item.location, "an item awaiting approval stays restricted", r);
r = await scan("AAAA-0002"); check(r.pool_code && !r.item && r.org_id === A && r.org_name === "Program A" && r.label_code === "AAAA-0002", "a blank label says which program it belongs to", r);
r = await scan("AAAA-0003"); check(r.pool_code && !r.item, "a label whose item was deleted can be linked again", r);
r = await scan("BBBB-0002"); check(!r.item, "a label never opens another program's item", r);
r = await scan("T4U-000999"); check(r.pool_code && r.org_id === null, "a label with no program says so", r);
r = await scan("ZZZZ-0001"); check(r.status === 404 && !r.pool_code, "an unknown code is not found", r);
r = await scan("OVHS-PROP-1000"); check(r.item?.name === "Item 1000", "an item ID past 999 still opens its item", r);
r = await scan("9f4s7huo3gi"); check(r.item?.name === "Hat" && !r.pool_code, "ordinary item labels work as before", r);
r = await scan("AAAA-0002),id.eq.1"); check(r.status === 404, "odd characters never reach the lookup", r);
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);

// The website may say a pre-printed label is linked only when the database says so.
// Built site against a MOCKED backend (no real accounts).
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/labels/link-labels.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", SCHOOL = "22222222-2222-4222-8222-222222222222", REF = "ldmmphwivnnboyhlxipl";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), exp = Math.floor(Date.now() / 1000) + 86400;
const session = { access_token: b64({ alg: "HS256" }) + "." + b64({ sub: ME, role: "authenticated", exp }) + ".s", refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp,
  user: { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" } };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
let failed = 0;
const check = (c, m, extra) => { if (!c) failed++; console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : "  → " + JSON.stringify(extra))); };
const OK = { ok: true, code: "OVHS-0001" }, TAKEN = { ok: false, reason: "already_linked", error: "That label is already linked to another item. Unlink it first." };

async function open(browser, url, { host = "www.theatre4u.org", home = "/index.html", role = null, org = true, signedIn = true, link = OK, unlink = { ok: true }, labelOrg = SCHOOL, claimed = [] } = {}) {
  const calls = [], reply = { link, unlink };
  const program = { id: SCHOOL, name: "Ocean View", owner_id: role ? "someone-else" : ME, vertical: "theatre", verticals_enabled: ["theatre"], plan: "pro", org_type: "school", onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z" };
  const items = ["Hat", "Cape"].map((name, i) => ({ id: "shortid000" + i, name, org_id: SCHOOL, display_id: "OVHS-COST-00" + (i + 1), category: "costumes", location: "Rack", qty: 1, condition: "Good", mkt: "Not Listed", avail: "In Stock", tags: [], vertical: "theatre", review_status: "approved", added: "2026-11-01T00:00:00Z" }));
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  if (signedIn) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify(session)]);
  await ctx.route("**/*", (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    if (u.hostname === host) {
      const fp = path.join(DIST, p === "/" ? home : decodeURIComponent(p));
      return fs.existsSync(fp) && fs.statSync(fp).isFile() ? route.fulfill({ contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh") return route.fulfill({ contentType: "application/javascript", body: p === "/__bundle.js" ? BUNDLE : 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (!u.hostname.endsWith(".supabase.co")) return route.fulfill({ status: 204, body: "" });
    const single = (req.headers()["accept"] || "").includes("vnd.pgrst.object");
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", "content-range": "0-0/1" }, body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return json({});
    if (p.startsWith("/auth/")) return json(p === "/auth/v1/token" ? session : session.user);
    if (p === "/functions/v1/public-item") return json({ pool_code: true, label_code: "OVHS-0001", org_id: labelOrg, org_name: labelOrg && "Ocean View" });
    const table = p.replace("/rest/v1/", "");
    if (req.method() !== "GET" && /label|^items/.test(table)) calls.push({ table, method: req.method(), body: req.postDataJSON() });
    if (table === "rpc/claim_label_to_item") return reply.link === 500 ? json({ message: "down" }, 500) : json(reply.link);
    if (table === "rpc/unlink_item_labels") return json(reply.unlink);
    if (table.startsWith("rpc/")) return json(null);
    if (table === "items") return req.method() === "GET" ? json(items) : json(single ? req.postDataJSON() : [], 201);
    if (table === "label_pool") return json(claimed);
    if (table === "orgs") return json(org ? (single ? program : [program]) : single ? null : []);
    if (table === "org_members") { const m = { org_id: SCHOOL, role, vertical: null, orgs: program }; return json(role ? (single ? m : [m]) : single ? null : []); }
    return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.errors = []; page.on("pageerror", (e) => page.errors.push(String(e)));
  page.on("dialog", (d) => { page.dialogs = [...(page.dialogs || []), d.message()]; d.accept(); });
  await page.goto(`https://${host}${url}`);
  const text = () => page.locator("body").innerText();
  return { ctx, page, calls, reply, text, done: async (name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + ".png") }); check(!page.errors.length, name + ": no page errors", page.errors); await ctx.close(); } };
}
const SCAN = "/#/item/OVHS-0001";
const cases = {
  "scan-link": async (b, n) => {
    const t = await open(b, SCAN, { role: "director" });
    await t.page.getByRole("button", { name: /^Hat/ }).click(); await t.page.getByText("Label Assigned!").waitFor();
    check(JSON.stringify(t.calls) === JSON.stringify([{ table: "rpc/claim_label_to_item", method: "POST", body: { p_code: "OVHS-0001", p_org_id: SCHOOL, p_item_id: "shortid0000" } }]), "scan page: saves once, for the label's own program, and touches nothing else", t.calls);
    await t.done(n);
  },
  "scan-refused": async (b, n) => {
    const t = await open(b, SCAN, { link: TAKEN });
    await t.page.getByRole("button", { name: /^Hat/ }).click(); await t.page.getByText(TAKEN.error).waitFor();
    check(!(await t.text()).includes("Label Assigned!"), "scan page: refused, so it gives the reason and no success");
    t.reply.link = 500; await t.page.getByRole("button", { name: /^Hat/ }).click(); await t.page.getByText(/couldn't confirm/).waitFor();
    check(!(await t.text()).includes("Label Assigned!"), "scan page: server down, no success");
    t.reply.link = null; await t.page.getByRole("button", { name: /^Hat/ }).click(); await t.page.waitForTimeout(500);
    check(/couldn't confirm/.test(await t.text()) && !(await t.text()).includes("Label Assigned!"), "scan page: empty answer, no success");
    await t.done(n);
  },
  "scan-new-item": async (b, n) => {
    const t = await open(b, SCAN, { link: 500 });
    await t.page.getByRole("button", { name: /Add New Item/ }).click(); await t.page.getByPlaceholder(/Victorian/).fill("Crown");
    await t.page.getByRole("button", { name: /Create Item/ }).click(); await t.page.getByText(/"Crown" was added/).waitFor();
    if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, n + "-half.png") });
    t.reply.link = OK; await t.page.getByRole("button", { name: /^Crown/ }).click(); await t.page.getByText("Label Assigned!").waitFor();
    const added = t.calls.filter((c) => c.table === "items");
    check(added.length === 1 && [].concat(added[0].body)[0].org_id === SCHOOL, "new item: retrying the label doesn't add the item twice", t.calls);
    await t.done(n);
  },
  "scan-crew": async (b, n) => {
    const t = await open(b, SCAN, { role: "crew" }); await t.page.getByText(/Your role can't link labels/).waitFor();
    check(!(await t.page.getByRole("button", { name: /^Hat|Add New/ }).count()), "crew: told why, offered nothing"); await t.done(n);
  },
  "scan-stranger": async (b, n) => {
    const t = await open(b, SCAN, { org: false }); await t.page.getByText(/belongs to Ocean View/).waitFor();
    check(!(await t.page.getByRole("button", { name: /^Hat|Add New/ }).count()), "someone from another program: told why, offered nothing"); await t.done(n);
  },
  "scan-signed-out": async (b, n) => {
    const t = await open(b, SCAN, { signedIn: false });
    check(/next=%23%2Fitem%2FOVHS-0001/.test(await t.page.getByRole("link", { name: /Sign In to Assign/ }).getAttribute("href")), "signed out: asked to sign in, then brought back"); await t.done(n);
  },
  "scan-no-program": async (b, n) => {
    const t = await open(b, SCAN, { labelOrg: null }); await t.page.getByText(/hasn't been set up for a program/).waitFor();
    check(!(await t.page.getByRole("button", { name: /^Hat|Add New/ }).count()), "a label with no program: nothing to link"); await t.done(n);
  },
};
for (const [brand, host, home] of [["theatre4u", "www.theatre4u.org", "/index.html"], ["artstracker", "www.artstracker.org", "/home-artstracker.html"]])
  cases[brand + "-labels-page"] = async (b, n) => {
    const t = await open(b, "/", { host, home, link: TAKEN, unlink: { ok: false, error: "You can't unlink labels from that item." }, claimed: [{ code: "OVHS-0007", item_id: "shortid0001" }] });
    await t.page.locator(".sb-item").filter({ hasText: "QR Labels" }).click(); await t.page.getByRole("button", { name: /Assign/ }).first().click();
    const go = async () => { await t.page.getByPlaceholder("e.g. T4U-000142").fill("ovhs-0001"); await t.page.locator("select").last().selectOption("shortid0000"); await t.page.getByRole("button", { name: /Assign Label$/ }).click(); };
    await go(); await t.page.getByText(TAKEN.error).waitFor();
    check(!/linked!/.test(await t.text()) && /assigned labels \(1\)/.test(await t.text()), brand + ": refused, so no success and no new row");
    t.reply.link = OK; await go(); await t.page.getByText(/OVHS-0001 linked!/).waitFor();
    check(/assigned labels \(2\)/.test(await t.text()), brand + ": linked, and listed");
    if (SHOTS) await t.page.screenshot({ path: path.join(SHOTS, n + "-linked.png") });
    await t.page.getByRole("button", { name: /Unlink/ }).first().click(); await t.page.waitForTimeout(400);
    check(/assigned labels \(2\)/.test(await t.text()) && t.page.dialogs.includes("You can't unlink labels from that item."), brand + ": unlink refused, so the row stays", t.page.dialogs);
    t.reply.unlink = { ok: true, unlinked: 1 }; await t.page.getByRole("button", { name: /Unlink/ }).first().click(); await t.page.getByText(/assigned labels \(1\)/).waitFor();
    check(t.calls.every((c) => c.table.startsWith("rpc/")), brand + ": never writes to the label table directly", t.calls);
    await t.done(n);
  };
(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(Object.entries(cases).map(([n, fn]) => fn(browser, n).catch((e) => check(false, n, String(e.message).slice(0, 300)))));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED"); process.exit(failed ? 1 : 0);
})();

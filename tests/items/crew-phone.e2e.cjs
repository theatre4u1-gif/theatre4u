// Phone app: crew and house can't edit or delete items, and their adds follow the program's
// "Student & Team Uploads" setting. Built site against a MOCKED backend (no real accounts).
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/items/crew-phone.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", SCHOOL = "22222222-2222-4222-8222-222222222222";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), exp = Math.floor(Date.now() / 1000) + 86400;
const session = { access_token: b64({ alg: "HS256" }) + "." + b64({ sub: ME, role: "authenticated", exp }) + ".s", refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp,
  user: { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" } };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml" };
let failed = 0;
const check = (c, m, extra) => { if (!c) failed++; console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : "  → " + JSON.stringify(extra))); };

async function open(browser, { role = null, mode = "direct", home = false } = {}) {
  const host = home ? "www.bintrove.com" : "www.theatre4u.org", ref = home ? "mdwuholylehviwezmadf" : "ldmmphwivnnboyhlxipl", id = role ? SCHOOL : ME;
  const notified = [];
  const program = { id, name: "Ocean View", owner_id: role ? "someone-else" : ME, vertical: home ? "home" : "theatre", verticals_enabled: [home ? "home" : "theatre"], plan: "pro", org_type: "school",
    ...(home ? { kind: "home", home_plan: "whole" } : {}), student_uploads_mode: mode, onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z" };
  const items = [["Hat", "approved"], ["Waiting Crown", "pending"]].map(([name, review_status], i) => ({ id: "shortid000" + i, name, org_id: id, display_id: "OV-00" + i, category: "costumes", location: "Rack", qty: 1, condition: "Good", mkt: "Not Listed", avail: "In Stock", tags: [], images: [], vertical: program.vertical, review_status, added: "2026-11-01T00:00:00Z" }));
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${ref}-auth-token`, JSON.stringify(session)]);
  await ctx.route("**/*", (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    if (u.hostname === host) {
      const fp = path.join(DIST, decodeURIComponent(p));
      return fs.existsSync(fp) && fs.statSync(fp).isFile() ? route.fulfill({ contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh") return route.fulfill({ contentType: "application/javascript", body: p === "/__bundle.js" ? BUNDLE : 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (!u.hostname.endsWith(".supabase.co")) return route.fulfill({ status: 204, body: "" });
    const single = (req.headers()["accept"] || "").includes("vnd.pgrst.object");
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" }, body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return json({});
    if (p.startsWith("/auth/")) return json(p === "/auth/v1/token" ? session : session.user);
    if (p === "/functions/v1/pending-notify") { notified.push(req.postDataJSON()); return json({ ok: true }); }
    const table = p.replace("/rest/v1/", "");
    if (table === "items" && req.method() === "GET") return json(items);
    // As the database does: a crew member's item is held when the program asks for approval.
    if (table === "items" && req.method() === "POST") return json({ ...[].concat(req.postDataJSON())[0], id: "newitem0001", review_status: role === "crew" && mode === "review" ? "pending" : "approved" }, 201);
    if (table === "orgs") { const own = /owner_id/.test(u.search); return json(single ? program : own && role ? [] : [program]); }
    if (table === "org_members") return json(role ? [{ org_id: id, role, vertical: null, orgs: program }] : []);
    if (table.startsWith("rpc/")) return json(null);
    return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.errors = []; page.on("pageerror", (e) => page.errors.push(String(e)));
  await page.goto(`https://${host}/app.html`);
  await page.locator(".bnav-item").nth(1).click(); await page.getByText("Hat", { exact: true }).first().waitFor();
  const text = () => page.locator("body").innerText();
  return { page, notified, text, shot: (n) => SHOTS ? page.screenshot({ path: path.join(SHOTS, n + ".png") }) : null, done: async (n) => { check(!page.errors.length, n + ": no page errors", page.errors); await ctx.close(); } };
}
const add = async (page, name) => { await page.locator(".fab").click(); await page.getByRole("button", { name: /Skip|without/i }).first().click(); await page.locator(".sheet input.fi").first().fill(name); await page.locator(".sheet").getByRole("button", { name: /^(Add|Save)/ }).last().click(); };
const buttons = async (page) => { await page.getByText("Hat", { exact: true }).first().click(); await page.locator(".detail-title").waitFor(); return (await page.getByRole("button", { name: /^\W*(Edit|Delete)$/ }).allInnerTexts()).map((s) => s.trim()).join(); };
const cases = {
  "crew, approval first": async (b, n) => {
    const t = await open(b, { role: "crew", mode: "review" });
    check(!(await t.text()).includes("Waiting Crown"), n + ": items waiting for approval aren't in the list");
    await add(t.page, "New Cape"); await t.page.getByText("Sent to your Program Director for approval.").waitFor(); await t.shot("crew-review-added");
    check(!(await t.text()).includes("New Cape"), n + ": the new item isn't shown as added");
    check(t.notified.length === 1 && t.notified[0].org_id === SCHOOL && t.notified[0].item_name === "New Cape", n + ": the director is told once", t.notified);
    const got = await buttons(t.page); await t.shot("crew-item"); check(got === "", n + ": no Edit or Delete", got); await t.done(n);
  },
  "crew, direct uploads": async (b, n) => {
    const t = await open(b, { role: "crew" }); await add(t.page, "New Cape"); await t.page.getByText(/Item added/).waitFor();
    check((await t.text()).includes("New Cape") && !t.notified.length, n + ": added straight away, no approval email"); check(await buttons(t.page) === "", n + ": no Edit or Delete"); await t.done(n);
  },
  "crew, staff only": async (b, n) => {
    const t = await open(b, { role: "crew", mode: "off" }); check(!(await t.page.locator(".fab").count()), n + ": no add button");
    await t.page.locator(".bnav-item").first().click(); await t.page.locator(".btn-gold.btn-full").first().click(); await t.page.getByText(/Only staff can add items/).waitFor();
    check(!(await t.page.locator(".sheet").count()), n + ": the home screen button says why instead of opening the form"); await t.shot("crew-off"); await t.done(n);
  },
  "director, approval first": async (b, n) => {
    const t = await open(b, { role: "director", mode: "review" }); await add(t.page, "New Cape"); await t.page.getByText(/Item added/).waitFor();
    const got = await buttons(t.page); check(/Edit.*Delete/.test(got), n + ": still has Edit and Delete", got); await t.done(n);
  },
  "owner, staff only": async (b, n) => { const t = await open(b, { mode: "off" }); check(await t.page.locator(".fab").count() === 1, n + ": can still add"); const got = await buttons(t.page); check(/Edit.*Delete/.test(got), n + ": still has Edit and Delete", got); await t.done(n); },
  "BinTrove": async (b, n) => { const t = await open(b, { home: true }); const got = await buttons(t.page); check(/Edit.*Delete/.test(got), n + ": unchanged", got); await t.done(n); },
};
(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(Object.entries(cases).map(([n, fn]) => fn(browser, n).catch((e) => check(false, n, String(e.message).slice(0, 400)))));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED"); process.exit(failed ? 1 : 0);
})();

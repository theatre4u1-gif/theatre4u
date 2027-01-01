// A program with 1,935 items must see all of them: menu badge, dashboard, reports, labels, phone app.
// Built site against a MOCKED backend (no real accounts) that, like the real one, never returns more
// than 1,000 rows per request. All three brands.
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/large-program/large-program.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", CAP = 1000, N = 1935;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, role: "authenticated", exp, aud: "authenticated" }) + ".sig";
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp,
  user: { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" } };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const BRANDS = {
  theatre4u: { host: "www.theatre4u.org", home: "/index.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school" } },
  artstracker: { host: "www.artstracker.org", home: "/home-artstracker.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school" } },
  bintrove: { host: "www.bintrove.com", home: "/home-bintrove.html", ref: "mdwuholylehviwezmadf", vertical: "home", org: { kind: "home", home_plan: "whole", org_type: "home" } },
};
let failed = 0;
const check = (c, m, extra) => { if (!c) failed++; console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : "  → " + JSON.stringify(extra))); };
const itemsFor = (v, n) => Array.from({ length: n }, (_, i) => ({ id: "ccccccc1-0000-4000-8000-" + String(i).padStart(12, "0"), name: i === n - 1 ? "Oldest treasure chest" : "Item " + i,
  display_id: "TEST-" + String(n - i).padStart(4, "0"), location: "Shelf", location_id: null, category: v === "home" ? "holiday" : "props", condition: "Good", size: "N/A", qty: 1, avail: "In Stock", mkt: "Not Listed",
  rent: 0, sale: 0, tags: [], img: null, org_id: ME, vertical: v, review_status: "approved", added: new Date(Date.UTC(2026, 10, 1) - Math.floor(i / 400) * 86400000).toISOString() }));

async function open(browser, brand, url, { width = 1280, n = N, breakAt = null, plan = null, breakOn = null, slow = {} } = {}) {
  const B = BRANDS[brand], items = itemsFor(B.vertical, n);
  const org = { id: ME, name: "Test", owner_id: ME, vertical: B.vertical, verticals_enabled: [B.vertical], onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z", ...B.org, ...(plan ? { plan, district_id: "d1" } : {}) };
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${B.ref}-auth-token`, JSON.stringify(session)]);
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url());
    if (u.hostname === B.host) {
      const fp = path.join(DIST, u.pathname === "/" ? B.home : decodeURIComponent(u.pathname));
      return fs.existsSync(fp) && fs.statSync(fp).isFile() ? route.fulfill({ status: 200, contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh") return route.fulfill({ status: 200, contentType: "application/javascript", body: u.pathname === "/__bundle.js" ? BUNDLE : 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (u.hostname.endsWith(".supabase.co")) {
      const p = u.pathname, single = (req.headers()["accept"] || "").includes("vnd.pgrst.object");
      const json = (body, status = 200, range = "0-0/1") => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", "content-range": range }, body: JSON.stringify(body) });
      if (req.method() === "OPTIONS") return json({});
      if (p.startsWith("/auth/")) return json(p === "/auth/v1/token" ? session : session.user);
      if (p === "/rest/v1/items" && !single) {
        const from = +(u.searchParams.get("offset") || 0), limit = Math.min(CAP, +(u.searchParams.get("limit") || CAP));
        if (slow.ms) await new Promise((r) => setTimeout(r, slow.ms));
        if (from === breakAt && limit === CAP && (!breakOn || (u.searchParams.get("select") || "").includes(breakOn))) return json({ message: "timeout" }, 500);
        const page = items.slice(from, from + limit);
        return json(page, 200, `${from}-${from + page.length - 1}/${n}`);
      }
      if (p === "/rest/v1/districts" && plan) { const d = { id: "d1", owner_id: ME, name: "Test District", max_schools: 6 }; return json(single ? d : [d]); }
      if (p === "/rest/v1/orgs") return json(single ? org : [org]);
      if (p.startsWith("/rest/v1/rpc/")) return json(null);
      if (p.startsWith("/functions/")) return json({});
      return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
    }
    return route.fulfill({ status: 204, body: "" });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.errors = []; page.on("pageerror", (e) => page.errors.push(String(e)));
  await page.goto(`https://${B.host}${url}`);
  return { ctx, page };
}
const shot = (page, name) => SHOTS ? page.screenshot({ path: path.join(SHOTS, name + ".png") }) : null;
const badge = (page) => page.locator(".sb-badge").filter({ hasText: /^\d{2,}$/ }).first().innerText();
const nav = (page, name) => page.locator(".sb-item, .nav-i, nav button, aside button, aside a, .sidebar *").filter({ hasText: name }).last().click();

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  // ONLY=rest skips the per-brand pass.
  for (const brand of process.env.ONLY === "rest" ? [] : Object.keys(BRANDS)) {
    const step = async (name, fn) => { try { await fn(); } catch (e) { check(false, `${brand}: ${name}`, String(e.message).slice(0, 300)); } };
    const web = await open(browser, brand, "/");
    const text = () => web.page.locator("body").innerText();
    await step("website", async () => {
      await web.page.waitForTimeout(3000);
      await shot(web.page, `${brand}-1-home`);
      if (brand !== "bintrove") check(await badge(web.page) === String(N), `${brand}: menu badge counts all ${N}`, await badge(web.page));
      else check(/1,?935/.test(await text()), `${brand}: home page counts all ${N}`, (await text()).slice(0, 400));
    });
    await step("reports", async () => {
      await nav(web.page, /^\W*(Reports?|Insights)/); await web.page.waitForTimeout(1200);
      await shot(web.page, `${brand}-2-reports`);
      check(/1,?935/.test(await web.page.locator("table").first().innerText()), `${brand}: report total is ${N}`, (await web.page.locator("table").first().innerText()).slice(-120));
    });
    await step("labels", async () => {
      await nav(web.page, /Labels/); await web.page.waitForTimeout(1500);
      await shot(web.page, `${brand}-3-labels`);
      const all = await web.page.getByRole("button", { name: /^Select All/ }).innerText();
      check(all === `Select All (${N})`, `${brand}: labels page offers all ${N}`, all);
      await web.page.getByPlaceholder(/Search items/).fill("oldest treasure");
      check(await web.page.getByText("Oldest treasure chest", { exact: true }).first().isVisible({ timeout: 2000 }), `${brand}: labels search finds the oldest item`);
    });
    check(!web.page.errors.length, `${brand}: no page errors`, web.page.errors);
    await web.ctx.close();

    const phone = await open(browser, brand, "/app.html", { width: 390 });
    await step("phone app", async () => {
      await phone.page.waitForTimeout(2500);
      await phone.page.locator(".bnav-item").nth(1).click();
      const count = await phone.page.getByText(/^\d+ items$/).first().innerText();
      check(count === `${N} items`, `${brand}: phone app counts all ${N}`, count);
      const more = phone.page.getByRole("button", { name: /Show more/ });
      if (await more.count()) { await more.click(); check(await phone.page.locator(".item-row").count() === 400, `${brand}: phone Show more adds 200`, await phone.page.locator(".item-row").count()); }
      await phone.page.getByPlaceholder("Search items…").fill("oldest treasure"); await phone.page.waitForTimeout(400);
      await shot(phone.page, `${brand}-4-phone-search`);
      check(await phone.page.getByText("Oldest treasure chest").count() === 1, `${brand}: phone search finds the oldest item`);
    });
    check(!phone.page.errors.length, `${brand}: no phone page errors`, phone.page.errors);
    await phone.ctx.close();
  }
  // Small programs: nothing new on screen. Failed load: says so instead of showing a short total as fact.
  const small = await open(browser, "theatre4u", "/", { n: 12 }); await small.page.waitForTimeout(2000);
  check(await badge(small.page) === "12" && !(await small.page.getByTestId("items-short").count()), "small program: 12 items, no notice");
  await small.ctx.close();
  const bad = await open(browser, "theatre4u", "/", { breakAt: 1000 }); await bad.page.waitForTimeout(2500);
  check(await bad.page.getByTestId("items-short").count() === 1, "second page keeps failing: the page says some items didn't load");
  await shot(bad.page, "notice"); await bad.ctx.close();
  // Only the labels page's own load fails (its column list names item size; the main load asks for *).
  const lab = await open(browser, "theatre4u", "/", { breakAt: 1000, breakOn: "size" }); await lab.page.waitForTimeout(2500);
  check(!(await lab.page.getByTestId("items-short").count()), "labels load fails: no notice before opening Labels");
  await nav(lab.page, /Labels/); await lab.page.waitForTimeout(1500);
  check(await lab.page.getByTestId("items-short").count() === 1, "labels load fails: the page says some items didn't load"); await lab.ctx.close();
  const slow = {};
  const dist = await open(browser, "theatre4u", "/", { plan: "district", slow });
  try {
    await dist.page.waitForTimeout(2500); await nav(dist.page, /District/); await dist.page.waitForTimeout(1500);
    const t = await dist.page.locator("body").innerText();
    check(t.includes(`${N} items`), `district page: the school's count is ${N}`, t.match(/[\d,]+ items/g));
    await dist.page.getByText(/📦 Inventory \(/).click(); await dist.page.getByText(`📦 Inventory (${N})`).waitFor();
    check(await dist.page.locator(".inv-card").count() === 200, "district inventory: all counted, 200 drawn", await dist.page.locator(".inv-card").count());
    await dist.page.getByRole("button", { name: /Show more/ }).click();
    check(await dist.page.locator(".inv-card").count() === 400, "district inventory: Show more adds 200");
    await shot(dist.page, "district");
    // Open a school, and leave while it is still loading: the user must not be pulled back.
    await dist.page.getByText(/🏫 Schools \(/).click(); slow.ms = 1200;
    await dist.page.getByRole("button", { name: /Enter School/ }).first().click(); await dist.page.waitForTimeout(300);
    await nav(dist.page, /^\W*Reports?/); await dist.page.waitForTimeout(3500);
    const on = await dist.page.locator(".sb-item.on").allInnerTexts();
    check(on.join().includes("Reports"), "leaving a school mid-load stays on Reports", on);
  } catch (e) { check(false, "district page", String(e.message).slice(0, 300)); }
  check(!dist.page.errors.length, "district: no page errors", dist.page.errors); await dist.ctx.close();
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED"); process.exit(failed ? 1 : 0);
})();

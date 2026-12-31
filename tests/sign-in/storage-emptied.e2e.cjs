// An iPhone can empty a site's storage while the page is open. Photos must still upload signed in, on the
// website and the phone app, for every brand; a real sign-out must still sign out; and a refused photo
// must say why. Built site against a MOCKED backend (no real accounts) that, like the real one, refuses
// a photo sent without a sign-in.
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/sign-in/storage-emptied.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", PHOTO = path.join(DIST, "bintrove-ba-bins.jpg");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, role: "authenticated", exp, aud: "authenticated" }) + ".sig";
const user = { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" };
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const BRANDS = {
  theatre4u: { host: "www.theatre4u.org", home: "/index.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "free", org_type: "school" } },
  artstracker: { host: "www.artstracker.org", home: "/home-artstracker.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school" } },
  bintrove: { host: "www.bintrove.com", home: "/home-bintrove.html", ref: "mdwuholylehviwezmadf", vertical: "home", org: { kind: "home", home_plan: "free", org_type: "home" } },
};
let failed = 0;
const check = (c, m, extra) => { if (!c) failed++; console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : "  → " + JSON.stringify(extra))); };

async function open(browser, brand, url, { refuse = false } = {}) {
  const B = BRANDS[brand], log = { uploads: [], dialogs: [], renewals: 0 };
  const org = { id: ME, name: "Test", owner_id: ME, vertical: B.vertical, verticals_enabled: [B.vertical], onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z", ...B.org };
  const item = { id: "ccccccc1-0000-4000-8000-000000000001", name: "Old lamp", org_id: ME, vertical: B.vertical, category: "props", condition: "Good", qty: 1, avail: "In Stock", mkt: "Not Listed", tags: [], images: [], img: null, review_status: "approved", added: "2026-11-01T00:00:00Z" };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    if (u.hostname === B.host) {
      if (p === "/seed") return route.fulfill({ contentType: "text/html", body: "seed" });
      const fp = path.join(DIST, p === "/" ? B.home : decodeURIComponent(p));
      return fs.existsSync(fp) && fs.statSync(fp).isFile() ? route.fulfill({ contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh") return route.fulfill({ contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: p === "/__bundle.js" ? BUNDLE : 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (!u.hostname.endsWith(".supabase.co")) return route.fulfill({ status: 204, body: "" });
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { ...cors, "content-range": "0-0/1" }, body: JSON.stringify(body) });
    if (p === "/auth/v1/token") log.renewals++;
    if (p.startsWith("/auth/")) return json(p === "/auth/v1/token" ? { ...session, expires_in: 2 * 86400, expires_at: exp + 86400 } : user);
    if (p.startsWith("/storage/") && req.method() === "POST") {
      const ok = req.headers().authorization === "Bearer " + jwt; log.uploads.push(ok ? "signed in" : "signed out");
      return ok && !refuse ? json({ Key: "x", path: "x" }) : json({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }, 400);
    }
    if (p.startsWith("/storage/")) return route.fulfill({ contentType: "image/jpeg", headers: cors, body: fs.readFileSync(PHOTO) });
    if (p === "/rest/v1/orgs") return json(single ? org : [org]);
    if (p === "/rest/v1/items") return json(single ? item : [item]);
    if (p.startsWith("/rest/v1/rpc/")) return json(null);
    if (p.startsWith("/functions/")) return json({});
    return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.on("dialog", (d) => { log.dialogs.push(d.message()); d.accept(); });
  // Sign in once, not on every load, so an emptied storage stays empty.
  await page.goto(`https://${B.host}/seed`);
  await page.evaluate(([k, v, id]) => { localStorage.setItem(k, v); sessionStorage.setItem("bt_quiet_first_" + id, "1"); }, [`sb-${B.ref}-auth-token`, JSON.stringify(session), ME]);
  await page.goto(`https://${B.host}${url}`); await page.waitForTimeout(2500);
  return { ctx, page, log, B };
}
const empty = (page) => page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
const shot = (page, name) => SHOTS ? page.screenshot({ path: path.join(SHOTS, name + ".png") }) : null;
// The add-item screen, up to its photo box.
async function addScreen(t, web) {
  if (!web) { await t.page.locator(".fab").click(); return t.page.waitForTimeout(600); }
  await t.page.locator(".sb-item").filter({ hasText: /Inventory|My Bins/ }).first().evaluate((el) => el.click()); // the menu is off-screen on a phone
  await t.page.getByRole("button", { name: /^Add/ }).first().click();
  await t.page.locator(".addmenu-item").first().click(); // "Add one item"
  await t.page.getByText("Add New Item").waitFor(); await t.page.waitForTimeout(400);
}
const photoBox = (t) => t.page.locator('input[type="file"]').last();

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const jobs = []; // each has its own browser context, so they can run side by side
  const step = (name, fn) => jobs.push([name, fn]);
  const run = async ([name, fn]) => { let t; try { t = await fn(); } catch (e) { check(false, name, String(e.message).slice(0, 400)); } finally { if (t) await t.ctx.close(); } };
  for (const brand of Object.keys(BRANDS)) for (const [surface, url] of [["website", "/"], ["phone app", "/app.html"]]) {
    const web = surface === "website";
    step(`${brand} ${surface}`, async () => {
      const t = await open(browser, brand, url);
      await addScreen(t, web); await empty(t.page);
      await shot(t.page, `${brand}-${web ? "web" : "app"}-before`);
      await photoBox(t).setInputFiles(PHOTO); await t.page.waitForTimeout(1500);
      await shot(t.page, `${brand}-${web ? "web" : "app"}-after`);
      check(t.log.uploads.length > 0 && t.log.uploads.every((x) => x === "signed in") && !t.log.dialogs.length, `${brand} ${surface}: storage emptied, the photo still uploads signed in`, t.log);
      return t;
    });
  }
  for (const [surface, url] of [["website", "/"], ["phone app", "/app.html"]]) {
    step(`theatre4u ${surface}: refused`, async () => {
      const t = await open(browser, "theatre4u", url, { refuse: true });
      await addScreen(t, surface === "website"); await photoBox(t).setInputFiles(PHOTO); await t.page.waitForTimeout(1500);
      check(/didn't save/.test(t.log.dialogs.join()) && !/too large/i.test(t.log.dialogs.join()), `theatre4u ${surface}: a refused photo says it didn't save`, t.log);
      return t;
    });
    step(`theatre4u ${surface}: signed out`, async () => {
      const t = await open(browser, "theatre4u", url);
      await addScreen(t, surface === "website");
      // Signed out elsewhere, without this tab being told: only the sign-in is gone, the rest is there.
      await t.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sb-")).forEach((k) => localStorage.removeItem(k)));
      await photoBox(t).setInputFiles(PHOTO); await t.page.waitForTimeout(1500);
      check(t.log.uploads.join() === "signed out" && /sign in/i.test(t.log.dialogs.join()), `theatre4u ${surface}: a real sign-out is respected, and the person is told to sign in`, t.log);
      return t;
    });
    step(`theatre4u ${surface}: other tab`, async () => {
      const t = await open(browser, "theatre4u", url);
      await empty(t.page);
      await t.page.evaluate((k) => new BroadcastChannel(k).postMessage({ event: "SIGNED_OUT", session: null }), `sb-${t.B.ref}-auth-token`);
      await t.page.waitForTimeout(1200);
      const text = await t.page.locator("body").innerText();
      check(/sign in|log in|start free/i.test(text) && !(await t.page.getByRole("button", { name: /Add (an )?Item/i }).count()), `theatre4u ${surface}: signing out in another tab signs this one out, even after storage was emptied`, text.slice(0, 200));
      return t;
    });
    step(`theatre4u ${surface}: renewal`, async () => {
      const t = await open(browser, "theatre4u", url);
      const before = t.log.renewals; await empty(t.page);
      // Move this page's clock to a minute before the sign-in ends; coming back to the page renews it.
      await t.page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 86340000; document.dispatchEvent(new Event("visibilitychange", { bubbles: true })); });
      await t.page.waitForTimeout(2000);
      const kept = await t.page.evaluate(() => Object.keys(localStorage).filter((k) => k.endsWith("-auth-token")));
      const tab = await t.ctx.newPage(); await tab.goto(`https://${t.B.host}${url}`); await tab.waitForTimeout(2000);
      const text = await tab.locator("body").innerText();
      check(before === 0 && t.log.renewals > 0 && !kept.length && /sign in|log in|start free/i.test(text), `theatre4u ${surface}: a renewal after storage was emptied isn't saved, so a new tab is signed out`, { before, renewals: t.log.renewals, kept, text: text.slice(0, 150) });
      return t;
    });
    step(`theatre4u ${surface}: hears of a renewal`, async () => {
      const t = await open(browser, "theatre4u", url);
      await empty(t.page);
      const tab = await t.ctx.newPage(); await tab.goto(`https://${t.B.host}${url}`); await tab.waitForTimeout(2000);
      await t.page.evaluate(() => { const now = Date.now.bind(Date); Date.now = () => now() + 86340000; document.dispatchEvent(new Event("visibilitychange", { bubbles: true })); });
      await tab.waitForTimeout(2000);
      const text = await tab.locator("body").innerText();
      check(t.log.renewals > 0 && /sign in|log in|start free/i.test(text), `theatre4u ${surface}: a signed-out tab doesn't act signed in when another tab renews from memory`, { renewals: t.log.renewals, text: text.slice(0, 150) });
      return t;
    });
    step(`theatre4u ${surface}: reload`, async () => {
      const t = await open(browser, "theatre4u", url);
      await empty(t.page); await t.page.reload(); await t.page.waitForTimeout(2000);
      const text = await t.page.locator("body").innerText();
      check(/sign in|log in|start free/i.test(text), `theatre4u ${surface}: clearing the browser's data still ends the sign-in on reload`, text.slice(0, 200));
      return t;
    });
  }
  const next = async () => { while (jobs.length) await run(jobs.shift()); };
  await Promise.all([next(), next(), next(), next()]);
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED"); process.exit(failed ? 1 : 0);
})();

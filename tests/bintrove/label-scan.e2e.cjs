// Scans of printed QR labels, on the built site, against a MOCKED backend (no real accounts).
// BinTrove: bin + item labels, for the owner, a signed-out person, and another household.
// Theatre4u / ArtsTracker: their labels must keep opening the public item page.
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/bintrove/label-scan.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111";
const XMAS = "aaaaaaa2-0000-4000-8000-000000000002", NOT_MINE = "bbbbbbb9-0000-4000-8000-000000000009";
const LIGHTS = "ccccccc1-0000-4000-8000-000000000001", DRILL = "ccccccc2-0000-4000-8000-000000000002", LATE = "ccccccc3-0000-4000-8000-000000000003";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, role: "authenticated", exp, aud: "authenticated" }) + ".sig";
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp,
  user: { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" } };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const SCHOOLS = "ldmmphwivnnboyhlxipl", HOME = "mdwuholylehviwezmadf";
const HOSTS = { bintrove: "www.bintrove.com", theatre4u: "www.theatre4u.org", artstracker: "www.artstracker.org" };
let pass = 0, failed = 0;
const current = new Map(); // scenario → its result lines, printed together
const check = (job) => (c, m, extra) => { current.get(job).push((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : "  → " + JSON.stringify(extra))); c ? pass++ : failed++; };
const item = (id, name, location_id) => ({ id, name, location_id, location: "Christmas", category: "holiday", condition: "Good", size: "N/A", qty: 1, avail: "Stored", mkt: "Not Listed", rent: 0, sale: 0, tags: [], img: null, org_id: ME, vertical: "home", added: "2026-12-01T00:00:00Z" });
const ITEMS = [item(LIGHTS, "Warm white lights", XMAS), item(DRILL, "Cordless drill", null)];
const LATE_ITEM = item(LATE, "Added on the phone just now", null);

async function open(browser, { brand = "bintrove", hash = "", signedIn = true, storage = {}, binError = false }) {
  const host = HOSTS[brand], REF = brand === "bintrove" ? HOME : SCHOOLS;
  const ORG = brand === "bintrove"
    ? { id: ME, name: "Test Home", owner_id: ME, kind: "home", home_plan: "free", vertical: "home", verticals_enabled: ["home"], org_type: "home", onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z" }
    : { id: ME, name: "Test School", owner_id: ME, plan: "pro", vertical: "theatre", verticals_enabled: ["theatre"], org_type: "school", onboarding_done: true, onboarding_step: 4 };
  const log = { publicItem: [], schools: [] };
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(([k, v, extra]) => {
    if (sessionStorage.getItem("_seeded")) return;
    localStorage.clear(); if (v) localStorage.setItem(k, v);
    for (const [a, b] of Object.entries(extra)) localStorage.setItem(a, b);
    sessionStorage.setItem("_seeded", "1");
  }, [`sb-${REF}-auth-token`, signedIn ? JSON.stringify(session) : null, storage]);
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url());
    if (u.hostname === host || u.hostname === host.replace("www.", "")) {
      const f = u.pathname === "/" ? (brand === "bintrove" ? "/home-bintrove.html" : brand === "artstracker" ? "/home-artstracker.html" : "/index.html") : u.pathname;
      const fp = path.join(DIST, decodeURIComponent(f));
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) });
      return route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh" && u.pathname === "/__bundle.js") return route.fulfill({ status: 200, contentType: "application/javascript", body: BUNDLE });
    if (u.hostname === "esm.sh") return route.fulfill({ status: 200, contentType: "application/javascript", body: 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (u.hostname.endsWith(".supabase.co")) {
      const p = u.pathname, single = (req.headers()["accept"] || "").includes("vnd.pgrst.object");
      const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", ...headers }, body: JSON.stringify(body) });
      if (req.method() === "OPTIONS") return json({});
      if (u.hostname.startsWith(SCHOOLS)) log.schools.push(p);
      if (p === "/functions/v1/public-item") {
        log.publicItem.push(u.searchParams.get("id"));
        // The schools function: knows school items only, exactly as in production.
        if (u.searchParams.get("id") === "OVHS-COST-001") return json({ access: "full", item: { id: "x1", name: "Victorian Gown", display_id: "OVHS-COST-001", category: "costumes", qty: 1, avail: "In Stock", mkt: "Not Listed", tags: [] }, org: { name: "Test School" } });
        return json({ error: "Item not found" }, 404);
      }
      if (p === "/auth/v1/authorize") return route.fulfill({ status: 302, headers: { location: `https://${host}/#access_token=${jwt}&refresh_token=r&expires_in=86400&expires_at=${exp}&token_type=bearer` } });
      if (p === "/auth/v1/token") return json(session);
      if (p.startsWith("/auth/")) return json(session.user);
      if (p === "/rest/v1/orgs" && req.method() === "GET") return single ? json(ORG) : json([ORG]);
      if (p === "/rest/v1/storage_locations" && req.method() === "GET") {
        const id = (u.searchParams.get("id") || "").replace("eq.", "");
        if (id && binError) return json({ message: "boom" }, 500);
        // Row security: someone else's bin looks exactly like a bin that doesn't exist.
        const rows = [{ id: XMAS, name: "Christmas", code: null, description: null, location_type: "named", vertical: "home" }].filter((b) => !id || b.id === id);
        return single ? (rows[0] ? json(rows[0]) : json({ code: "PGRST116", message: "none" }, 406)) : json(rows);
      }
      if (p === "/rest/v1/items" && req.method() === "GET") {
        const q = (k) => (u.searchParams.get(k) || "").replace("eq.", "");
        let rows = q("id") ? [...ITEMS, LATE_ITEM].filter((i) => i.id === q("id")) : ITEMS;
        if (q("location_id")) rows = rows.filter((i) => i.location_id === q("location_id"));
        if (q("category")) rows = rows.filter((i) => i.category === q("category"));
        return single ? (rows[0] ? json(rows[0]) : json({ code: "PGRST116", message: "none" }, 406)) : json(rows, 200, { "content-range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` });
      }
      if (p.startsWith("/rest/v1/rpc/")) return json(null);
      if (p.startsWith("/functions/")) return json({});
      return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
    }
    return route.fulfill({ status: 204, body: "" });
  });
  const page = await ctx.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.dismiss().catch(() => {}));
  await page.goto(`https://${host}/${hash}`);
  const sees = (t, timeout = 8000) => page.getByText(t).first().waitFor({ timeout }).then(() => true, () => false);
  const text = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 500);
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png") }); };
  const signIn = async () => { await page.locator("input[type=email]").fill("test@example.com"); await page.locator("input[type=password]").fill("secret1"); await page.getByRole("button", { name: "Sign In →" }).click({ timeout: 5000 }); };
  return { ctx, page, log, errors, sees, text, shot, signIn };
}

(async () => {
  const browser = await chromium.launch();
  const queue = [];
  const run = (name, opts, fn) => queue.push({ name, opts, fn });
  const work = async () => {
    for (let job; (job = queue.shift());) {
      current.set(job, []);
      const t = await open(browser, job.opts), ok = check(job);
      t.page.setDefaultTimeout(10000);
      try { await job.fn(t, ok); ok(t.errors.length === 0, "no page errors", t.errors); } catch (e) { ok(false, "finished without an exception", e.message.split("\n")[0]); }
      await t.ctx.close();
      console.log("\n" + job.name + "\n" + current.get(job).join("\n"));
    }
  };
  const BIN = "#/location/" + XMAS, ITEM = "#/item/" + LIGHTS;

  run("BinTrove · owner, signed in, scans a bin", { hash: BIN }, async (t, ok) => {
    ok(await t.sees("in this location") && await t.sees("Warm white lights"), "the bin and its item show", await t.text());
    ok(!(await t.sees("Cordless drill", 500)), "items from elsewhere don't");
    await t.page.evaluate((h) => { window.location.hash = h; }, "#/location/" + NOT_MINE);
    ok(await t.sees(/isn't in your BinTrove account/), "a second bin scanned into the same tab is read too", await t.text());
  });
  run("BinTrove · owner had a category filter left on, scans a bin", { hash: BIN, storage: { ["t4u_catf_" + ME]: "tools" } }, async (t, ok) => {
    ok(await t.sees("Warm white lights"), "a leftover filter doesn't hide what's in the bin", await t.text());
  });
  run("BinTrove · signed out, scans a bin", { hash: BIN, signedIn: false }, async (t, ok) => {
    ok(await t.sees("Welcome back"), "opens on sign in, not the create-account pitch", await t.text());
    ok(await t.sees(/only the (person|household)/i, 1000), "says why, and what to do if it isn't yours");
    await t.shot("signed-out-bin");
    await t.signIn();
    ok(await t.sees("in this location") && await t.sees("Warm white lights"), "after signing in, that bin opens", await t.text());
  });
  run("BinTrove · signed out, scans a bin, signs in with Google", { hash: BIN, signedIn: false }, async (t, ok) => {
    const g = t.page.getByRole("button", { name: "Continue with Google" }); await g.click();
    ok(await t.sees("in this location", 10000) && await t.sees("Warm white lights"), "the bin still opens after the trip to Google", await t.text());
  });
  run("BinTrove · signed in, scans someone else's bin", { hash: "#/location/" + NOT_MINE }, async (t, ok) => {
    ok(await t.sees(/isn't in your BinTrove account/), "says the bin isn't theirs", await t.text());
    ok(await t.sees("Cordless drill"), "their own items show instead of an unexplained empty list");
    await t.shot("someone-elses-bin");
  });
  run("BinTrove · bin lookup fails", { hash: BIN, binError: true }, async (t, ok) => {
    ok(await t.sees(/Couldn't open that bin/), "a connection problem isn't reported as someone else's bin", await t.text());
  });
  run("BinTrove · owner, signed in, scans an item label", { hash: ITEM }, async (t, ok) => {
    ok(await t.sees("QR Code Label") && await t.sees("Warm white lights"), "that item's details open", await t.text());
    ok(!t.log.publicItem.length, "the schools item lookup is not used", t.log.publicItem);
    await t.shot("own-item");
    await t.page.evaluate((h) => { window.location.hash = h; }, "#/item/" + DRILL);
    ok(await t.page.waitForFunction(() => /QR Code Label/i.test(document.body.innerText) && [...document.querySelectorAll("img[alt='QR Code']")].some((i) => i.closest("div").innerText.includes("Cordless drill")), null, { timeout: 8000 }).then(() => true, () => false), "scanning a second item label opens that one", await t.text());
  });
  const scan = (t, h) => t.page.evaluate((x) => { window.location.hash = x; }, h);
  const detailsClosed = (t) => t.page.getByText("Item Details").first().waitFor({ state: "hidden", timeout: 8000 }).then(() => true, () => false);
  run("BinTrove · item open, then a bin label in the same tab", { hash: ITEM }, async (t, ok) => {
    ok(await t.sees("Item Details"), "the item is open");
    await scan(t, BIN);
    ok(await detailsClosed(t) && await t.sees("in this location"), "the item closes and the bin shows", await t.text());
  });
  run("BinTrove · item open, then someone else's item in the same tab", { hash: ITEM }, async (t, ok) => {
    ok(await t.sees("Item Details"), "the item is open");
    await scan(t, "#/item/" + NOT_MINE);
    ok(await detailsClosed(t) && await t.sees(/isn't in your BinTrove account/), "the item closes and the message shows", await t.text());
  });
  for (const [what, h] of [["an item", "#/item/" + DRILL], ["a bin", BIN]]) run(`BinTrove · half-filled form open, then ${what} label`, { hash: BIN }, async (t, ok) => {
    await t.page.getByTestId("bt-fill-bin").click();
    const name = t.page.locator('input[placeholder="e.g. Holiday lights"]');
    await name.fill("Half typed");
    await scan(t, h);
    ok(await t.sees("Save or close this form first"), "says to finish the form first", await t.text());
    ok(await t.page.getByRole("status").evaluate((e) => { const b = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)); }), "the note is on top of the form");
    ok(await name.inputValue() === "Half typed", "what was typed is still there");
    await t.shot("form-open");
  });
  run("BinTrove · item added on another device after this one loaded", { hash: "#/item/" + LATE }, async (t, ok) => {
    ok(await t.sees("QR Code Label") && await t.sees("Added on the phone just now"), "is still found", await t.text());
  });
  run("BinTrove · signed out, scans an item label", { hash: ITEM, signedIn: false }, async (t, ok) => {
    ok(await t.sees("Welcome back"), "opens on sign in, not \"Item Not Found\"", await t.text());
    await t.shot("signed-out-item");
    await t.signIn();
    ok(await t.sees("QR Code Label") && await t.sees("Warm white lights"), "after signing in, that item opens", await t.text());
  });
  run("BinTrove · signed out, scans an item label, signs in with Google", { hash: ITEM, signedIn: false }, async (t, ok) => {
    await t.page.getByRole("button", { name: "Continue with Google" }).click();
    ok(await t.sees("QR Code Label", 10000) && await t.sees("Warm white lights"), "the item still opens after the trip to Google", await t.text());
  });
  run("BinTrove · signed in, scans someone else's item", { hash: "#/item/" + NOT_MINE }, async (t, ok) => {
    ok(await t.sees(/isn't in your BinTrove account/), "says the item isn't theirs", await t.text());
  });
  run("BinTrove · plain visit, signed out", { signedIn: false }, async (t, ok) => {
    ok(await t.sees("Create your free account"), "still lands on sign up", await t.text());
    ok(!(await t.sees(/only the (person|household)/i, 500)), "no scan note");
  });
  run("BinTrove · plain visit, signed in", {}, async (t, ok) => {
    await t.page.waitForTimeout(2500);
    ok(!/in this location|isn't in your/.test(await t.text()), "no leftover scan");
  });
  for (const brand of ["theatre4u", "artstracker"]) for (const signedIn of [true, false]) {
    const who = signedIn ? "signed in" : "signed out";
    run(`${brand} · ${who}, scans an item label`, { brand, signedIn, hash: "#/item/OVHS-COST-001" }, async (t, ok) => {
      ok(await t.sees("Victorian Gown") && await t.sees("Item Details"), "public item page opens as before", await t.text());
      ok(t.log.publicItem.includes("OVHS-COST-001"), "through the schools lookup");
    });
    run(`${brand} · ${who}, scans a location label`, { brand, signedIn, hash: BIN }, async (t, ok) => {
      ok(signedIn ? await t.sees("in this location") : !(await t.sees(/only the (person|household)/i, 2500)), signedIn ? "the location opens as before" : "no BinTrove note on the school site", await t.text());
    });
  }
  await Promise.all([1, 2, 3, 4].map(work)); // four at a time
  await browser.close();
  console.log(`\n${pass} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

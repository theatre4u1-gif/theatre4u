// A new household's first items on a phone, and the password reset page, on the built site against a
// MOCKED backend (no real accounts). Theatre4u / ArtsTracker: the same screens must look as before.
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        [ONLY="part of a name"] node tests/bintrove/first-items.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", BIN = "aaaaaaa2-0000-4000-8000-000000000002";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, role: "authenticated", exp, aud: "authenticated" }) + ".sig";
const user = { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" };
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const SCHOOLS = "ldmmphwivnnboyhlxipl", HOME = "mdwuholylehviwezmadf";
const HOSTS = { bintrove: "www.bintrove.com", theatre4u: "www.theatre4u.org", artstracker: "www.artstracker.org" };
const PHONE = [390, 844], SMALL = [360, 640], COMPUTER = [1280, 800];
const PHOTO = path.join(DIST, "bintrove-ba-bins.jpg");
const found = (name, i = 0) => ({ name, category: "holiday", condition: "Good", quantity: 1, est_value: 12, notes: "", confidence: "high", box: [0.05 + 0.3 * i, 0.2, 0.25, 0.4] });
const THREE = { used: 1, limit: 10, suggestions: ["Red Tree Skirt", "Star Topper", "Glass Ornaments"].map(found) };
let pass = 0, failed = 0;

async function open(browser, { brand = "bintrove", url = "/", size = PHONE, items = 0, binName = "Christmas tree", scan = () => [200, THREE], uploadFails = false, roomFor = Infinity, resetFails = false, saveFails = false, signedIn = true, noBins = false, filter = null }) {
  const host = HOSTS[brand], home = brand === "bintrove", REF = home ? HOME : SCHOOLS;
  const vertical = home ? "home" : "theatre";
  const ORG = { id: ME, name: "Test", owner_id: ME, vertical, verticals_enabled: [vertical], onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z",
    ...(home ? { kind: "home", home_plan: "free", org_type: "home" } : { plan: "pro", org_type: "school" }) };
  const db = { items: Array.from({ length: items }, (_, i) => ({ id: `ccccccc${i}-0000-4000-8000-000000000001`, name: "Old thing " + (i + 1), location_id: null, category: "other", condition: "Good", qty: 1, avail: "Stored", mkt: "Not Listed", tags: [], img: null, org_id: ME, vertical, added: "2026-11-02T00:00:00Z" })),
    bins: home && !noBins ? [{ id: BIN, name: binName, code: null, location_type: "named", vertical: "home", org_id: ME }] : [] };
  let saves = 0; const log = { hosts: new Set(), scans: [], auth: [], pixel: 0, dialogs: [], schools: [] };
  const phone = size !== COMPUTER;
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone });
  if (!url.startsWith("/reset") && signedIn) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify(session)]);
  if (filter) await ctx.addInitScript(([k, v]) => { if (!sessionStorage.f) { sessionStorage.f = 1; localStorage.setItem(k, v); } }, ["t4u_catf_" + ME, filter]);
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, method = req.method();
    if (u.hostname === host) {
      const fp = path.join(DIST, p === "/" ? (home ? "/home-bintrove.html" : brand === "artstracker" ? "/home-artstracker.html" : "/index.html") : decodeURIComponent(p));
      return fs.existsSync(fp) ? route.fulfill({ contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) }) : route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh") return route.fulfill({ contentType: "application/javascript", headers: { "access-control-allow-origin": "*" }, body: p === "/__bundle.js" ? BUNDLE : 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (u.hostname.includes("facebook")) { log.pixel++; return route.fulfill({ status: 204, body: "" }); }
    if (!u.hostname.endsWith(".supabase.co")) return route.fulfill({ status: 204, body: "" });
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const single = (req.headers().accept || "").includes("vnd.pgrst.object");
    const json = (body, status = 200, h = {}) => route.fulfill({ status, contentType: "application/json", headers: { ...cors, ...h }, body: JSON.stringify(body) });
    log.hosts.add(u.hostname.split(".")[0]); if (home && u.hostname.startsWith(SCHOOLS)) log.schools.push(method + " " + p);
    if (p === "/auth/v1/recover") return resetFails ? json({ code: 429, error_code: "over_email_send_rate_limit", msg: "email rate limit exceeded" }, 429) : json({});
    if (p.startsWith("/auth/")) { log.auth.push(method + " " + p); return json(p === "/auth/v1/token" ? session : user); }
    if (p.startsWith("/storage/")) return method === "POST" ? (uploadFails ? json({ message: "no" }, 400) : json({ Key: "x", path: "x" })) : route.fulfill({ contentType: "image/jpeg", headers: cors, body: fs.readFileSync(PHOTO) });
    if (p === "/functions/v1/scan-item") { const r = scan(); return r ? json(r[1], r[0]) : route.abort(); }
    if (p.startsWith("/functions/")) return json({});
    if (p.startsWith("/rest/v1/rpc/")) return json(null);
    if (p === "/rest/v1/ai_scan_log" && method === "POST") { log.scans.push(req.postDataJSON()); return json(null, 201); }
    if (p === "/rest/v1/orgs" && method === "GET") return json(single ? ORG : [ORG]);
    const table = { "/rest/v1/items": "items", "/rest/v1/storage_locations": "bins" }[p];
    if (table) {
      if (method === "POST") {
        if (table === "items" && db.items.length >= roomFor) return json({ code: "P0001", message: "BINTROVE_CAP: item limit" }, 400);
        if (table === "items" && (saveFails === true || (saveFails && ++saves === saveFails))) return json({ message: "boom" }, 500);
        const row = { id: `ddddddd${db[table].length}-0000-4000-8000-000000000001`, ...[].concat(req.postDataJSON())[0], added: new Date().toISOString() };
        db[table].unshift(row); return json(single ? row : [row], 201);
      }
      const q = (k) => (u.searchParams.get(k) || "").replace("eq.", "");
      let rows = db[table].filter((x) => (!q("id") || x.id === q("id")) && (!q("location_id") || x.location_id === q("location_id")) && (!q("category") || x.category === q("category")));
      const word = (u.searchParams.get("search_text") || "").replace("ilike.", "").replace(/[*%]/g, "");
      if (word) rows = rows.filter((x) => (x.name || "").toLowerCase().includes(word));
      return single ? (rows[0] ? json(rows[0]) : json({ code: "PGRST116", message: "none" }, 406)) : json(rows, 200, { "content-range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` });
    }
    return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => { log.dialogs.push(d.message()); d.accept().catch(() => {}); });
  await page.goto(`https://${host}${url}`);
  const t = { ctx, page, log, db, errors, phone };
  // Is the text inside the part of the page the person is looking at, once scrolling settles?
  t.onScreen = async (text) => {
    for (let i = 0; i < 20; i++) {
      const ok = await page.evaluate((s) => [...document.querySelectorAll("body *")].some((e) => {
        if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.includes(s))) return false;
        const r = e.getBoundingClientRect(); if (!r.height || r.top < 0 || r.bottom > innerHeight) return false;
        const top = document.elementFromPoint(r.left + Math.min(r.width / 2, 40), r.top + r.height / 2); return !!top && (e.contains(top) || top.contains(e));
      }), text);
      if (ok) return true; await page.waitForTimeout(150);
    }
    return false;
  };
  t.text = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 600);
  t.shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png") }); };
  t.inventory = async () => { // the menu is folded away on a phone, so press its entry directly
    await page.waitForFunction(() => { const b = [...document.querySelectorAll(".sidebar *")].find((e) => /^\W*(My Bins|Inventory)\W*\d*$/.test(e.textContent.trim())); if (b) b.click(); return !!b; });
    await page.getByText("One at a time").or(page.locator('input[placeholder*="earch"]')).first().waitFor();
  };
  t.openScan = async () => { await page.getByRole("button", { name: /Scan a (bin|shelf)|Scan several|Scan/ }).first().click(); await page.getByText("Scan several items").first().waitFor(); };
  return t;
}

(async () => {
  const browser = await chromium.launch(), queue = [], lines = new Map();
  const run = (name, opts, fn) => new RegExp(process.env.ONLY || "").test(name) && queue.push({ name, opts, fn });
  const work = async () => {
    for (let job; (job = queue.shift());) {
      const out = []; lines.set(job, out);
      const ok = (c, m, extra) => { out.push((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : "  → " + JSON.stringify(extra))); c ? pass++ : failed++; };
      const t = await open(browser, job.opts);
      try { await job.fn(t, ok); ok(t.errors.length === 0, "no page errors", t.errors); } catch (e) { ok(false, "finished without an exception", [e.message.split("\n").slice(0, 3), await t.text().catch(() => "")]); await t.shot("crash-" + job.name.replace(/\W+/g, "-")).catch(() => {}); }
      await t.ctx.close(); console.log("\n" + job.name + "\n" + out.join("\n"));
    }
  };
  const choose = (t) => t.page.locator("input[type=file]:not([capture])").last();
  const scanThree = async (t) => { await t.openScan(); await t.page.locator("input[type=file][capture]").last().setInputFiles(PHOTO); await t.page.getByText(/Found 3 items/).waitFor(); };
  const saveAll = async (t) => { const b = t.page.getByRole("button", { name: /^Add 3/ }); t.phone ? await b.tap() : await b.click(); };
  const handAdd = async (t, name, button) => { await t.page.getByPlaceholder("e.g. Holiday lights").fill(name); await t.page.locator(".modal button").filter({ hasText: button }).last().click(); };

  for (const [label, size] of [["phone", PHONE], ["small phone", SMALL], ["computer", COMPUTER]])
    run(`BinTrove · first bin photo · ${label}`, { size }, async (t, ok) => {
      await t.inventory();
      ok(await t.page.getByText(/Getting started/i).count() > 0, "an empty home still gets the getting-started guide");
      await scanThree(t); await t.page.getByTestId("bt-batch-bin").selectOption(BIN); await t.shot("review-" + size[0]); await saveAll(t);
      ok(await t.onScreen("Saved 3 items in Christmas tree."), "says what was saved and where, on screen", await t.text());
      ok(t.db.items.length === 3 && t.db.items.every((i) => i.location_id === BIN), "all three are in the bin");
      ok(await t.page.getByText(/Getting started/i).count() === 0, "the guide is gone once there are items");
      if (size !== SMALL) ok(await t.onScreen("Red Tree Skirt") || await t.onScreen("Glass Ornaments"), "a saved item is on screen");
      await t.page.waitForTimeout(500); await t.shot("saved-" + size[0]);
      await t.page.evaluate(() => document.querySelectorAll("*").forEach((e) => { e.scrollTop = 0; }));
      await t.page.locator('input[placeholder*="earch"]').first().fill("skirt");
      ok(await t.onScreen("Red Tree Skirt"), "a search result is on screen"); await t.page.waitForTimeout(500); await t.shot("search-" + size[0]);
      ok(!(await t.onScreen("Star Topper")), "and only what matches");
    });
  run("BinTrove · adding by hand", { binName: "Garage shelf two, the really long name nobody shortened, left-hand side" }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: "One at a time" }).first().click();
    await t.page.locator(".modal select").filter({ hasText: "Garage shelf two" }).first().selectOption({ index: 1 }).catch(() => {}); await t.shot("hand-form");
    await handAdd(t, "Holiday lights", /next/i); await t.page.getByTestId("bt-fill-msg").waitFor();
    await handAdd(t, "Tree stand", /^\W*Add( item| to inventory)?\W*$|save/i);
    ok(await t.onScreen("Saved 2 items"), "counts both, on screen", await t.text());
    ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "a long bin name doesn't push the page wide"); await t.shot("hand");
    await t.page.getByRole("button", { name: "Dismiss" }).click();
    ok(await t.page.getByTestId("bt-saved-msg").count() === 0, "the message can be closed");
  });
  run("BinTrove · adding by hand with no room left", { items: 3, roomFor: 3 }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: /^Add ▾|^Add/ }).last().click(); await t.page.locator(".addmenu-item").filter({ hasText: /one|item/i }).first().click();
    await handAdd(t, "Holiday lights", /^\W*Add( item| to inventory)?\W*$|save/i); await t.page.waitForTimeout(800);
    ok(t.log.dialogs.some((d) => /limit/.test(d)), "says the plan is full", t.log.dialogs);
    ok(await t.page.getByTestId("bt-saved-msg").count() === 0, "never says it was saved");
  });
  run("BinTrove · adding by hand when the save fails", { saveFails: true }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: "One at a time" }).first().click();
    await handAdd(t, "Holiday lights", /^\W*Add Item\W*$/); await t.page.waitForTimeout(800);
    ok(t.log.dialogs.some((d) => /Could not save/.test(d)), "says it wasn't saved", t.log.dialogs);
    ok(await t.page.getByPlaceholder("e.g. Holiday lights").inputValue() === "Holiday lights", "keeps what was typed");
    ok(await t.page.getByTestId("bt-saved-msg").count() === 0, "never says it was saved");
  });
  for (const resetFails of [false, true])
    run("BinTrove · forgot password" + (resetFails ? ", email can't be sent" : ""), { signedIn: false, resetFails }, async (t, ok) => {
      await t.page.goto("https://www.bintrove.com/#login"); await t.page.waitForTimeout(500);
      const sign = t.page.getByText(/^(Sign in|Log in)$/i).first(); if (await sign.isVisible().catch(() => false)) await sign.click();
      await t.page.locator("input[type=email]").first().fill("test@example.com"); await t.page.getByText(/Forgot/).first().click();
      if (resetFails) ok(await t.onScreen("Could not send") || await t.onScreen("rate limit"), "says the email wasn't sent", await t.text());
      else ok(await t.onScreen("a link to set a new password is on its way"), "talks about a new password, not a new account", await t.text());
      await t.shot("forgot-" + resetFails); ok(t.log.schools.filter((x) => /auth|recover/.test(x)).length === 0, "the schools accounts aren't asked", t.log.schools); if (process.env.SHOW) console.log(t.log.schools);
    });
  run("BinTrove · choosing a photo already on the phone", {}, async (t, ok) => {
    await t.inventory(); await t.openScan(); await t.shot("choose");
    ok(await t.page.getByRole("button", { name: /Take a photo/ }).isVisible() && await t.page.getByTestId("bt-batch-choose").isVisible(), "both choices show");
    const [picker] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByTestId("bt-batch-choose").click()]);
    ok(await picker.element().getAttribute("capture") === null, "Choose a photo doesn't force the camera");
    await picker.setFiles(PHOTO); await t.page.getByText(/Found 3 items/).waitFor(); ok(true, "and the photo is scanned");
  });
  run("BinTrove · a very full bin", { scan: () => [200, { ...THREE, partial: true }] }, async (t, ok) => {
    await t.inventory(); await scanThree(t);
    ok(await t.page.getByTestId("bt-batch-partial").isVisible(), "says some things may be missing"); await t.shot("partial");
    ok(await t.page.getByTestId("bt-batch-missing").count() === 0, "just once");
  });
  for (const url of ["/", "/app.html"])
    run("BinTrove · saving the list stops partway · " + url, { url, saveFails: 2 }, async (t, ok) => {
      if (url === "/") { await t.inventory(); await scanThree(t); await saveAll(t); await t.page.getByText("Saved 1. The things below").waitFor(); }
      else { await t.page.getByText("Add New Item").first().click(); const [c] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByRole("button", { name: "Scan several items" }).click()]); await c.setFiles(PHOTO); await t.page.getByRole("button", { name: /^Add 3/ }).click(); }
      await t.page.getByRole("button", { name: /^Add 2 items/ }).waitFor(); await t.shot("partway" + url.replace(/\W/g, "-"));
      ok(t.db.items.length === 1, "one was saved, and the other two are still on the list");
      await t.page.getByRole("button", { name: /^Add 2 items/ }).click(); await t.page.waitForTimeout(1200);
      ok(t.db.items.map((i) => i.name).sort().join() === "Glass Ornaments,Red Tree Skirt,Star Topper", "trying again saves the rest, nothing twice", t.db.items.map((i) => i.name));
      if (url === "/") ok(await t.onScreen("Saved 3 items"), "counts all three");
    });
  run("BinTrove · an old filter left on", { filter: "tools" }, async (t, ok) => {
    await t.inventory(); await scanThree(t); await saveAll(t);
    ok(await t.onScreen("Glass Ornaments"), "doesn't hide what was just saved", await t.text());
  });
  for (const [name, opts, reason] of [["never answers", { scan: () => null }, "error:no_answer"], ["never gets the photo", { uploadFails: true }, "error:photo_not_uploaded"], ["is down", { scan: () => [503, "<html>"] }, "error:http_503"]])
    run("BinTrove · phone page (app.html) · the scanner " + name, { ...opts, url: "/app.html" }, async (t, ok) => {
      await t.page.getByText("Add New Item").first().click();
      const [c] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByRole("button", { name: "Scan one item" }).click()]); await c.setFiles(PHOTO); await t.page.waitForTimeout(1500);
      ok(t.log.scans.length === 1 && t.log.scans[0].status === reason && t.log.scans[0].mode === "single", "recorded as " + reason, t.log.scans);
    });
  run("BinTrove · no bin picked", {}, async (t, ok) => {
    await t.inventory(); await scanThree(t);
    ok(await t.page.getByTestId("bt-ask-bin").isVisible(), "asks which bin"); await t.shot("ask-bin");
    ok(await t.page.getByTestId("bt-batch-missing").isVisible(), "asks if anything is missing");
    await t.page.getByTestId("bt-batch-bin").selectOption(BIN);
    ok(await t.page.getByTestId("bt-ask-bin").count() === 0 && await t.page.getByRole("button", { name: "Add 3 items", exact: true }).isVisible(), "stops asking once a bin is picked");
    await t.page.getByTestId("bt-batch-bin").selectOption("");
    await t.page.getByRole("button", { name: "Add 3 items without a bin" }).tap();
    ok(await t.onScreen("They aren't in a bin yet."), "still lets you save, and says so"); ok(t.db.items.length === 3 && t.db.items.every((i) => !i.location_id), "saved without a bin");
  });
  run("BinTrove · first bin photo with no bins made", { noBins: true }, async (t, ok) => {
    await t.inventory(); await scanThree(t); ok(await t.page.getByTestId("bt-ask-bin").count() === 0, "a home with no bins isn't nagged");
  });
  for (const [brand, partial] of [["bintrove", true], ["bintrove", false], ["theatre4u", true]])
    run(`${brand} · phone page (app.html) · ${partial ? "very full bin" : "ordinary bin"}`, { brand, url: "/app.html", scan: () => [200, { ...THREE, ...(partial ? { partial } : {}) }] }, async (t, ok) => {
      const home = brand === "bintrove", has = (id) => t.page.getByTestId(id).count().then((n) => n > 0);
      await t.page.getByText("Add New Item").first().click();
      const [picker] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByRole("button", { name: "Scan several items" }).click()]); await picker.setFiles(PHOTO);
      await t.page.getByText(/Found 3 items/).waitFor(); await t.shot("app-" + brand + "-" + partial);
      ok(await has("bt-batch-partial") === (home && partial) && await has("bt-batch-missing") === (home && !partial), home ? "the right note about missing things" : "no BinTrove notes");
      ok(await has("bt-ask-bin") === home, home ? "asks which bin" : "doesn't ask about bins");
      if (home) { await t.page.locator("#bt-which-bin").selectOption(BIN); ok(!(await has("bt-ask-bin")), "stops asking once a bin is picked"); }
      await t.page.getByRole("button", { name: "Add 3 items", exact: true }).click(); await t.page.waitForTimeout(1000);
      ok(t.db.items.length === 3 && t.db.items.every((i) => (i.location_id === BIN) === home), "saved in the right place", t.db.items.map((i) => i.location_id));
    });
  run("BinTrove · scan with today's scanner", {}, async (t, ok) => {
    await t.inventory(); await scanThree(t); ok(await t.page.getByTestId("bt-batch-partial").count() === 0, "no note when the list is complete");
  });
  run("BinTrove · the scanner says why it failed", { scan: () => [502, { error: "parse", message: "Couldn't read that photo. Try a clearer or closer shot, or add items manually." }] }, async (t, ok) => {
    await t.inventory(); await t.openScan(); await choose(t).setInputFiles(PHOTO);
    ok(await t.onScreen("Couldn't read that photo"), "the reason is on screen", await t.text()); await t.shot("scan-failed");
    ok(t.log.scans.length === 0, "not noted twice (the scanner records its own)", t.log.scans);
  });
  for (const [name, opts, reason] of [["never answers", { scan: () => null }, "error:no_answer"], ["never gets the photo", { uploadFails: true }, "error:photo_not_uploaded"]])
    run("BinTrove · the scanner " + name, opts, async (t, ok) => {
      await t.inventory(); await t.openScan(); await choose(t).setInputFiles(PHOTO); await t.page.getByText(/didn't work|couldn't be used/).first().waitFor(); await t.page.waitForTimeout(400);
      ok(t.log.scans.length === 1 && t.log.scans[0].status === reason && t.log.scans[0].org_id === ME, "recorded as " + reason, t.log.scans);
    });
  for (const brand of ["bintrove", "theatre4u", "artstracker"])
    run(brand + " · password reset link", { brand, url: "/reset-password.html#access_token=" + jwt + "&expires_in=3600&refresh_token=r&token_type=bearer&type=recovery" }, async (t, ok) => {
      const home = brand === "bintrove";
      await t.page.locator("input[type=password]").first().waitFor(); await t.shot("reset-" + brand);
      for (const i of await t.page.locator("input[type=password]").all()) await i.fill("new-test-pass-1");
      await t.page.locator("button").filter({ hasText: /password|save|update/i }).first().click(); await t.page.waitForTimeout(1200);
      ok(t.log.auth.includes("PUT /auth/v1/user"), "the new password is saved", t.log.auth);
      ok([...t.log.hosts].join() === (home ? HOME : SCHOOLS), "only its own project is contacted", [...t.log.hosts]);
      ok(/BinTrove/.test(await t.text()) === home, "shows the right name", await t.text());
      ok(home ? t.log.pixel === 0 : t.log.pixel > 0, "schools ad pixel: " + (home ? "not loaded" : "as before"), t.log.pixel);
    });
  for (const brand of ["theatre4u", "artstracker"])
    run(brand + " · unchanged", { brand, items: 2 }, async (t, ok) => {
      await t.inventory();
      ok(await t.page.getByText(/Getting started/i).count() > 0, "the guide still shows under 5 items");
      ok(await t.page.locator(".bt-hero-small").count() === 0, "the banner keeps its size");
      await t.openScan();
      ok(await t.page.getByRole("button", { name: /Take \/ choose photo/ }).isVisible() && await t.page.getByTestId("bt-batch-choose").count() === 0, "one photo button, as before");
      await t.page.locator("input[type=file][capture]").last().setInputFiles(PHOTO); await t.page.getByText(/Found 3 items/).waitFor(); await saveAll(t); await t.page.waitForTimeout(1200);
      ok(t.db.items.length === 5, "items are saved", t.db.items.length);
      ok(await t.page.getByTestId("bt-saved-msg").count() === 0 && t.log.scans.length === 0, "none of the BinTrove messages");
    });
  await Promise.all([work(), work(), work(), work()]);
  await browser.close(); console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();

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

async function open(browser, { brand = "bintrove", url = "/", size = PHONE, items = 0, binName = "Christmas tree", scan = () => [200, THREE], uploadFails = false, roomFor = Infinity, resetFails = false, saveFails = false, signedIn = true, noBins = false, filter = null, removeFails = Infinity, org = {}, sorts, closeFails = false, interest = [], interestDelay = 0, first = false, steps = true, reminder = null, optedOut = false, bins = null, itemsFail = false }) {
  const host = HOSTS[brand], home = brand === "bintrove", REF = home ? HOME : SCHOOLS;
  const vertical = home ? "home" : "theatre";
  const ORG = { id: ME, name: "Test", owner_id: ME, vertical, verticals_enabled: [vertical], onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z",
    ...(home ? { kind: "home", home_plan: "free", org_type: "home" } : { plan: "pro", org_type: "school" }), ...org };
  const db = { items: Array.isArray(items) ? items.map((x, i) => ({ id: `ccccccc${i}-0000-4000-8000-000000000001`, location_id: null, category: "other", condition: "Good", qty: 1, avail: "In Stock", mkt: "Not Listed", tags: [], img: null, org_id: ME, vertical, added: "2026-11-02T00:00:00Z", ...x })) : Array.from({ length: items }, (_, i) => ({ id: `ccccccc${i}-0000-4000-8000-000000000001`, name: "Old thing " + (i + 1), location_id: null, category: "other", condition: "Good", qty: 1, avail: "Stored", mkt: "Not Listed", tags: [], img: null, org_id: ME, vertical, added: "2026-11-02T00:00:00Z" })),
    bins: home && !noBins ? [{ id: BIN, name: binName, code: null, location_type: "named", vertical: "home", org_id: ME }] : [] };
  let saves = 0; const log = { hosts: new Set(), scans: [], auth: [], pixel: 0, dialogs: [], schools: [], deletes: [], patches: [], closes: [], sorts: [], invoices: [], interest: [], interestFails: 0, interestReads: 0, steps: [], asks: 0 };
  if (bins) db.bins = bins.map((b) => ({ code: null, location_type: "named", vertical: "home", org_id: ME, ...b }));
  const phone = size !== COMPUTER;
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 2, isMobile: phone, hasTouch: phone });
  if (!url.startsWith("/reset") && signedIn) await ctx.addInitScript(([k, v]) => localStorage.setItem(k, v), [`sb-${REF}-auth-token`, JSON.stringify(session)]);
  // The one-button first screen has its own cases (first: true). Everything else starts past it.
  if (!first) await ctx.addInitScript((id) => sessionStorage.setItem("bt_quiet_first_" + id, "1"), ME);
  if (filter) await ctx.addInitScript(([k, v]) => { if (!sessionStorage.f) { sessionStorage.f = 1; localStorage.setItem(k, v); } }, ["t4u_catf_" + ME, filter]);
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, method = req.method();
    if (u.hostname === host) {
      const fp = path.join(DIST, p === "/holiday" ? "/home-bintrove-holiday.html" : p === "/" ? (home ? "/home-bintrove.html" : brand === "artstracker" ? "/home-artstracker.html" : "/index.html") : decodeURIComponent(p));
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
    if (p === "/functions/v1/scan-item") { const r = await scan(); return r ? json(r[1], r[0]) : route.abort(); }
    if (p === "/functions/v1/close-home") { const b = req.postDataJSON(); log.closes.push([u.hostname.split(".")[0], b]); if (closeFails) return json({ error: "billing", message: "We couldn't cancel your plan, so your account is still open." }, 502);
      Object.assign(ORG, b.action === "reopen" ? { account_status: "active" } : { account_status: "closed", closed_by: "owner", deletion_scheduled_at: "2027-01-25T20:00:00Z" }); return json({ ok: true, removal_date: "2027-01-25T20:00:00Z" }); }
    if (p === "/functions/v1/sort-items") { const b = req.postDataJSON(); log.sorts.push([u.hostname.split(".")[0], b]); const r = sorts && sorts(b.ids, db); return r ? json(r[1], r[0]) : route.abort(); }
    if (p === "/functions/v1/list-invoices") { log.invoices.push(u.hostname.split(".")[0]); return json({ invoices: [{ id: "in_1", number: "BT-1", amount_cents: 3900, currency: "usd", paid: true, status: "paid", created: 1796083200, description: "BinTrove Home", invoice_pdf: "https://pay.stripe.com/x.pdf" }] }); }
    if (p.startsWith("/functions/")) return json({});
    if (p === "/rest/v1/rpc/remind_me_this_weekend") { log.asks++; return optedOut ? json({ code: "P0001", message: "BINTROVE_OPTED_OUT" }, 400) : json("2027-01-02"); }
    if (p === "/rest/v1/first_steps") { if (!steps) return json({ code: "42P01", message: "no such table" }, 404); log.steps.push(req.postDataJSON()); return json(null, 201); }
    if (p === "/rest/v1/weekend_reminders") return reminder ? json(reminder) : json({ code: "42P01", message: "no such table" }, 404);
    if (p === "/rest/v1/items" && method === "GET" && itemsFail) return json({ message: "boom" }, 500);
    if (p.startsWith("/rest/v1/rpc/")) return json(null);
    if (p === "/rest/v1/ai_scan_log" && method === "POST") { log.scans.push(req.postDataJSON()); return json(null, 201); }
    if (p === "/rest/v1/orgs" && method === "GET") return json(single ? ORG : [ORG]);
    if (p === "/rest/v1/feature_interest") { // interest: earlier answers, or null when the table isn't there yet
      if (method === "GET") { log.interestReads++; await new Promise((r) => setTimeout(r, interestDelay)); }
      if (!interest) return json({ code: "42P01", message: "no such table" }, 404);
      if (method === "GET") return json(interest.map((answer) => ({ answer })));
      const b = req.postDataJSON(); log.interest.push(b); if (b.answer !== "seen" && log.interestFails-- > 0) return json({ message: "boom" }, 500);
      return json(null, 201); }
    const table = { "/rest/v1/items": "items", "/rest/v1/storage_locations": "bins" }[p];
    if (table) {
      if (method === "POST") {
        if (table === "items" && db.items.length >= roomFor) return json({ code: "P0001", message: "BINTROVE_CAP: item limit" }, 400);
        if (table === "items" && (saveFails === true || (saveFails && ++saves === saveFails))) return json({ message: "boom" }, 500);
        const row = { id: `ddddddd${db[table].length}-0000-4000-8000-000000000001`, ...[].concat(req.postDataJSON())[0], added: new Date().toISOString() };
        db[table].unshift(row); return json(single ? row : [row], 201);
      }
      const ids = (u.searchParams.get("id") || "").match(/^in\.\((.*)\)$/)?.[1].split(",");
      if ((method === "DELETE" || method === "PATCH") && ids) { // several at once: removeFails is how many of them work
        log[method === "DELETE" ? "deletes" : "patches"].push(u.search);
        const hit = db[table].filter((x) => ids.includes(x.id) && x.org_id === (u.searchParams.get("org_id") || "").replace("eq.", "")).filter((x) => u.searchParams.getAll("category").every((f) => f === "is.null" ? x.category === null : f.startsWith("in.(") && f.slice(4, -1).split(",").map((c) => c.replace(/"/g, "")).includes(x.category))).slice(0, removeFails);
        if (method === "DELETE") db[table] = db[table].filter((x) => !hit.includes(x)); else hit.forEach((x) => Object.assign(x, req.postDataJSON()));
        return json(hit.map((x) => ({ id: x.id })));
      }
      const q = (k) => (u.searchParams.get(k) || "").replace("eq.", "");
      if (method === "DELETE" && q("id")) { db[table] = db[table].filter((x) => x.id !== q("id")); return json(null, 204); }
      let rows = db[table].filter((x) => (q("location_id") !== "is.null" || !x.location_id) && (!q("id") || x.id === q("id")) && (!q("location_id") || q("location_id") === "is.null" || x.location_id === q("location_id")) && (!q("category") || x.category === q("category")));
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
  const scanThree = async (t) => {
    if (t.db.items.length) { await t.page.getByRole("button", { name: /^Add/ }).last().click(); await t.page.locator(".addmenu-item").filter({ hasText: /scan/i }).first().click(); } else await t.openScan();
    await t.page.locator("input[type=file][capture]").last().setInputFiles(PHOTO); await t.page.getByText(/Found 3 items/).waitFor(); };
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
  for (const [label, size] of [["phone", PHONE], ["computer", COMPUTER]]) {
    run(`BinTrove · undo a scan · ${label}`, { size, items: 2 }, async (t, ok) => {
      await t.inventory(); await scanThree(t); await t.page.getByTestId("bt-batch-bin").selectOption(BIN); await saveAll(t); await t.page.getByTestId("bt-undo").waitFor(); await t.page.waitForTimeout(500); await t.shot("undo-" + size[0]);
      await t.page.getByTestId("bt-undo").click(); ok(await t.onScreen("Undone. 3 items removed."), "says what was undone", await t.text());
      ok(t.db.items.length === 2 && t.db.items.every((i) => /^Old thing/.test(i.name)), "only the three just saved are gone", t.db.items.map((i) => i.name));
      ok(t.log.deletes.length === 1 && /org_id=eq\./.test(t.log.deletes[0]), "one delete, by id, in this home", t.log.deletes);
      ok(await t.page.getByTestId("bt-undo").count() === 0, "can't be pressed twice"); ok(!(await t.page.getByText("Red Tree Skirt").count()), "and gone from the list");
    });
    run(`BinTrove · delete several · ${label}`, { size, items: 7 }, async (t, ok) => {
      await t.inventory(); await t.page.getByRole("button", { name: /Bulk Edit|Select/ }).first().click();
      ok(await t.page.getByTestId("bt-delete-selected").count() === 0, "no Delete until something is picked");
      for (const n of [2, 4, 5]) await t.page.getByText("Old thing " + n, { exact: true }).first().click();
      await t.page.waitForTimeout(300); await t.shot("select-" + size[0]);
      await t.page.getByTestId("bt-delete-selected").click(); await t.page.getByTestId("bt-confirm-many").waitFor(); await t.page.waitForTimeout(300); await t.shot("confirm-" + size[0]);
      ok(/Old thing 2, Old thing 4, Old thing 5\. This can’t be undone/.test(await t.page.getByTestId("bt-confirm-many").innerText()), "names what will go", await t.page.getByTestId("bt-confirm-many").innerText());
      await t.page.getByRole("button", { name: "Cancel" }).last().click(); ok(t.db.items.length === 7, "Cancel deletes nothing");
      await t.page.getByTestId("bt-delete-selected").click(); await t.page.getByRole("button", { name: "Delete 3" }).last().click();
      ok(await t.onScreen("3 items deleted."), "says so", await t.text());
      ok(t.db.items.map((i) => i.name.slice(-1)).join("") === "1367", "exactly those three", t.db.items.map((i) => i.name));
      ok(await t.page.getByText("Old thing 4", { exact: true }).count() === 0, "gone from the list");
    });
  }
  for (const [label, url, size] of [["phone", "/", PHONE], ["small phone", "/", SMALL], ["computer", "/", COMPUTER], ["phone page (app.html)", "/app.html", PHONE]]) {
    const card = (t) => t.page.getByTestId("bt-garage"), settle = (t) => t.page.waitForTimeout(1200), G = { url, size };
    const said = (t) => t.log.interest.map((x) => x.answer).join();
    run(`BinTrove · garage sale bin · ${label} · yes`, { ...G, items: 4 }, async (t, ok) => {
      await card(t).waitFor();
      if (size !== SMALL) { ok(await t.onScreen("Garage Sale Bin, coming soon. Want it?"), "on the first screen, without scrolling"); const b = await card(t).getByRole("button", { name: "Yes, I want it" }).boundingBox(); ok(b.y + b.height <= size[1], "with its buttons", b); }
      const add = await t.page.getByRole("button", { name: /Add (an|New) item/i }).first().boundingBox(), box = await card(t).boundingBox(); ok(add.y + add.height <= box.y + 1, "adding an item comes first", [add, box]);
      await card(t).scrollIntoViewIfNeeded(); await settle(t); await t.shot("garage-ask-" + (url === "/" ? size[0] : "app"));
      ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing runs off the side");
      t.log.interestFails = 1; await card(t).getByRole("button", { name: "Yes, I want it" }).click();
      ok(await t.onScreen("That didn't save. Please try again."), "a failed save is not called counted");
      await card(t).getByRole("button", { name: "Yes, I want it" }).click(); ok(await t.onScreen("Thanks! We counted your vote."), "says thanks"); await t.shot("garage-thanks-" + (url === "/" ? size[0] : "app"));
      ok(said(t) === "seen,want,want" && t.log.interest.every((x) => x.org_id === ME && x.feature === "garage_sale_bin" && Object.keys(x).length === 3), "saves only the home, the feature and the answer", t.log.interest);
      const reads = t.log.interestReads; await t.page.reload(); await t.page.getByText("Old thing 1").first().waitFor(); await settle(t); ok(await t.page.locator("[data-testid^=bt-garage]").count() === 0 && t.log.interestReads === reads, "stays gone after a reload, with no gap and no second ask");
    });
    if (size === PHONE) run(`BinTrove · garage sale bin · ${label} · below a short screen`, { url, size: [390, url === "/" ? 480 : 220], items: 4 }, async (t, ok) => {
      await card(t).waitFor(); await settle(t); ok(!t.log.interest.length, "not counted as seen until it's on screen", t.log.interest);
      await card(t).scrollIntoViewIfNeeded(); await settle(t); ok(said(t) === "seen", "then counted once", t.log.interest);
    });
    run(`BinTrove · garage sale bin · ${label} · slow connection`, { ...G, items: 4, interestDelay: 1500 }, async (t, ok) => {
      const space = t.page.getByTestId("bt-garage-space"), y = async () => (await t.page.getByText("Old thing 1").first().boundingBox()).y;
      await space.waitFor(); const before = await y(), h1 = (await space.boundingBox()).height; ok(await space.getByRole("button").count() === 0 && !t.log.interest.length, "its space is held, with nothing to tap or count yet");
      await card(t).waitFor(); ok(Math.abs(await y() - before) < 1 && Math.abs((await card(t).boundingBox()).height - h1) < 1, "nothing on the page moves when it arrives", [before, await y()]);
    });
    run(`BinTrove · garage sale bin · ${label} · no reply`, { ...G, items: 4, interestDelay: 5000 }, async (t, ok) => {
      const any = t.page.locator("[data-testid^=bt-garage]"); await any.waitFor(); await any.waitFor({ state: "detached", timeout: 4500 }); await t.page.waitForTimeout(3500);
      ok(await any.count() === 0 && !t.log.interest.length, "the space closes after 3 seconds and a late reply doesn't bring it back");
    });
    run(`BinTrove · garage sale bin · ${label} · no`, { ...G, items: 4, interest: ["seen"] }, async (t, ok) => { await card(t).getByRole("button", { name: "No thanks" }).click(); await settle(t); ok(await card(t).count() === 0 && said(t) === "no", "goes away, and seeing it again isn't saved twice", t.log.interest); });
    for (const [why, o] of [["2 items", { items: 2 }], ["already said yes", { items: 4, interest: ["seen", "want"] }], ["already said no", { items: 4, interest: ["seen", "no"] }], ["no table yet", { items: 4, interest: null }]])
      run(`BinTrove · garage sale bin · ${label} · hidden: ${why}`, { ...G, ...o }, async (t, ok) => { await settle(t); await t.page.waitForTimeout(800); ok(await t.page.locator("[data-testid^=bt-garage]").count() === 0 && !t.log.interest.length && /Old thing 1/.test(await t.page.locator("body").innerText()), "not shown, nothing saved", t.log.interest); });
  }
  for (const brand of ["theatre4u", "artstracker"]) for (const url of ["/", "/app.html"])
    run(`${brand} · no garage sale bin · ${url}`, { brand, url, items: 4 }, async (t, ok) => { await t.page.waitForTimeout(2000); const body = await t.page.locator("body").innerText(); ok(/Inventory|Recent items/i.test(body) && await t.page.getByTestId("bt-garage").count() === 0 && !t.log.interest.length, "signed in, and not shown", body.slice(0, 200)); });
  for (const [word, says] of [["thing 4", "Old thing 2, Old thing 4. 1 item isn’t in the list you’re looking at."], ["thing 6", "Old thing 2, Old thing 4. None of these are in the list you’re looking at."], ["", "Old thing 2, Old thing 4. This can’t be undone."]]) {
    run(`BinTrove · delete several, then search "${word}"`, { items: 7 }, async (t, ok) => {
      await t.inventory(); await t.page.getByRole("button", { name: /Bulk Edit|Select/ }).first().click();
      for (const n of [2, 4]) await t.page.getByText("Old thing " + n, { exact: true }).first().click();
      if (word) { await t.page.locator('input[placeholder*="earch"]').first().fill(word); await t.page.waitForTimeout(700); }
      await t.page.getByTestId("bt-delete-selected").click(); const asks = await t.page.getByTestId("bt-confirm-many").innerText(); await t.shot("hidden-" + (word.slice(-1) || "none"));
      ok(asks.includes(says) && asks.includes("This can’t be undone"), "names every item it will delete", asks);
      await t.page.getByRole("button", { name: "Delete 2" }).last().click(); await t.page.waitForTimeout(700); ok(t.db.items.map((i) => i.name.slice(-1)).join("") === "13567", "and deletes just those", t.db.items.map((i) => i.name));
    });
  }
  const more = async (t) => { const b = t.page.getByTestId("bt-more-tools"); if (await b.count()) await b.click(); }; // BinTrove tucks the tools away while there are under 5 items
  const pick = async (t, ...ns) => { await t.inventory(); await more(t); await t.page.getByRole("button", { name: /Bulk Edit|Select/ }).first().click(); for (const n of ns) await t.page.getByText("Old thing " + n, { exact: true }).first().click(); await t.page.getByRole("button", { name: /Auto-categorize/ }).click(); };
  const some = (list) => list.map((category, i) => ({ name: "Old thing " + (i + 1), category }));
  const sortsTo = (to, meanwhile) => (ids, db) => { const r = [200, { categories: Object.fromEntries(ids.map((id) => [id, db.items.find((i) => i.id === id).name === "Old thing 4" ? "other" : to])) }]; meanwhile?.(db); return r; };
  for (const [brand, to, chosen] of [["bintrove", "tools", "keepsakes"], ["theatre4u", "props", "costumes"], ["artstracker", "props", "costumes"]]) {
    run(brand + " · auto-categorize", { brand, size: COMPUTER, items: some(["other", null, chosen, "other", "other"]), sorts: sortsTo(to) }, async (t, ok) => {
      await pick(t, 1, 2, 3, 4); ok(await t.onScreen("2 items sorted into categories. 1 stayed as it was. 1 already had a category, so it was left alone."), "says what really changed", await t.text());
      const ref = brand === "bintrove" ? HOME : SCHOOLS;
      ok(t.log.sorts.length === 1 && t.log.sorts[0][0] === ref && t.log.sorts[0][1].ids.length === 3 && !JSON.stringify(t.log.sorts).includes("Old thing"), "asks the site's own project, by id, leaving out the chosen one", t.log.sorts.map((x) => [x[0], x[1].ids]));
      ok(t.db.items.map((i) => i.category).join() === [to, to, chosen, "other", "other"].join(), "saves just those, and never changes a chosen category", t.db.items.map((i) => i.category));
      ok(t.log.patches.length === 2 && t.log.patches.every((x) => /org_id=eq/.test(x) && /category=(is\.null|in\.)/.test(x)), "the save checks again", t.log.patches);
      if (brand === "bintrove") ok(!t.log.schools.some((x) => /functions/.test(x) && !/track-visit/.test(x)), "no items go to the schools project (it only counts page visits)", t.log.schools);
    });
    run(brand + " · auto-categorize while someone picks a category", { brand, size: COMPUTER, items: some(["other", "other"]), sorts: sortsTo(to, (db) => { db.items[0].category = chosen; }) }, async (t, ok) => {
      await pick(t, 1, 2); ok(await t.onScreen("1 item sorted into categories. 1 stayed as it was."), "says so", await t.text());
      ok(t.db.items.map((i) => i.category).join() === [chosen, to].join(), "their choice wins", t.db.items.map((i) => i.category));
    });
    run(brand + " · auto-categorize when everything has one", { brand, size: COMPUTER, items: some([chosen, chosen]) }, async (t, ok) => {
      await pick(t, 1, 2); ok(await t.onScreen("Nothing to sort. 2 already had a category, so they were left alone."), "says so", await t.text()); ok(!t.log.sorts.length && !t.log.patches.length, "asks and saves nothing");
    });
  }
  for (const brand of ["theatre4u", "artstracker"]) run(brand + " · auto-categorize across all departments", { brand, size: COMPUTER, org: { verticals_enabled: ["theatre", "music"] }, items: [{ name: "Old thing 1", category: "other" }, { name: "Old thing 2", category: "other", vertical: "music" }, { name: "Old thing 3", category: "brass", vertical: "music" }],
    sorts: (ids, db) => [200, { categories: Object.fromEntries(ids.map((id) => [id, db.items.find((i) => i.id === id).vertical === "music" ? "percussion" : "props"])) }] }, async (t, ok) => {
    await t.inventory(); await t.page.locator('select[title="Filter by department"]').selectOption("all"); await t.page.getByText("Old thing 2", { exact: true }).first().waitFor();
    await t.page.getByRole("button", { name: /Bulk Edit|Select/ }).first().click(); for (const n of [1, 2, 3]) await t.page.getByText("Old thing " + n, { exact: true }).first().click(); await t.page.getByRole("button", { name: /Auto-categorize/ }).click();
    ok(await t.onScreen("2 items sorted into categories. 1 already had a category, so it was left alone."), "says so", await t.text());
    ok(t.log.sorts.length === 2 && t.log.sorts.every(([, b]) => b.ids.length === 1 && b.categories.some((c) => c.id === (b.vertical === "music" ? "percussion" : "props")) && !b.categories.some((c) => c.id === (b.vertical === "music" ? "props" : "percussion"))), "asks once per department, with that department's categories", t.log.sorts.map(([, b]) => [b.vertical, b.categories.map((c) => c.id)]));
    ok(t.db.items.map((i) => i.category).join() === "props,percussion,brass", "each lands in its own department's category", t.db.items.map((i) => i.category));
  });
  run("theatre4u · auto-categorize with one hidden by a search", { brand: "theatre4u", size: COMPUTER, items: some(["other", "other"]), sorts: sortsTo("props") }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: /Bulk Edit|Select/ }).first().click(); for (const n of [1, 2]) await t.page.getByText("Old thing " + n, { exact: true }).first().click();
    await t.page.locator('input[placeholder*="earch"]').first().fill("thing 1"); await t.page.waitForTimeout(700); await t.page.getByRole("button", { name: /Auto-categorize/ }).click();
    ok(await t.onScreen("1 item sorted into categories. 1 you picked isn’t in this list, so it was skipped."), "says one was skipped", await t.text()); ok(t.db.items.map((i) => i.category).join() === "props,other", "and leaves it alone", t.db.items.map((i) => i.category));
  });
  run("theatre4u · auto-categorize where Other was renamed", { brand: "theatre4u", size: COMPUTER, org: { category_labels: { "theatre:other": "Puppets" } }, items: some(["other", null, ""]), sorts: sortsTo("props") }, async (t, ok) => {
    await pick(t, 1, 2, 3); ok(await t.onScreen("2 items sorted into categories. 1 already had a category, so it was left alone."), "says so", await t.text()); ok(t.db.items.map((i) => i.category).join() === "other,props,props", "what was put there stays", t.db.items.map((i) => i.category));
  });
  run("BinTrove · auto-categorize when it can't", { items: 2, sorts: () => [502, { error: "ai", message: "Couldn't sort those right now. Please try again." }] }, async (t, ok) => {
    await pick(t, 1, 2); await t.page.waitForTimeout(700); ok(t.log.dialogs.join() === "Couldn't sort those right now. Please try again.", "says so", t.log.dialogs);
    ok(t.db.items.every((i) => i.category === "other"), "changes nothing"); ok(await t.page.getByTestId("bt-delete-selected").count() === 1, "keeps the selection");
  });
  run("BinTrove · auto-categorize with no connection", { items: 2 }, async (t, ok) => { await pick(t, 1); await t.page.waitForTimeout(700); ok(/Couldn't sort/.test(t.log.dialogs.join()), "says so", t.log.dialogs); });
  run("BinTrove · invoices on the Account page", { size: COMPUTER, org: { home_plan: "home" } }, async (t, ok) => {
    await t.page.getByRole("button", { name: "Account" }).first().click().catch(() => t.page.getByText("Account", { exact: true }).first().click()); await t.page.getByText("BinTrove Home", { exact: false }).first().waitFor();
    ok(await t.page.getByText("$39.00").count() === 1, "lists a payment"); ok(t.log.invoices.length > 0 && t.log.invoices.every((h) => h === HOME), "from BinTrove's own project", t.log.invoices);
  });
  run("BinTrove · delete several when only some go", { items: 5, removeFails: 1 }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: /Bulk Edit|Select/ }).first().click();
    for (const n of [1, 2, 3]) await t.page.getByText("Old thing " + n, { exact: true }).first().click();
    await t.page.getByTestId("bt-delete-selected").click(); await t.page.getByRole("button", { name: "Delete 3" }).last().click(); await t.page.waitForTimeout(800);
    ok(t.log.dialogs.some((d) => /2 couldn't be deleted/.test(d)), "says two are still there", t.log.dialogs); ok(await t.onScreen("1 item deleted."), "and that one went");
  });
  run("BinTrove · undo that doesn't work", { removeFails: 0 }, async (t, ok) => {
    await t.inventory(); await scanThree(t); await t.page.getByTestId("bt-batch-bin").selectOption(BIN); await saveAll(t); await t.page.getByTestId("bt-undo").click(); await t.page.waitForTimeout(800);
    ok(t.log.dialogs.some((d) => /Couldn't undo/.test(d)), "says so", t.log.dialogs); ok(await t.page.getByTestId("bt-undo").isVisible(), "and it can be tried again");
  });
  run("BinTrove · saved without a bin, then put in one", {}, async (t, ok) => {
    await t.inventory(); await scanThree(t); await saveAll(t); await t.page.getByTestId("bt-saved-bin").waitFor(); await t.page.waitForTimeout(400); await t.shot("saved-nobin");
    ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "fits the phone");
    await t.page.getByTestId("bt-saved-bin").selectOption(BIN);
    ok(await t.onScreen("Saved 3 items in Christmas tree."), "says where they are now", await t.text());
    ok(t.db.items.every((i) => i.location_id === BIN && i.location === "Christmas tree"), "filed by the bin's id and name", t.db.items);
    ok(await t.page.getByTestId("bt-undo").isVisible(), "Undo is still there");
  });
  run("BinTrove · older things that aren't in a bin", { items: [...Array(6)].map((_, i) => ({ name: "Old thing " + (i + 1), location_id: i < 2 ? BIN : null, location: i < 2 ? "Christmas tree" : "" })) }, async (t, ok) => {
    await t.inventory(); const link = t.page.getByTestId("bt-unfiled"); ok(await link.innerText() === "4 not in a bin. Fix", "says how many", await link.innerText()); await link.click(); await t.page.waitForTimeout(500);
    ok(await t.page.getByText("Old thing 1", { exact: true }).count() === 0 && await t.page.getByText("Old thing 6", { exact: true }).count() > 0, "shows only those"); await t.shot("unfiled");
    for (const n of [3, 4]) await t.page.getByText("Old thing " + n, { exact: true }).first().click();
    await t.page.getByTestId("bt-bulk-bin").selectOption(BIN); await t.page.getByRole("button", { name: /^Apply/ }).click();
    ok(await t.onScreen("2 items now in Christmas tree."), "says it worked", await t.text()); ok(t.db.items.filter((i) => i.location_id === BIN).length === 4, "two more are in the bin");
    ok(await link.innerText() === "Show everything", "stays on the rest"); await link.click(); ok(await t.onScreen("Old thing 1"), "and back to everything");
  });
  run("BinTrove · home page buttons and photo count", { size: COMPUTER, items: [{ name: "A", img: "https://mdwuholylehviwezmadf.supabase.co/storage/v1/x.jpg" }, { name: "B", images: ["https://mdwuholylehviwezmadf.supabase.co/storage/v1/y.jpg"] }, { name: "C" }, { name: "D" }, { name: "E" }, { name: "F" }] }, async (t, ok) => {
    await t.page.getByText("Add a bin").first().waitFor(); const body = (await t.page.locator("body").innerText()).replace(/\s+/g, " ");
    ok(/2 ?With photos|With photos ?2/i.test(body), "counts photos", body.match(/.{20}With photos.{20}/i)); await t.shot("home");
    await t.page.getByRole("button", { name: /Add a bin/ }).first().click(); await t.page.getByPlaceholder(/e\.g\. G1/).waitFor(); await t.page.waitForTimeout(300); await t.shot("add-bin");
    ok(await t.page.getByText("Add a bin").last().isVisible(), "Add a bin opens the bin form"); const form = await t.page.locator("body").innerText(); ok(!/Storage Location|Named location|SC1/.test(form), "in home words");
  });
  for (const [ad, words, search] of [["tape_measure", "Do we own a tape measure?", "Junk drawer"], ["coffee_maker", "Snap every box", "Kitchen box 1"], ["christmas_realistic", "Take one photo", "Tree bin"], ["constructor", "Take one photo", "Tree bin"]])
    run("BinTrove · holiday page from the ad " + ad, { signedIn: false, url: "/holiday?utm_source=facebook&utm_campaign=newyear2027&utm_content=" + ad }, async (t, ok) => {
      await t.page.locator("h1").first().waitFor(); const body = await t.page.locator("body").innerText();
      ok(body.includes(words) && body.includes(search), "says what the ad said", body.slice(0, 200)); ok(await t.page.locator("#bt-signup, input[type=email]").count() > 0, "with the same sign-up form");
      if (/tape|coffee/.test(ad)) ok(!/December|Christmas|decoration|tree skirt/i.test(body), "and nothing about Christmas", body.match(/.{30}(December|Christmas|decoration|tree skirt).{30}/i)); await t.shot("ad-" + ad);
    });
  const toClose = async (t) => {
    await t.page.waitForFunction(() => { const b = [...document.querySelectorAll(".sidebar *")].find((e) => /^\W*Account$/.test(e.textContent.trim())); if (b) b.click(); return !!b; });
    await t.page.getByRole("button", { name: "Close my account" }).click(); await t.page.getByTestId("bt-close-panel").scrollIntoViewIfNeeded();
  };
  for (const home_plan of ["free", "home"])
    run("BinTrove · close my account, then reopen · " + home_plan, { items: 2, org: { home_plan, account_status: "active" } }, async (t, ok) => {
      await toClose(t); await t.page.waitForTimeout(300); const go = t.page.getByTestId("bt-close-panel").getByRole("button", { name: "Close my account" });
      ok(/paid plan is canceled/.test(await t.page.getByTestId("bt-close-panel").innerText()) === (home_plan === "home"), "says what happens to a paid plan, only if there is one"); await t.shot("close-" + home_plan);
      ok(await go.isDisabled(), "can't be pressed by accident"); await t.page.getByLabel("Type CLOSE to confirm").fill("clos"); ok(await go.isDisabled(), "nor with half the word");
      await t.page.getByLabel("Type CLOSE to confirm").fill("close"); await go.click(); await t.page.getByTestId("bt-closed-now").waitFor();
      ok(/January 25, 2027/.test(await t.page.getByTestId("bt-closed-now").innerText()), "says the day everything goes"); ok(t.log.closes[0][0] === HOME && t.log.closes[0][1].confirm === "CLOSE" && !("org_id" in t.log.closes[0][1]), "asks BinTrove's own project", t.log.closes);
      await t.page.reload(); await t.page.getByTestId("bt-closed-home").waitFor(); await t.shot("closed-home"); ok(await t.page.getByText("Old thing 1").count() === 0, "a closed account shows only that it's closed");
      await t.page.getByRole("button", { name: "Reopen my account" }).click(); await t.page.getByTestId("bt-closed-home").waitFor({ state: "detached" }); await t.inventory(); ok(await t.onScreen("Old thing 2") || await t.page.getByText("Old thing 2").count() > 0, "reopening brings everything back");
    });
  run("BinTrove · close my account when it can't", { org: { home_plan: "home" }, closeFails: true }, async (t, ok) => {
    await toClose(t); await t.page.getByLabel("Type CLOSE to confirm").fill("CLOSE"); await t.page.getByTestId("bt-close-panel").getByRole("button", { name: "Close my account" }).click();
    ok(await t.onScreen("your account is still open"), "says it's still open"); ok(await t.page.getByTestId("bt-closed-now").count() === 0, "never says it's closed");
  });
  run("BinTrove · phone page (app.html) · a closed account", { url: "/app.html", items: 2, org: { account_status: "closed", closed_by: "owner", deletion_scheduled_at: "2027-01-25T20:00:00Z" } }, async (t, ok) => {
    await t.page.getByTestId("bt-closed-home").waitFor(); await t.shot("closed-app"); ok(/January 25, 2027/.test(await t.text()), "says so, with the day"); ok(await t.page.getByText("Old thing 1").count() === 0, "and shows nothing else");
  });
  run("BinTrove · an account being removed", { org: { account_status: "removing", closed_by: "owner" } }, async (t, ok) => {
    await t.page.getByTestId("bt-closed-home").waitFor(); ok(await t.page.getByRole("button", { name: "Reopen my account" }).count() === 0, "can't be reopened");
  });
  run("BinTrove · the plan's limit partway through a scan", { items: 1, roomFor: 2 }, async (t, ok) => {
    await t.inventory(); await scanThree(t); await saveAll(t); await t.page.getByRole("button", { name: /^Add 2 items/ }).waitFor();
    ok(t.log.dialogs.some((d) => /limit/.test(d)), "says the plan is full", t.log.dialogs); ok(t.db.items.length === 2, "keeps the one that fit, and the other two are still on the list");
  });
  run("BinTrove · trying again into another bin", { saveFails: 2 }, async (t, ok) => {
    await t.inventory(); await scanThree(t); await t.page.getByTestId("bt-batch-bin").selectOption(BIN); await saveAll(t); await t.page.getByRole("button", { name: /^Add 2 items/ }).waitFor();
    await t.page.getByTestId("bt-batch-bin").selectOption(""); await t.page.getByRole("button", { name: /^Add 2 items/ }).click();
    ok(await t.onScreen("Saved 3 items in more than one place."), "doesn't claim they're all together", await t.text());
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
    await handAdd(t, "Holiday lights", /^\W*Add( item| to inventory)?\W*$|save/i); await t.page.getByTestId("bt-ask-bin-skip").click(); await t.page.waitForTimeout(800);
    ok(t.log.dialogs.some((d) => /limit/.test(d)), "says the plan is full", t.log.dialogs);
    ok(await t.page.getByTestId("bt-saved-msg").count() === 0, "never says it was saved");
  });
  run("BinTrove · adding by hand when the save fails", { saveFails: true }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: "One at a time" }).first().click();
    await handAdd(t, "Holiday lights", /^\W*Add Item\W*$/); await t.page.getByTestId("bt-ask-bin-skip").click(); await t.page.waitForTimeout(800);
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
    await t.inventory(); await scanThree(t); const ask = t.page.getByTestId("bt-ask-bin");
    ok(/Name one so you can find them later/.test(await ask.innerText()), "a home with no bins is asked to name one", await ask.innerText()); await t.shot("batch-name-bin");
    await t.page.getByLabel("New bin name").fill("Attic box"); await saveAll(t); ok(await t.onScreen("Saved 3 items in Attic box."), "a name typed there makes the bin", await t.text());
    ok(t.db.bins.length === 1 && t.db.items.length === 3 && t.db.items.every((i) => i.location_id === t.db.bins[0].id), "and all three are in it", t.db);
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
  // ── After the Dec 29 2026 tester videos: ask for a bin, email first, fewer buttons ──
  const addOne = async (t) => { await t.inventory(); await t.page.getByRole("button", { name: /One at a time|Add First Item/ }).first().click(); await handAdd(t, "Holiday lights", /^\W*Add Item\W*$/); await t.page.getByTestId("bt-ask-bin").waitFor(); };
  for (const [label, size] of [["phone", PHONE], ["small phone", SMALL], ["computer", COMPUTER]])
    run("BinTrove · first item asks for a bin · " + label, { size, noBins: true }, async (t, ok) => {
      await addOne(t); ok(t.db.items.length === 0, "nothing is saved until it's answered"); ok(await t.onScreen("Which bin is it in?"), "the question is on screen", await t.text()); ok(await t.onScreen("(It can also be a room, a shelf or a closet.)"), "and says it needn't be a bin");
      ok(await t.page.getByTestId("bt-ask-bin-save").isDisabled(), "needs a name first"); ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "fits");
      await t.page.getByTestId("bt-ask-bin-name").fill("Garage shelf"); await t.page.waitForTimeout(500); await t.shot("ask-first-" + size[0]);
      await t.page.getByTestId("bt-ask-bin-save").click(); ok(await t.onScreen('Saved "Holiday lights" in Garage shelf.'), "says where it is", await t.text());
      ok(t.db.bins.length === 1 && t.db.bins[0].vertical === "home" && t.db.bins[0].org_id === ME, "one new bin, in this home", t.db.bins);
      ok(t.db.items.length === 1 && t.db.items[0].location_id === t.db.bins[0].id && t.db.items[0].location === "Garage shelf", "one item, filed by the bin's id and name", t.db.items);
      await t.page.waitForTimeout(600); await t.shot("ask-saved-" + size[0]);
      await t.page.getByRole("button", { name: /^\W*Add\W*$/ }).last().click(); await t.page.locator(".addmenu-item").first().click(); await t.page.waitForTimeout(500);
      await handAdd(t, "Tree stand", /^\W*Add Item\W*$/); await t.page.waitForTimeout(800); ok(t.db.items.length === 2 && t.db.items.every((i) => i.location_id === t.db.bins[0].id), "the next item goes to the same bin without asking", t.db.items);
    });
  run("BinTrove · skipping the bin question", { noBins: true }, async (t, ok) => {
    await addOne(t); await t.page.getByTestId("bt-ask-bin-skip").click(); ok(await t.onScreen("It isn't in a bin yet."), "saved, and says so", await t.text()); ok(t.db.items.length === 1 && !t.db.items[0].location_id && !t.db.bins.length, "no bin made");
    await t.page.getByTestId("bt-saved-newbin").click(); await t.page.getByTestId("bt-name-bin").fill("Hall closet"); await t.shot("skip-then-name"); await t.page.getByTestId("bt-name-bin-save").click();
    ok(await t.onScreen('Saved "Holiday lights" in Hall closet.'), "the message can still file it", await t.text()); ok(t.db.bins.length === 1 && t.db.items[0].location_id === t.db.bins[0].id, "really filed", t.db);
  });
  run("BinTrove · skipped once, not asked again", { noBins: true }, async (t, ok) => {
    await addOne(t); await t.page.getByTestId("bt-ask-bin-skip").click(); await t.onScreen("It isn't in a bin yet.");
    await t.page.getByRole("button", { name: /^\W*Add\W*$/ }).last().click(); await t.page.locator(".addmenu-item").first().click(); await handAdd(t, "Tree stand", /^\W*Add Item\W*$/); await t.page.waitForTimeout(800);
    ok(t.db.items.length === 2 && await t.page.getByTestId("bt-ask-bin").count() === 0, "the second item just saves", t.db.items.length);
    await t.page.getByTestId("bt-unfiled").click(); await t.page.getByTestId("bt-name-bin").fill("Hall closet"); await t.page.getByTestId("bt-name-bin-save").click(); ok(await t.onScreen("Tap the things that go together"), "\"Fix\" lets you name a bin right there", await t.text());
    ok(t.db.bins.length === 1, "made once", t.db.bins);
  });
  run("BinTrove · first item, save fails after the bin is made", { noBins: true, saveFails: 1 }, async (t, ok) => {
    await addOne(t); await t.page.getByTestId("bt-ask-bin-name").fill("Garage shelf"); await t.page.getByTestId("bt-ask-bin-save").click(); await t.page.waitForTimeout(800);
    ok(t.db.items.length === 0 && await t.page.getByPlaceholder("e.g. Holiday lights").inputValue() === "Holiday lights", "keeps what was typed"); await t.page.locator(".modal button").filter({ hasText: /^\W*Add Item\W*$/ }).last().click(); await t.page.waitForTimeout(800);
    ok(t.db.bins.length === 1 && t.db.items.length === 1 && t.db.items[0].location_id === t.db.bins[0].id, "trying again uses the same bin", t.db);
  });
  run("BinTrove · has bins, new device", { items: 1 }, async (t, ok) => {
    await t.inventory(); await t.page.getByRole("button", { name: /^\W*Add\W*$/ }).last().click(); await t.page.locator(".addmenu-item").first().click(); await handAdd(t, "Holiday lights", /^\W*Add Item\W*$/);
    await t.page.getByTestId("bt-ask-bin-pick").selectOption(BIN); await t.shot("ask-pick"); await t.page.getByTestId("bt-ask-bin-save").click(); ok(await t.onScreen('Saved "Holiday lights" in Christmas tree.'), "goes in the bin picked", await t.text()); ok(t.db.bins.length === 1, "no extra bin");
  });
  run("BinTrove · few items, few buttons", { items: 4 }, async (t, ok) => {
    await t.inventory(); const has = (name) => t.page.getByRole("button", { name }).count(); await t.shot("few-buttons");
    ok(!await has(/^Table$/) && !await has(/Print QR/) && !await has(/Export PDF/) && !await has(/^☐ Select$/) && !await has(/^Filters$/), "the extra tools are tucked away");
    ok(await has(/^Items$/) && await has(/Bins$/) && await t.page.locator('input[placeholder*="earch"]').first().isVisible(), "search, Items and Bins stay");
    await t.page.getByTestId("bt-more-tools").click(); ok(await has(/^Table$/) && await has(/Print QR/) && await has(/Export PDF/) && await has(/Select$/) && await has(/^Filters$/), "More brings them all back"); await t.shot("more-buttons");
  });
  run("BinTrove · five items, every button", { items: 5 }, async (t, ok) => { await t.inventory(); ok(await t.page.getByRole("button", { name: /^Table$/ }).count() === 1 && await t.page.getByTestId("bt-more-tools").count() === 0, "as before from five items"); });
  run("BinTrove · few items with a filter left on", { items: 2, filter: "tools" }, async (t, ok) => { await t.inventory(); ok(await t.page.getByRole("button", { name: /^Filters$/ }).count() === 1, "the filter button stays, so it can be cleared"); });
  for (const [label, size] of [["phone", PHONE], ["computer", COMPUTER]])
    run("BinTrove · email sign-up first · " + label, { size, signedIn: false }, async (t, ok) => {
      const y = async (l) => (await l.boundingBox()).y, g = t.page.getByRole("button", { name: "Continue with Google" }), email = t.page.locator("input[type=email]");
      await email.waitFor(); ok(await y(email) < await y(g) && await y(t.page.getByRole("button", { name: /Start Free/ })) < await y(g), "email form, then Google"); ok(await g.count() === 1 && await t.page.getByRole("button", { name: "Continue with Apple" }).count() === 1, "both are still offered, once");
      await t.page.locator("#bt-signup").scrollIntoViewIfNeeded(); await t.shot("signup-" + size[0]); await t.page.getByRole("button", { name: "Sign in", exact: true }).click(); ok(await y(g) < await y(email), "signing in keeps Google on top"); await t.shot("signin-" + size[0]);
    });
  const appAdd = async (t) => { await t.page.locator("nav button, .nav button, .bnav button, button").filter({ hasText: /Add/ }).first().click(); await t.page.getByRole("button", { name: /Skip →/ }).click(); await t.page.getByPlaceholder("e.g. Holiday lights").fill("Holiday lights"); await t.page.getByRole("button", { name: /Add to Inventory/ }).click(); };
  run("BinTrove · phone page (app.html) · first item asks for a bin", { url: "/app.html", noBins: true }, async (t, ok) => {
    await appAdd(t); const ask = t.page.getByTestId("bt-ask-bin"); await ask.waitFor(); ok(t.db.items.length === 0 && /Which bin is it in\? Name one/i.test(await ask.innerText()), "asks before saving", await ask.innerText()); ok(/a room, a shelf or a closet/.test(await ask.innerText()), "and says it needn't be a bin");
    await t.page.getByLabel("New bin name").fill("Garage shelf"); await t.page.waitForTimeout(500); await t.shot("app-ask"); await ask.getByRole("button", { name: "Save" }).click(); await t.page.waitForTimeout(900);
    ok(t.db.bins.length === 1 && t.db.items.length === 1 && t.db.items[0].location_id === t.db.bins[0].id && t.db.items[0].vertical === "home", "one tap makes the bin and saves in it", t.db);
  });
  run("BinTrove · phone page (app.html) · skipping", { url: "/app.html", noBins: true }, async (t, ok) => { await appAdd(t); await t.page.locator(".bt-skip-bin").click(); await t.page.waitForTimeout(900); ok(t.db.items.length === 1 && !t.db.items[0].location_id && !t.db.bins.length, "saves without a bin", t.db); });
  // ── From the separate quality review of the above ──
  const BINS = "/rest/v1/storage_locations", slow = (t, start, method, ms) => t.page.route((u) => u.pathname.startsWith(start), async (r) => { if (r.request().method() === method) await new Promise((z) => setTimeout(z, ms)); await r.fallback(); });
  const binsFail = (t, method = "GET", message = "boom") => t.page.route((u) => u.pathname === BINS, (r) => r.request().method() === method ? r.fulfill({ status: 500, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ message }) }) : r.fallback());
  const another = async (t) => { await t.inventory(); await t.page.getByRole("button", { name: /^\W*Add\W*$/ }).last().click(); await t.page.locator(".addmenu-item").first().click(); };
  const stillOff = async (t) => await t.page.getByTestId("bt-ask-bin-save").isDisabled() && await t.page.getByTestId("bt-ask-bin-skip").isDisabled();
  run("BinTrove · name cleared while asked for a bin", { noBins: true }, async (t, ok) => {
    await addOne(t); await t.page.getByTestId("bt-ask-bin-name").fill("Shelf"); await t.page.getByPlaceholder("e.g. Holiday lights").fill(" "); ok(await stillOff(t), "neither button works without an item name");
    await t.page.getByTestId("bt-ask-bin-name").press("Enter"); await t.page.waitForTimeout(700); ok(!t.db.items.length && !t.db.bins.length, "nor does Enter", t.db);
    await t.page.getByPlaceholder("e.g. Holiday lights").fill("Lamp"); await t.page.getByTestId("bt-ask-bin-save").click(); await t.page.waitForTimeout(800); ok(t.db.items.length === 1 && t.db.items[0].name === "Lamp" && t.db.items[0].location_id === t.db.bins[0].id, "saves once there's a name", t.db);
  });
  run("BinTrove · photo still uploading while asked for a bin", { noBins: true }, async (t, ok) => {
    await addOne(t); await t.page.getByTestId("bt-ask-bin-name").fill("Shelf"); await slow(t, "/storage/", "POST", 2000); await t.page.locator(".modal input[type=file]:not([capture])").last().setInputFiles(PHOTO); await t.page.waitForTimeout(400);
    ok(await stillOff(t), "both wait for the photo"); await t.page.getByTestId("bt-ask-bin-name").press("Enter"); await t.page.waitForTimeout(400); ok(!t.db.items.length && !t.db.bins.length, "so does Enter", t.db);
    await t.page.getByTestId("bt-ask-bin-save").click(); await t.page.waitForTimeout(900); ok(t.db.items.length === 1 && !!t.db.items[0].img, "then saves with the photo", t.db.items); // click waits until it's enabled
  });
  run("BinTrove · bin picked at the top while asked", { items: 1 }, async (t, ok) => {
    await another(t); await handAdd(t, "Lamp", /^\W*Add Item\W*$/); await t.page.getByTestId("bt-ask-bin").waitFor(); await t.page.getByTestId("bt-which-bin").selectOption(BIN); ok(await t.page.getByTestId("bt-ask-bin").count() === 0, "that answers the question");
    await t.page.locator(".modal button").filter({ hasText: /^\W*Add Item\W*$/ }).last().click(); await t.page.waitForTimeout(800); ok(t.db.items.find((i) => i.name === "Lamp")?.location_id === BIN, "and it's used", t.db.items);
  });
  for (const [how, set] of [["slow to load", (t) => slow(t, BINS, "GET", 2500)], ["fail to load", (t) => binsFail(t)]]) {
    run("BinTrove · one item, bins " + how, { items: 1 }, async (t, ok) => {
      await t.inventory(); await set(t); await another(t); await handAdd(t, "Lamp", /^\W*Add Item\W*$/); await t.page.waitForTimeout(900);
      ok(await t.page.getByTestId("bt-ask-bin").count() === 0 && t.db.items.length === 2 && !t.db.items.find((i) => i.name === "Lamp").location_id, "saves without asking someone with bins to name one", t.db.items);
    });
    run("BinTrove · several items, bins " + how, {}, async (t, ok) => {
      await t.inventory(); await set(t); await scanThree(t); ok(await t.page.getByTestId("bt-ask-bin").count() === 0 && await t.page.getByLabel("New bin name").count() === 0 && !/No bins yet/.test(await t.page.getByTestId("bt-batch-bin").innerText()), "never says there are no bins", await t.text());
      if (how === "slow to load") { await t.page.waitForTimeout(3000); ok(/Pick one/.test(await t.page.getByTestId("bt-ask-bin").innerText()), "asks once they're known"); ok(await t.page.getByTestId("bt-ask-any-place").count() === 1, "and says it needn't be a bin"); await t.shot("batch-note"); }
    });
    run("BinTrove · phone page (app.html) · one item, bins " + how, { url: "/app.html" }, async (t, ok) => { await set(t); await appAdd(t); await t.page.waitForTimeout(900); ok(await t.page.getByTestId("bt-ask-bin").count() === 0 && t.db.items.length === 1, "saves without asking", t.db.items); });
  }
  for (const [brand, word, other] of [["bintrove", "Store", "Vendor / Supplier"], ["theatre4u", "Vendor / Supplier", "Store"], ["artstracker", "Vendor / Supplier", "Store"]])
    run(brand + " · where it was bought is called " + word, { brand }, async (t, ok) => {
      await t.inventory(); await t.page.getByRole("button", { name: /One at a time|Add First Item/ }).first().click(); await t.page.getByText(/Purchase & (Value|Funding)/).first().click();
      const label = (w) => t.page.locator(".modal label").filter({ hasText: new RegExp("^" + w + "$") }); await label(word).scrollIntoViewIfNeeded();
      ok(await label(word).count() === 1 && await label(other).count() === 0, "the right word for this site"); await t.shot("store-" + brand);
      if (brand !== "bintrove") return;
      await t.page.getByPlaceholder("e.g. Amazon, Target, Costco").fill("Costco"); await handAdd(t, "Lamp", /^\W*Add Item\W*$/); await t.page.getByTestId("bt-ask-bin-pick").selectOption(BIN); await t.page.getByTestId("bt-ask-bin-save").click(); await t.page.waitForTimeout(800);
      ok(t.db.items[0]?.purchase_vendor === "Costco", "and it still saves in the same place", t.db.items);
    });
  const appThree = async (t) => { await t.page.locator("button").filter({ hasText: /Add/ }).first().click(); const [fc] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByRole("button", { name: /Scan several items/ }).click()]); await fc.setFiles(PHOTO); await t.page.getByText(/Found 3/).waitFor(); };
  const main = (t) => t.page.getByRole("button", { name: /^Add 3/ });
  run("BinTrove · phone page (app.html) · several items, bin name typed but not added", { url: "/app.html", noBins: true }, async (t, ok) => {
    await appThree(t); ok(await t.page.getByTestId("bt-ask-any-place").count() === 1, "says it needn't be a bin"); ok(/without a bin/.test(await main(t).innerText()), "says so when no bin is named"); await t.page.getByLabel("New bin name").fill("Attic box"); ok(!/without a bin/.test(await main(t).innerText()), "and stops once one is typed"); await t.shot("app-typed");
    await main(t).dblclick(); await t.page.waitForTimeout(1500); ok(t.db.bins.length === 1 && t.db.bins[0].name === "Attic box" && t.db.items.length === 3 && t.db.items.every((i) => i.location_id === t.db.bins[0].id), "makes that bin once and files all three in it", t.db);
  });
  run("BinTrove · phone page (app.html) · several items, bin can't be made", { url: "/app.html", noBins: true }, async (t, ok) => {
    await binsFail(t, "POST"); await appThree(t); await t.page.getByLabel("New bin name").fill("Attic box"); await main(t).click(); await t.page.waitForTimeout(900);
    ok(!t.db.items.length && t.log.dialogs.length === 1 && await t.page.getByLabel("New bin name").inputValue() === "Attic box" && await main(t).isEnabled(), "says so, keeps the list and the name", [t.db, t.log.dialogs]);
  });
  run("BinTrove · phone page (app.html) · several items, one fails after the bin is made", { url: "/app.html", noBins: true, saveFails: 2 }, async (t, ok) => {
    await appThree(t); await t.page.getByLabel("New bin name").fill("Attic box"); await main(t).click(); await t.page.waitForTimeout(900); await t.page.getByRole("button", { name: /^Add 2/ }).click(); await t.page.waitForTimeout(900);
    ok(t.db.bins.length === 1 && t.db.items.length === 3 && t.db.items.every((i) => i.location_id === t.db.bins[0].id), "trying again uses the same bin", t.db);
  });
  run("BinTrove · phone page (app.html) · typed a new bin, then picked an old one", { url: "/app.html" }, async (t, ok) => {
    await appThree(t); const s = t.page.locator("#bt-which-bin"); await s.selectOption("__add__"); await t.page.getByLabel("New bin name").fill("Attic box"); await s.selectOption(BIN); await main(t).click(); await t.page.waitForTimeout(1200);
    ok(t.db.bins.length === 1 && t.db.items.length === 3 && t.db.items.every((i) => i.location_id === BIN), "the picked one wins, nothing extra is made", t.db);
  });
  for (const brand of ["theatre4u", "artstracker"]) {
    run(brand + " · adding one item is unchanged", { brand, size: COMPUTER }, async (t, ok) => {
      await t.inventory(); for (const n of [/^Table$/, /Print QR/, /Select$/, /^Filters$/, /^Grid$/]) ok(await t.page.getByRole("button", { name: n }).count() > 0, "still has " + n);
      ok(await t.page.getByTestId("bt-more-tools").count() === 0, "no More button"); await t.page.getByRole("button", { name: /One at a time/ }).first().click(); await t.page.getByPlaceholder("e.g. Victorian Ball Gown").fill("Red cape");
      await t.page.locator(".modal button").filter({ hasText: /^\W*Add Item\W*$/ }).last().click(); await t.page.waitForTimeout(800); ok(t.db.items.length === 1 && await t.page.getByTestId("bt-ask-bin").count() === 0, "saves straight away", t.db.items);
    });
    run(brand + " · phone page (app.html) · adding one item is unchanged", { brand, url: "/app.html" }, async (t, ok) => {
      await t.page.locator("button").filter({ hasText: /Add/ }).first().click(); await t.page.getByRole("button", { name: /Skip →/ }).click(); await t.page.getByPlaceholder("e.g. Victorian Ball Gown").fill("Red cape"); await t.page.getByRole("button", { name: /Add to Inventory/ }).click(); await t.page.waitForTimeout(900);
      ok(t.db.items.length === 1 && await t.page.getByTestId("bt-ask-bin").count() === 0, "saves straight away", t.db.items);
    });
  }
  // ── Dec 30 2026: one button first, "What's inside?" after a bin, practice nearby, a weekend reminder ──
  const first = (t) => t.page.getByTestId("bt-first-photo"), snap = (t, id = "bt-first-camera") => t.page.getByTestId(id).setInputFiles(PHOTO);
  const steps = (t) => t.log.steps.map((x) => x.step).join();
  const covered = (t, sel) => t.page.evaluate((q) => [...document.querySelectorAll(q)].every((e) => { const r = e.getBoundingClientRect(); if (!r.width || r.right < 1 || r.bottom < 1 || r.top > innerHeight) return true; const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !top || !e.contains(top); }), sel);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  for (const url of ["/", "/app.html"]) for (const [label, size] of [["phone", PHONE], ["small phone", SMALL], ...(url === "/" ? [["computer", COMPUTER]] : [])]) {
    const web = url === "/", where = (web ? "website" : "app.html") + " · " + label, tag = (web ? "web" : "app") + "-" + size[0];
    run("BinTrove · first photo · " + where, { url, size, first: true, noBins: true, reminder: [] }, async (t, ok) => {
      await first(t).waitFor(); await t.page.getByTestId("bt-remind").waitFor(); await t.page.waitForTimeout(400); await t.shot("first-" + tag);
      ok(await t.onScreen("Take a photo of what's in one bin") && await t.onScreen(t.phone ? "Take a photo" : "Choose a photo"), "one photo is all it asks for", await t.text());
      ok(await covered(t, ".menu-btn, .sidebar button, .sb-item, .bnav-item, .fab"), "the menu and other buttons wait"); ok(await fits(t), "fits the screen");
      ok(t.phone === (await t.page.getByTestId("bt-first-practice").count() > 0), t.phone ? "offers a drawer to try" : "no camera button on a computer");
      await snap(t, t.phone ? "bt-first-camera" : "bt-first-library"); await t.page.getByText(/Found 3 items/).waitFor(); await t.page.waitForTimeout(700); await t.shot("first-list-" + tag);
      ok(await t.page.getByTitle("Quantity").or(t.page.getByTitle("Qty")).count() === 0, "the list is just names"); ok(await fits(t), "the list fits");
      const go = web ? t.page.getByTestId("bt-first-save") : t.page.getByRole("button", { name: /^Add 3 items/ }); ok(/without a bin/.test(await go.innerText()), "says so while no bin is named");
      await t.page.getByLabel("New bin name").fill("Garage shelf"); ok(!/without/.test(await go.innerText()), "and stops once one is"); await go.click();
      ok(await t.onScreen("Saved 3 items in Garage shelf"), "says what was saved and where", await t.text()); await t.page.waitForTimeout(600); await t.shot("first-saved-" + tag);
      ok(t.db.bins.length === 1 && t.db.items.length === 3 && t.db.items.every((i) => i.location_id === t.db.bins[0].id), "one bin with all three in it", t.db);
      ok(await first(t).count() === 0, "the first screen is done");
      ok(steps(t) === "first_screen_shown,photo_chosen,list_shown,items_saved", "each step kept once", steps(t));
      ok(t.log.steps.every((x) => Object.keys(x).sort().join() === "org_id,step") && !/Skirt|Garage|Star/.test(JSON.stringify(t.log.steps)), "with no names in them", t.log.steps);
      await t.page.reload(); await t.page.waitForTimeout(1500); ok(await first(t).count() === 0, "and it doesn't come back");
    });
  }
  for (const url of ["/", "/app.html"]) {
    const web = url === "/", w = web ? "website" : "app.html", o = { url, first: true };
    run("BinTrove · came back to an empty bin · " + w, { ...o, bins: [{ id: BIN, name: "Attic box", created_at: "2026-12-29T10:00:00Z" }, { id: BIN.replace("2", "3"), name: "Tools", created_at: "2026-12-01T10:00:00Z" }] }, async (t, ok) => {
      await t.page.getByText("What's inside Attic box?").waitFor(); await t.shot("empty-bin-" + (web ? "web" : "app")); ok(true, "asks about the bin made last");
      await snap(t); await t.page.getByText(/Found 3 items/).waitFor(); await (web ? t.page.getByTestId("bt-first-save") : t.page.getByRole("button", { name: "Add 3 items", exact: true })).click(); await t.page.waitForTimeout(1200);
      ok(t.db.bins.length === 2 && t.db.items.length === 3 && t.db.items.every((i) => i.location_id === BIN), "and they go straight in it", t.db.items);
    });
    run("BinTrove · types it in, or looks around · " + w, { ...o, noBins: true }, async (t, ok) => {
      await t.page.getByTestId("bt-first-type").click(); await t.page.getByPlaceholder("e.g. Holiday lights").waitFor(); ok(true, "opens the form");
      if (web) await t.page.locator(".modal button").filter({ hasText: /Cancel|×/ }).last().click(); else await t.page.locator(".sheet-overlay").click({ position: { x: 5, y: 5 } });
      await t.page.waitForTimeout(500); ok(steps(t) === "first_screen_shown,type_instead,form_closed", "closing it is noted", steps(t));
      if (web) { await t.page.evaluate(() => sessionStorage.clear()); await t.page.reload(); await first(t).waitFor(); }
      await t.page.getByTestId("bt-first-leave").click(); await t.page.waitForTimeout(700); ok(await first(t).count() === 0 && await t.page.locator(web ? ".menu-btn" : ".bnav").isVisible(), "the rest of BinTrove is there"); await t.shot("looked-around-" + (web ? "web" : "app"));
      await t.page.reload(); await t.page.waitForTimeout(1500); ok(await first(t).count() === 0, "not asked again this visit");
      if (web) { await t.page.getByRole("button", { name: /Take a photo/ }).first().click(); await first(t).waitFor(); ok(true, "one tap brings it back"); }
    });
    run("BinTrove · the camera doesn't open, then the photo can't be read · " + w, { ...o, noBins: true, scan: () => [502, { error: "parse", message: "Couldn't read that photo. Try a closer one." }] }, async (t, ok) => {
      const [c] = await Promise.all([t.page.waitForEvent("filechooser"), t.page.getByTestId("bt-first-main").click()]); ok(await c.element().getAttribute("capture") === "environment", "the big button opens the camera");
      await t.page.getByTestId("bt-first-stuck").waitFor(); ok(true, "says what to try when no photo comes back"); await t.shot("stuck-" + (web ? "web" : "app"));
      await snap(t); ok(await t.onScreen("Couldn't read that photo"), "says why the photo didn't work", await t.text()); ok(await t.page.getByRole("button", { name: /Take a photo/ }).first().isVisible(), "and can try again"); await t.page.waitForTimeout(300);
      ok(steps(t) === "first_screen_shown,camera_opened,photo_chosen,scan_failed" && !t.errors.length, "noted", steps(t));
    });
    for (const [how, bin] of [["first screen", false], ...(web ? [] : [["new bin", true]])])
      run("BinTrove · the scan never answers · " + how + " · " + w, { url, first: !bin, items: bin ? 1 : 0, noBins: true }, async (t, ok) => {
        let late; await t.page.clock.install(); await t.ctx.route("**/functions/v1/scan-item", (r) => { if (r.request().method() === "OPTIONS") return r.fallback(); late = r; });
        const start = async (name) => { if (!bin) { await first(t).waitFor(); return; } if (!(await t.page.getByRole("button", { name: "+ Add", exact: true }).count())) await t.page.locator(".bnav-item").filter({ hasText: "Account" }).click(); await t.page.getByRole("button", { name: "+ Add", exact: true }).first().click(); await t.page.getByPlaceholder("Name — e.g. Garage Shelf B").fill(name); await t.page.getByRole("button", { name: "Save Location" }).click(); await t.page.getByTestId("bt-bin-ask").waitFor(); };
        const answer = () => late.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(THREE) }).catch(() => {});
        const sent = async () => { for (let i = 0; i < 40 && !late; i++) await new Promise((r) => setTimeout(r, 100)); };
        await start("Attic"); await snap(t); await sent(); ok(await t.page.getByTestId("bt-scan-stop").count() === 0, "no button at first"); await t.page.clock.runFor(6000); await t.page.getByTestId("bt-scan-stop").waitFor(); await t.shot("scan-stop-" + (web ? "web" : "app"));
        await t.page.getByTestId("bt-scan-stop").click(); await answer(); await t.page.clock.runFor(1000); await new Promise((r) => setTimeout(r, 500));
        ok(await t.page.getByText(/Found 3 items/).count() === 0 && (bin || await first(t).isVisible()), "stops, and an answer that comes later is ignored");
        ok(steps(t).endsWith("photo_chosen,scan_stopped"), "noted as stopped, not failed", steps(t));
        late = null; await start("Cellar"); await snap(t); await sent(); await t.page.clock.runFor(76000); ok(await t.onScreen("That took too long."), "gives up by itself and says so", await t.text());
        await answer(); await new Promise((r) => setTimeout(r, 500)); ok(await t.page.getByText(/Found 3 items/).count() === 0, "and stays that way"); ok(t.log.scans.at(-1)?.status === "error:no_answer", "recorded as no answer", t.log.scans);
      });
    run("BinTrove · types it in and saves · " + w, { ...o, noBins: true }, async (t, ok) => {
      await t.page.getByTestId("bt-first-type").click();
      if (web) { await handAdd(t, "Holiday lights", /^\W*Add Item\W*$/); await t.page.getByTestId("bt-ask-bin-skip").click(); } else { await t.page.getByPlaceholder("e.g. Holiday lights").fill("Holiday lights"); await t.page.getByRole("button", { name: /Add to Inventory/ }).click(); await t.page.locator(".bt-skip-bin").click(); }
      await t.page.waitForTimeout(1000); ok(t.db.items.length === 1 && steps(t) === "first_screen_shown,type_instead,items_saved", "isn't noted as given up", steps(t));
    });
    run("BinTrove · a new bin in a full home · " + w, { url, items: 30, noBins: true }, async (t, ok) => {
      if (web) { await t.inventory(); await t.page.getByRole("button", { name: /^\W*Bins$/ }).first().click(); await t.page.getByRole("button", { name: /Add your first bin/ }).click(); await t.page.locator(".modal input").first().fill("Attic"); await t.page.locator(".modal button").filter({ hasText: /Save|Add/ }).last().click(); }
      else { await t.page.locator(".bnav-item").filter({ hasText: "Account" }).click(); await t.page.getByRole("button", { name: "+ Add", exact: true }).first().click(); await t.page.getByPlaceholder("Name — e.g. Garage Shelf B").fill("Attic"); await t.page.getByRole("button", { name: "Save Location" }).click(); }
      await t.page.waitForTimeout(900); ok(t.db.bins.length === 1 && await t.page.getByTestId("bt-bin-ask").count() === 0, "isn't asked for things it has no room for");
    });
    run("BinTrove · the first list only partly saves · " + w, { ...o, noBins: true, saveFails: 2 }, async (t, ok) => {
      await snap(t); await t.page.getByLabel("New bin name").fill("Attic"); await (web ? t.page.getByTestId("bt-first-save") : t.page.getByRole("button", { name: /^Add 3 items/ })).click(); await t.page.waitForTimeout(900);
      if (web) ok(/leave the rest out/.test(await t.page.getByRole("alert").innerText()) && await t.page.getByTestId("bt-first-again").innerText() === "Leave the rest out", "names the button that's there", await t.text());
      await (web ? t.page.getByTestId("bt-first-save") : t.page.getByRole("button", { name: /^Add 2 items/ })).click(); await t.page.waitForTimeout(900); ok(t.db.items.length === 3 && t.db.bins.length === 1, "trying again saves the rest once", t.db.items.length);
    });
    run("BinTrove · reminder · " + w, { ...o, noBins: true, reminder: [], org: { email: "dana@example.com" } }, async (t, ok) => {
      await t.page.getByTestId("bt-remind").click(); await t.page.getByTestId("bt-remind-set").waitFor(); const said = await t.page.getByTestId("bt-remind-set").innerText();
      ok(/one email on Saturday, January 2 to dana@example\.com/.test(said) && t.log.asks === 1, "says the day", said); await t.shot("remind-" + (web ? "web" : "app")); await t.page.waitForTimeout(200); ok(steps(t).endsWith("reminder_asked"), "noted", steps(t));
    });
    run("BinTrove · reminder, unsubscribed · " + w, { ...o, noBins: true, reminder: [], optedOut: true }, async (t, ok) => { await t.page.getByTestId("bt-remind").click(); ok(await t.onScreen("turned off emails from BinTrove"), "says why not", await t.text()); });
    run("BinTrove · before the new tables exist · " + w, { ...o, noBins: true, steps: false }, async (t, ok) => { await first(t).waitFor(); await t.page.waitForTimeout(500); ok(await t.page.getByTestId("bt-remind").count() === 0, "no reminder button"); await snap(t); await t.page.getByText(/Found 3 items/).waitFor(); ok(true, "the photo still works"); });
    run("BinTrove · the item list didn't load · " + w, { ...o, items: 3, itemsFail: true }, async (t, ok) => { await t.page.waitForTimeout(2500); ok(await first(t).count() === 0, "isn't taken for an empty home"); });
    run("BinTrove · someone with things saved · " + w, { ...o, items: 2 }, async (t, ok) => { await t.page.waitForTimeout(1500); ok(await first(t).count() === 0 && !t.log.steps.length, "never sees it"); });
    run("BinTrove · scanning turned off · " + w, { ...o, noBins: true, org: { scan_enabled: false } }, async (t, ok) => { await t.page.waitForTimeout(1500); ok(await first(t).count() === 0, "isn't offered a photo"); if (web) ok(await t.page.getByPlaceholder("e.g. Holiday lights").isVisible(), "gets the form"); });
    run("BinTrove · a new bin asks what's inside · " + w, { url, items: 2, noBins: true }, async (t, ok) => {
      const make = async (name) => {
        if (web) { await t.page.getByRole("button", { name: /Add a bin|Add your first bin/ }).first().click(); await t.page.locator(".modal input").first().fill(name); await t.page.locator(".modal button").filter({ hasText: /Save|Add/ }).last().click(); }
        else { await t.page.getByRole("button", { name: "+ Add", exact: true }).first().click(); await t.page.getByPlaceholder("Name — e.g. Garage Shelf B").fill(name); await t.page.getByRole("button", { name: "Save Location" }).click(); }
      };
      if (web) { await t.inventory(); await t.page.getByRole("button", { name: /^\W*Bins$/ }).first().click(); } else await t.page.locator(".bnav-item").filter({ hasText: "Account" }).click();
      await make("Attic box"); await t.page.getByTestId("bt-bin-ask").waitFor(); ok(await t.onScreen("What's inside Attic box?"), "asked straight away"); await t.page.waitForTimeout(300); await t.shot("bin-ask-" + (web ? "web" : "app"));
      await snap(t); await t.page.getByText(/Found 3 items/).waitFor(); await t.page.getByRole("button", { name: "Add 3 items", exact: true }).click(); await t.page.waitForTimeout(1200);
      ok(t.db.items.filter((i) => i.location_id === t.db.bins[0].id).length === 3, "all three go in it", t.db.items); ok(t.db.bins[0].vertical === "home", "and the website can list it"); ok(await t.onScreen("Saved 3 items in Attic box"), "says so", await t.text());
      await make("Tools"); await t.page.getByTestId("bt-bin-ask-no").click(); await t.page.waitForTimeout(300); await make("Tent"); await t.page.waitForTimeout(700); ok(t.db.bins.length === 3 && await t.page.getByTestId("bt-bin-ask").count() === 0, "after Not now, doesn't ask again this visit", t.db.bins.length);
    });
  }
  run("BinTrove · the reminder's link", { url: "/?photo=1&utm_source=reminder", first: true, items: 2 }, async (t, ok) => {
    await first(t).waitFor(); ok(!/photo=1/.test(t.page.url()), "opens the camera screen, and the address is tidied", t.page.url()); ok(await t.page.getByText("Not near your bins?").count() === 0, "without the new-home extras"); await t.shot("reminder-link");
    await t.page.getByTestId("bt-first-leave").click(); await t.page.reload(); await t.page.waitForTimeout(1500); ok(await first(t).count() === 0 && !t.log.steps.length, "just the once", t.log.steps);
  });
  run("BinTrove · the reminder's link, signed out", { url: "/?photo=1", first: true, items: 2, signedIn: false }, async (t, ok) => {
    await t.page.waitForTimeout(1200); ok(await first(t).count() === 0 && await t.page.evaluate(() => sessionStorage.getItem("bt_open_photo")) === "1", "is kept until they sign in"); ok(/Sign in to find what's in every bin/.test(await t.page.locator("body").innerText()), "and they get the sign-in form, not sign-up"); await t.shot("reminder-signed-out");
  });
  run("BinTrove · starts again with another photo", { first: true, noBins: true }, async (t, ok) => {
    await snap(t); await t.page.getByTestId("bt-first-again").click(); await first(t).waitFor(); await snap(t); await t.page.getByText(/Found 3 items/).waitFor(); await t.page.getByRole("button", { name: /Show categories/ }).click(); ok(await t.page.getByTitle("Quantity").count() === 3, "details open when asked for");
    await t.page.getByTestId("bt-first-save").click(); ok(await t.onScreen("They aren't in a bin yet."), "can save without a bin", await t.text()); ok(t.db.items.length === 3 && steps(t) === "first_screen_shown,photo_chosen,list_shown,list_closed,items_saved", "nothing twice", steps(t));
  });
  for (const brand of ["theatre4u", "artstracker"]) for (const url of ["/", "/app.html"])
    run(brand + " · nothing new for an empty school · " + url, { brand, url, first: true }, async (t, ok) => {
      await t.page.waitForTimeout(1500); if (url === "/") await t.inventory(); ok(await first(t).count() === 0 && await t.page.getByTestId("bt-bin-ask").count() === 0, "no first screen"); ok(!t.log.steps.length && !t.log.hosts.has(HOME), "no steps kept, and BinTrove isn't contacted", [...t.log.hosts]);
      if (url !== "/") ok(await t.page.getByText("Add New Item").isVisible() && await t.page.getByText("Ready to catalog?").isVisible(), "the same home page as before");
    });
  const stuff = (n) => Array.from({ length: n }, (_, i) => ({ name: "Thing " + (i + 1) }));
  for (const [label, size] of [["phone", PHONE], ["computer", COMPUTER]]) {
    run(`BinTrove · bins and items in the menu · ${label}`, { size, items: stuff(14), noBins: true }, async (t, ok) => {
      const line = t.page.getByTestId("bt-menu-counts"), says = async (want, m) => { await t.page.waitForFunction((w) => document.querySelector("[data-testid=bt-menu-counts]")?.textContent === w, want).catch(() => {}); ok(await line.textContent() === want, m, await line.textContent()); };
      const menu = async () => { if (t.phone) await t.page.locator(".menu-btn").click(); await t.page.waitForTimeout(500); };
      await says("0 bins · 14 items", "14 items and no bins says so"); ok(await t.page.locator(".sidebar .sb-badge").count() === 0, "the old number is gone");
      await menu(); await t.shot("menu-counts-" + size[0]);
      ok(await line.evaluate((e) => { const r = e.getBoundingClientRect(), s = e.closest(".sidebar").getBoundingClientRect(); return r.height < 20 && r.left >= s.left && r.right <= s.right - 8; }), "fits on one line inside the menu");
      await t.inventory(); await t.page.getByRole("button", { name: /^\W*Bins$/ }).first().click();
      await t.page.getByRole("button", { name: /Add your first bin/ }).first().click(); await t.page.locator(".modal input").first().fill("Attic box"); await t.page.getByRole("button", { name: "Add bin", exact: true }).click();
      await says("1 bin · 14 items", "a new bin is counted straight away"); await t.page.getByTestId("bt-bin-ask-no").click(); await t.page.getByRole("button", { name: "Delete", exact: true }).first().click();
      await says("0 bins · 14 items", "and so is a deleted one");
    });
  }
  run("BinTrove · an empty home has no counts in the menu", { size: COMPUTER, noBins: true }, async (t, ok) => { await t.page.waitForTimeout(1200); ok(await t.page.getByTestId("bt-menu-counts").count() === 0, "nothing under My Bins"); });
  for (const brand of ["theatre4u", "artstracker"])
    run(brand + " · the menu still shows the item number", { brand, size: COMPUTER, items: stuff(14) }, async (t, ok) => {
      await t.page.waitForFunction(() => [...document.querySelectorAll(".sb-item")].some((e) => /Inventory14$/.test(e.textContent))); ok(await t.page.getByTestId("bt-menu-counts").count() === 0, "as before");
    });
  await Promise.all([work(), work(), work(), work()]);
  await browser.close(); console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();

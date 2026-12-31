// When an item doesn't save, the form must stay open with everything typed, say so, and save once on a
// retry. Website and phone page, all three brands: adding, editing, a scanned list, an Exchange listing and
// a district's school. Built site against a MOCKED backend (no real accounts).
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/items/failed-save.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", SCHOOL = "22222222-2222-4222-8222-222222222222", PHOTO = path.join(DIST, "bintrove-ba-bins.jpg");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, role: "authenticated", exp, aud: "authenticated" }) + ".sig";
const user = { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" };
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp, user };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const BRANDS = {
  theatre4u: { host: "www.theatre4u.org", home: "/index.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school", marketplace_enabled: true } },
  artstracker: { host: "www.artstracker.org", home: "/home-artstracker.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school" } },
  bintrove: { host: "www.bintrove.com", home: "/home-bintrove.html", ref: "mdwuholylehviwezmadf", vertical: "home", org: { kind: "home", home_plan: "free", org_type: "home" } },
};
let failed = 0;
const check = (c, m, extra) => { if (!c) failed++; console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : "  → " + JSON.stringify(extra))); };

async function open(browser, brand, url, { district = false } = {}) {
  const B = BRANDS[brand], t = { dialogs: [], errors: [], refuse: () => false, B };
  const base = { onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z", vertical: B.vertical, verticals_enabled: [B.vertical], ...B.org, ...(district ? { plan: "district", district_id: "d1" } : {}) };
  const orgs = [{ id: ME, name: "Test", owner_id: ME, ...base }, ...(district ? [{ id: SCHOOL, name: "North School", owner_id: SCHOOL, ...base }] : [])];
  const old = (org_id, id) => ({ id, name: "Old lamp", org_id, vertical: B.vertical, category: "props", condition: "Good", qty: 1, avail: "In Stock", mkt: "For Loan", tags: [], images: [], img: null, review_status: "approved", added: "2026-11-01T00:00:00Z" });
  t.items = [old(ME, "ccccccc1-0000-4000-8000-000000000001"), ...(district ? [old(SCHOOL, "ccccccc2-0000-4000-8000-000000000002")] : [])];
  const ctx = t.ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: "block" });
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, q = (k) => (u.searchParams.get(k) || "").replace(/^eq\./, "");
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
    const json = (body, status = 200, n = 1) => route.fulfill({ status, contentType: "application/json", headers: { ...cors, "content-range": `0-${Math.max(0, n - 1)}/${n}` }, body: JSON.stringify(body) });
    if (t.offline) return route.abort("internetdisconnected");
    if (p.startsWith("/auth/")) return json(p === "/auth/v1/token" ? session : user);
    if (p.startsWith("/storage/")) return req.method() === "POST" ? json({ Key: "x", path: "x" }) : route.fulfill({ contentType: "image/jpeg", headers: cors, body: fs.readFileSync(PHOTO) });
    if (p === "/functions/v1/scan-item") return json({ suggestions: ["Red cape", "Top hat", "Walking cane"].map((name) => ({ name, category: "props", condition: "Good", quantity: 1 })), used: 1, limit: 50 });
    if (p.startsWith("/functions/")) return json({});
    if (p === "/rest/v1/orgs") { const id = q("id"); const rows = orgs.filter((o) => !id || o.id === id); return json(single ? rows[0] : rows); }
    if (p === "/rest/v1/districts" && district) { const d = { id: "d1", owner_id: ME, name: "Test District", max_schools: 6 }; return json(single ? d : [d]); }
    if (p === "/rest/v1/items") {
      if (req.method() === "POST" || req.method() === "PATCH") {
        const body = req.postDataJSON();
        if (t.refuse(body)) return json({ code: "XX000", message: "test refusal" }, 400);
        if (req.method() === "POST") { const row = { id: "n" + t.items.length, added: new Date().toISOString(), ...body }; t.items.push(row); return json(single ? row : [row], 201); }
        const row = t.items.find((i) => i.id === q("id")); Object.assign(row, body); return json(single ? row : [row]);
      }
      const id = q("id"), org = q("org_id"), rows = t.items.filter((i) => (!id || i.id === id) && (!org || org.startsWith("in.") || i.org_id === org)).map((i) => ({ ...i, orgs: { name: "Test", marketplace_enabled: true } }));
      return single && !rows.length ? json({ code: "PGRST116", message: "none" }, 406) : json(single ? rows[0] : rows, 200, rows.length);
    }
    if (p.startsWith("/rest/v1/rpc/")) return json(null);
    return single ? json({ code: "PGRST116", message: "none" }, 406) : json([], 200, 0);
  });
  const page = t.page = await ctx.newPage(); page.setDefaultTimeout(8000);
  page.on("dialog", (d) => { t.dialogs.push(d.message()); d.accept(); });
  page.on("pageerror", (e) => t.errors.push(String(e)));
  await page.goto(`https://${B.host}/seed`);
  await page.evaluate(([k, v, id]) => { localStorage.setItem(k, v); localStorage.setItem("bt_bin_skip_" + id, "1"); sessionStorage.setItem("bt_quiet_first_" + id, "1"); }, [`sb-${B.ref}-auth-token`, JSON.stringify(session), ME]);
  await page.goto(`https://${B.host}${url}`); await page.waitForTimeout(2500);
  return t;
}
const nav = async (t, re) => { await t.page.locator(".sb-item").filter({ hasText: re }).first().evaluate((el) => el.click()); await t.page.waitForTimeout(700); };
const menu = async (t, n) => { await t.page.getByRole("button", { name: /^Add/ }).first().click(); await t.page.locator(".addmenu-item").nth(n).click(); await t.page.waitForTimeout(500); };
const shot = (t, name) => SHOTS ? t.page.screenshot({ path: path.join(SHOTS, name + ".png") }) : null;
const named = (t, n) => t.items.filter((i) => i.name === n).length;

// Fill the open form, have the save refused, then let it through.
async function failThenSave(t, label, { name, save, signOut = false }) {
  const box = name(), notes = t.page.locator("textarea").last();
  await box.fill("Velvet cloak"); await notes.fill("Hem needs mending");
  t.refuse = () => true; await save().click(); await t.page.waitForTimeout(700);
  await shot(t, label.replace(/\W+/g, "-"));
  const open = await box.count() === 1;
  const kept = open ? [await box.inputValue(), await notes.inputValue()] : [];
  check(kept.join("|") === "Velvet cloak|Hem needs mending", `${label}: the form stays open with what was typed`, { open, kept });
  check(t.dialogs.length === 1 && /didn't save/.test(t.dialogs[0]), `${label}: says it didn't save, once`, t.dialogs);
  check(named(t, "Velvet cloak") === 0 && !(await t.page.getByText("Velvet cloak", { exact: true }).count()), `${label}: nothing on screen claims it was saved`);
  if (!open) return;
  t.refuse = () => false; await save().click(); await t.page.waitForTimeout(900);
  check(await box.count() === 0 && named(t, "Velvet cloak") === 1 && t.dialogs.length === 1, `${label}: trying again saves it once and closes the form`, { open: await box.count(), saved: named(t, "Velvet cloak"), d: t.dialogs });
}
const web = {
  name: (t) => () => t.page.getByPlaceholder(/^e\.g\. (Victorian Ball Gown|Holiday lights)$/),
  add: (t) => () => t.page.getByRole("button", { name: "Add Item", exact: true }).last(),
  edit: (t) => () => t.page.getByRole("button", { name: "Save Changes", exact: true }),
};

(async () => {
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch(), jobs = [];
  const step = (label, brand, url, opts, fn) => jobs.push(async () => {
    let t; try { t = await open(browser, brand, url, opts); await fn(t, label); check(!t.errors.length, `${label}: no page errors`, t.errors); }
    catch (e) { if (t) await shot(t, "error-" + label.replace(/\W+/g, "-")); check(false, label, String(e.message).slice(0, 400)); } finally { if (t) await t.ctx.close(); }
  });
  const app = (t) => t.page.locator(".sheet .btn-gold.btn-full");
  for (const brand of Object.keys(BRANDS)) {
    step(`${brand} website, add`, brand, "/", {}, async (t, l) => { await nav(t, /Inventory|My Bins/); await menu(t, 0); await failThenSave(t, l, { name: web.name(t), save: web.add(t) }); });
    step(`${brand} website, edit`, brand, "/", {}, async (t, l) => {
      await nav(t, /Inventory|My Bins/); await t.page.getByText("Old lamp").first().click(); await t.page.getByRole("button", { name: "Edit", exact: true }).last().click(); await t.page.waitForTimeout(400);
      await failThenSave(t, l, { name: web.name(t), save: web.edit(t) });
    });
    step(`${brand} phone page, add`, brand, "/app.html", {}, async (t, l) => {
      await t.page.locator(".fab").click(); await t.page.getByRole("button", { name: /Skip/ }).click();
      await failThenSave(t, l, { name: web.name(t), save: () => app(t).last() });
    });
    step(`${brand} phone page, edit`, brand, "/app.html", {}, async (t, l) => {
      await t.page.getByText("Old lamp").first().click(); await t.page.getByRole("button", { name: /Edit/ }).first().click(); await t.page.waitForTimeout(400);
      await failThenSave(t, l, { name: () => t.page.locator(".sheet label:text-is('Name') + input"), save: () => app(t).last() });
    });
    for (const [surface, url] of [["website", "/"], ["phone page", "/app.html"]]) step(`${brand} ${surface}, scanned list`, brand, url, {}, async (t, l) => {
      if (surface === "website") { await nav(t, /Inventory|My Bins/); await menu(t, 1); await t.page.locator('input[type="file"]').last().setInputFiles(PHOTO); }
      else { await t.page.locator(".fab").click(); const pick = t.page.waitForEvent("filechooser"); await t.page.getByRole("button", { name: /Scan several items/ }).click(); await (await pick).setFiles(PHOTO); }
      const add = t.page.getByRole("button", { name: /^(Add|Save) \d+ item/ }); await add.waitFor(); await t.page.waitForTimeout(500);
      t.refuse = (b) => b.name !== "Red cape"; await add.click(); await t.page.waitForTimeout(1000); await shot(t, l.replace(/\W+/g, "-"));
      const left = await t.page.locator("input").evaluateAll((els) => els.map((e) => e.value).filter((v) => /cape|hat|cane/.test(v)));
      check(left.join() === "Top hat,Walking cane" && t.dialogs.length === 1, `${l}: what didn't save stays on the list, with one message`, { left, d: t.dialogs });
      if (!left.length) return;
      t.refuse = () => false; await add.click(); await t.page.waitForTimeout(1200);
      check(["Red cape", "Top hat", "Walking cane"].every((n) => named(t, n) === 1) && !(await add.count()), `${l}: trying again saves the rest, each once`, t.items.map((i) => i.name));
    });
  }
  for (const [surface, url] of [["website", "/"], ["phone page", "/app.html"]]) step(`theatre4u ${surface}, signed out`, "theatre4u", url, {}, async (t, l) => {
    if (surface === "website") { await nav(t, /Inventory/); await menu(t, 0); } else { await t.page.locator(".fab").click(); await t.page.getByRole("button", { name: /Skip/ }).click(); }
    await web.name(t)().fill("Velvet cloak"); t.refuse = () => true;
    await t.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sb-")).forEach((k) => localStorage.removeItem(k)));
    await (surface === "website" ? web.add(t)() : app(t).last()).click(); await t.page.waitForTimeout(900);
    check(/signed you out/.test(t.dialogs.join()) && await web.name(t)().inputValue() === "Velvet cloak", `${l}: says to sign in, and keeps what was typed`, t.dialogs);
  });
  // Offline with the sign-in due for renewal: still signed in, so never "you're signed out, reload" (that loses the typing).
  for (const [surface, url] of [["website", "/"], ["phone page", "/app.html"]]) for (const what of ["item", "photo"]) step(`theatre4u ${surface}, offline with the sign-in due for renewal, ${what}`, "theatre4u", url, {}, async (t, l) => {
    if (surface === "website") { await nav(t, /Inventory/); await menu(t, 0); } else { await t.page.locator(".fab").click(); await t.page.getByRole("button", { name: /Skip/ }).click(); }
    await web.name(t)().fill("Velvet cloak"); t.offline = true;
    await t.page.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("sb-") && x.endsWith("-auth-token")), s = JSON.parse(localStorage.getItem(k)); s.expires_at = Math.floor(Date.now() / 1000) - 60; localStorage.setItem(k, JSON.stringify(s)); });
    if (what === "photo") await t.page.locator('input[type="file"]').last().setInputFiles(PHOTO); else await (surface === "website" ? web.add(t)() : app(t).last()).click();
    for (let i = 0; i < 180 && !t.dialogs.length; i++) await t.page.waitForTimeout(500);
    check(t.dialogs.length === 1 && /didn't save/.test(t.dialogs[0]) && !/signed you out/.test(t.dialogs[0]) && await web.name(t)().inputValue() === "Velvet cloak", `${l}: says it didn't save, not that they're signed out`, t.dialogs);
    t.offline = false; if (what === "photo") return;
    await (surface === "website" ? web.add(t)() : app(t).last()).click(); await t.page.waitForTimeout(2500);
    check(await web.name(t)().count() === 0 && named(t, "Velvet cloak") === 1, `${l}: back online, trying again saves it once`, named(t, "Velvet cloak"));
  });
  step("theatre4u website, Exchange listing", "theatre4u", "/", {}, async (t, l) => {
    await nav(t, /Exchange/); await t.page.waitForTimeout(800); await t.page.locator(".inv-card").filter({ hasText: "Old lamp" }).first().click(); await t.page.getByRole("button", { name: "Edit", exact: true }).last().click(); await t.page.waitForTimeout(400);
    await failThenSave(t, l, { name: web.name(t), save: web.edit(t) });
  });
  for (const kind of ["add", "edit"]) step(`theatre4u website, a district's school, ${kind}`, "theatre4u", "/", { district: true }, async (t, l) => {
    await nav(t, /District/); await t.page.waitForTimeout(1000); await t.page.getByText(/🏫 Schools \(/).click();
    await t.page.locator("div").filter({ hasText: "North School" }).filter({ has: t.page.getByRole("button", { name: /Enter School/ }) }).last().getByRole("button", { name: /Enter School/ }).click(); await t.page.waitForTimeout(1200);
    if (kind === "add") await menu(t, 0); else { await t.page.getByText("Old lamp").first().click(); await t.page.getByRole("button", { name: "Edit", exact: true }).last().click(); }
    await failThenSave(t, l, { name: web.name(t), save: web[kind](t) });
    check(t.items.find((i) => i.name === "Velvet cloak")?.org_id === SCHOOL, `${l}: it's saved in the school, not the district`);
  });
  const next = async () => { while (jobs.length) await jobs.shift()(); };
  await Promise.all([next(), next(), next(), next(), next(), next()]);
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED"); process.exit(failed ? 1 : 0);
})();

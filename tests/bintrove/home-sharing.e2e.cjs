// BinTrove household sharing, start to finish, on the built site against a MOCKED backend (no real
// accounts). The access rules themselves are tested on a real Postgres by
// backends/bintrove/staged-sql/tests/home-sharing-test.sh.
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/bintrove/home-sharing.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const OWNER = "11111111-1111-4111-8111-111111111111", PARTNER = "22222222-2222-4222-8222-222222222222";
const BIN = "aaaaaaa2-0000-4000-8000-000000000002", MY_BIN = "aaaaaaa3-0000-4000-8000-000000000003";
const TOKEN = "ab12".repeat(16), HOST = "www.bintrove.com";
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const sessionFor = (id, email) => ({ access_token: b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: id, role: "authenticated", exp, aud: "authenticated" }) + ".sig", refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp,
  user: { id, aud: "authenticated", role: "authenticated", email, user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" } });
const homeRow = (id, name, who, plan) => ({ id, name, owner_id: id, director_name: who, email: who.toLowerCase() + "@example.com", kind: "home", plan: "free", home_plan: plan, vertical: "home", verticals_enabled: ["home"], org_type: "home", onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z" });
const item = (id, name, org_id, location_id) => ({ id, name, org_id, location_id, location: "", category: "holiday", condition: "Good", size: "N/A", qty: 1, avail: "Stored", mkt: "Not Listed", rent: 0, sale: 0, tags: [], img: null, vertical: "home", added: "2026-12-01T00:00:00Z" });
let pass = 0, failed = 0;
const current = new (require("async_hooks").AsyncLocalStorage)(); // result lines per scenario, printed together
const ok = (c, m, extra) => { current.getStore().push((c ? "PASS  " : "FAIL  ") + m + (c || extra === undefined ? "" : "  → " + JSON.stringify(extra))); c ? pass++ : failed++; };

function world(plan = "home") {
  return {
    orgs: { [OWNER]: homeRow(OWNER, "Maple Street", "Dana", plan), [PARTNER]: homeRow(PARTNER, "Lee's Home", "Lee", "free") },
    bins: [{ id: BIN, org_id: OWNER, name: "Christmas", vertical: "home", location_type: "named" }, { id: MY_BIN, org_id: PARTNER, name: "Lee's closet", vertical: "home", location_type: "named" }],
    items: [item("ccccccc1-0000-4000-8000-000000000001", "Warm white lights", OWNER, BIN), item("ccccccc2-0000-4000-8000-000000000002", "Lee's private diary", PARTNER, MY_BIN)],
    limit: { free: 0, home: 2 }[plan], members: [], invites: [], paused: false, noFunctions: false, writes: [], scans: [], leaked: [], schools: [],
  };
}
// Same answers as the SQL functions.
function rpc(w, me, fn, a) {
  if (w.noFunctions) return [{ code: "PGRST202", message: "Could not find the function" }, 404];
  const live = () => w.invites.filter((i) => !i.used);
  if (fn === "get_home_sharing") return [a.p_org === me ? { limit: w.orgs[me].home_plan === "free" ? 0 : w.limit, members: me === OWNER ? w.members : [], invites: me === OWNER ? live().map(({ id, label }) => ({ id, label, expires_at: "2027-01-03T12:00:00Z" })) : [] } : null];
  if (fn === "create_home_invite") {
    if (w.members.length + live().length >= w.limit) return [{ ok: false, error: "full" }];
    w.invites.push({ id: "inv" + w.invites.length, label: a.p_label || null });
    return [{ ok: true, id: "inv0", token: TOKEN, expires_at: "2027-01-03T12:00:00Z" }];
  }
  if (fn === "cancel_home_invite") { w.invites = w.invites.filter((i) => i.id !== a.p_invite); return [{ ok: true }]; }
  if (fn === "home_invite_info") { const i = a.p_token === TOKEN && w.invites[0]; return [!i ? { ok: false, error: "not_found" } : i.used ? { ok: false, error: "used" } : { ok: true, home: "Maple Street", owner: "Dana" }]; }
  if (fn === "accept_home_invite") { if (me === OWNER) return [{ ok: false, error: "own_home" }]; if (w.members.some((m) => m.user_id === me)) return [{ ok: true, org_id: OWNER, already: true }]; if (!w.invites[0] || w.invites[0].used) return [{ ok: false, error: "used" }]; w.invites[0].used = true; w.members.push({ user_id: me, email: "lee@example.com", name: "Lee", joined_at: "2026-12-27T12:00:00Z", active: true }); return [{ ok: true, org_id: OWNER }]; }
  if (fn === "remove_home_member") { w.members = w.members.filter((m) => m.user_id !== a.p_user); return [{ ok: true }]; }
  if (fn === "my_shared_homes") {
    if (!w.members.some((m) => m.user_id === me)) return [[]];
    return [[w.paused ? { active: false, id: OWNER, name: "Maple Street", owner_name: "Dana" }
      : { active: true, id: OWNER, name: "Maple Street", owner_name: "Dana", kind: "home", org_type: "home", plan: "free", home_plan: w.orgs[OWNER].home_plan, vertical: "home", verticals_enabled: ["home"], scan_enabled: true, category_labels: null, vertical_labels: null, created_at: "2026-11-01T00:00:00Z" }]];
  }
  return [null];
}

async function open(browser, w, who, { url = "/", signedIn = true, keep = null, storage = {}, userAgent } = {}) {
  const session = sessionFor(who, who === OWNER ? "dana@example.com" : "lee@example.com");
  const ctx = keep || await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, serviceWorkers: "block", ...(userAgent ? { userAgent } : {}), permissions: ["clipboard-read", "clipboard-write"] });
  const sees = () => [who, ...(w.members.some((m) => m.user_id === who) && !w.paused ? [OWNER] : [])]; // whose rows the access rules return
  await ctx.addInitScript(([s, extra]) => {
    if (sessionStorage.getItem("_seeded")) return;
    if (s) localStorage.setItem("sb-mdwuholylehviwezmadf-auth-token", s);
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    sessionStorage.setItem("_seeded", "1");
  }, [signedIn ? JSON.stringify(session) : null, storage]);
  await ctx.route("**/*", async (route) => {
    const req = route.request(), u = new URL(req.url());
    // The invite's secret may only ever go to BinTrove's own functions.
    const isRpc = u.pathname.startsWith("/rest/v1/rpc/") && u.hostname.startsWith("mdwuholylehviwezmadf");
    if (!isRpc && (req.url() + (req.postData() || "") + (req.headers().referer || "")).includes(TOKEN)) w.leaked.push(u.hostname);
    if (u.hostname === HOST) {
      const f = u.pathname === "/" ? "/home-bintrove.html" : u.pathname === "/app" ? "/app.html" : u.pathname, fp = path.join(DIST, decodeURIComponent(f));
      if (fs.existsSync(fp) && fs.statSync(fp).isFile()) return route.fulfill({ status: 200, contentType: TYPES[path.extname(fp)] || "application/octet-stream", body: fs.readFileSync(fp) });
      return route.fulfill({ status: 404, body: "" });
    }
    if (u.hostname === "esm.sh") return route.fulfill({ status: 200, contentType: "application/javascript", body: u.pathname === "/__bundle.js" ? BUNDLE : 'export * from "https://esm.sh/__bundle.js"; export { default } from "https://esm.sh/__bundle.js";' });
    if (u.hostname.endsWith(".supabase.co")) {
      const p = u.pathname, single = (req.headers().accept || "").includes("vnd.pgrst.object"), M = req.method();
      const json = (body, status = 200, headers = {}) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*", ...headers }, body: JSON.stringify(body) });
      if (M === "OPTIONS") return json({});
      if (u.hostname.startsWith("ldmmphwivnnboyhlxipl")) w.schools.push(p);
      let body = {}; try { body = req.postDataJSON() || {}; } catch (e) { /* not JSON */ }
      if (p === "/auth/v1/token" || p === "/auth/v1/signup") return json(session);
      if (p.startsWith("/auth/")) return json(session.user);
      if (p.startsWith("/rest/v1/rpc/")) { const [b, st] = rpc(w, who, p.split("/").pop(), body); return json(b, st || 200); }
      if (p === "/functions/v1/scan-item") { w.scans.push(body.org_id); return json({ suggestion: { name: "Scanned", category: "holiday", condition: "Good", quantity: 1 }, used: 1, limit: 150 }); }
      const q = (k) => (u.searchParams.get(k) || "").replace("eq.", "");
      const answer = (rows) => single ? (rows[0] ? json(rows[0]) : json({ code: "PGRST116", message: "none" }, 406)) : json(rows, 200, { "content-range": `0-${Math.max(0, rows.length - 1)}/${rows.length}` });
      const T = { "/rest/v1/items": "items", "/rest/v1/storage_locations": "bins" }[p];
      if (p === "/rest/v1/orgs") { if (M !== "GET") { w.writes.push(["orgs", q("id")]); return json([]); } return answer([w.orgs[who]].filter((o) => !q("id") || o.id === q("id"))); } // owner only
      if (T && (M === "GET" || M === "HEAD")) return answer(w[T].filter((r) => sees().includes(r.org_id) && ["id", "org_id", "location_id"].every((k) => !q(k) || r[k] === q(k))));
      if (T && M === "POST") { const r = { id: "dddddddd-0000-4000-8000-00000000000" + w[T].length, added: "2026-12-27T00:00:00Z", ...(Array.isArray(body) ? body[0] : body) }; w.writes.push([T, r.org_id]); w[T].push(r); return single ? json(r, 201) : json([r], 201); }
      return single ? json({ code: "PGRST116", message: "none" }, 406) : json([], 200, { "content-range": "*/0" });
    }
    return route.fulfill({ status: 204, body: "" });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on("pageerror", (e) => errors.push(e.message)); if (process.env.DEBUG) page.on("console", (m) => console.log("   [page]", m.text().slice(0, 300)));
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await page.goto(`https://${HOST}${url}`);
  const has = (t, timeout = 6000) => page.getByText(t).first().waitFor({ timeout }).then(() => true, () => false);
  const text = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 600);
  const shot = async (n) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, n + ".png"), fullPage: false }); };
  const account = async () => {
    const link = page.locator("aside.sidebar").getByText("Account", { exact: true }).first();
    if (await page.locator(".menu-btn").isVisible()) { await page.locator(".menu-btn").click(); await page.waitForTimeout(350); }
    await link.click();
    await has("Signed in as");
  };
  return { ctx, page, errors, has, text, shot, account };
}
const activeHome = (t) => t.page.evaluate(() => localStorage.getItem("t4u_active_program"));

(async () => {
  const browser = await chromium.launch();
  const steps = [];
  const step = (name, fn) => { if (!process.env.ONLY || name.includes(process.env.ONLY)) steps.push({ name, fn }); };
  const work = async () => {
    for (let job; (job = steps.shift());) await current.run([], async () => {
      try { await job.fn(); } catch (e) { ok(false, "finished without an exception", e.message.split("\n").slice(0, 4).join(" ")); }
      console.log("\n" + job.name + "\n" + current.getStore().join("\n"));
    });
  };

  step("Owner invites, partner signs up and joins, owner removes them", async () => {
    const w = world(), o = await open(browser, w, OWNER);
    await o.account();
    ok(await o.has("Share your home") && await o.has(/sharing with 2 people/), "the owner sees sharing and how many people it covers", await o.text());
    await o.page.getByLabel("Who is the invite for?").fill("Lee");
    await o.page.getByRole("button", { name: "Make an invite link" }).click();
    const link = await o.page.getByLabel("Invite link", { exact: true }).inputValue();
    ok(link === `https://${HOST}/#/join/${TOKEN}`, "an invite link appears", link);
    await o.page.getByTestId("bt-share-home").scrollIntoViewIfNeeded(); await o.shot("owner-invite");
    await o.page.getByRole("button", { name: "Copy link" }).click();
    ok(await o.has("Link copied"), "and can be copied");

    const p = await open(browser, w, PARTNER, { url: "/#/join/" + TOKEN, signedIn: false });
    ok(await p.has("Dana invited you to share Maple Street."), "signed out: says who invited them and to what", await p.text());
    ok(!p.page.url().includes(TOKEN), "the secret leaves the address bar", p.page.url());
    await p.shot("invited-signed-out");
    await p.page.getByText(/^(Sign in|Log in)/i).last().click();
    await p.page.locator("input[type=email]").fill("lee@example.com"); await p.page.locator("input[type=password]").fill("secret1");
    await p.page.getByRole("button", { name: "Sign In →" }).click();
    ok(await p.has("Join Maple Street?"), "after signing in, they're asked first", await p.text());
    ok(!w.members.length, "nothing is joined until they say yes");
    await p.shot("join-question");
    await p.page.getByRole("button", { name: "Join this home" }).click();
    await p.page.waitForFunction((id) => localStorage.getItem("t4u_active_program") === id, OWNER);
    ok(await p.has("Warm white lights"), "they land in the shared home with its items", await p.text());
    ok(!(await p.has("Join Maple Street?", 1500)), "and aren't asked again");
    ok(!(await p.has("Share my inventory", 500)) && !(await p.has(/^Upgrade/, 500)), "no public link button and no upgrade pitch for someone else's plan");
    await p.shot("partner-home");
    await p.account();
    ok(await p.has("Dana shares this home with you."), "their Account page says whose home it is", await p.text());
    for (const t of ["YOUR PLAN", "Close my account", "Make an invite link", "Need more room?"]) ok(!(await p.has(t, 300)), `it doesn't offer "${t}"`);
    await p.shot("partner-account");
    await p.page.getByRole("button", { name: "Open my own home" }).click();
    ok(await p.has("Lee's private diary"), "they can go back to their own home", await p.text());
    ok(!(await p.has("Warm white lights", 500)), "which stays separate");

    await o.page.reload(); await o.account();
    ok(await o.has("lee@example.com · Joined December 27"), "the owner sees who joined", await o.text());
    ok(!(await o.page.locator("body").innerText()).includes("diary"), "and nothing from their own home");
    await o.page.getByRole("button", { name: "Remove Lee" }).click();
    await o.page.getByRole("button", { name: "Remove Lee" }).waitFor({ state: "detached" });
    ok(!w.members.length, "the owner can remove them");
    await p.page.evaluate((id) => localStorage.setItem("t4u_active_program", id), OWNER); await p.page.reload();
    ok(await p.has("Lee's private diary") && !(await p.has("Warm white lights", 500)), "a removed person is back in their own home", await p.text());
    ok(!w.leaked.length, "the invite's secret never goes to an analytics or other outside service", w.leaked);
    ok(![...o.errors, ...p.errors].length, "no page errors", [...o.errors, ...p.errors]);
    await o.ctx.close(); await p.ctx.close();
  });

  const joined = (plan) => { const w = world(plan); w.members.push({ user_id: PARTNER, email: "lee@example.com", name: "Lee", joined_at: "2026-12-27T12:00:00Z", active: true }); return w; };

  step("Scanning the shared home's bin label while in your own home", async () => {
    const w = joined(), p = await open(browser, w, PARTNER, { url: "/#/location/" + BIN, storage: { t4u_active_program: PARTNER } });
    ok(await p.has("in this location", 10000) && await p.has("Warm white lights"), "opens the shared home at that bin", await p.text());
    ok(await activeHome(p) === OWNER, "and stays there");
    ok(!p.errors.length, "no page errors", p.errors); await p.ctx.close();
  });
  step("Someone who already joined taps their link again", async () => {
    const w = joined(); w.invites.push({ id: "i", used: true });
    const p = await open(browser, w, PARTNER, { url: "/#/join/" + TOKEN, storage: { t4u_active_program: PARTNER } });
    ok(await p.has("Warm white lights") && await activeHome(p) === OWNER, "signed in: opens the shared home", await p.text());
    ok(!(await p.has("This invite can't be used", 800)) && w.members.length === 1, "with no error and no second membership");
    ok(!p.errors.length, "no page errors", p.errors); await p.ctx.close();
    const q = await open(browser, w, PARTNER, { url: "/#/join/" + TOKEN, signedIn: false });
    ok(await q.has(/If you're the one who joined, sign in/), "signed out: told to sign in", await q.text());
    await q.ctx.close();
  });
  step("Invite opened inside Facebook's browser", async () => {
    const w = world(); w.invites.push({ id: "i" });
    const p = await open(browser, w, PARTNER, { url: "/#/join/" + TOKEN, signedIn: false, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]" });
    await p.has("Dana invited you"); await p.page.getByRole("button", { name: "Copy the link" }).click();
    await p.has("Link copied");
    ok(await p.page.evaluate(() => navigator.clipboard.readText()) === `https://${HOST}/#/join/${TOKEN}`, "the copied link still carries the invite");
    await p.ctx.close();
  });
  for (const url of ["/", "/app"]) step("New device, nothing chosen yet: " + url, async () => {
    const w = joined(), p = await open(browser, w, PARTNER, { url });
    ok(await p.has("Lee's private diary") && !(await p.has("Warm white lights", 500)), "own home first when it has things in it", await p.text());
    await p.ctx.close();
    w.items = w.items.filter((i) => i.org_id !== PARTNER);
    const q = await open(browser, w, PARTNER, { url });
    ok(await q.has("Warm white lights"), "the shared home first when their own is empty", await q.text());
    await q.ctx.close();
  });
  step("Owner's plan ends", async () => {
    const w = joined(); w.paused = true;
    const p = await open(browser, w, PARTNER, { storage: { t4u_active_program: OWNER } });
    ok(await p.has("Lee's private diary"), "the partner falls back to their own home", await p.text());
    await p.account();
    ok(await p.has(/Paused: the owner's plan/), "and is told the shared one is paused", await p.text());
    await p.ctx.close();
  });
  for (const [name, setup, msg] of [
    ["used link", (w) => w.invites.push({ id: "i", used: true }), /already been used/],
    ["made-up link", () => {}, /doesn't work any more/],
  ]) step("Signed in, opens a " + name, async () => {
    const w = world(); setup(w);
    const p = await open(browser, w, PARTNER, { url: "/#/join/" + TOKEN });
    ok(await p.has("This invite can't be used") && await p.has(msg), "says why", await p.text());
    ok(await p.page.getByRole("button", { name: "Join this home" }).count() === 0, "and offers no way in");
    await p.page.getByRole("button", { name: "Close" }).click(); await p.page.reload();
    ok(await p.has("Lee's private diary") && !(await p.has("This invite can't be used", 1000)), "closing it is final");
    await p.ctx.close();
  });
  step("Free plan, and a database without the new functions", async () => {
    const f = await open(browser, world("free"), OWNER); await f.account();
    ok(await f.has("Share with 2 people") && !(await f.has("Make an invite link", 800)), "free homes see sharing on the plan cards only", await f.text());
    await f.ctx.close();
    const w = world(); w.noFunctions = true;
    const o = await open(browser, w, OWNER); await o.account();
    ok(await o.has("Close my account") && !(await o.has("Share your home", 800)) && !o.errors.length, "without them the site works as it does today", [await o.text(), o.errors]);
    await o.ctx.close();
  });

  step("Phone app", async () => {
    const w = joined(), p = await open(browser, w, PARTNER, { url: "/app", storage: { t4u_active_program: OWNER } });
    ok(await p.has("Warm white lights", 10000) || await p.has("Maple Street"), "opens the shared home", await p.text());
    await p.page.getByText("Account", { exact: true }).last().click();
    ok(await p.has(/Dana shares this home with you/), "Account says whose home it is", await p.text());
    ok(!(await p.has("Save Changes", 500)) && !(await p.has("Built-in categories", 500)), "the owner's home details can't be edited");
    await p.shot("phone-account");
    await p.page.getByLabel("Home", { exact: true }).selectOption(PARTNER);
    await p.page.waitForFunction((id) => localStorage.getItem("t4u_active_program") === id, PARTNER);
    ok(await p.has("Lee's private diary", 10000) || await p.has("Lee's Home"), "they can switch to their own home", await p.text());
    ok(!w.writes.some(([t]) => t === "orgs"), "nothing was written to a home's account row", w.writes);
    ok(!p.errors.length, "no page errors", p.errors); await p.ctx.close();
    const o = await open(browser, world(), OWNER, { url: "/app" });
    ok(await o.has("Warm white lights", 10000) || await o.has("Maple Street"), "someone with one home sees the app as before", await o.text());
    await o.page.getByText("Account", { exact: true }).last().click();
    ok(await o.has("Save Changes") && await o.page.getByLabel("Home", { exact: true }).count() === 0, "with their details and no home switcher", await o.text());
    await o.ctx.close();
  });

  await Promise.all([1, 2, 3, 4].map(work)); // four at a time
  await browser.close();
  console.log(`\n${pass} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

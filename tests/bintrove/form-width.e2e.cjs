// The Add Item form must fit the window on phones: nothing cut off at the right edge.
// Built site against a MOCKED backend (no real accounts), all three brands.
// Usage: npx vite build && node tests/bintrove/build-bundle.mjs /tmp/bt-bundle.js
//        node tests/bintrove/form-width.e2e.cjs dist /tmp/bt-bundle.js [screenshot dir]
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const [, , DIST, BUNDLE_PATH, SHOTS] = process.argv;
const BUNDLE = fs.readFileSync(BUNDLE_PATH, "utf8");
const ME = "11111111-1111-4111-8111-111111111111", BIN = "aaaaaaa2-0000-4000-8000-000000000002";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const exp = Math.floor(Date.now() / 1000) + 86400;
const jwt = b64({ alg: "HS256", typ: "JWT" }) + "." + b64({ sub: ME, role: "authenticated", exp, aud: "authenticated" }) + ".sig";
const session = { access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 86400, expires_at: exp,
  user: { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.com", user_metadata: {}, app_metadata: {}, created_at: "2026-11-01T00:00:00Z" } };
const TYPES = { ".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".json": "application/json" };
const BRANDS = {
  bintrove: { host: "www.bintrove.com", home: "/home-bintrove.html", ref: "mdwuholylehviwezmadf", vertical: "home", org: { kind: "home", home_plan: "free", org_type: "home" } },
  theatre4u: { host: "www.theatre4u.org", home: "/index.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school" } },
  artstracker: { host: "www.artstracker.org", home: "/home-artstracker.html", ref: "ldmmphwivnnboyhlxipl", vertical: "theatre", org: { plan: "pro", org_type: "school" } },
};
let failed = 0;
const check = (c, m, extra) => { if (!c) failed++; console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : "  → " + JSON.stringify(extra))); };

async function open(browser, brand, width, long) {
  const B = BRANDS[brand];
  const org = { id: ME, name: "Test", owner_id: ME, vertical: B.vertical, verticals_enabled: [B.vertical], onboarding_done: true, onboarding_step: 4, created_at: "2026-11-01T00:00:00Z", ...B.org };
  const bins = [{ id: BIN, name: long ? "Garage shelf three, outdoor holiday lights and extension cords" : "Garage", code: null, location_type: "named", vertical: B.vertical }];
  const items = [{ id: "ccccccc1-0000-4000-8000-000000000001", name: "Warm white lights", location_id: BIN, location: "Garage", category: B.vertical === "home" ? "holiday" : "props", condition: "Good", size: "N/A", qty: 1, avail: "In Stock", mkt: "Not Listed", rent: 0, sale: 0, tags: long ? ["averyveryverylongtagwithoutanyspacesinitatallreally"] : [], img: null, org_id: ME, vertical: B.vertical, added: "2026-12-01T00:00:00Z" }];
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, hasTouch: width < 1000, isMobile: width < 1000 });
  await ctx.addInitScript((id) => sessionStorage.setItem("bt_quiet_first_" + id, "1"), ME); // past the one-button first screen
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
      const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-expose-headers": "*", "content-range": "0-0/1" }, body: JSON.stringify(body) });
      if (req.method() === "OPTIONS") return json({});
      if (p.startsWith("/auth/")) return json(p === "/auth/v1/token" ? session : session.user);
      const rows = { "/rest/v1/orgs": [org], "/rest/v1/storage_locations": bins, "/rest/v1/items": items }[p];
      if (rows) return json(single ? rows[0] : rows);
      if (p.startsWith("/rest/v1/rpc/")) return json(null);
      if (p.startsWith("/functions/")) return json({});
      return single ? json({ code: "PGRST116", message: "none" }, 406) : json([]);
    }
    return route.fulfill({ status: 204, body: "" });
  });
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  await page.goto(`https://${B.host}/#/location/${BIN}`);
  return { ctx, page };
}
// Everything visible in the form that ends past the form's own right edge.
const measure = (page) => page.evaluate(() => {
  const body = document.querySelector(".modal .modal-bd"), edge = body.getBoundingClientRect().right;
  const over = [...body.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > edge + 1; });
  return { need: body.scrollWidth, have: body.clientWidth, page: document.documentElement.scrollWidth - window.innerWidth,
    over: over.slice(0, 8).map((e) => `${e.tagName}.${e.className} ${Math.round(e.getBoundingClientRect().width)} "${(e.textContent || "").slice(0, 30)}"`) };
});

(async () => {
  const browser = await chromium.launch();
  await Promise.all(Object.keys(BRANDS).map(async (brand) => {
    for (const [width, long] of [[320, false], [390, false], [390, true], [430, false], [768, true], [1280, false]]) {
      const name = `${brand} at ${width}px${long ? ", long bin name and tag" : ""}`;
      const { ctx, page } = await open(browser, brand, width, long);
      try {
        await page.getByText("Warm white lights").first().waitFor();
        if (brand === "bintrove") await page.getByRole("button", { name: /Add Item/i }).first().click();
        else {
          const one = page.getByRole("button", { name: /^One at a time/ });
          if (!(await one.isVisible())) await page.getByRole("button", { name: /^Add\s*▾/ }).click();
          await one.click();
        }
        await page.locator(".modal .fg2").waitFor();
        await page.waitForTimeout(400);
        const fits = (m) => m.need <= m.have && !m.over.length;
        let m = await measure(page); check(fits(m), `${name}: Add Item fits`, m);
        if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${brand}-${width}${long ? "-long" : ""}.png`) });
        await page.getByText(/Purchase & (Value|Funding)/).first().click();
        await page.locator(".modal").getByRole("button", { name: brand === "bintrove" ? "+ New bin" : "+ New" }).first().click();
        m = await measure(page); check(fits(m), `${name}: still fits with every section open`, m);
        if (SHOTS) {
          await page.locator(".modal").getByRole("button", { name: "Cancel" }).last().scrollIntoViewIfNeeded();
          await page.screenshot({ path: path.join(SHOTS, `${brand}-${width}${long ? "-long" : ""}-buttons.png`) });
        }
      } catch (e) { check(false, `${name}: finished`, e.message.split("\n")[0]); }
      await ctx.close();
    }
  }));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASS"); process.exit(failed ? 1 : 0);
})();

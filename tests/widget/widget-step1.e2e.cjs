// Step 1 check: widget.js asks only for publicly readable data and renders it.
// Runs the repo's widget.js in headless Chromium with the database mocked
// (no network). Usage: node widget-step1.e2e.cjs /path/to/theatre4u
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const repo = process.argv[2] || process.cwd();
const widget = fs.readFileSync(path.join(repo, "src/public/widget.js"), "utf8");
// Columns the anon role may read (information_schema.column_privileges, Dec 15 2026).
const ANON_ITEMS = "added,avail,category,condition,deposit,dept_id,description,display_id,id,images,img,item_number,label_type,loan_period,location,mkt,name,org_id,qty,rent,sale,size,tags,vertical".split(",");
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS ", m); } else { fail++; console.log("FAIL ", m); } };
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  const calls = [];
  await p.route("https://ldmmphwivnnboyhlxipl.supabase.co/**", async (r) => {
    const u = new URL(r.request().url()); calls.push(u);
    if (u.pathname.endsWith("/rpc/get_public_org")) {
      const body = JSON.parse(r.request().postData() || "{}");
      return r.fulfill({ json: body.p_slug === "demo" ? [{ id: "org-1", name: "Demo <b>Theatre</b>", slug: "demo" }] : [] });
    }
    if (u.pathname.endsWith("/items")) {
      const cols = (u.searchParams.get("select") || "").split(",");
      const bad = cols.filter((c) => !ANON_ITEMS.includes(c));
      const filters = [...u.searchParams.keys()].filter((k) => !["select", "order", "limit"].includes(k));
      if (bad.length || filters.some((k) => !ANON_ITEMS.includes(k))) return r.fulfill({ status: 401, json: { code: "42501" } });
      return r.fulfill({ json: [{ name: "Red <img src=x onerror=alert(1)> gown", mkt: "For Rent", rent: "25", display_id: "T-1" }] });
    }
    return r.fulfill({ status: 404, json: {} });
  });
  await p.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ body: "" }));
  await p.route("https://widget.test/**", (r) => r.fulfill({ contentType: "text/html", body: r.request().url().endsWith(".js") ? widget : "<!doctype html><body></body>" }));
  await p.goto("https://widget.test/page.html");
  const html = (slug) => `<!doctype html><div id="w"></div><script src="https://widget.test/widget.js" data-org="${slug}" data-target="w"></script>`;
  await p.setContent(html("demo"));
  await p.waitForSelector(".t4uw-card", { timeout: 5000 }).catch(() => {});
  ok(await p.locator(".t4uw-card").count() === 1, "renders the listed item for a public program");
  ok((await p.locator(".t4uw-title").innerText()).includes("Demo <b>Theatre</b>"), "program name shown as text, not HTML");
  ok(await p.locator(".t4uw-root img[src='x']").count() === 0, "item name cannot inject HTML");
  ok(calls.every((u) => !u.search.includes("review_status") && !u.search.includes("location")), "never asks for columns visitors cannot read");
  ok(calls.some((u) => u.pathname.endsWith("/rpc/get_public_org")), "looks the program up through get_public_org");
  ok((await p.locator(".t4uw-foot").innerText()).includes("Powered by"), "keeps the Theatre4u credit link");
  await p.setContent(html("private-or-missing"));
  await p.waitForTimeout(500);
  ok((await p.locator("#w").innerText()).trim() === "", "private or unknown program renders nothing");
  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

// Rental mode + request form check for widget.js, in headless Chromium with the
// backend mocked (no network, nothing sent). Usage: node widget-v2.e2e.cjs /path/to/theatre4u
const { chromium } = require("playwright");
const fs = require("fs"), path = require("path");
const repo = process.argv[2] || process.cwd();
const widget = fs.readFileSync(path.join(repo, "src/public/widget.js"), "utf8");
const FN = "https://ldmmphwivnnboyhlxipl.supabase.co/functions/v1/public-listings";
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log("PASS ", m); } else { fail++; console.log("FAIL ", m); } };
const item = (i, o = {}) => ({ id: "id" + i, display_id: "T-" + i, name: "Item " + i, category: i % 2 ? "costumes" : "props",
  img: "https://img.test/" + i + ".jpg", images: [], mkt: i % 3 ? "For Rent" : "For Sale", rent: 20 + i, sale: 50, deposit: 15,
  size: "M", condition: "Good", description: "Desc " + i, qty: 1, ...o });
const ITEMS = Array.from({ length: 15 }, (_, i) => item(i + 1));
ITEMS[2] = item(3, { mkt: "For Rent", img: "https://img.test/3.jpg');background-color:rgb(255,0,0);x('" });
ITEMS[0] = item(1, { name: 'Gown <img src=x onerror="window.__xss=1">', description: "<script>window.__xss=2</script>", images: ["https://img.test/1b.jpg", "javascript:alert(1)"] });

async function page(b, { slug = "demo", mode = "", features = { rental: true, inquiry: true }, fn = "ok", postStatus = 200 } = {}) {
  const p = await b.newPage(); const posts = []; const rest = [];
  await p.route("https://widget.test/**", (r) => r.fulfill({ contentType: r.request().url().endsWith(".js") ? "application/javascript" : "text/html",
    body: r.request().url().endsWith(".js") ? widget : "<!doctype html><body><p>Host site</p></body>" }));
  await p.route("https://fonts.googleapis.com/**", (r) => r.fulfill({ body: "" }));
  await p.route("https://img.test/**", (r) => r.fulfill({ status: 204 }));
  await p.route("https://theatre4u.org/**", (r) => r.fulfill({ status: 204 }));
  await p.route(FN + "**", async (r) => {
    const req = r.request();
    if (req.method() === "POST") { posts.push(JSON.parse(req.postData())); return r.fulfill({ status: postStatus, json: postStatus === 200 ? { ok: true } : { error: "Slow down please." } }); }
    if (fn === "down") return r.fulfill({ status: 503, body: "unavailable" });
    if (slug !== "demo") return r.fulfill({ status: 404, json: { error: "not_found" } });
    return r.fulfill({ json: { org: { name: "Demo & Co", slug: "demo" }, features, items: ITEMS } });
  });
  await p.route("https://ldmmphwivnnboyhlxipl.supabase.co/rest/**", async (r) => {
    rest.push(r.request().url());
    if (r.request().url().includes("/rpc/get_public_org")) return r.fulfill({ json: [{ id: "o1", name: "Demo & Co" }] });
    return r.fulfill({ json: ITEMS.slice(0, 3).map(({ id, deposit, description, ...x }) => x) });
  });
  await p.goto("https://widget.test/page.html");
  await p.setContent(`<!doctype html><p>Host site</p><div id="w"></div><script src="https://widget.test/widget.js" data-org="${slug}" data-target="w" data-limit="6" ${mode ? `data-mode="${mode}"` : ""}></script>`);
  await p.waitForFunction(() => !document.querySelector("#w").innerText.includes("Loading"), null, { timeout: 5000 }).catch(() => {});
  return { p, posts, rest };
}

(async () => {
  const b = await chromium.launch();

  // Free plan: basic grid, cards are links out, no search, no request form.
  let { p } = await page(b, { features: { rental: false, inquiry: false } });
  ok(await p.locator("a.t4uw-card").count() === 6 && await p.locator("button.t4uw-card").count() === 0, "free: basic grid of links, first page only");
  ok(await p.locator(".t4uw-q").count() === 0, "free: no search box");
  ok(await p.locator(".t4uw-more button").count() === 1, "free: 'Show more' pages through the rest");
  await p.close();

  // Pro: rental mode.
  ({ p } = await page(b, { mode: "rent" }));
  const rentable = ITEMS.filter((x) => x.mkt === "For Rent").length;
  ok((await p.locator(".t4uw-title").innerText()).startsWith("Rent from Demo & Co"), "pro rent mode: heading says Rent from <program>");
  await p.locator(".t4uw-more button").click();
  await p.locator(".t4uw-more button").click().catch(() => {});
  ok(await p.locator("button.t4uw-card").count() === rentable, "pro rent mode: shows only items for rent (" + rentable + ")");
  ok(await p.evaluate(() => !window.__xss), "item names cannot run code");
  ok(await p.evaluate(() => [...document.querySelectorAll(".t4uw-img")].every((e) => getComputedStyle(e).backgroundColor !== "rgb(255, 0, 0)")), "image address cannot inject CSS");
  await p.locator(".t4uw-q").fill("item 1");
  ok(await p.locator("button.t4uw-card").count() === ITEMS.filter((x) => x.mkt === "For Rent" && /item 1/i.test(x.name)).length, "search narrows the grid");
  await p.locator(".t4uw-q").fill("");
  await p.locator(".t4uw-cat").selectOption("props");
  ok((await p.locator("button.t4uw-card .t4uw-name").allInnerTexts()).every((n) => ITEMS.find((x) => x.name === n).category === "props"), "category filter works");
  await p.locator(".t4uw-cat").selectOption("");
  await p.locator(".t4uw-q").fill("zzz");
  ok((await p.locator(".t4uw-list").innerText()).includes("No items match"), "no-match message");
  await p.close();

  // Pro: details dialog + request form.
  let r = await page(b); p = r.p;
  await p.locator("button.t4uw-card").first().click();
  ok(await p.locator(".t4uw-modal [role=dialog]").isVisible(), "item details open inside the host page (no navigation)");
  ok(p.url().startsWith("https://widget.test/"), "visitor stays on the program's site");
  ok(await p.evaluate(() => !window.__xss), "description cannot run code");
  ok(await p.locator(".t4uw-thumbs button").count() === 2, "photo strip shows https images only");
  ok((await p.locator(".t4uw-facts").innerText()).includes("Deposit: $15"), "shows deposit/size/condition facts");
  await p.locator(".t4uw-form button[type=submit]").click();
  ok((await p.locator(".t4uw-msg").innerText()).includes("valid email"), "form checks name/email before sending");
  ok(r.posts.length === 0, "nothing sent when invalid");
  await p.waitForTimeout(100);
  await p.fill(".t4uw-form [name=name]", "Mark");
  await p.fill(".t4uw-form [name=email]", "mark@example.com");
  await p.fill(".t4uw-form [name=dates]", "Mar 6-22");
  await p.fill(".t4uw-form [name=message]", "For our spring show");
  await p.locator(".t4uw-form button[type=submit]").click();
  await p.locator(".t4uw-msg.ok").waitFor({ timeout: 3000 }).catch(() => {});
  ok((await p.locator(".t4uw-msg").innerText()).includes("Request sent"), "success message after sending");
  const sent = r.posts[0] || {};
  ok(sent.org === "demo" && sent.item_id === ITEMS[0].id && sent.email === "mark@example.com" && sent.dates === "Mar 6-22" && sent.website === "" && sent.elapsed_ms > 0, "request carries item, visitor details, honeypot and timing");
  await p.keyboard.press("Escape");
  ok(await p.locator(".t4uw-modal").count() === 0, "Escape closes the dialog");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains("t4uw-card")), "focus returns to the item card");
  await p.close();

  // Server refuses (e.g. rate limit) -> error shown, can retry.
  r = await page(b, { postStatus: 429 }); p = r.p;
  await p.locator("button.t4uw-card").first().click();
  await p.fill(".t4uw-form [name=name]", "Mark"); await p.fill(".t4uw-form [name=email]", "mark@example.com");
  await p.locator(".t4uw-form button[type=submit]").click();
  await p.locator(".t4uw-msg.err").waitFor({ timeout: 3000 }).catch(() => {});
  ok((await p.locator(".t4uw-msg").innerText()).includes("Slow down please.") && await p.locator(".t4uw-form button[type=submit]").isEnabled(), "server error shown and form can be retried");
  await p.close();

  // Pro without a contact email: details yes, form no.
  ({ p } = await page(b, { features: { rental: true, inquiry: false } }));
  await p.locator("button.t4uw-card").first().click();
  ok(await p.locator(".t4uw-form").count() === 0 && await p.locator(".t4uw-dbody a.t4uw-btn").count() === 1, "no request form without a program email; links to the item page instead");
  await p.close();

  // Private / unknown program: render nothing, no fallback queries.
  r = await page(b, { slug: "nope" });
  ok((await r.p.locator("#w").innerText()).trim() === "" && r.rest.length === 0, "private/unknown program renders nothing");
  await r.p.close();

  // Function not deployed/down: basic grid from public data, no non-public columns.
  r = await page(b, { fn: "down" });
  ok(await r.p.locator("a.t4uw-card").count() === 3, "falls back to the basic grid when the function is unavailable");
  ok(r.rest.every((u) => !u.includes("review_status") && !/[?&,]location/.test(u)), "fallback asks only for public columns");
  await r.p.close();

  await b.close();
  console.log(`${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

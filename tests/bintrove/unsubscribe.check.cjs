// The unsubscribe link on both projects, using the real function and page with the database faked. Nothing is contacted.
// Usage: node tests/bintrove/unsubscribe.check.cjs [picture dir]
const { readFileSync } = require("node:fs"), { transformSync } = require("esbuild"), { chromium } = require("playwright");
const T = "0a1b2c3d-0000-4000-8000-00000000000a", BT = "https://mdwuholylehviwezmadf.supabase.co", SCHOOL = "https://ldmmphwivnnboyhlxipl.supabase.co";
let pass = 0, failed = 0;
const ok = (c, m, x) => { console.log((c ? "PASS  " : "FAIL  ") + m + (c ? "" : " " + JSON.stringify(x))); c ? pass++ : failed++; };
function world(url, file = "supabase/functions/unsubscribe/index.ts", down = false) {
  const w = { out: null, writes: [] }; let handler;
  const fetch = async (u, o = {}) => { if (down === "gone") throw new Error("unreachable"); if (down) return new Response("{}", { status: 500 });
    if (o.method !== "PATCH") return new Response(JSON.stringify([{ unsubscribe_token: T }]));
    const v = JSON.parse(o.body).email_opt_out, hit = u.endsWith("eq." + T); w.writes.push([u, v]); if (hit) w.out = v; return new Response(JSON.stringify(hit ? [{}] : [])); };
  new Function("Deno", "fetch", "console", transformSync(readFileSync(file, "utf8"), { loader: "ts" }).code)({ env: { get: (k) => k === "SUPABASE_URL" ? url : "k" }, serve: (h) => { handler = h; } }, fetch, { log() {} });
  w.call = async (path, method = "GET") => { const r = await handler(new Request("https://x/unsubscribe" + path, { method })); return { status: r.status, to: r.headers.get("location"), type: r.headers.get("content-type"), body: await r.text() }; };
  return w;
}
const PATHS = ["", "/" + T, "/" + T + "/resubscribe", "?t=" + T, "?t=" + T + "&action=resubscribe", "/" + T.slice(0, 10), "/" + btoa(T).slice(0, 16), "/nonsense", "/" + T.replace("a1b", "fff")];
(async () => {
  const SITES = [
    { name: "BinTrove", url: BT, page: "https://bintrove.com/bintrove-email.html#", plain: "BinTrove emails", mail: "hello@bintrove.com", other: /theatre4u|artstracker(?! LLC)/i },
    { name: "Schools", url: SCHOOL, page: "https://www.theatre4u.org/theatre4u-email.html#", plain: "Theatre4u emails", mail: "hello@theatre4u.org", other: /bintrove/i },
  ];
  const want = ["problem", "off." + T, "on", "off." + T, "on", "off." + T, "off." + T, "problem", "problem"];
  for (const { name, url, page } of SITES) {
    for (const [i, p] of PATHS.entries()) { const w = world(url), r = await w.call(p); ok(r.status === 303 && r.to === page + want[i] && w.out === ({ o: want[i] === "on" ? false : true, p: null })[want[i][0]] && w.writes.every(([u]) => u.startsWith(url)), name + " " + (p || "(no code)") + " goes to " + want[i].split(".")[0], [r, w.out]); }
    { const w = world(url), r = await w.call("/" + T, "POST"); ok(r.status === 200 && r.body === "ok" && w.out === true, name + " one-click from the mail app still works", r); }
    { const r = await world(url, undefined, true).call("/" + T); ok(r.to === page + "problem", name + " says so when it couldn't be saved", r); }
    for (const p of ["/" + T, "/" + T + "/resubscribe", "/" + T.slice(0, 10)]) { const r = await world(url, undefined, "gone").call(p); ok(r.status === 303 && r.to === page + "problem", name + " says so when the database can't be reached: " + p, r); }
  }
  const b = await chromium.launch(), ctx = await b.newContext({ viewport: { width: 390, height: 640 }, deviceScaleFactor: 2 }), asked = [];
  await ctx.route("**/*", (r) => { const u = new URL(r.request().url()); asked.push(r.request().url()); try { return r.fulfill({ body: readFileSync("src/public" + u.pathname), contentType: u.pathname.endsWith("html") ? "text/html" : "image/png" }); } catch { return r.abort(); } });
  for (const { name, url, page, plain, mail, other } of SITES) for (const [say, title] of [["off." + T, "You're unsubscribed"], ["on", "You're back on the list"], ["problem", "That link didn't work"], ["", plain], ["off.\"><b>x", "You're unsubscribed"]]) {
    const pg = await ctx.newPage(), errors = []; pg.on("pageerror", (e) => errors.push(String(e))); await pg.goto(page + say); const t = await pg.locator("main").innerText();
    ok(t.includes(title) && t.includes(mail) && !other.test(t) && !errors.length, name + " page: " + title, [t, errors]);
    const link = pg.locator("#again"); ok(say === "off." + T ? await link.isVisible() && await link.getAttribute("href") === `${url}/functions/v1/unsubscribe/${T}/resubscribe` : !(await link.isVisible()), "  the link back is " + (say === "off." + T ? "right" : "hidden"));
    ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "  fits a phone"); if (process.argv[2] && !say.includes("<")) await pg.screenshot({ path: `${process.argv[2]}/${name}-unsubscribe-${say.split(".")[0] || "plain"}.png` }); await pg.close();
  }
  ok(!asked.some((u) => u.includes(T)), "the code in the link is never sent to the website", asked); await b.close();
  console.log(`\n${pass} passed, ${failed} failed`); process.exit(failed ? 1 : 0);
})();

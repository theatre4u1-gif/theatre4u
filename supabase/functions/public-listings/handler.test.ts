// deno test supabase/functions/public-listings/handler.test.ts
// Fake database + fake email: nothing leaves the machine.
import { assert, assertEquals } from "jsr:@std/assert@1";
import { clientIp, effectivePlan, handle, type Deps, type Org } from "./handler.ts";

const NOW = Date.parse("2026-12-15T12:00:00Z");
const ORG: Org = { id: "aaaaaaaa-0000-4000-8000-000000000001", name: "Demo <Theatre>", slug: "demo", vertical: "theatre",
  email: "director@demo.example", plan: "pro", profile_public: true };
const ITEM = { id: "item-1", display_id: "T-1", name: "Red gown", mkt: "For Rent", rent: 25, sale: 0, deposit: 10 };

function mk(o: Partial<Org> = {}, opts: { items?: unknown[]; ipCount?: number; orgCount?: number; allCount?: number; emailOk?: boolean } = {}) {
  const org = { ...ORG, ...o };
  const calls: string[] = []; const sent: Record<string, unknown>[] = []; const logged: unknown[] = [];
  const deps: Deps = {
    now: () => NOW,
    hash: async (s) => "h" + s.length,
    sendEmail: async (m) => { sent.push(m); return opts.emailOk ?? true; },
    db: async (path, init) => {
      calls.push(`${init?.method || "GET"} ${path}`);
      if (path.startsWith("orgs?")) {
        const want = decodeURIComponent(path.match(/slug=eq\.([^&]+)/)![1]);
        return Response.json(want === org.slug && org.profile_public ? [org] : []);
      }
      if (path.startsWith("items?")) return Response.json(opts.items ?? [ITEM]);
      if (path.startsWith("widget_inquiries?")) {
        const n = path.includes("ip_hash") ? (opts.ipCount ?? 0) : path.includes("org_id") ? (opts.orgCount ?? 0) : (opts.allCount ?? 0);
        return new Response(null, { status: 200, headers: { "content-range": `*/${n}` } });
      }
      if (path === "widget_inquiries") { logged.push(JSON.parse(String(init?.body))); return new Response(null, { status: 201 }); }
      return new Response("[]", { status: 404 });
    },
  };
  return { deps, calls, sent, logged };
}
const get = (q: string) => new Request("https://x.test/public-listings?" + q);
const post = (b: unknown) => new Request("https://x.test/public-listings", { method: "POST", body: JSON.stringify(b),
  headers: { "content-type": "application/json" } });
const FORM = { org: "demo", item_id: "item-1", name: "Mark", email: "mark@example.com", dates: "Mar 1-15", message: "Hi", elapsed_ms: 9000 };

Deno.test("plan rule matches the app: paid, beta, grace, expired, free", () => {
  assertEquals(effectivePlan({ ...ORG, plan: "free" }, NOW), "free");
  assertEquals(effectivePlan({ ...ORG, plan: "district" }, NOW), "district");
  assertEquals(effectivePlan({ ...ORG, plan: "free", temp_pro: true, beta_end_date: "2026-12-31" }, NOW), "pro");
  assertEquals(effectivePlan({ ...ORG, plan: "free", temp_pro: true, beta_end_date: "2026-12-05" }, NOW), "pro"); // in 14-day grace
  assertEquals(effectivePlan({ ...ORG, plan: "free", temp_pro: true, beta_end_date: "2026-11-01" }, NOW), "free");
  assertEquals(effectivePlan({ ...ORG, plan: "pro", temp_pro: true, beta_end_date: "2026-11-01", stripe_subscription_id: "sub_x" }, NOW), "pro");
});

Deno.test("GET: public program -> items + features, never the program email", async () => {
  const t = mk();
  const r = await handle(get("org=demo"), t.deps, "1.2.3.4");
  assertEquals(r.status, 200);
  const j = await r.json();
  assertEquals(j.features, { rental: true, inquiry: true });
  assertEquals(j.items.length, 1);
  assert(!JSON.stringify(j).includes("director@demo.example"), "email must not be returned");
  assert(!JSON.stringify(j).includes("plan"), "plan details not returned");
  const itemQ = t.calls.find((c) => c.includes("items?"))!;
  assert(itemQ.includes("review_status=eq.approved") && itemQ.includes("avail=eq.In%20Stock") && itemQ.includes("Not%20Listed"));
  assertEquals(r.headers.get("access-control-allow-origin"), "*");
});

Deno.test("GET: free plan gets the basic embed only", async () => {
  const j = await (await handle(get("org=demo"), mk({ plan: "free" }).deps, "ip")).json();
  assertEquals(j.features, { rental: false, inquiry: false });
});

Deno.test("GET: Pro without a contact email gets rental mode but no request form", async () => {
  const j = await (await handle(get("org=demo"), mk({ email: null }).deps, "ip")).json();
  assertEquals(j.features, { rental: true, inquiry: false });
});

Deno.test("GET: private, unknown, or malformed slug -> 404 and no item query", async () => {
  for (const [o, q] of [[{ profile_public: false }, "org=demo"], [{}, "org=nope"], [{}, "org=demo%27%20or%201=1"], [{}, ""]] as const) {
    const t = mk(o as Partial<Org>);
    const r = await handle(get(q), t.deps, "ip");
    assertEquals(r.status, 404, q);
    assert(!t.calls.some((c) => c.includes("items?")));
  }
});

Deno.test("POST: valid request emails the program, reply-to the visitor, logs no personal data", async () => {
  const t = mk();
  const r = await handle(post({ ...FORM, name: "<script>x</script>", message: "<img src=x onerror=1>" }), t.deps, "9.9.9.9");
  assertEquals(r.status, 200);
  assertEquals(t.sent.length, 1);
  const m = t.sent[0];
  assertEquals(m.to, ["director@demo.example"]);
  assertEquals(m.reply_to, "mark@example.com");
  assert(!String(m.html).includes("<script>") && !String(m.html).includes("<img src=x"), "visitor text is escaped");
  assert(String(m.html).includes("Demo &lt;Theatre&gt;"));
  assertEquals(Object.keys(t.logged[0] as object).sort(), ["ip_hash", "item_id", "org_id"]);
});

Deno.test("POST: free plan or no program email -> refused, nothing sent", async () => {
  for (const o of [{ plan: "free" }, { email: null }, { email: "not-an-email" }]) {
    const t = mk(o as Partial<Org>);
    assertEquals((await handle(post(FORM), t.deps, "ip")).status, 403);
    assertEquals(t.sent.length, 0);
  }
});

Deno.test("POST: item not listed/approved/in stock for this program -> 404, nothing sent", async () => {
  const t = mk({}, { items: [] });
  assertEquals((await handle(post(FORM), t.deps, "ip")).status, 404);
  assertEquals(t.sent.length, 0);
  assert(t.calls.some((c) => c.includes("items?id=eq.item-1") && c.includes(`org_id=eq.${ORG.id}`) && c.includes("review_status=eq.approved")));
});

Deno.test("POST: honeypot or too-fast form looks successful but sends nothing", async () => {
  for (const extra of [{ website: "http://spam" }, { elapsed_ms: 500 }, { elapsed_ms: undefined }]) {
    const t = mk();
    const r = await handle(post({ ...FORM, ...extra }), t.deps, "ip");
    assertEquals(r.status, 200);
    assertEquals(t.sent.length + t.logged.length, 0);
  }
});

Deno.test("POST: rate limits per visitor and per program", async () => {
  let t = mk({}, { ipCount: 5 });
  assertEquals((await handle(post(FORM), t.deps, "ip")).status, 429); assertEquals(t.sent.length, 0);
  t = mk({}, { orgCount: 40 });
  assertEquals((await handle(post(FORM), t.deps, "ip")).status, 429); assertEquals(t.sent.length, 0);
  t = mk({}, { allCount: 200 });
  assertEquals((await handle(post(FORM), t.deps, "ip")).status, 429, "all-programs daily cap"); assertEquals(t.sent.length, 0);
  t = mk({}, { allCount: 199, orgCount: 39, ipCount: 4 });
  assertEquals((await handle(post(FORM), t.deps, "ip")).status, 200, "just under every limit still sends");
});

Deno.test("visitor address: caller-supplied first X-Forwarded-For value is not trusted", () => {
  assertEquals(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" })), "203.0.113.7");
  assertEquals(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6, 203.0.113.7", "x-real-ip": "198.51.100.2" })), "198.51.100.2");
  assertEquals(clientIp(new Headers({ "x-forwarded-for": "6.6.6.6", "cf-connecting-ip": "192.0.2.9" })), "192.0.2.9");
  assertEquals(clientIp(new Headers()), "unknown");
});

Deno.test("comped programs count as Pro (matches My Profile), and admin_notes is never returned", async () => {
  const comped = { plan: "free", temp_pro: true, beta_end_date: "2026-08-31", admin_notes: "HBUHSD [COMPED] internal note" };
  assertEquals(effectivePlan({ ...ORG, ...comped }, NOW), "pro");
  assertEquals(effectivePlan({ ...ORG, ...comped, admin_notes: "no marker" }, NOW), "free");
  const t = mk(comped);
  const r = await handle(get("org=demo"), t.deps, "ip");
  const body = await r.text();
  assertEquals(JSON.parse(body).features, { rental: true, inquiry: true });
  assert(!body.includes("COMPED") && !body.includes("internal note"));
  assertEquals((await handle(post(FORM), mk(comped).deps, "ip")).status, 200);
});

Deno.test("POST: bad input -> 400; header injection in name/email blocked", async () => {
  for (const b of [{ ...FORM, email: "nope" }, { ...FORM, name: "" }, { ...FORM, item_id: "" },
    { ...FORM, email: "a@b.com\nbcc: x@y.com" }]) {
    const t = mk();
    assertEquals((await handle(post(b), t.deps, "ip")).status, 400, JSON.stringify(b));
    assertEquals(t.sent.length, 0);
  }
  const t = mk();
  await handle(post({ ...FORM, name: "Mark\r\nBcc: x@y.com" }), t.deps, "ip");
  assert(!String(t.sent[0].subject).includes("\n"));
});

Deno.test("POST: email provider failure -> 502 (attempt still counted toward the limit)", async () => {
  const t = mk({}, { emailOk: false });
  assertEquals((await handle(post(FORM), t.deps, "ip")).status, 502);
  assertEquals(t.logged.length, 1);
});

Deno.test("OPTIONS preflight and other methods", async () => {
  assertEquals((await handle(new Request("https://x.test/", { method: "OPTIONS" }), mk().deps, "ip")).status, 204);
  assertEquals((await handle(new Request("https://x.test/", { method: "DELETE" }), mk().deps, "ip")).status, 405);
});

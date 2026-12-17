// public-listings — the data + request-form backend for the website embed widget.
//
//   GET  ?org=<slug>               public program info, its listed items, and which
//                                  widget features its plan includes
//   POST {org,item_id,name,email,…} "Request this item" form -> emails the program
//
// Called by widget.js on any website, logged out, so it trusts nothing from the
// caller. It runs with the service role but only ever returns public-profile
// programs and approved, listed, in-stock items, with a fixed list of fields.
// The program's email address is used to send, never returned.
// Schools backend only (Theatre4u / ArtsTracker). Not BinTrove.

export type Org = {
  id: string; name: string; slug: string; logo_url?: string | null; vertical?: string | null;
  email?: string | null; plan?: string | null; temp_pro?: boolean | null; beta_end_date?: string | null;
  stripe_subscription_id?: string | null; signup_domain?: string | null; profile_public?: boolean | null;
  admin_notes?: string | null; // read server-side for the [COMPED] marker only; never returned
};
export type Deps = {
  db: (path: string, init?: RequestInit) => Promise<Response>; // PostgREST, service role
  sendEmail: (msg: { from: string; to: string[]; reply_to: string; subject: string; html: string; text: string }) => Promise<boolean>;
  hash: (s: string) => Promise<string>;
  now: () => number;
};

export const ITEM_FIELDS = "id,display_id,name,category,img,images,mkt,rent,sale,deposit,size,condition,description,loan_period,qty";
const ORG_FIELDS = "id,name,slug,logo_url,vertical,email,plan,temp_pro,beta_end_date,stripe_subscription_id,signup_domain,profile_public,admin_notes";
// perAllDay bounds total mail from the form across every program, whatever a
// script does to look like many visitors.
export const LIMITS = { perIpHour: 5, perOrgDay: 40, perAllDay: 200, minFillMs: 3000, maxItems: 200 };

// Visitor address for the per-visitor limit. The first X-Forwarded-For value is
// whatever the caller sent, so it is never trusted on its own: prefer the
// address Cloudflare sets (and overwrites), then X-Real-IP, then the LAST
// X-Forwarded-For hop (appended by the platform). The all-programs daily cap
// holds even if this is ever wrong.
export function clientIp(h: Headers): string {
  const cf = (h.get("cf-connecting-ip") || "").trim();
  if (cf) return cf;
  const real = (h.get("x-real-ip") || "").trim();
  if (real) return real;
  const hops = (h.get("x-forwarded-for") || "").split(",").map((x) => x.trim()).filter(Boolean);
  return hops.length ? hops[hops.length - 1] : "unknown";
}
const GRACE_DAYS = 14;

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
const json = (d: unknown, s = 200, cache = false) =>
  new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json",
    "Cache-Control": cache ? "public, max-age=60" : "no-store" } });

// Same rule as the app (app-root.jsx + plans.js betaPhase): subscribers get their
// plan; beta accounts are Pro until beta + grace ends, and comped beta accounts
// ([COMPED] in admin_notes, e.g. HBUHSD) stay Pro; otherwise the stored plan.
// Anything but "free" counts as Pro and up.
export const isComped = (o: Org) => (o.admin_notes || "").includes("[COMPED]");
export function effectivePlan(o: Org, now: number): string {
  if (o.stripe_subscription_id) return o.plan || "free";
  if (o.temp_pro) {
    if (isComped(o)) return "pro";
    const end = o.beta_end_date ? Date.parse(o.beta_end_date + "T07:00:00Z") : NaN;
    if (Number.isNaN(end) || now < end + GRACE_DAYS * 86400000) return "pro";
    return "free";
  }
  return o.plan || "free";
}
export const isPaidTier = (o: Org, now: number) => effectivePlan(o, now) !== "free";

const brandFor = (o: Org) => ((o.vertical || "theatre") !== "theatre" || (o.signup_domain || "").includes("artstracker"))
  ? { name: "ArtsTracker", site: "https://artstracker.org", from: "ArtsTracker <hello@theatre4u.org>" }
  : { name: "Theatre4u", site: "https://theatre4u.org", from: "Theatre4u <hello@theatre4u.org>" };

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
const clean = (s: unknown, max: number) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim().slice(0, max);
const oneLine = (s: string) => s.replace(/[\r\n]+/g, " ");
const SLUG = /^[a-z0-9-]{1,80}$/;
const EMAIL = /^[^\s@<>"',;]{1,64}@[^\s@<>"',;]{1,190}\.[a-z]{2,24}$/i;

async function getOrg(deps: Deps, slug: string): Promise<Org | null> {
  if (!SLUG.test(slug)) return null;
  const r = await deps.db(`orgs?slug=eq.${encodeURIComponent(slug)}&profile_public=eq.true&select=${ORG_FIELDS}&limit=1`);
  if (!r.ok) throw new Error("org lookup failed " + r.status);
  const rows = await r.json();
  return rows?.[0] ?? null;
}
const listedFilter = (orgId: string) =>
  `org_id=eq.${encodeURIComponent(orgId)}&mkt=not.in.(%22Not%20Listed%22,%22Private%22)&avail=eq.In%20Stock&review_status=eq.approved`;

export async function handle(req: Request, deps: Deps, ip: string): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  try {
    if (req.method === "GET") return await list(req, deps);
    if (req.method === "POST") return await inquire(req, deps, ip);
    return json({ error: "Method not allowed" }, 405);
  } catch (e) {
    console.error("public-listings error:", e instanceof Error ? e.message : e);
    return json({ error: "Something went wrong. Please try again later." }, 500);
  }
}

async function list(req: Request, deps: Deps): Promise<Response> {
  const slug = (new URL(req.url).searchParams.get("org") || "").trim().toLowerCase();
  const org = await getOrg(deps, slug);
  if (!org) return json({ error: "not_found" }, 404);
  const r = await deps.db(`items?${listedFilter(org.id)}&select=${ITEM_FIELDS}&order=added.desc&limit=${LIMITS.maxItems}`);
  if (!r.ok) throw new Error("items lookup failed " + r.status);
  const items = await r.json();
  const paid = isPaidTier(org, deps.now());
  return json({
    org: { name: org.name, slug: org.slug, logo_url: org.logo_url ?? null, vertical: org.vertical ?? "theatre" },
    // Basic embed on every plan; rental mode + request form on Pro and up.
    features: { rental: paid, inquiry: paid && !!(org.email && EMAIL.test(org.email)) },
    items,
  }, 200, true);
}

async function inquire(req: Request, deps: Deps, ip: string): Promise<Response> {
  const len = Number(req.headers.get("content-length") || "0");
  if (len > 8000) return json({ error: "Message is too long." }, 413);
  let b: Record<string, unknown>;
  try { b = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
  if (!b || typeof b !== "object") return json({ error: "Invalid request." }, 400);

  // Spam traps: a hidden field people never fill, and a form sent too fast to be human.
  // Pretend success so bots learn nothing.
  if (clean(b.website, 200) || typeof b.elapsed_ms !== "number" || b.elapsed_ms < LIMITS.minFillMs)
    return json({ ok: true });

  const name = oneLine(clean(b.name, 100)), email = oneLine(clean(b.email, 200)).toLowerCase();
  const phone = oneLine(clean(b.phone, 40)), dates = oneLine(clean(b.dates, 120));
  const message = clean(b.message, 2000), itemId = clean(b.item_id, 80);
  const slug = clean(b.org, 80).toLowerCase();
  if (!name || !EMAIL.test(email) || !itemId) return json({ error: "Please add your name, a valid email, and pick an item." }, 400);

  const org = await getOrg(deps, slug);
  if (!org) return json({ error: "This program is not taking requests here." }, 404);
  if (!isPaidTier(org, deps.now()) || !org.email || !EMAIL.test(org.email))
    return json({ error: "This program is not taking requests here." }, 403);

  const ir = await deps.db(`items?id=eq.${encodeURIComponent(itemId)}&${listedFilter(org.id)}&select=id,display_id,name,mkt,rent,sale,deposit&limit=1`);
  if (!ir.ok) throw new Error("item lookup failed " + ir.status);
  const item = (await ir.json())?.[0];
  if (!item) return json({ error: "That item is no longer available." }, 404);

  // Rate limits, counted in widget_inquiries (only an IP hash is kept, no names or messages).
  const ipHash = await deps.hash(ip + "|" + org.id.slice(0, 8));
  const hourAgo = new Date(deps.now() - 3600_000).toISOString();
  const dayAgo = new Date(deps.now() - 86400_000).toISOString();
  const count = async (q: string) => {
    const r = await deps.db(`widget_inquiries?${q}&select=id`, { method: "HEAD", headers: { Prefer: "count=exact" } });
    if (!r.ok) throw new Error("rate count failed " + r.status);
    return Number((r.headers.get("content-range") || "*/0").split("/")[1] || "0");
  };
  if (await count(`ip_hash=eq.${ipHash}&created_at=gte.${hourAgo}`) >= LIMITS.perIpHour)
    return json({ error: "You've sent several requests already. Please try again in an hour." }, 429);
  if (await count(`org_id=eq.${org.id}&created_at=gte.${dayAgo}`) >= LIMITS.perOrgDay)
    return json({ error: "This program has received many requests today. Please try again tomorrow." }, 429);
  if (await count(`created_at=gte.${dayAgo}`) >= LIMITS.perAllDay) {
    console.error("public-listings: all-programs daily request cap reached");
    return json({ error: "Requests are paused for today. Please try again tomorrow." }, 429);
  }

  const B = brandFor(org);
  const price = [item.rent > 0 ? `$${item.rent} rent` : "", item.sale > 0 ? `$${item.sale} to buy` : "",
    item.deposit > 0 ? `$${item.deposit} deposit` : ""].filter(Boolean).join(" · ");
  const rows: [string, string][] = [["Item", `${item.name}${item.display_id ? ` (${item.display_id})` : ""}`],
    ["Listed as", `${item.mkt}${price ? ` — ${price}` : ""}`], ["From", name], ["Email", email]];
  if (phone) rows.push(["Phone", phone]);
  if (dates) rows.push(["Dates needed", dates]);
  const html = `<div style="font-family:sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1a1008">
<h2 style="font-family:Georgia,serif;margin:0 0 6px">New request from your website</h2>
<p style="color:#7a6a54;margin:0 0 18px">Someone used the ${esc(B.name)} listing on your website to ask about an item. Reply to this email to answer them directly.</p>
<table style="width:100%;border-collapse:collapse;margin-bottom:16px">${rows.map(([k, v]) =>
  `<tr><td style="padding:8px 12px;background:#fdf8f1;border:1px solid #e8dcc8;font-weight:700;font-size:13px;width:130px">${esc(k)}</td><td style="padding:8px 12px;border:1px solid #e8dcc8;font-size:14px">${esc(v)}</td></tr>`).join("")}</table>
${message ? `<div style="background:#fdf8f1;border:1px solid #e8dcc8;border-radius:8px;padding:14px 18px;white-space:pre-wrap;font-size:15px">${esc(message)}</div>` : ""}
<p style="font-size:12px;color:#b8a890;margin-top:22px">Sent by ${esc(B.name)} on behalf of ${esc(org.name)}. ${esc(B.name)} did not reply to this person; please answer them yourself. Check that the sender is who they say before arranging a pickup or payment.</p></div>`;
  const text = rows.map(([k, v]) => `${k}: ${v}`).join("\n") + (message ? `\n\n${message}` : "") +
    `\n\nReply to this email to answer them directly.`;

  // Record first (so the limit holds even if sending fails), then send.
  const ins = await deps.db("widget_inquiries", { method: "POST", headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ org_id: org.id, item_id: item.id, ip_hash: ipHash }) });
  if (!ins.ok) throw new Error("inquiry log failed " + ins.status);
  const sent = await deps.sendEmail({ from: B.from, to: [org.email], reply_to: email,
    subject: oneLine(`Request for "${item.name}" from your website`).slice(0, 180), html, text });
  if (!sent) return json({ error: "We couldn't send your request. Please try again later." }, 502);
  return json({ ok: true });
}

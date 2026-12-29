// close-home — BinTrove "Close my account". BinTrove project only; schools use close-org.
//
// Three actions:
//   close   the signed-in person closes their own home. Any BinTrove subscription is canceled first.
//           Nothing is deleted yet: the account is held for HOLD_DAYS, as the Privacy Policy says.
//   reopen  the signed-in person changes their mind during the hold.
//   purge   the daily job (x-internal-secret) permanently removes accounts whose hold is over:
//           photos, then scan records, then the sign-in, which takes the home and everything in it.
//
// A person can only ever act on the home that carries their own id. No id is accepted from the caller.
//
// Deploy: BinTrove runs a one-line import of this file pinned to a commit, verify_jwt false.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const STRIPE_KEY   = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const RESEND_KEY   = Deno.env.get("RESEND_API_KEY") ?? "";
const CRON_SECRET  = Deno.env.get("INTERNAL_CRON_SECRET") ?? "";
const IS_BINTROVE_PROJECT = SUPABASE_URL.includes("mdwuholylehviwezmadf");

// 29, not 30: the job runs once a day, and the policy promises removal within 30 days.
const HOLD_DAYS = 29;
const DAY = 86400000;
const ALERTS_TO = "theatre4u1@gmail.com"; // where signup-notify sends its alerts too
const MAX_PER_RUN = 20;
const BUCKETS = ["item-photos", "room-photos"];
const COLS = "id,owner_id,kind,name,email,home_plan,account_status,deleted_at,deletion_scheduled_at,stripe_customer_id,stripe_subscription_id";
// The monthly and yearly plans (same ids as PRICE_TO_HOME in stripe-webhook). The Stripe account also
// holds school subscriptions, so a subscription found through the customer must match one of these.
const BINTROVE_PRICES = ["price_1UPn5uBRkceXoRsJ1KDkvxb9", "price_1UPn6fBRkceXoRsJCKN8IGLT", "price_1UPn6UBRkceXoRsJTZUcCOOg",
  "price_1Us4raBRkceXoRsJBdDiCYMs", "price_1Us4raBRkceXoRsJmFgiGE7T", "price_1Us4rbBRkceXoRsJb9hkblu7"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
};
const json = (d: unknown, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

type Home = {
  id: string; owner_id: string | null; kind: string; name: string | null; email: string | null; home_plan: string | null;
  account_status: string; deleted_at: string | null; deletion_scheduled_at: string | null;
  stripe_customer_id: string | null; stripe_subscription_id: string | null;
};
type Sub = { id: string; status: string; items?: { data?: { price?: { id?: string } }[] } };

const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

function sameSecret(a: string, b: string): boolean {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

// ── Stripe ──────────────────────────────────────────────────────────────────
async function stripe(method: string, path: string): Promise<{ status: number; body: any }> {
  const r = await fetch("https://api.stripe.com/v1/" + path, { method, headers: { Authorization: "Bearer " + STRIPE_KEY } });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}
const ended = (s: Sub) => s.status === "canceled" || s.status === "incomplete_expired";

// Cancels everything this home still pays for. Throws unless Stripe confirms nothing is left, so an
// account is never closed (or removed) while its card keeps being charged. Returns how many it canceled.
async function cancelSubscriptions(home: Home): Promise<number> {
  if (!home.stripe_subscription_id && !home.stripe_customer_id) return 0; // never paid, or a gifted plan
  if (!STRIPE_KEY) throw new Error("no Stripe key");
  const live = new Map<string, Sub>();
  if (home.stripe_subscription_id) {
    const r = await stripe("GET", "subscriptions/" + encodeURIComponent(home.stripe_subscription_id));
    if (r.status === 200) { if (!ended(r.body)) live.set(r.body.id, r.body); }
    else if (r.body?.error?.code !== "resource_missing") throw new Error("Stripe lookup " + r.status);
  }
  if (home.stripe_customer_id) {
    // With no status named, Stripe lists every subscription that hasn't been canceled.
    const r = await stripe("GET", "subscriptions?limit=100&customer=" + encodeURIComponent(home.stripe_customer_id));
    if (r.status === 200 && Array.isArray(r.body?.data)) {
      for (const s of r.body.data as Sub[]) {
        if (!ended(s) && (s.items?.data ?? []).some((i) => BINTROVE_PRICES.includes(i.price?.id ?? ""))) live.set(s.id, s);
      }
    } else if (r.body?.error?.code !== "resource_missing") throw new Error("Stripe list " + r.status);
  }
  for (const id of live.keys()) {
    const r = await stripe("DELETE", "subscriptions/" + encodeURIComponent(id));
    if (!(r.status === 200 && r.body?.status === "canceled")) throw new Error("Stripe cancel " + r.status);
  }
  return live.size;
}

// ── Email ───────────────────────────────────────────────────────────────────
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const longDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Los_Angeles" });

// Never blocks closing: the account is already closed when this runs.
async function email(to: string | null | undefined, subject: string, html: string) {
  if (!RESEND_KEY || !to) return;
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + RESEND_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: "BinTrove <hello@bintrove.com>", reply_to: "hello@bintrove.com", to: [to], subject, html }),
    });
    if (!r.ok) console.error("close-home email", r.status);
  } catch (e) { console.error("close-home email", String(e)); }
}

// ── The person's own actions ────────────────────────────────────────────────
async function ownHome(userId: string): Promise<Home | null> {
  const { data, error } = await sb.from("orgs").select(COLS).eq("id", userId).eq("owner_id", userId).eq("kind", "home").maybeSingle();
  if (error) throw new Error("home lookup: " + error.message);
  return data as Home | null;
}

async function closeHome(home: Home, userEmail: string | undefined) {
  if (home.account_status !== "active") return json({ ok: true, already: true, removal_date: home.deletion_scheduled_at });

  let canceled = 0;
  try { canceled = await cancelSubscriptions(home); }
  catch (e) {
    console.error("close-home stopped, subscription not canceled:", home.id, String(e));
    return json({ error: "billing", message: "We couldn't cancel your plan, so your account is still open. Please try again, or email hello@bintrove.com." }, 502);
  }

  // Public links stop first. If the next step fails the account stays open and new links can be made.
  const links = await sb.from("storage_locations").update({ share_token: null }).eq("org_id", home.id).not("share_token", "is", null);
  if (links.error) { console.error("close-home links:", links.error.message); return json({ error: "server", message: "Something went wrong and your account is still open. Please try again." }, 500); }

  const now = new Date(), removal = new Date(now.getTime() + HOLD_DAYS * DAY).toISOString();
  const { data, error } = await sb.from("orgs").update({
    account_status: "closed", deleted_at: now.toISOString(), deletion_scheduled_at: removal, closed_by: "owner",
    inventory_share_token: null,
    // A Move pass keeps its own end date, and a gifted plan stays, in case they come back.
    ...(canceled ? { home_plan: "free", subscription_status: "canceled", stripe_subscription_id: null } : {}),
  }).eq("id", home.id).eq("account_status", "active").select("id");
  if (error || !data?.length) { console.error("close-home close:", home.id, error?.message); return json({ error: "server", message: "Something went wrong and your account is still open. Please try again." }, 500); }

  // They leave homes shared with them, so nobody keeps using a sign-in that is about to be removed.
  const left = await sb.from("org_members").delete().eq("user_id", home.id);
  if (left.error) console.error("close-home memberships:", left.error.message);

  const when = longDate(removal);
  await email(userEmail, "Your BinTrove account is closed",
    `<p>Your BinTrove account is closed.</p>
     <p>Your bins, items and photos will be permanently removed on <strong>${when}</strong>. If you change your mind before then, sign in at <a href="https://bintrove.com">bintrove.com</a> and choose <strong>Reopen my account</strong>.</p>
     ${canceled ? "<p>Your paid plan is canceled and won't renew.</p>" : ""}
     <p>If you didn't do this, reply to this email right away.</p><p>Bob, BinTrove</p>`);
  await email(ALERTS_TO, "BinTrove account closed", `<p>${esc(home.name || "A home")} (${esc(userEmail)}) closed their account. Plan: ${esc(home.home_plan || "free")}. It will be removed on ${when} unless they reopen it.</p>`);
  console.log("close-home closed", home.id, "canceled", canceled);
  return json({ ok: true, removal_date: removal });
}

async function reopenHome(home: Home) {
  if (home.account_status === "active") return json({ ok: true, already: true });
  // Only from "closed": once the daily job has started removing things there is nothing whole to give back.
  const { data, error } = await sb.from("orgs")
    .update({ account_status: "active", deleted_at: null, deletion_scheduled_at: null, closed_by: null })
    .eq("id", home.id).eq("account_status", "closed").eq("closed_by", "owner").select("id");
  if (error) { console.error("close-home reopen:", error.message); return json({ error: "server", message: "Couldn't reopen your account. Please try again." }, 500); }
  if (!data?.length) return json({ error: "too_late", message: "This account can't be reopened here. Email hello@bintrove.com for help." }, 409);
  console.log("close-home reopened", home.id);
  return json({ ok: true });
}

// ── The daily job ───────────────────────────────────────────────────────────
async function photoPaths(bucket: string, folder: string, depth = 0): Promise<string[]> {
  if (depth > 5) throw new Error("photo folders too deep");
  const out: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await sb.storage.from(bucket).list(folder, { limit: 1000, offset });
    if (error) throw new Error("list " + bucket + ": " + error.message);
    for (const f of data ?? []) {
      if (f.id === null) out.push(...await photoPaths(bucket, folder + "/" + f.name, depth + 1)); // a folder
      else out.push(folder + "/" + f.name);
    }
    if ((data ?? []).length < 1000) return out;
  }
}

async function removePhotos(homeId: string): Promise<number> {
  let n = 0;
  for (const bucket of BUCKETS) {
    const paths = await photoPaths(bucket, homeId);
    for (let i = 0; i < paths.length; i += 500) {
      const { error } = await sb.storage.from(bucket).remove(paths.slice(i, i + 500));
      if (error) throw new Error("remove " + bucket + ": " + error.message);
    }
    if (paths.length && (await photoPaths(bucket, homeId)).length) throw new Error("photos left in " + bucket);
    n += paths.length;
  }
  return n;
}

async function purge(dryRun: boolean) {
  const now = new Date().toISOString();
  // "removing" picks up an account whose last run stopped partway.
  const { data, error } = await sb.from("orgs").select(COLS).eq("kind", "home")
    .in("account_status", ["closed", "removing"]).eq("closed_by", "owner")
    .not("deleted_at", "is", null).lte("deletion_scheduled_at", now).order("deletion_scheduled_at").limit(MAX_PER_RUN);
  if (error) { console.error("close-home purge list:", error.message); return json({ error: "server" }, 500); }
  const due = ((data ?? []) as Home[]).filter((h) => h.owner_id === h.id);
  if (dryRun) return json({ ok: true, dry_run: true, due: due.length });

  let removed = 0; const failed: string[] = [];
  for (const h of due) {
    try {
      // Claim it in one step with the date checked again, so someone reopening at this moment wins or loses cleanly.
      const claim = await sb.from("orgs").update({ account_status: "removing" }).eq("id", h.id)
        .in("account_status", ["closed", "removing"]).lte("deletion_scheduled_at", now).select("id");
      if (claim.error) throw new Error("claim: " + claim.error.message);
      if (!claim.data?.length) continue; // reopened
      await cancelSubscriptions(h);
      const photos = await removePhotos(h.id);
      const logs = await sb.from("ai_scan_log").delete().eq("org_id", h.id); // the one table that isn't removed with the home
      if (logs.error) throw new Error("scan log: " + logs.error.message);
      const gone = await sb.auth.admin.deleteUser(h.id); // takes the home, bins, items, invites and email history with it
      if (gone.error) throw new Error("sign-in: " + gone.error.message);
      const left = await sb.from("orgs").select("id").eq("id", h.id);
      if (left.error || left.data?.length) throw new Error("home still there");
      removed++;
      console.log("close-home removed", h.id, "photos", photos);
    } catch (e) { failed.push(h.id); console.error("close-home purge stopped for", h.id, String(e)); }
  }
  if (failed.length) await email(ALERTS_TO, "BinTrove: a closed account wasn't fully removed", `<p>${failed.length} closed BinTrove account(s) couldn't be removed today. The job tries again tomorrow. Details are in the close-home function logs.</p>`);
  return json({ ok: failed.length === 0, due: due.length, removed, failed: failed.length });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!IS_BINTROVE_PROJECT) return json({ error: "wrong project" }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    if (body?.action === "purge") {
      if (CRON_SECRET.length < 32 || !sameSecret(req.headers.get("x-internal-secret") ?? "", CRON_SECRET)) return json({ error: "unauthorized" }, 401);
      return await purge(body.dry_run === true);
    }
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    const { data, error } = token ? await sb.auth.getUser(token) : { data: null, error: true };
    const user = data?.user;
    if (error || !user) return json({ error: "auth", message: "Please sign in and try again." }, 401);
    if (body?.action !== "close" && body?.action !== "reopen") return json({ error: "action" }, 400);
    if (body.action === "close" && body.confirm !== "CLOSE") return json({ error: "confirm", message: "Type CLOSE to confirm." }, 400);
    const home = await ownHome(user.id);
    if (!home) return json({ error: "no_home", message: "We couldn't find your home. Email hello@bintrove.com for help." }, 404);
    return body.action === "close" ? await closeHome(home, user.email) : await reopenHome(home);
  } catch (e) {
    console.error("close-home", String(e));
    return json({ error: "server", message: "Something went wrong. Please try again, or email hello@bintrove.com." }, 500);
  }
});

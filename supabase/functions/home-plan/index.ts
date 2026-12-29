// home-plan — BinTrove only. A paying home looks at, changes or cancels its plan on the Account page.
//
//   status   what they pay, when it renews or ends, and which plans they can move to
//   preview  what one move would cost today, worked out by Stripe. Nothing is charged.
//   change   makes that move on the subscription they already have, so nobody ends up paying for two
//   portal   a link to Stripe's own page to cancel, change the card or see invoices
//
// Moves are to a bigger plan or from monthly to yearly. For anything smaller they cancel, keep what they
// paid for until it ends, and then pick again; that way nobody is owed money back.
//
// A person can only act on the home that carries their own id. No id is accepted from the caller.
// Deploy: BinTrove runs a one-line import of this file pinned to a commit, verify_jwt false.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const STRIPE_KEY   = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const IS_BINTROVE_PROJECT = SUPABASE_URL.includes("mdwuholylehviwezmadf");

// Same ids as PRICE_TO_HOME in stripe-webhook and BINTROVE_PRICE_IDS in src/core/plans.js (a test compares them).
type Price = { id: string; plan: string; interval: "monthly" | "annual"; cents: number };
const PRICES: Price[] = [
  { id: "price_1Us4raBRkceXoRsJBdDiCYMs", plan: "starter",   interval: "monthly", cents: 300 },
  { id: "price_1Us4raBRkceXoRsJmFgiGE7T", plan: "home",      interval: "monthly", cents: 700 },
  { id: "price_1Us4rbBRkceXoRsJb9hkblu7", plan: "home_plus", interval: "monthly", cents: 1000 },
  { id: "price_1UPn5uBRkceXoRsJ1KDkvxb9", plan: "starter",   interval: "annual",  cents: 2400 },
  { id: "price_1UPn6fBRkceXoRsJCKN8IGLT", plan: "home",      interval: "annual",  cents: 5900 },
  { id: "price_1UPn6UBRkceXoRsJTZUcCOOg", plan: "home_plus", interval: "annual",  cents: 8900 },
];
const SIZE = ["starter", "home", "home_plus"];
const PREVIEW_SECONDS = 15 * 60; // how long a shown price can be accepted
const RETURN_TO = ["https://app.bintrove.com", "https://bintrove.com", "https://www.bintrove.com"];

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST,OPTIONS",
};
const json = (d: unknown, s = 200) =>
  new Response(JSON.stringify(d), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
const sorry = (code: string, message: string, s = 409) => json({ error: code, message }, s);

type Home = { id: string; account_status: string; stripe_customer_id: string | null; stripe_subscription_id: string | null };
type Sub = {
  id: string; status: string; customer: string; cancel_at: number | null; cancel_at_period_end: boolean; current_period_end?: number;
  items: { data: { id: string; price: { id: string }; current_period_end?: number }[] };
};

const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

async function stripe(method: string, path: string, form?: Record<string, string>, idempotencyKey?: string): Promise<{ status: number; body: any }> {
  const r = await fetch("https://api.stripe.com/v1/" + path, {
    method,
    headers: {
      Authorization: "Bearer " + STRIPE_KEY,
      "Stripe-Version": "2026-02-25.clover",
      ...(form ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    ...(form ? { body: new URLSearchParams(form).toString() } : {}),
  });
  return { status: r.status, body: await r.json().catch(() => ({})) };
}

// The home's own live BinTrove subscription, or null when it has none.
async function ownPlan(home: Home): Promise<{ sub: Sub; now: Price } | null> {
  if (!home.stripe_subscription_id) return null; // free, a Move pass or a gifted plan
  const r = await stripe("GET", "subscriptions/" + encodeURIComponent(home.stripe_subscription_id));
  if (r.body?.error?.code === "resource_missing") return null;
  if (r.status !== 200) throw new Error("subscription lookup " + r.status);
  const sub = r.body as Sub;
  const now = PRICES.find((p) => p.id === sub.items?.data?.[0]?.price?.id);
  if (!now || sub.items.data.length !== 1 || sub.customer !== home.stripe_customer_id) throw new Error("subscription doesn't match this home");
  return sub.status === "canceled" || sub.status === "incomplete_expired" ? null : { sub, now };
}
const periodEnd = (s: Sub) => s.current_period_end ?? s.items.data[0].current_period_end ?? null;
const endsAt = (s: Sub) => s.cancel_at ?? (s.cancel_at_period_end ? periodEnd(s) : null);

// Bigger or the same size, and never from yearly back to monthly.
const moves = (sub: Sub, now: Price) =>
  sub.status !== "active" || endsAt(sub) ? [] : PRICES.filter((p) =>
    p.id !== now.id && SIZE.indexOf(p.plan) >= SIZE.indexOf(now.plan) && !(now.interval === "annual" && p.interval === "monthly"));

async function cost(sub: Sub, to: Price, at: number): Promise<number> {
  const r = await stripe("POST", "invoices/create_preview", {
    customer: sub.customer, subscription: sub.id,
    "subscription_details[items][0][id]": sub.items.data[0].id,
    "subscription_details[items][0][price]": to.id,
    "subscription_details[proration_behavior]": "always_invoice",
    "subscription_details[proration_date]": String(at),
  });
  if (r.status !== 200 || typeof r.body?.amount_due !== "number") throw new Error("preview " + r.status);
  return r.body.amount_due;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  if (!IS_BINTROVE_PROJECT) return json({ error: "wrong project" }, 403);
  const body = await req.json().catch(() => ({}));
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
    const { data: auth, error: authErr } = token ? await sb.auth.getUser(token) : { data: null, error: true };
    const user = auth?.user;
    if (authErr || !user) return sorry("auth", "Please sign in and try again.", 401);
    if (!["status", "preview", "change", "portal"].includes(body?.action)) return json({ error: "action" }, 400);

    const { data: home, error: homeErr } = await sb.from("orgs").select("id,account_status,stripe_customer_id,stripe_subscription_id")
      .eq("id", user.id).eq("owner_id", user.id).eq("kind", "home").maybeSingle();
    if (homeErr) throw new Error("home lookup: " + homeErr.message);
    if (!home || home.account_status !== "active") return sorry("no_home", "We couldn't find your home. Email hello@bintrove.com for help.", 404);
    if (!STRIPE_KEY) throw new Error("no Stripe key");

    if (body.action === "portal") {
      if (!home.stripe_customer_id) return sorry("no_plan", "You don't have a paid plan.");
      const origin = req.headers.get("Origin") ?? "";
      const r = await stripe("POST", "billing_portal/sessions", { customer: home.stripe_customer_id, return_url: RETURN_TO.includes(origin) ? origin : RETURN_TO[0] });
      if (r.status !== 200 || !r.body?.url) throw new Error("portal " + r.status);
      return json({ ok: true, url: r.body.url });
    }

    const mine = await ownPlan(home as Home);
    if (body.action === "status") {
      if (!mine) return json({ ok: true, plan: null });
      const { sub, now } = mine;
      return json({
        ok: true, plan: now.plan, interval: now.interval, amount_cents: now.cents,
        past_due: sub.status !== "active", renews_at: periodEnd(sub), ends_at: endsAt(sub),
        moves: moves(sub, now).map(({ plan, interval, cents }) => ({ plan, interval, amount_cents: cents })),
      });
    }

    if (!mine) return sorry("no_plan", "You don't have a paid plan. Reload the page to see the plans.");
    const { sub, now } = mine;
    const to = moves(sub, now).find((p) => p.plan === body.plan && p.interval === body.interval);
    if (!to) return sorry("not_offered", "That change isn't available. Reload the page to see your plan.");
    const clock = Math.floor(Date.now() / 1000);

    if (body.action === "preview") return json({ ok: true, due_cents: await cost(sub, to, clock), at: clock });

    // change: only for the exact price the person was shown.
    const at = Number(body.at);
    if (!Number.isInteger(at) || at > clock || clock - at > PREVIEW_SECONDS) return sorry("stale", "That price is out of date. Please look at it again.");
    if (await cost(sub, to, at) !== body.due_cents) return sorry("stale", "The price has changed. Please look at it again.");
    const r = await stripe("POST", "subscriptions/" + encodeURIComponent(sub.id), {
      "items[0][id]": sub.items.data[0].id, "items[0][price]": to.id,
      proration_behavior: "always_invoice", proration_date: String(at),
      payment_behavior: "error_if_incomplete", // if the card is refused, the plan stays as it was
    }, `home-plan-${sub.id}-${to.id}-${at}`);
    if (r.status === 402) return sorry("card", "Your card wasn't charged and your plan hasn't changed. Check your card under Manage or cancel, then try again.", 402);
    if (r.status !== 200) throw new Error("change " + r.status + " " + (r.body?.error?.code ?? ""));

    // stripe-webhook saves this too. Doing it here means the new room is ready before the person taps again.
    const saved = await sb.from("orgs").update({ home_plan: to.plan }).eq("id", home.id);
    if (saved.error) console.error("home-plan save:", home.id, saved.error.message);
    console.log("home-plan changed", home.id, now.plan, now.interval, "to", to.plan, to.interval);
    return json({ ok: true, plan: to.plan, interval: to.interval });
  } catch (e) {
    console.error("home-plan", String(e));
    return sorry("server", "Something went wrong. Please try again, or email hello@bintrove.com.", 500);
  }
});

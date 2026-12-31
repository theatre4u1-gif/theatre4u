// reconcile-stripe — daily: keeps Artstracker LLC's revenue record in step with Stripe, one line per brand.
//
//   1) Copies every Stripe money movement (payment, refund, dispute, fee) into stripe_money, labelled Theatre4u,
//      ArtsTracker or BinTrove by the product sold. The key is Stripe's own id for the movement, so running this
//      twice, or an event arriving twice, can never count a payment twice. No customer name or email is copied.
//   2) Notes which bank payout each movement went out in, so a Chase deposit can be shown by brand.
//   3) Still checks that the schools payment log (stripe_payments) has every paid school invoice, and fills in a
//      missing one after 4 days. BinTrove invoices are left out: BinTrove has its own payment handler, and its
//      customers don't belong in the schools log.
//
// Emails Bob only when there is something to report. Read-only against Stripe. The reply holds counts only,
// because this address is open to the internet.
// Scheduled by pg_cron job 'theatre4u-reconcile-stripe', daily just before the daily pulse.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

type Row = Record<string, any>;

const STRIPE_KEY   = Deno.env.get("STRIPE_SECRET_KEY") ?? "";
const RESEND_KEY   = Deno.env.get("RESEND_API_KEY") ?? "";
const ADMIN_EMAIL  = "theatre4u1@gmail.com";
const FROM_EMAIL   = "Theatre4u Alerts <hello@theatre4u.org>";
const STRIPE_VERSION = "2025-09-30.clover"; // pinned: invoices carry payments[], lines carry pricing.price_details

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const DAY = 86400;
const MONEY_DAYS = 400;  // long enough that a refund of a yearly plan still finds the plan it refunds
const WINDOW_DAYS = 45;  // how far back the schools payment log is checked
const SETTLE_DAYS = 4;   // past Stripe's own retry window

const UNSORTED = "Unsorted";
const REVENUE_KINDS = ["charge", "refund", "refund_failure", "charge_failure", "dispute", "dispute_reversal", "partial_capture_reversal"];

// Every page of a Stripe list. A Stripe error or an over-long list stops the run: half a list would look like
// a drop in revenue.
async function stripeAll(path: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let page = 0, after = ""; page < 100; page++) {
    const url = `https://api.stripe.com/v1/${path}${path.includes("?") ? "&" : "?"}limit=100${after ? `&starting_after=${after}` : ""}`;
    const res = await fetch(url, { headers: { "Authorization": "Bearer " + STRIPE_KEY, "Stripe-Version": STRIPE_VERSION } });
    const list = await res.json();
    if (!res.ok) throw new Error(`Stripe ${path.split("?")[0]}: ${list?.error?.message ?? res.status}`);
    out.push(...(list.data ?? []));
    if (!list.has_more || !list.data?.length) return out;
    after = list.data[list.data.length - 1].id;
  }
  throw new Error(`Stripe ${path.split("?")[0]}: more than 10,000 rows`);
}

// supabase-js returns errors instead of throwing.
async function db(q: PromiseLike<{ data: any; error: any }>): Promise<any> {
  const { data, error } = await q;
  if (error) throw new Error("Database: " + error.message);
  return data;
}

// Same rule as doorOf in src/lib/admin-metrics.js and the receipts.
function brandOfOrg(o?: Row): string | null {
  if (!o) return null;
  if (o.vertical === "home" || o.org_type === "home") return "BinTrove";
  if ((o.vertical || "theatre") !== "theatre") return "ArtsTracker";
  return (o.signup_domain || "").includes("artstracker") ? "ArtsTracker" : "Theatre4u";
}
// Read from the Stripe product itself, so a new plan sorts itself without a code change.
function brandOfProduct(p?: Row): string | null {
  if (!p) return null;
  if (p.metadata?.brand === "bintrove" || /^bintrove/i.test(p.name ?? "")) return "BinTrove";
  if (/^artstracker/i.test(p.name ?? "")) return "ArtsTracker";
  if (/^theatre4u/i.test(p.name ?? "")) return "Theatre4u";
  return null;
}
// A program that joined through ArtsTracker counts as ArtsTracker even on a Theatre4u plan.
function pickBrand(product: string | null, org: string | null): string {
  if (product === "BinTrove" || product === "ArtsTracker") return product;
  return org ?? product ?? UNSORTED;
}

const productIds = (inv: Row): string[] => (inv.lines?.data ?? []).map((l: Row) => {
  const p = l.pricing?.price_details?.product ?? l.price?.product;
  return typeof p === "string" ? p : p?.id;
}).filter(Boolean);

async function syncMoney(now: number, products: Map<string, Row>, invoices: Row[], orgs: Map<string, Row>) {
  const since = now - MONEY_DAYS * DAY;
  const brandOfIds = (ids: string[]) => { for (const id of ids) { const b = brandOfProduct(products.get(id)); if (b) return b; } return null; };

  const byIntent = new Map<string, string[]>();
  for (const inv of invoices) for (const p of inv.payments?.data ?? []) {
    const pi = p.payment?.payment_intent;
    if (pi) byIntent.set(typeof pi === "string" ? pi : pi.id, productIds(inv));
  }

  const moves = (await stripeAll(`balance_transactions?created[gte]=${since}&expand[]=data.source`))
    .filter((t) => t.reporting_category !== "payout");
  const rows: Row[] = [];
  for (const t of moves) {
    const src = (t.source && typeof t.source === "object") ? t.source : {};
    const pi = typeof src.payment_intent === "string" ? src.payment_intent : src.payment_intent?.id;
    const revenue = REVENUE_KINDS.includes(t.reporting_category);
    let brand = "Shared / LLC", orgId: string | null = null;
    if (revenue) {
      // One-time sales (labels, the BinTrove Move pass) have no invoice; their checkout says what was sold.
      if (pi && !byIntent.has(pi)) {
        const [session] = await stripeAll(`checkout/sessions?payment_intent=${pi}&expand[]=data.line_items`);
        byIntent.set(pi, (session?.line_items?.data ?? []).map((l: Row) => typeof l.price?.product === "string" ? l.price.product : l.price?.product?.id).filter(Boolean));
      }
      const org = orgs.get(src.customer ?? "");
      brand = pickBrand(brandOfIds(byIntent.get(pi) ?? []), brandOfOrg(org));
      orgId = brand === "BinTrove" ? null : org?.id ?? null;
    }
    rows.push({ id: t.id, kind: t.reporting_category, brand, org_id: orgId, currency: t.currency,
      amount_cents: t.amount, fee_cents: t.fee, net_cents: t.net,
      happened_at: new Date(t.created * 1000).toISOString(), synced_at: new Date(now * 1000).toISOString() });
  }
  for (let i = 0; i < rows.length; i += 500) await db(sb.from("stripe_money").upsert(rows.slice(i, i + 500), { onConflict: "id" }));

  // Which payout each movement went out in. Oldest first; a payout already noted is skipped.
  // Stripe can list one refund under two payouts (after taking money back from the bank), so the first one keeps it.
  const payouts = (await stripeAll(`payouts?status=paid&created[gte]=${since}`)).sort((a, b) => a.created - b.created);
  for (const po of payouts) {
    if ((await db(sb.from("stripe_money").select("id").eq("payout_id", po.id).limit(1))).length) continue;
    let ids: string[] = [];
    if (po.reconciliation_status === "completed") {
      ids = (await stripeAll(`balance_transactions?payout=${po.id}`)).filter((t) => t.reporting_category !== "payout").map((t) => t.id);
    } else if (po.amount < 0) {
      // Stripe took money back from the bank and won't list what for. Use what was left over, if it adds up exactly.
      const left = await db(sb.from("stripe_money").select("id,net_cents").is("payout_id", null).lte("happened_at", new Date(po.created * 1000).toISOString()));
      if (left.reduce((a: number, r: Row) => a + r.net_cents, 0) === po.amount) ids = left.map((r: Row) => r.id);
    }
    const patch = { payout_id: po.id, payout_date: new Date(po.arrival_date * 1000).toISOString().slice(0, 10) };
    for (let i = 0; i < ids.length; i += 100) await db(sb.from("stripe_money").update(patch).in("id", ids.slice(i, i + 100)).is("payout_id", null));
  }
  return { moves: rows.length, unsorted: rows.filter((r) => r.brand === UNSORTED) };
}

// Does a stripe_payments row already represent this invoice's payment?
async function alreadyLogged(inv: Row, paidAt: number): Promise<boolean> {
  if ((await db(sb.from("stripe_payments").select("id").eq("stripe_invoice_id", inv.id).limit(1))).length) return true;
  // First-charge rows (from checkout.session.completed) do not store the invoice id, so match on
  // same customer + same amount + within a day (bias toward skipping).
  return (await db(sb.from("stripe_payments").select("id")
    .eq("stripe_customer_id", inv.customer).eq("amount_cents", inv.amount_paid).eq("status", "succeeded")
    .gte("stripe_created_at", new Date((paidAt - DAY) * 1000).toISOString())
    .lte("stripe_created_at", new Date((paidAt + DAY) * 1000).toISOString()).limit(1))).length > 0;
}

async function checkSchoolLog(now: number, products: Map<string, Row>, invoices: Row[], orgs: Map<string, Row>) {
  const backfilled: string[] = [], pending: string[] = [];
  for (const inv of invoices) {
    if (inv.created < now - WINDOW_DAYS * DAY || !(inv.amount_paid > 0)) continue;
    if (productIds(inv).some((id) => brandOfProduct(products.get(id)) === "BinTrove")) continue;
    const paidAt = (inv.status_transitions?.paid_at ?? inv.created) as number;
    if (await alreadyLogged(inv, paidAt)) continue;
    let org = orgs.get(inv.customer);
    if (!org && inv.customer_email) {
      org = (await db(sb.from("orgs").select("id,name,is_internal").eq("email", inv.customer_email.toLowerCase().trim()).limit(1)))[0];
    }
    if (org?.is_internal) continue; // internal/test accounts
    const who = `${org?.name ?? inv.customer_email ?? inv.customer} · $${(inv.amount_paid / 100).toFixed(2)} · ${new Date(paidAt * 1000).toISOString().slice(0, 10)}`;
    if (paidAt > now - SETTLE_DAYS * DAY) { pending.push(who); continue; } // too recent: let Stripe retry
    await db(sb.from("stripe_payments").upsert({
      stripe_event_id: "reconcile_" + inv.id, stripe_event_type: "invoice.paid",
      stripe_customer_id: inv.customer, stripe_invoice_id: inv.id,
      stripe_subscription_id: inv.parent?.subscription_details?.subscription ?? inv.subscription ?? null,
      amount_cents: inv.amount_paid, currency: inv.currency ?? "usd", status: "succeeded",
      description: "Reconciled from Stripe (webhook missed this invoice)",
      customer_email: inv.customer_email ?? null, org_id: org?.id ?? null, org_name: org?.name ?? null,
      period_start: inv.period_start ? new Date(inv.period_start * 1000).toISOString() : null,
      period_end: inv.period_end ? new Date(inv.period_end * 1000).toISOString() : null,
      stripe_created_at: new Date(paidAt * 1000).toISOString(),
    }, { onConflict: "stripe_event_id", ignoreDuplicates: false }));
    backfilled.push(who);
  }
  return { backfilled, pending };
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

async function sendSummary(subject: string, sections: [string, string[]][]) {
  if (!RESEND_KEY) return;
  const body = sections.filter(([, a]) => a.length).map(([label, a]) =>
    `<p style="margin:12px 0 4px;font-weight:700">${label} (${a.length})</p><ul style="margin:0;padding-left:18px;font-size:13px;color:#444">${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`).join("");
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f5f0e8;font-family:Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;background:#fff">
  <div style="background:#1a1200;padding:18px 24px"><span style="font-family:Georgia,serif;font-size:20px;font-weight:700;color:#d4a843">🧾 Artstracker LLC revenue check</span></div>
  <div style="padding:22px 24px">${body}
    <p style="font-size:12px;color:#888;margin-top:16px">Nothing was changed in Stripe.</p>
  </div>
  <div style="padding:10px 24px;border-top:1px solid #e8e0d0;text-align:center;font-size:11px;color:#aaa">Artstracker LLC</div>
</div></body></html>`;
  await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Authorization": "Bearer " + RESEND_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: FROM_EMAIL, to: [ADMIN_EMAIL], subject: "🧾 Artstracker LLC " + subject, html }),
  }).catch((e: Error) => console.error("sendSummary:", e.message));
}

Deno.serve(async (_req: Request) => {
  const reply = (body: Row, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  if (!STRIPE_KEY) return reply({ ok: false, error: "no stripe key" }, 500);
  const now = Math.floor(Date.now() / 1000);
  try {
    const products = new Map((await stripeAll("products")).map((p) => [p.id, p]));
    const invoices = await stripeAll(`invoices?status=paid&created[gte]=${now - (MONEY_DAYS + 40) * DAY}&expand[]=data.payments`);
    const orgs = new Map<string, Row>();
    for (let from = 0; ; from += 1000) {
      const page = await db(sb.from("orgs").select("id,name,is_internal,vertical,org_type,signup_domain,stripe_customer_id")
        .not("stripe_customer_id", "is", null).order("id").range(from, from + 999));
      for (const o of page) orgs.set(o.stripe_customer_id, o);
      if (page.length < 1000) break;
    }

    // Each half runs even if the other fails, and Bob hears about a failure.
    const problems: string[] = [];
    const fail = (what: string) => (e: unknown) => { console.error(what, String(e)); problems.push(`${what}: ${String(e)}`); return null; };
    const money = await syncMoney(now, products, invoices, orgs).catch(fail("The revenue record could not be updated"));
    const log = await checkSchoolLog(now, products, invoices, orgs).catch(fail("The payment log could not be checked"));

    const unsorted = (money?.unsorted ?? []).map((r) => `$${(r.amount_cents / 100).toFixed(2)} · ${r.happened_at.slice(0, 10)}`);
    const backfilled = log?.backfilled ?? [], pending = log?.pending ?? [];
    if (problems.length || unsorted.length || backfilled.length || pending.length) {
      await sendSummary(problems.length ? "revenue check failed" : `revenue check: ${backfilled.length + pending.length + unsorted.length} to look at`, [
        ["Something went wrong", problems],
        ["In the total, but the brand could not be told from what was sold", unsorted],
        ["School payments that were missing from the payment log, now added", backfilled],
        ["School payments not in the payment log yet. Stripe may still send them", pending],
      ]);
    }
    console.log(`reconcile-stripe: moves=${money?.moves} unsorted=${unsorted.length} backfilled=${backfilled.length} pending=${pending.length} problems=${problems.length}`);
    return reply({ ok: !problems.length, moves: money?.moves ?? null, unsorted: unsorted.length, backfilled: backfilled.length, pending: pending.length }, problems.length ? 500 : 200);
  } catch (e) {
    console.error("reconcile-stripe error:", String(e));
    await sendSummary("revenue check failed", [["Something went wrong", [String(e)]]]);
    return reply({ ok: false }, 500);
  }
});

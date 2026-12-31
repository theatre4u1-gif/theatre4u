// Seasonal sale rules shared by the sale bar, the plan cards and the checkout links.
// The discount itself lives in Stripe (one promotion code per brand). This file only decides who sees it.
// To end a sale early: archive the code in Stripe, then move SALE_END into the past.
import { isComped } from "./plans.js";

export const SALE_NAME = "New Year";
export const SALE_PERCENT = 20;
// 2027-01-31 23:59:59 America/Los_Angeles, the same moment the Stripe codes expire.
export const SALE_END = Date.parse("2027-02-01T07:59:59Z");
export const SALE_CODES = { theatre4u: "NEWYEAR20", bintrove: "BINNEW20" };

// The live sale for a brand, or null when there is none. ArtsTracker has no code, so it never shows one.
export function activeSale(brand, now = Date.now()) {
  const code = SALE_CODES[brand];
  return code && now <= SALE_END ? { brand, code, percent: SALE_PERCENT, endsAt: SALE_END } : null;
}

// 15 → "$12", 24 → "$19.20"
export function salePrice(dollars, percent = SALE_PERCENT) {
  const cents = Math.round(dollars * (100 - percent));
  return "$" + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
}

// Adds the code to a Stripe Payment Link so the discount is already applied at checkout.
export function withSaleCode(link, sale) {
  if (!sale || !link || !/^https:\/\/buy\.stripe\.com\//.test(link)) return link;
  const url = new URL(link);
  url.searchParams.set("prefilled_promo_code", sale.code);
  return url.toString();
}

const hasOwnRate = (org) => !!org.founding_member || Number(org.assigned_discount_percent) > 0;

// District and ArtsTracker programs may pay by check or PO, so they can have a plan with no subscription.
// The sale is for Pro only, and buying Pro would move them down to it. (BinTrove homes are "free" or "pro" here.)
const onFreeOrPro = (org) => ["free", "pro"].includes(org.plan || "free");

// A new purchase at the sale price: no subscription yet, no bigger plan and no better personal rate.
export function canBuyOnSale(org) {
  return !!org && onFreeOrPro(org) && !org.stripe_subscription_id && !hasOwnRate(org) && !isComped(org);
}

// Already paying full price for Pro: we add the discount to the plan they have,
// because buying again through a link would start a second subscription.
export function canAddSaleToPlan(org, plan) {
  return !!org && plan === "pro" && !!org.stripe_subscription_id && !hasOwnRate(org);
}

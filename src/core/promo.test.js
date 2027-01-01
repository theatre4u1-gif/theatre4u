import { describe, it, expect } from "vitest";
import { activeSale, salePrice, withSaleCode, canBuyOnSale, canAddSaleToPlan, SALE_END } from "./promo.js";
import { STRIPE_LINKS, BINTROVE_LINKS, PLANS_DEF, stripeLink } from "./plans.js";

const during = Date.parse("2027-01-10T00:00:00Z");

describe("New Year sale", () => {
  it("runs through 11:59 PM Pacific on January 31, per brand", () => {
    expect(activeSale("theatre4u", during).code).toBe("NEWYEAR20");
    expect(activeSale("bintrove", during).code).toBe("BINNEW20");
    expect(activeSale("artstracker", during)).toBeNull();
    expect(activeSale(null, during)).toBeNull();
    expect(activeSale("theatre4u", SALE_END)).not.toBeNull();
    expect(activeSale("theatre4u", SALE_END + 1)).toBeNull();
    expect(new Date(SALE_END).toLocaleString("en-US", { timeZone: "America/Los_Angeles" })).toBe("1/31/2027, 11:59:59 PM");
  });
  it("shows the advertised prices", () => {
    expect([15, 150, 12.5, 24, 59, 89].map((n) => salePrice(n))).toEqual(["$12", "$120", "$10", "$19.20", "$47.20", "$71.20"]);
  });
  it("adds the code to a checkout link and keeps the account details", () => {
    const sale = activeSale("theatre4u", during);
    const url = new URL(withSaleCode(stripeLink(STRIPE_LINKS.pro.annual, "org_1", "a+b@c.org"), sale));
    expect(url.searchParams.get("prefilled_promo_code")).toBe("NEWYEAR20");
    expect(url.searchParams.get("client_reference_id")).toBe("org_1");
    expect(url.searchParams.get("prefilled_email")).toBe("a+b@c.org");
    expect(withSaleCode(BINTROVE_LINKS.home.annual, null)).toBe(BINTROVE_LINKS.home.annual);
    expect(withSaleCode("#", sale)).toBe("#");
    expect(withSaleCode(undefined, sale)).toBeUndefined();
  });
  it("offers a purchase only to accounts with no subscription and no rate of their own", () => {
    expect(canBuyOnSale({})).toBe(true);
    expect(canBuyOnSale(null)).toBe(false);
    expect(canBuyOnSale({ stripe_subscription_id: "sub_1" })).toBe(false);
    expect(canBuyOnSale({ plan: "free" })).toBe(true);
    expect(canBuyOnSale({ founding_member: true })).toBe(false);
    expect(canBuyOnSale({ assigned_discount_percent: 15 })).toBe(false);
    expect(canBuyOnSale({ admin_notes: "[COMPED] HBUHSD" })).toBe(false);
  });
  it("never offers Pro to a program on a bigger plan, even one with no subscription", () => {
    const bigger = Object.keys(PLANS_DEF).filter((p) => p !== "free" && p !== "pro");
    expect(bigger.length).toBeGreaterThan(0);
    for (const plan of [...bigger, "enterprise", "at_enterprise"]) expect(canBuyOnSale({ plan })).toBe(false);
  });
  it("offers to add it to an existing plan only for full-price Pro", () => {
    const paid = { stripe_subscription_id: "sub_1" };
    expect(canAddSaleToPlan(paid, "pro")).toBe(true);
    expect(canAddSaleToPlan(paid, "district")).toBe(false);
    expect(canAddSaleToPlan({ ...paid, founding_member: true }, "pro")).toBe(false);
    expect(canAddSaleToPlan({}, "pro")).toBe(false);
  });
});

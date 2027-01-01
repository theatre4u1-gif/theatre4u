import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PLANS_DEF, STRIPE_LINKS, stripeLink, BINTROVE_PLANS_DEF, BINTROVE_PRICE_IDS, BINTROVE_LINKS } from "./plans.js";

describe("plan gates", () => {
  it("Free is capped at 25 items", () => {
    expect(PLANS_DEF.free.maxItems).toBe(25);
  });
  it("paid plans are unlimited", () => {
    for (const p of ["pro", "district", "district_m", "district_l", "at_pro", "at_district_s", "at_district_m", "at_district_l"]) {
      expect(PLANS_DEF[p].maxItems).toBe(Infinity);
    }
  });
  it("only ArtsTracker plans unlock all departments", () => {
    expect(PLANS_DEF.pro.allVerticals).toBe(false);
    expect(PLANS_DEF.district.allVerticals).toBe(false);
    expect(PLANS_DEF.at_pro.allVerticals).toBe(true);
    expect(PLANS_DEF.at_district_l.allVerticals).toBe(true);
  });
});

describe("current prices — guard against accidental changes (see Pricing-and-Billing-AUTHORITATIVE)", () => {
  it("Theatre4u Pro is $15 / $150", () => {
    expect(PLANS_DEF.pro.monthlyPrice).toBe(15);
    expect(PLANS_DEF.pro.annualPrice).toBe(150);
  });
  it("Theatre4u District S is $49 / $500", () => {
    expect(PLANS_DEF.district.monthlyPrice).toBe(49);
    expect(PLANS_DEF.district.annualPrice).toBe(500);
  });
  it("Theatre4u District M / L exist and are $99/$999 and $179/$1,799", () => {
    expect(PLANS_DEF.district_m.monthlyPrice).toBe(99);
    expect(PLANS_DEF.district_m.annualPrice).toBe(999);
    expect(PLANS_DEF.district_l.monthlyPrice).toBe(179);
    expect(PLANS_DEF.district_l.annualPrice).toBe(1799);
  });
  it("ArtsTracker monthly ladder is 59 / 199 / 399 / 699", () => {
    expect(PLANS_DEF.at_pro.monthlyPrice).toBe(59);
    expect(PLANS_DEF.at_district_s.monthlyPrice).toBe(199);
    expect(PLANS_DEF.at_district_m.monthlyPrice).toBe(399);
    expect(PLANS_DEF.at_district_l.monthlyPrice).toBe(699);
  });
});

describe("BinTrove prices", () => {
  const paid = ["starter", "home", "home_plus"];
  it("are $3/$24, $7/$59 and $10/$89, and Move is $29 once with no monthly price", () => {
    expect(paid.map((p) => [BINTROVE_PLANS_DEF[p].monthlyPrice, BINTROVE_PLANS_DEF[p].annualPrice])).toEqual([[3, 24], [7, 59], [10, 89]]);
    expect(BINTROVE_PLANS_DEF.move.annualPrice).toBe(29);
    expect(BINTROVE_PLANS_DEF.move.monthlyPrice).toBeUndefined();
  });
  it("have six different payment links", () => {
    const links = paid.flatMap((p) => Object.values(BINTROVE_LINKS[p]));
    expect(new Set(links).size).toBe(6);
    for (const l of links) expect(l).toMatch(/^https:\/\/buy\.stripe\.com\//);
  });
  it("are the prices in the BinTrove Terms", () => {
    const terms = readFileSync("src/core/legal.js", "utf8").split("\n").find((l) => l.includes("BinTrove offers a Free plan"));
    for (const p of paid) {
      const { label, monthlyPrice, annualPrice } = BINTROVE_PLANS_DEF[p];
      expect(terms).toContain(`${label} ($${monthlyPrice}/month or $${annualPrice}/year)`);
    }
  });
  // A price missing from one of these means someone pays and gets nothing, or closes and keeps being charged.
  it("are the same in every function that handles them", () => {
    const code = (fn) => readFileSync(`supabase/functions/${fn}/index.ts`, "utf8");
    const ids = [], webhook = code("stripe-webhook"), plan = code("home-plan"), close = code("close-home");
    for (const p of paid) for (const [interval, id] of Object.entries(BINTROVE_PRICE_IDS[p])) {
      const cents = BINTROVE_PLANS_DEF[p][interval + "Price"] * 100; ids.push(id);
      expect(webhook).toMatch(new RegExp(`"${id}": \\{ home_plan: "${p}", +interval: "${interval}" \\}`));
      expect(plan).toMatch(new RegExp(`id: "${id}", plan: "${p}", +interval: "${interval}", +cents: ${cents} \\}`));
      expect(close).toContain(`"${id}"`);
    }
    expect(new Set(ids).size).toBe(6);
  });
});

describe("stripeLink helper", () => {
  it("adds client_reference_id and prefilled_email to a checkout link", () => {
    const url = stripeLink("https://buy.stripe.com/test", "org_123", "a@b.com");
    expect(url).toContain("client_reference_id=org_123");
    expect(url).toContain("prefilled_email=a%40b.com");
  });
  it("passes through a disabled link", () => {
    expect(stripeLink("#")).toBe("#");
  });
  it("has a live payment link for every plan and interval", () => {
    for (const key of ["pro", "district", "district_m", "district_l", "at_pro", "at_district_s", "at_district_m", "at_district_l"]) {
      expect(STRIPE_LINKS[key].monthly).toMatch(/^https:\/\/buy\.stripe\.com\//);
      expect(STRIPE_LINKS[key].annual).toMatch(/^https:\/\/buy\.stripe\.com\//);
    }
  });
});

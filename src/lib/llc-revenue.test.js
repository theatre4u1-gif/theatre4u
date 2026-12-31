import { describe, it, expect } from "vitest";
import { revenueLines, incomeByBrand, pacificMonth, monthBefore } from "./llc-revenue.js";

const months = [
  { month: "2026-11", brand: "Theatre4u", revenue_cents: 100 }, { month: "2026-12", brand: "Theatre4u", revenue_cents: 1500 },
  { month: "2026-12", brand: "BinTrove", revenue_cents: 300 }, { month: "2026-12", brand: "Shared / LLC", revenue_cents: 0 },
];
describe("revenueLines", () => {
  it("lists all three brands, and the total is their sum", () => {
    expect(revenueLines(months, (m) => m === "2026-12")).toEqual({ by: { Theatre4u: 1500, ArtsTracker: 0, BinTrove: 300 }, total: 1800 });
  });
  it("keeps unsorted money in the total", () => {
    expect(revenueLines([...months, { month: "2026-12", brand: "Unsorted", revenue_cents: 50 }], (m) => m === "2026-12").total).toBe(1850);
  });
  it("copes with nothing", () => expect(revenueLines(undefined, () => true).total).toBe(0));
});
describe("incomeByBrand", () => {
  const payouts = [{ date: "2026-12-07", total_cents: 1700, brands: { Theatre4u: 1426, BinTrove: 281, "Shared / LLC": -7 } }];
  const deposit = { entry_date: "2026-12-08", amount_cents: 1700, note: "Stripe payout", source: "chase_import", brand: "Shared / LLC" };
  it("divides a Stripe deposit by brand without changing its total", () => {
    const parts = incomeByBrand(deposit, payouts);
    expect(parts).toEqual(payouts[0].brands);
    expect(Object.values(parts).reduce((a, v) => a + v, 0)).toBe(1700);
  });
  it("leaves a deposit alone when no payout matches its amount and date", () => {
    expect(incomeByBrand({ ...deposit, amount_cents: 1701 }, payouts)).toEqual({ "Shared / LLC": 1701 });
    expect(incomeByBrand({ ...deposit, entry_date: "2026-12-20" }, payouts)).toEqual({ "Shared / LLC": 1700 });
  });
  it("respects a brand someone set by hand, and other income", () => {
    expect(incomeByBrand({ ...deposit, brand: "ArtsTracker" }, payouts)).toEqual({ ArtsTracker: 1700 });
    expect(incomeByBrand({ ...deposit, note: "Grant" }, payouts)).toEqual({ "Shared / LLC": 1700 });
  });
});
describe("months", () => {
  it("uses Pacific time", () => {
    expect(pacificMonth(new Date("2027-01-01T03:00:00Z"))).toBe("2026-12");
    expect(monthBefore("2027-01")).toBe("2026-12");
  });
});

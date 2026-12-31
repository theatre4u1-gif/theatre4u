// Artstracker LLC revenue, split by brand. Pure helpers for the admin money pages.
export const LLC_BRANDS = ["Theatre4u", "ArtsTracker", "BinTrove"];
export const SHARED = "Shared / LLC";

// The current month where the business is, whatever the browser's time zone.
export const pacificMonth = (d = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit" }).format(d).slice(0, 7);
export const monthBefore = (ym) => { const [y, m] = ym.split("-").map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`; };

// Revenue after refunds for the months that pass the test: one line per brand (always all three, then anything
// unsorted) and the total. The total is the sum of the lines, so the two always agree.
export function revenueLines(months, pick) {
  const by = Object.fromEntries(LLC_BRANDS.map((b) => [b, 0]));
  (months || []).filter((r) => pick(r.month)).forEach((r) => {
    if (r.brand === SHARED && !r.revenue_cents) return; // Stripe's own fees, not a sale
    by[r.brand] = (by[r.brand] || 0) + (r.revenue_cents || 0);
  });
  return { by, total: Object.values(by).reduce((a, v) => a + v, 0) };
}

// Which brands a ledger income entry belongs to. A Chase deposit from Stripe is one lump for every brand, so it is
// divided by what was in that payout. The parts always add up to the entry: nothing is added to the books.
export function incomeByBrand(entry, payouts) {
  const cents = entry.amount_cents || 0;
  if (LLC_BRANDS.includes(entry.brand)) return { [entry.brand]: cents };
  if (entry.source !== "stripe" && /stripe/i.test(entry.note || "")) {
    const day = (d) => Date.parse(String(d).slice(0, 10)) / 86400000;
    const hit = (payouts || []).filter((p) => p.total_cents === cents && Math.abs(day(p.date) - day(entry.entry_date)) <= 4)
      .sort((a, b) => Math.abs(day(a.date) - day(entry.entry_date)) - Math.abs(day(b.date) - day(entry.entry_date)))[0];
    if (hit) return hit.brands;
  }
  return { [entry.brand || SHARED]: cents };
}

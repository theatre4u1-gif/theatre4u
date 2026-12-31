// The phone app (src/public/app.html) is open to free Theatre4u programs, capped at the same
// item limit as the website. The database has no cap for school programs, so these tests guard
// the app's own check. Helpers are inline in app.html (BEGIN_/END_FREE_PLAN_HELPERS).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PLANS_DEF } from "./plans.js";

const html = readFileSync(fileURLToPath(new URL("../public/app.html", import.meta.url)), "utf8");
const block = html.split("// BEGIN_FREE_PLAN_HELPERS")[1].split("// END_FREE_PLAN_HELPERS")[0];
const { FREE_ITEM_LIMIT, hasPaidPlan, freeRoom, freeLimitMessage } =
  new Function(block + "\nreturn { FREE_ITEM_LIMIT, hasPaidPlan, freeRoom, freeLimitMessage };")();

describe("free plan on the phone app", () => {
  it("uses the website's free item limit", () => {
    expect(FREE_ITEM_LIMIT).toBe(PLANS_DEF.free.maxItems);
  });
  it("treats every paid plan, and beta Pro, as paid", () => {
    for (const plan of Object.keys(PLANS_DEF).filter(p => p !== "free")) expect(hasPaidPlan({ plan })).toBe(true);
    expect(hasPaidPlan({ plan: "free", temp_pro: true })).toBe(true);
    expect(hasPaidPlan({ plan: "free", temp_pro: false })).toBe(false);
    expect(hasPaidPlan({ plan: null })).toBe(false);
    expect(hasPaidPlan(null)).toBe(false);
  });
  it("stops at 25 items, for one item or a scanned batch", () => {
    expect(freeLimitMessage(freeRoom(24), 1)).toBeNull();
    expect(freeLimitMessage(freeRoom(25), 1)).toMatch(/used them all/);
    expect(freeLimitMessage(freeRoom(43), 1)).toMatch(/used them all/); // already over: no negative room
    expect(freeLimitMessage(freeRoom(20), 5)).toBeNull();
    expect(freeLimitMessage(freeRoom(20), 6)).toMatch(/room for 5 more items/);
    expect(freeLimitMessage(freeRoom(24), 2)).toMatch(/room for 1 more item\./);
  });
  it("checks the limit before both ways of saving", () => {
    expect((html.match(/await overFreeLimit\(/g) || []).length).toBe(2);
  });
  it("still shows free ArtsTracker programs the upgrade screen", () => {
    expect(html).toContain("if(isFree && IS_ARTSTRACKER) return");
  });
});

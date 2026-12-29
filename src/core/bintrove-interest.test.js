import { describe, it, expect } from "vitest";
import { readInterest, saveInterest } from "./bintrove-interest.js";

const reads = (result) => ({ from: () => ({ select: () => ({ eq: () => ({ eq: async () => result }) }) }) });
const saves = (result, rows = []) => ({ rows, from: (t) => ({ insert: async (r) => { rows.push({ t, ...r }); if (result instanceof Error) throw result; return result; } }) });

describe("Garage Sale Bin interest", () => {
  it("reads earlier answers, and says null when it can't", async () => {
    expect(await readInterest(reads({ data: [{ answer: "seen" }, { answer: "want" }] }), "a")).toEqual(["seen", "want"]);
    expect(await readInterest(reads({ data: [] }), "a")).toEqual([]);
    expect(await readInterest(reads({ data: null, error: { code: "42P01" } }), "a")).toBe(null);
    expect(await readInterest({ from: () => { throw new Error("offline"); } }, "a")).toBe(null);
  });

  it("saves one answer for the home; a repeat counts as saved, a failure doesn't", async () => {
    const sb = saves({ error: null });
    expect(await saveInterest(sb, "a", "want")).toBe(true);
    expect(sb.rows).toEqual([{ t: "feature_interest", org_id: "a", feature: "garage_sale_bin", answer: "want" }]);
    expect(await saveInterest(saves({ error: { code: "23505" } }), "a", "want")).toBe(true);
    expect(await saveInterest(saves({ error: { code: "42501" } }), "a", "want")).toBe(false);
    expect(await saveInterest(saves(new Error("offline")), "a", "want")).toBe(false);
  });
});

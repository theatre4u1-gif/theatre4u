import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { saveScan, takeScan } from "./bintrove-scan.js";

const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

describe("a scanned label waits for sign-in", () => {
  it("comes back once, then is gone", () => {
    const s = store(); saveScan({ kind: "bin", id: "b1" }, s);
    expect(takeScan(s)).toEqual({ kind: "bin", id: "b1" });
    expect(takeScan(s)).toBe(null);
  });
  it("ignores missing, damaged or unknown entries and blocked storage", () => {
    const s = store();
    expect(takeScan(s)).toBe(null);
    s.setItem("bt_scan", "{oops"); expect(takeScan(s)).toBe(null);
    s.setItem("bt_scan", '{"kind":"org","id":"x"}'); expect(takeScan(s)).toBe(null);
    expect(takeScan(null)).toBe(null);
    expect(() => saveScan({ kind: "bin", id: "b1" }, null)).not.toThrow();
  });
});

describe("BinTrove help page", () => {
  const help = readFileSync(new URL("../public/help-bintrove.html", import.meta.url), "utf8");
  it("doesn't promise that anyone can see inside a scanned bin", () => {
    expect(help).not.toMatch(/anyone can scan/i);
    expect(help).toMatch(/only opens for you and the people you share your home with/i);
  });
});

// BinTrove bin linking: the same tests run against the website module (src/core/bin-link.js)
// and the phone app's inline copy (src/public/app.html, BEGIN_/END_BIN_HELPERS), so the two
// can't drift. Also guards that the school path in app.html is unchanged.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as web from "./bin-link.js";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const html = read("../public/app.html");
const block = html.split("// BEGIN_BIN_HELPERS")[1].split("// END_BIN_HELPERS")[0];
const phone = new Function(block + "\nreturn { rememberBin, recallBin, pickDefaultBin, withBin, matchBinByText, capMessage, skipBinAsk, binAskSkipped };")();

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const GARAGE = { id: "b-garage", name: "Garage Shelf A", code: "G1" };
const XMAS = { id: "b-xmas", name: "Christmas Decorations", code: "X1" };
const BINS = [GARAGE, XMAS];

for (const [label, impl] of [["website", web], ["phone app", phone]]) {
  describe(`bin linking helpers — ${label}`, () => {
    it("withBin saves the bin id AND mirrors its name (scan-a-bin needs the id)", () => {
      const r = impl.withBin({ name: "Lights", location: "" }, XMAS);
      expect(r.location_id).toBe("b-xmas");
      expect(r.location).toBe("Christmas Decorations");
    });

    it("withBin(no bin) clears the link and the old bin name, but keeps other text", () => {
      expect(impl.withBin({ location_id: "b-xmas", location: "Christmas Decorations" }, null, XMAS))
        .toMatchObject({ location_id: null, location: "" });
      expect(impl.withBin({ location_id: "b-xmas", location: "top shelf" }, null, XMAS))
        .toMatchObject({ location_id: null, location: "top shelf" });
    });

    it("withBin does not mutate the row passed in", () => {
      const row = { name: "Drill" };
      impl.withBin(row, GARAGE);
      expect(row).toEqual({ name: "Drill" });
    });

    it("pickDefaultBin: the bin being filled wins over the remembered bin", () => {
      expect(impl.pickDefaultBin(BINS, "b-xmas", "b-garage")).toBe("b-xmas");
    });

    it("pickDefaultBin: falls back to the remembered bin, only if it still exists", () => {
      expect(impl.pickDefaultBin(BINS, null, "b-garage")).toBe("b-garage");
      expect(impl.pickDefaultBin(BINS, null, "b-deleted")).toBe("");
      expect(impl.pickDefaultBin([], null, "b-garage")).toBe("");
    });

    it("pickDefaultBin: a preset that isn't one of the household's loaded bins is ignored", () => {
      expect(impl.pickDefaultBin([], "b-xmas", "")).toBe("");                 // no bins (or not loaded)
      expect(impl.pickDefaultBin([], "b-xmas", "b-xmas")).toBe("");
      expect(impl.pickDefaultBin(BINS, "b-other-household", "")).toBe("");
      expect(impl.pickDefaultBin(BINS, "b-gone", "b-garage")).toBe("b-garage");
    });

    it("remember/recall the last bin per household; clearing works; storage errors are ignored", () => {
      const st = memStore();
      impl.rememberBin("org-1", "b-xmas", st);
      expect(impl.recallBin("org-1", st)).toBe("b-xmas");
      expect(impl.recallBin("org-2", st)).toBe("");
      impl.rememberBin("org-1", "", st);
      expect(impl.recallBin("org-1", st)).toBe("");
      const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => {} };
      expect(() => impl.rememberBin("org-1", "b", broken)).not.toThrow();
      expect(impl.recallBin("org-1", broken)).toBe("");
    });

    it("skipping the bin question is remembered per household; storage errors are ignored", () => {
      const st = memStore();
      expect(impl.binAskSkipped("org-1", st)).toBe(false);
      impl.skipBinAsk("org-1", st);
      expect(impl.binAskSkipped("org-1", st)).toBe(true);
      expect(impl.binAskSkipped("org-2", st)).toBe(false);
      const broken = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); } };
      expect(() => impl.skipBinAsk("org-1", broken)).not.toThrow();
      expect(impl.binAskSkipped("org-1", broken)).toBe(false);
    });

    it("matchBinByText: exact name or label code, case/space-insensitive, unique only", () => {
      expect(impl.matchBinByText(BINS, "  garage   shelf a ")).toBe(GARAGE);
      expect(impl.matchBinByText(BINS, "x1")).toBe(XMAS);
      expect(impl.matchBinByText(BINS, "Garage")).toBeNull();          // partial ≠ match
      expect(impl.matchBinByText(BINS, "")).toBeNull();
      expect(impl.matchBinByText([GARAGE, { id: "dup", name: "garage shelf a" }], "Garage Shelf A")).toBeNull(); // ambiguous
    });

    it("capMessage turns the server cap error into plain words", () => {
      expect(impl.capMessage("BINTROVE_CAP:bins:free")).toMatch(/bins on your plan/);
      expect(impl.capMessage("new row violates … BINTROVE_CAP:items:starter")).toMatch(/item limit/);
      expect(impl.capMessage("some other error")).toBeNull();
    });
  });
}

describe("phone app wiring (app.html)", () => {
  it("BinTrove inserts go through withBin with the home vertical", () => {
    const n = (html.match(/row = withBin\(row, (?:picked \|\| )?curBin\); row\.vertical = "home";/g) || []).length;
    expect(n).toBe(2); // single save + several-items save
  });
  it("new bins made on the phone are tagged home (so the website lists them)", () => {
    expect(html).toContain('insert({org_id:userId, vertical:"home", name:newName.trim()})');
  });
  it("school path keeps the free-text LocationPicker", () => {
    expect(html).toContain('IS_BINTROVE ? binPicker : h(LocationPicker,{value:f.location,onChange:v=>upd("location",v),userId})');
  });
});

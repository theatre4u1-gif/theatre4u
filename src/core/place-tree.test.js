// BinTrove places (rooms › racks › bins): the same tests run against the website module
// (src/core/place-tree.js) and the phone app's inline copy (src/public/app.html), so the two
// copies can't drift.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as web from "./place-tree.js";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const html = read("../public/app.html");
const mod = read("./place-tree.js");
const cut = (s) => s.split("// BEGIN_PLACE_HELPERS")[1].split("// END_PLACE_HELPERS")[0];
const phone = new Function(cut(html) + "\nreturn { placeKind, placeIcon, placeChain, placePath, placeDescendantIds, placeChildren, allowedParents, rackSlots, sortByPlacePath, parentPayload, placesEnabled, placeErrorMessage };")();

const GARAGE = { id: "g", name: "Garage", location_type: "room" };
const ATTIC = { id: "a", name: "Attic", location_type: "room" };
const RACK = { id: "r", name: "Rack 2", location_type: "rack", parent_id: "g", rack_rows: 3, rack_cols: 2, rack_row_style: "alpha" };
const XMAS = { id: "x", name: "Holiday bin", location_type: "named", parent_id: "r", parent_slot: "B-1" };
const TOOLS = { id: "t", name: "Tools", location_type: "named", parent_id: "g" };
const LOOSE = { id: "l", name: "Loose bin", location_type: "named" };
const OLD = { id: "o", name: "Old phone bin", location_type: null };
const ALL = [XMAS, TOOLS, LOOSE, OLD, RACK, ATTIC, GARAGE];

describe("phone app copy matches the website module", () => {
  it("inline helper block is identical apart from `export`", () => {
    expect(cut(html).trim()).toBe(cut(mod).replace(/export function/g, "function").trim());
  });
});

for (const [label, impl] of [["website", web], ["phone app", phone]]) {
  describe(`place helpers — ${label}`, () => {
    it("placeKind: room / rack, everything else (incl. old null-type bins) is a bin", () => {
      expect(impl.placeKind(GARAGE)).toBe("room");
      expect(impl.placeKind(RACK)).toBe("rack");
      expect(impl.placeKind(XMAS)).toBe("bin");
      expect(impl.placeKind(OLD)).toBe("bin");
      expect(impl.placeKind(null)).toBe("bin");
    });

    it("placePath shows the full chain, with the rack slot", () => {
      expect(impl.placePath(XMAS, ALL)).toBe("Garage › Rack 2 · B-1 › Holiday bin");
      expect(impl.placePath(TOOLS, ALL)).toBe("Garage › Tools");
      expect(impl.placePath(LOOSE, ALL)).toBe("Loose bin");
    });

    it("placePath survives a missing/foreign parent and cycles", () => {
      expect(impl.placePath({ id: "z", name: "Z", parent_id: "nope" }, ALL)).toBe("Z");
      const c1 = { id: "c1", name: "C1", location_type: "rack", parent_id: "c2" };
      const c2 = { id: "c2", name: "C2", location_type: "room", parent_id: "c1" };
      expect(impl.placePath(c1, [c1, c2])).toBe("C2 › C1");
      expect(impl.placeChain({ id: "s", name: "S", parent_id: "s" }, [{ id: "s", name: "S", parent_id: "s" }]).length).toBe(1);
    });

    it("placeDescendantIds: a room includes its racks and every bin inside", () => {
      expect(impl.placeDescendantIds("g", ALL).sort()).toEqual(["g", "r", "t", "x"]);
      expect(impl.placeDescendantIds("r", ALL).sort()).toEqual(["r", "x"]);
      expect(impl.placeDescendantIds("l", ALL)).toEqual(["l"]);
    });

    it("placeChildren lists direct children only, by name", () => {
      expect(impl.placeChildren("g", ALL).map((l) => l.id)).toEqual(["r", "t"]);
    });

    it("allowedParents: rooms top-level; racks in rooms; bins in rooms or racks; never inside itself", () => {
      expect(impl.allowedParents(GARAGE, ALL)).toEqual([]);
      expect(impl.allowedParents("rack", ALL).map((l) => l.id)).toEqual(["a", "g"]);
      expect(impl.allowedParents("bin", ALL).map((l) => l.id)).toEqual(["a", "g", "r"]);
      expect(impl.allowedParents(RACK, ALL).map((l) => l.id)).toEqual(["a", "g"]);
      // a room can't go into a rack that sits inside it (and isn't offered as a parent at all)
      expect(impl.allowedParents(GARAGE, ALL).length).toBe(0);
    });

    it("rackSlots matches the rack grid keys", () => {
      expect(impl.rackSlots(RACK)).toEqual(["A-1", "A-2", "B-1", "B-2", "C-1", "C-2"]);
      expect(impl.rackSlots({ ...RACK, rack_row_style: "shelf", rack_rows: 1, rack_cols: 1 })).toEqual(["Shelf 1-1"]);
      expect(impl.rackSlots(XMAS)).toEqual([]);
    });

    it("parentPayload keeps a valid parent + slot and drops anything invalid", () => {
      expect(impl.parentPayload("bin", "r", "B-2", ALL)).toEqual({ parent_id: "r", parent_slot: "B-2" });
      expect(impl.parentPayload("bin", "r", "Z-9", ALL)).toEqual({ parent_id: "r", parent_slot: null });
      expect(impl.parentPayload("bin", "g", "A-1", ALL)).toEqual({ parent_id: "g", parent_slot: null });
      expect(impl.parentPayload("bin", "someone-elses-room", null, ALL)).toEqual({ parent_id: null, parent_slot: null });
      expect(impl.parentPayload("rack", "r", null, ALL)).toEqual({ parent_id: null, parent_slot: null });
      expect(impl.parentPayload(GARAGE, "r", null, ALL)).toEqual({ parent_id: null, parent_slot: null });
      expect(impl.parentPayload("bin", "", null, ALL)).toEqual({ parent_id: null, parent_slot: null });
    });

    it("placeErrorMessage explains place-rule errors and ignores others", () => {
      expect(impl.placeErrorMessage("BINTROVE_PLACE:bin_container")).toMatch(/Rooms hold racks and bins/);
      expect(impl.placeErrorMessage("x BINTROVE_PLACE:has_contents y")).toMatch(/Move what's inside first/);
      expect(impl.placeErrorMessage("BINTROVE_CAP:bins:free")).toBe(null);
      expect(impl.placeErrorMessage(null)).toBe(null);
    });

    it("placesEnabled only when rows carry parent_id (migration applied)", () => {
      expect(impl.placesEnabled(ALL)).toBe(true);
      expect(impl.placesEnabled([{ id: "1", name: "x" }])).toBe(false);
      expect(impl.placesEnabled([])).toBe(false);
      expect(impl.placesEnabled([{ id: "1", parent_id: null }])).toBe(true);
    });

    it("sortByPlacePath puts containers right before their contents", () => {
      expect(impl.sortByPlacePath(ALL).map((l) => l.id)).toEqual(["a", "g", "r", "x", "t", "l", "o"]);
    });
  });
}

describe("plan-usage meters count only bins (rooms/racks are unlimited)", () => {
  const BIN_ONLY = '.or("location_type.is.null,location_type.not.in.(room,rack)")';
  it("Account page bin meter", () => { expect(read("./bintrove-account.jsx")).toContain(BIN_ONLY); });
  it("home page bin meter", () => { expect(read("./bintrove-home.jsx")).toContain(BIN_ONLY); });
});

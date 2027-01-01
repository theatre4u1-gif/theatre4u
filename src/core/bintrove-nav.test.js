import { describe, it, expect } from "vitest";
import { menuCounts } from "./bin-link.js";

describe("the count under My Bins", () => {
  it("names bins and items", () => expect(menuCounts(3, 14)).toBe("3 bins · 14 items"));
  it("says one of each properly", () => expect(menuCounts(1, 1)).toBe("1 bin · 1 item"));
  it("doesn't mix items up with bins", () => expect(menuCounts(0, 14)).toBe("0 bins · 14 items"));
  it("shows bins with nothing in them", () => expect(menuCounts(2, 0)).toBe("2 bins · 0 items"));
  it("stays empty for a new home", () => expect([menuCounts(0, 0), menuCounts(null, 0)]).toEqual(["", ""]));
  it("leaves bins out until they are counted", () => expect(menuCounts(null, 14)).toBe("14 items"));
  it("keeps big numbers readable", () => expect(menuCounts(120, 1400)).toBe("120 bins · 1,400 items"));
});

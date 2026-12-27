import { describe, it, expect } from "vitest";
import { joinCodeExpiry, joinCodeState } from "./join-code.js";

describe("join code dates", () => {
  it("lasts six months, through the end of that day", () => {
    const d = joinCodeExpiry(new Date(2026, 11, 27, 9, 30));
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 5, 27, 23, 59]);
  });
  it("stays under the database's 190-day limit on every day of the year", () => {
    for (let i = 0; i < 366; i++) {
      const now = new Date(2027, 0, 1 + i, 0, 0, 1);
      expect((joinCodeExpiry(now) - now) / 86400000).toBeLessThan(190);
    }
  });
  it("tells live, ending soon and expired apart", () => {
    const now = new Date("2027-01-10T12:00:00Z");
    expect(joinCodeState("2027-03-01T00:00:00Z", now)).toBe("active");
    expect(joinCodeState("2027-01-16T07:59:59Z", now)).toBe("soon");
    expect(joinCodeState("2027-01-10T12:00:00Z", now)).toBe("expired");
  });
});

import { describe, it, expect, vi } from "vitest";
import { isHolidayPath, isInAppBrowser, readSource, captureSource, savedSource, recordSignup, isBrandNew, setHolidayVisitor, firstRunStep, startFirstRun } from "./bintrove-signup.js";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const fakeSB = () => { const rows = []; return { rows, from: (t) => ({ insert: async (r) => { rows.push({ t, ...r }); return {}; } }) }; };

describe("BinTrove sign-up helpers", () => {
  it("knows the holiday page and nothing else", () => {
    expect(["/holiday", "/holiday/", "/Holiday"].every(isHolidayPath)).toBe(true);
    expect(["/", "/holidays", "/blog/holiday", undefined].some(isHolidayPath)).toBe(false);
  });

  it("spots browsers inside social apps, not normal ones", () => {
    expect(isInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 [FBAN/FBIOS;FBAV/480.0]")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (Linux; Android 14; wv) Chrome/120 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/440.0;]")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (iPhone) AppleWebKit/605 Mobile/15E148 Instagram 300.0")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile/15E148 Safari/604.1")).toBe(false);
    expect(isInAppBrowser("Mozilla/5.0 (Macintosh) Chrome/143.0 Safari/537.36")).toBe(false);
  });

  it("keeps the first outside source, and ignores our own pages and sign-in providers", () => {
    const s = mem();
    captureSource("?utm_source=facebook&utm_medium=social&utm_campaign=packaway", "https://l.facebook.com/l.php?u=secret", s);
    captureSource("", "https://bintrove.com/holiday", s);
    expect(savedSource(s)).toEqual({ utm_source: "facebook", utm_medium: "social", utm_campaign: "packaway", referrer: "https://l.facebook.com/l.php" });
    for (const r of ["https://bintrove.com/", "https://www.bintrove.com/x", "https://accounts.google.com/", "https://appleid.apple.com/auth", "https://abc.supabase.co/auth"]) expect(readSource("", r).referrer).toBe(null);
    expect(readSource("", "https://notbintrove.com/").referrer).toBe("https://notbintrove.com/");
  });

  it("a visit with no source does not block a later one that has it", () => {
    const s = mem();
    captureSource("", "", s);
    captureSource("?utm_source=nextdoor", "", s);
    expect(savedSource(s).utm_source).toBe("nextdoor");
  });

  it("records each new household once, with its campaign", () => {
    const SB = fakeSB(), store = mem(), track = vi.fn(), source = { utm_source: "facebook", utm_campaign: "packaway" };
    expect(recordSignup(SB, "org1", "email", { store, track, source })).toBe(true);
    expect(recordSignup(SB, "org1", "google", { store, track, source })).toBe(false);
    expect(SB.rows).toEqual([{ t: "signup_events", org_id: "org1", referrer: null, utm_source: "facebook", utm_medium: null, utm_campaign: "packaway" }]);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith("sign_up", { method: "email" });
  });

  it("tracking failures never reach the person signing up", () => {
    const SB = { from: () => { throw new Error("down"); } };
    expect(() => recordSignup(SB, "o", "email", { store: mem(), track: () => { throw new Error("blocked"); }, source: {} })).not.toThrow();
  });

  it("only fresh accounts count as new", () => {
    const now = Date.parse("2026-12-27T12:00:00Z");
    expect(isBrandNew("2026-12-27T11:55:00Z", now)).toBe(true);
    expect(isBrandNew("2026-12-27T11:40:00Z", now)).toBe(false);
    expect(isBrandNew(null, now)).toBe(false);
    expect(isBrandNew("2026-12-27T13:00:00Z", now)).toBe(false); // device clock running slow
  });

  it("holiday visitors start with the scan, everyone else with Add Item", () => {
    const s = mem();
    expect(firstRunStep(s)).toBe("add");
    setHolidayVisitor(s);
    expect(firstRunStep(s)).toBe("scan");
  });

  it("the first step opens once per household, not on every reload", () => {
    const tab = mem(), device = mem();
    startFirstRun("o1", { tab, device });
    expect(tab.getItem("bt_open_add_first")).toBe("add");
    tab.setItem("bt_open_add_first", "used");
    startFirstRun("o1", { tab, device });
    expect(tab.getItem("bt_open_add_first")).toBe("used");
  });
});

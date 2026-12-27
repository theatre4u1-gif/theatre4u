import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { inviteTokenFrom, captureHomeInvite, dropHomeInvite, inviteLink, inviteError, loadSharedHomes } from "./home-sharing.js";
import { BINTROVE_PLANS_DEF } from "./plans.js";

const T = "ab12".repeat(16);
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };
const env = (hash, s = store(), now = 1e12) => ({ store: s, loc: { hash, pathname: "/", search: "?utm=1" }, history: { state: null, replaceState: vi.fn() }, now });

describe("household invite links", () => {
  it("reads its own links and nothing else", () => {
    expect(inviteTokenFrom(new URL(inviteLink(T, "https://bintrove.com")).hash)).toBe(T);
    for (const h of ["", "#/join/", "#/join/short", "#/location/" + T, "#/join/" + T + "x"]) expect(inviteTokenFrom(h)).toBeNull();
  });
  it("keeps the invite through sign-in and takes it out of the address", () => {
    const e = env("#/join/" + T);
    expect(captureHomeInvite(false, e)).toBe(T);
    expect(e.history.replaceState).toHaveBeenCalledWith(null, "", "/?utm=1");
    expect(captureHomeInvite(false, env("", e.store))).toBe(T);
    expect(captureHomeInvite(true, env("", e.store))).toBeNull(); // only a link just opened
    dropHomeInvite(e.store);
    expect(captureHomeInvite(false, env("", e.store))).toBeNull();
  });
  it("forgets it after a week, and survives junk or no storage", () => {
    const e = env("#/join/" + T); captureHomeInvite(false, e);
    expect(captureHomeInvite(false, env("", e.store, 1e12 + 8 * 86400000))).toBeNull();
    const s = store(); s.setItem("bt_home_invite", "{oops");
    expect(captureHomeInvite(false, env("", s))).toBeNull();
    expect(captureHomeInvite(false, env("#/join/" + T, null))).toBe(T);
  });
  it("explains every reason a link can fail", () => {
    for (const c of ["used", "expired", "not_found", "full", "own_home", undefined]) expect(inviteError(c).length).toBeGreaterThan(20);
  });
  it("only opens homes that are active, and treats a failed lookup as none", async () => {
    const rpc = (r) => ({ rpc: async () => r });
    const rows = await loadSharedHomes(rpc({ data: [{ active: true, id: "h1", name: "A" }, { active: false, id: "h2", name: "B" }] }));
    expect(rows).toEqual([{ org_id: "h1", role: null, vertical: null, orgs: { active: true, id: "h1", name: "A" } }]);
    expect(await loadSharedHomes(rpc({ data: null, error: { message: "no such function" } }))).toEqual([]);
    expect(await loadSharedHomes({ rpc: async () => { throw new Error("offline"); } })).toEqual([]);
  });
  it("sells the same number of people the database allows", () => {
    const sql = readFileSync("backends/bintrove/staged-sql/20261227_home_sharing.sql", "utf8");
    const body = sql.slice(sql.indexOf("function public.home_share_limit"));
    const limits = body.slice(0, body.indexOf("$$;"));
    for (const [id, p] of Object.entries(BINTROVE_PLANS_DEF)) {
      const m = new RegExp(`'${id}'[^\\n]*?then (\\d+)`).exec(limits);
      expect(m ? Number(m[1]) : 0, id).toBe(p.shareWith);
    }
  });
});

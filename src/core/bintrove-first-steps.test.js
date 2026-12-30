// The first photo's helpers: the website's module and the phone page's inline copy must agree.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as web from "./bintrove-first-steps.js";
import { BINTROVE_PLANS_DEF } from "./plans.js";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");
const block = read("../public/app.html").split("// BEGIN_FIRST_STEP_HELPERS")[1].split("// END_FIRST_STEP_HELPERS")[0];
const phone = new Function(block + "\nreturn { STEPS, noteStep, quiet, setQuiet, reminderLabel, dayWords, HOME_ITEM_LIMITS };")();
const mem = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

for (const [label, impl] of [["website", web], ["phone page", phone]]) describe("first steps, " + label, () => {
  const settle = () => new Promise((ok) => setTimeout(ok));
  it("records a step once, with only the home and the step", async () => {
    const rows = [], sb = { from: (t) => ({ insert: (r) => { rows.push([t, r]); return Promise.resolve({}); } }) }, s = mem();
    expect(impl.noteStep(sb, "o1", "camera_opened", s)).toBe(true);
    expect(impl.noteStep(sb, "o1", "camera_opened", s)).toBe(false); // while it's on its way
    await settle();
    expect(impl.noteStep(sb, "o1", "camera_opened", s)).toBe(false); // and once it's stored
    expect(impl.noteStep(sb, "o1", "Grandma's ring", s)).toBe(false);
    expect(rows).toEqual([["first_steps", { org_id: "o1", step: "camera_opened" }]]);
  });
  it("a step that wasn't stored is sent again next time; one already on record isn't", async () => {
    const answers = [Promise.reject(new Error("offline")), Promise.resolve({ error: { code: "42P01" } }), Promise.resolve({ error: { code: "23505" } })];
    let sent = 0; const sb = { from: () => ({ insert: () => answers[sent++] }) }, s = mem();
    for (let i = 0; i < 5; i++) { impl.noteStep(sb, "o9", "list_shown", s); await settle(); }
    expect(sent).toBe(3);
  });
  it("a failure never reaches the person", () => {
    const blocked = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(() => impl.noteStep({ from: () => { throw new Error("down"); } }, "o1", "photo_chosen", blocked)).not.toThrow();
    expect(() => impl.noteStep({ from: () => ({ insert: () => Promise.reject(new Error("down")) }) }, "o1", "photo_chosen", mem())).not.toThrow();
  });
  it("stays quiet for one home only", () => { const s = mem(); impl.setQuiet("first", "o1", s); expect([impl.quiet("first", "o1", s), impl.quiet("first", "o2", s), impl.quiet("bin", "o1", s)]).toEqual([true, false, false]); });
  it("words match the day in California", () => {
    expect(impl.reminderLabel(new Date("2026-12-30T22:00:00Z"))).toBe("Remind me this weekend");
    expect(impl.reminderLabel(new Date("2027-01-03T06:00:00Z"))).toBe("Remind me tomorrow"); // still Saturday night there
    expect(impl.reminderLabel(new Date("2027-01-03T20:00:00Z"))).toBe("Remind me next weekend");
    expect(impl.dayWords("2027-01-02")).toBe("Saturday, January 2");
    expect(impl.dayWords(null)).toBe("this weekend");
  });
});

describe("who sees the first screen", () => {
  const org = { id: "o1" }, base = { org, itemCount: 0, itemsKnown: true, tab: mem() };
  it("an owner with nothing saved, and nobody else", () => {
    const ask = (x) => web.wantsFirstPhoto({ ...base, ...x });
    expect(ask({})).toBe(true);
    expect(ask({ itemCount: 1 })).toBe(false);
    expect(ask({ itemsKnown: false })).toBe(false); // the list failed to load: not the same as empty
    expect(ask({ org: { id: "o1", _isMember: true } })).toBe(false);
    expect(ask({ org: { id: "o1", account_status: "closed" } })).toBe(false);
    expect(ask({ busy: true })).toBe(false);
    expect(ask({ fromLink: true, itemCount: 9 })).toBe(true);
    const tab = mem(); web.setQuiet("first", "o1", tab);
    expect(ask({ tab })).toBe(false);
    expect(ask({ tab, fromLink: true })).toBe(true);
  });
  it("the reminder's link is kept for one use and leaves the rest of the address alone", () => {
    const tab = mem();
    expect(web.capturePhotoLink("?utm_source=x", tab)).toBe(null);
    expect(web.capturePhotoLink("?photo=1&utm_source=x", tab)).toBe("utm_source=x");
    expect([web.takePhotoLink(tab), web.takePhotoLink(tab)]).toEqual([true, false]);
  });
  it("both copies know the same steps, and so does the database", () => {
    expect(phone.STEPS).toEqual(web.STEPS);
    for (const [plan, def] of Object.entries(BINTROVE_PLANS_DEF)) expect(phone.HOME_ITEM_LIMITS[plan] ?? Infinity).toBe(def.maxItems);
    const count = read("../../backends/bintrove/staged-sql/first_steps_count.sql").split("unnest(array[")[1].split("])")[0];
    expect([...count.matchAll(/'(\w+)'/g)].map((m) => m[1])).toEqual(web.STEPS);
    const sql = read("../../backends/bintrove/staged-sql/20261230_first_steps.sql");
    expect([...sql.split("check (step in (")[1].split("))")[0].matchAll(/'(\w+)'/g)].map((m) => m[1]).sort()).toEqual([...web.STEPS].sort());
  });
});

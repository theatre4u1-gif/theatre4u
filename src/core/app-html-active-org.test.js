// Tests for the active-program / department selection used by the phone app
// (src/public/app.html). The helpers live inline in app.html, so this test extracts the
// block between BEGIN_/END_ACTIVE_PROGRAM_HELPERS and evaluates it in isolation.
// It also syntax-checks the whole inline module script.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transformSync } from "esbuild";

const html = readFileSync(fileURLToPath(new URL("../public/app.html", import.meta.url)), "utf8");
const block = html.split("// BEGIN_ACTIVE_PROGRAM_HELPERS")[1].split("// END_ACTIVE_PROGRAM_HELPERS")[0];
const { pickActiveProgram, accessibleVerticals, pickActiveVertical, validCategory } =
  new Function(block + "\nreturn { pickActiveProgram, accessibleVerticals, pickActiveVertical, validCategory };")();

const ME = "user-1";
const APA = { id: ME, name: "Own School APA" };            // legacy org whose id === user id
const OVHS = { id: "org-ov", name: "Ocean View" };
const EHS = { id: "org-ed", name: "Edison" };
const OTHER = { id: "org-x", name: "Someone Else's School" };

// Bob's real shape (2026-12-04): owns APA (id === user id) + Ocean View, member of
// Ocean View (dept-scoped booster row) and Edison (crew, site-wide).
const owned = [APA, OVHS];
const rows = [
  { org_id: OVHS.id, role: "program_director", vertical: "booster", orgs: OVHS },
  { org_id: EHS.id, role: "crew", vertical: null, orgs: EHS },
];

describe("pickActiveProgram (app.html ↔ website parity)", () => {
  it("honours the program the user picked on the website (t4u_active_program)", () => {
    const p = pickActiveProgram(owned, rows, OVHS.id, ME);
    expect(p.targetOrgId).toBe(OVHS.id);
    expect(p.isMember).toBe(false);          // owned beats membership
    expect(p.memberVerticals).toBeNull();    // owner ⇒ full department access
  });

  it("regression: 2+ memberships no longer fall back to the user-id org", () => {
    const p = pickActiveProgram(owned, rows, null, ME);
    expect(p.targetOrgId).toBe(OVHS.id);     // first real membership, same as website
    expect(p.targetOrgId).not.toBe(ME);
  });

  it("lists every program once, owned first, for the switcher", () => {
    const p = pickActiveProgram(owned, rows, null, ME);
    expect(p.list.map(e => e.org_id)).toEqual([ME, OVHS.id, EHS.id]);
  });

  it("can select a membership-only program and keeps its role", () => {
    const p = pickActiveProgram(owned, rows, EHS.id, ME);
    expect(p.targetOrgId).toBe(EHS.id);
    expect(p.memberRole).toBe("crew");
    expect(p.isMember).toBe(true);
    expect(p.memberVerticals).toBeNull();    // NULL vertical row ⇒ site-wide
  });

  it("ignores a saved id the user has no access to (no cross-school escalation)", () => {
    const p = pickActiveProgram(owned, rows, OTHER.id, ME);
    expect(p.targetOrgId).not.toBe(OTHER.id);
    expect(p.list.some(e => e.org_id === OTHER.id)).toBe(false);
  });

  it("dept-scoped member is limited to their departments", () => {
    const r = [{ org_id: OVHS.id, role: "teacher", vertical: "music", orgs: OVHS },
               { org_id: OVHS.id, role: "teacher", vertical: "dance", orgs: OVHS }];
    const p = pickActiveProgram([], r, null, ME);
    expect(p.targetOrgId).toBe(OVHS.id);
    expect(p.memberVerticals.sort()).toEqual(["dance", "music"]);
  });

  it("single-membership and no-membership users behave as before", () => {
    expect(pickActiveProgram([], [{ org_id: OVHS.id, role: "crew", vertical: null }], null, ME).targetOrgId).toBe(OVHS.id);
    const none = pickActiveProgram([], [], null, ME);
    expect(none.targetOrgId).toBe(ME);
    expect(none.active).toBeNull();
  });
});

describe("department selection", () => {
  const org = { vertical: "theatre", verticals_enabled: ["theatre", "music", "booster"] };
  it("uses the saved department when accessible", () => {
    expect(pickActiveVertical(org, null, "music")).toBe("music");
  });
  it("falls back to the org primary for full-access users", () => {
    expect(pickActiveVertical(org, null, "art")).toBe("theatre");
  });
  it("never lands a dept-scoped member in a department they can't write", () => {
    expect(pickActiveVertical(org, ["booster"], "theatre")).toBe("booster");
    expect(accessibleVerticals(org, ["booster"])).toEqual(["booster"]);
  });
  it("orgs without verticals_enabled use their primary vertical", () => {
    expect(accessibleVerticals({ vertical: "dance" }, null)).toEqual(["dance"]);
  });
});

describe("category follows the department (Quality finding 2026-12-04)", () => {
  const theatre = [{ id: "costumes" }, { id: "props" }, { id: "other" }];
  const booster = [{ id: "equipment" }, { id: "supplies" }, { id: "other" }];
  it("drops a category the new department doesn't have", () => {
    expect(validCategory("costumes", booster)).toBe("equipment");
  });
  it("keeps a category both departments share", () => {
    expect(validCategory("other", booster)).toBe("other");
    expect(validCategory("props", theatre)).toBe("props");
  });
  it("is safe with an empty list", () => {
    expect(validCategory("costumes", [])).toBe("other");
  });
  it("Add sheet re-validates on department change and at save time", () => {
    expect(html).toMatch(/useEffect\(\(\) => \{\s*setF\(p => \{ const c = validCategory\(p\.category, CATS\)/);
    expect(html).toContain("}, [sheetVertical]);");
    expect(html).toContain("category:validCategory(f.category, CATS)");
    expect(html).toContain("category:validCategory(r.category, CATS)");
  });
});

describe("app.html module script", () => {
  it("parses", () => {
    const src = html.split('<script type="module">')[1].split("</script>")[0];
    expect(() => transformSync(src, { loader: "js", format: "esm" })).not.toThrow();
  });
});

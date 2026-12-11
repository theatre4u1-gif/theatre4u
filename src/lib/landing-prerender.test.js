// The instant plain-HTML hero in src/index.html (Theatre4u) and src/home-artstracker.html (ArtsTracker)
// must say exactly what the React hero says, or visitors see the headline change as the app loads.
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { HERO_COPY, AUDIENCE_CARDS, audienceFromPath } from "./landing-defaults.js";

const html = (f) => readFileSync(resolve(__dirname, "..", f), "utf8").replace(/&amp;/g, "&");

describe("instant home-page hero matches the app's default hero", () => {
  for (const [file, door] of [["index.html", "theatre4u"], ["home-artstracker.html", "artstracker"]]) {
    it(file, () => {
      const page = html(file);
      const h = HERO_COPY[door].default;
      expect(page).toContain('id="t4u-prerender"');
      expect(page).toContain(h.eyebrow);
      expect(page).toContain(h.headline);
      expect(page).toContain(h.gold);
      expect(page).toContain(h.subhead);
      // React mounts into #root, which replaces the instant hero.
      expect(page).toMatch(/<div id="root"><div id="t4u-prerender"/);
    });
  }
});

describe("audience addresses", () => {
  it("maps paths to audiences, tolerating trailing slashes and case", () => {
    expect(audienceFromPath("/")).toBe("default");
    expect(audienceFromPath("/schools")).toBe("schools");
    expect(audienceFromPath("/Schools/")).toBe("schools");
    expect(audienceFromPath("/community-theatres")).toBe("community");
    expect(audienceFromPath("/districts")).toBe("districts");
    expect(audienceFromPath("/org/abc")).toBe("default");
  });
  it("every audience has complete copy on both doors, and every card points at a real audience", () => {
    for (const door of ["theatre4u", "artstracker"]) {
      for (const a of ["default", "schools", "community", "districts"]) {
        const h = HERO_COPY[door][a];
        for (const k of ["eyebrow", "headline", "gold", "subhead", "secondary"]) expect(h[k], door + "." + a + "." + k).toBeTruthy();
        expect(h.subhead.toLowerCase()).not.toMatch(/\bai\b/); // lead with benefits, not "AI"
      }
      for (const card of AUDIENCE_CARDS[door]) expect(audienceFromPath(card.href)).toBe(card.id);
    }
  });
});

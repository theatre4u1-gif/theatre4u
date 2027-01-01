// bintrove.com/holiday — landing page for the BinTrove ads. It opens on packing decorations away,
// unless the ad that sent the visitor was about something else (see PAGES). The shared sign-up card in
// bintrove-auth.jsx sits between these two blocks, so there is one sign-up form to maintain.
import React, { useEffect } from "react";

const TEAL = "#0F6E6B", TEAL_D = "#0A5450", GOLD = "#D3A13C", INK = "#163230", MUT = "#50635f", LINE = "#e7e2d7";
const panel = { background: "#fff", border: "1px solid " + LINE, borderRadius: 16, padding: "18px 18px" };

// Keyed by the ad link's utm_content. Any other visitor gets the holiday wording.
const HOLIDAY = {
  head: ["Take one photo", "before the lid goes on."],
  lead: "BinTrove turns it into a list of what's in the bin. Next December, search for the tree skirt and open one bin, not six.",
  first: "Tree, mantel, outdoor lights: whatever makes sense to you.",
  last: ["Put the lid on", "That's it. Nothing to print and nothing to type up."],
  cta: "Start with one bin, free",
  exampleTitle: "What next December looks like",
  search: "tree skirt", item: "Red tree skirt", kind: "Holiday decorations", bin: "Tree bin", where: "in the Tree bin",
};
const PAGES = {
  tape_measure: {
    title: "Know what you own | BinTrove",
    head: ["Do we own a tape measure?", "Check your phone, not every drawer."],
    lead: "Snap a photo of the drawer and BinTrove lists what's in it. Next time, search before you buy another one.",
    first: "Junk drawer, toolbox, garage shelf: whatever makes sense to you.",
    last: ["Close the drawer", "That's it. Nothing to print and nothing to type up."],
    cta: "Start with one drawer, free",
    exampleTitle: "What next time looks like",
    search: "tape measure", item: "Tape measure", kind: "Tools", bin: "Junk drawer", where: "in the Junk drawer",
  },
  coffee_maker: {
    title: "Moving? Snap every box | BinTrove",
    head: ["Moving?", "Snap every box before you tape it."],
    lead: "BinTrove lists what's inside each box. On the first morning in the new place, search \"coffee\" and open one box.",
    first: "Kitchen 1, bathroom, bedroom: whatever is on the box.",
    last: ["Tape it shut", "That's it. Nothing to print and nothing to type up."],
    cta: "Start with one box, free",
    exampleTitle: "What the first morning looks like",
    search: "coffee", item: "Coffee maker", kind: "Kitchen", bin: "Kitchen box 1", where: "in Kitchen box 1",
  },
};
// Read once, when the site loads: signing in tidies the address bar soon after. Kept for the tab, so
// a refresh still matches the ad.
const page = (() => {
  try {
    const ad = new URLSearchParams(window.location.search).get("utm_content") || sessionStorage.getItem("bt_ad");
    if (!Object.hasOwn(PAGES, ad)) return HOLIDAY;
    sessionStorage.setItem("bt_ad", ad);
    return PAGES[ad];
  } catch (e) { return HOLIDAY; }
})();

const STEPS = (p) => [
  [p === HOLIDAY ? "Name the bin" : "Give it a name", p.first],
  ["Take one photo", "Spread things out a little and snap. BinTrove lists what it sees, and you fix anything it missed."],
  p.last,
];

const FAQ = [
  ["Is it really free?", "Yes. 3 bins, 30 items and 10 photo scans are free, with no credit card. If you need more room, paid plans start at $3 a month or $24 a year."],
  ["Do I need labels or a printer?", "No. You can print a QR label for a bin later if you like scanning them, but search works without one."],
  ["Do I have to download an app?", "No. It works in your phone's web browser."],
];

export function BinTroveHolidayHeader() {
  const p = page;
  useEffect(() => { if (p.title) document.title = p.title; }, [p]);
  return (
    <div style={{ textAlign: "center", marginBottom: 6, width: "100%" }}>
      <img src="/logo-bintrove.png" alt="BinTrove" style={{ height: 72 }} />
      <h1 style={{ fontSize: "clamp(29px,7.4vw,44px)", fontWeight: 800, letterSpacing: "-.02em", color: INK, margin: "14px auto 0", maxWidth: 680, lineHeight: 1.1 }}>
        {p.head[0]} <span style={{ color: TEAL }}>{p.head[1]}</span>
      </h1>
      <p style={{ color: MUT, fontSize: 17, maxWidth: 560, margin: "12px auto 0", lineHeight: 1.5 }}>
        {p.lead}
      </p>
      <a href="#bt-signup" onClick={(e) => { e.preventDefault(); document.getElementById("bt-signup")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
        style={{ display: "inline-block", marginTop: 18, background: TEAL, color: "#fff", textDecoration: "none", padding: "14px 26px", borderRadius: 12, fontSize: 16, fontWeight: 700 }}>
        {p.cta}
      </a>
      <div style={{ color: MUT, fontSize: 13.5, marginTop: 9 }}>3 bins free. No credit card. Nothing to print.</div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 12, maxWidth: 820, margin: "26px auto 8px", textAlign: "left" }}>
        {STEPS(p).map(([t, b], i) => (
          <div key={t} style={panel}>
            <div style={{ fontWeight: 800, fontSize: 16.5, color: INK }}><span style={{ color: GOLD, marginRight: 7 }}>{i + 1}</span>{t}</div>
            <div style={{ color: MUT, fontSize: 14.5, lineHeight: 1.5, marginTop: 5 }}>{b}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function BinTroveHolidayMore() {
  const p = page;
  return (
    <div style={{ width: "100%", maxWidth: 640, margin: "30px auto 0" }}>
      <h2 style={{ fontSize: 22, color: INK, margin: "0 0 10px", textAlign: "center" }}>{p.exampleTitle}</h2>
      <div style={{ ...panel, maxWidth: 420, margin: "0 auto" }} role="img" aria-label={"Example: searching for " + p.search + " shows it is " + p.where}>
        <div style={{ border: "1.5px solid " + TEAL, borderRadius: 10, padding: "10px 13px", fontSize: 15.5, color: INK }}>{p.search}</div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 12 }}>
          <div>
            <div style={{ fontWeight: 700, color: INK, fontSize: 15.5 }}>{p.item}</div>
            <div style={{ color: MUT, fontSize: 13.5 }}>{p.kind}</div>
          </div>
          <div style={{ background: "#E6F4F1", color: TEAL_D, borderRadius: 9, padding: "7px 12px", fontWeight: 700, fontSize: 14, whiteSpace: "nowrap" }}>{p.bin}</div>
        </div>
        <div style={{ color: MUT, fontSize: 12, marginTop: 11 }}>Example</div>
      </div>

      <h2 style={{ fontSize: 22, color: INK, margin: "32px 0 4px", textAlign: "center" }}>Good to know</h2>
      {FAQ.map(([q, a]) => (
        <div key={q} style={{ padding: "13px 2px", borderBottom: "1px solid " + LINE }}>
          <div style={{ fontWeight: 700, color: INK, fontSize: 15.5 }}>{q}</div>
          <div style={{ color: MUT, fontSize: 14.5, lineHeight: 1.55, marginTop: 3 }}>{a}</div>
        </div>
      ))}
      {p === HOLIDAY && <p style={{ textAlign: "center", fontSize: 14.5, marginTop: 18 }}>
        <a href="/blog/how-to-store-holiday-decorations.html" style={{ color: TEAL, fontWeight: 700 }}>How to pack holiday decorations so nothing breaks or tangles</a>
      </p>}
    </div>
  );
}

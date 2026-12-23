// bintrove.com/holiday — "pack the decorations away" landing page. The shared sign-up card in
// bintrove-auth.jsx sits between these two blocks, so there is one sign-up form to maintain.
import React from "react";

const TEAL = "#0F6E6B", TEAL_D = "#0A5450", GOLD = "#D3A13C", INK = "#163230", MUT = "#50635f", LINE = "#e7e2d7";
const panel = { background: "#fff", border: "1px solid " + LINE, borderRadius: 16, padding: "18px 18px" };

const STEPS = [
  ["Name the bin", "Tree, mantel, outdoor lights: whatever makes sense to you."],
  ["Take one photo", "Spread things out a little and snap. BinTrove lists what it sees, and you fix anything it missed."],
  ["Put the lid on", "That's it. Nothing to print and nothing to type up."],
];

const FAQ = [
  ["Is it really free?", "Yes. 3 bins, 30 items and 10 photo scans are free, with no credit card. If you need more room, paid plans start at $24 a year."],
  ["Do I need labels or a printer?", "No. You can print a QR label for a bin later if you like scanning them, but search works without one."],
  ["Do I have to download an app?", "No. It works in your phone's web browser."],
];

export function BinTroveHolidayHeader() {
  return (
    <div style={{ textAlign: "center", marginBottom: 6, width: "100%" }}>
      <img src="/logo-bintrove.png" alt="BinTrove" style={{ height: 72 }} />
      <h1 style={{ fontSize: "clamp(29px,7.4vw,44px)", fontWeight: 800, letterSpacing: "-.02em", color: INK, margin: "14px auto 0", maxWidth: 680, lineHeight: 1.1 }}>
        Take one photo <span style={{ color: TEAL }}>before the lid goes on.</span>
      </h1>
      <p style={{ color: MUT, fontSize: 17, maxWidth: 560, margin: "12px auto 0", lineHeight: 1.5 }}>
        BinTrove turns it into a list of what's in the bin. Next December, search for the tree skirt and open one bin, not six.
      </p>
      <a href="#bt-signup" onClick={(e) => { e.preventDefault(); document.getElementById("bt-signup")?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
        style={{ display: "inline-block", marginTop: 18, background: TEAL, color: "#fff", textDecoration: "none", padding: "14px 26px", borderRadius: 12, fontSize: 16, fontWeight: 700 }}>
        Start with one bin, free
      </a>
      <div style={{ color: MUT, fontSize: 13.5, marginTop: 9 }}>3 bins free. No credit card. Nothing to print.</div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 12, maxWidth: 820, margin: "26px auto 8px", textAlign: "left" }}>
        {STEPS.map(([t, b], i) => (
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
  return (
    <div style={{ width: "100%", maxWidth: 640, margin: "30px auto 0" }}>
      <h2 style={{ fontSize: 22, color: INK, margin: "0 0 10px", textAlign: "center" }}>What next December looks like</h2>
      <div style={{ ...panel, maxWidth: 420, margin: "0 auto" }} role="img" aria-label="Example: searching for tree skirt shows it is in the Tree bin in the garage">
        <div style={{ border: "1.5px solid " + TEAL, borderRadius: 10, padding: "10px 13px", fontSize: 15.5, color: INK }}>tree skirt</div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, marginTop: 12 }}>
          <div>
            <div style={{ fontWeight: 700, color: INK, fontSize: 15.5 }}>Red tree skirt</div>
            <div style={{ color: MUT, fontSize: 13.5 }}>Holiday decorations</div>
          </div>
          <div style={{ background: "#E6F4F1", color: TEAL_D, borderRadius: 9, padding: "7px 12px", fontWeight: 700, fontSize: 14, whiteSpace: "nowrap" }}>Tree bin</div>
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
      <p style={{ textAlign: "center", fontSize: 14.5, marginTop: 18 }}>
        <a href="/blog/how-to-store-holiday-decorations.html" style={{ color: TEAL, fontWeight: 700 }}>How to pack holiday decorations so nothing breaks or tangles</a>
      </p>
    </div>
  );
}

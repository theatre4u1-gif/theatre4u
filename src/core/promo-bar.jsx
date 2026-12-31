// Sale bar for the signed-out Theatre4u and BinTrove pages (not ArtsTracker, which has no code).
// Sticky at the top, click-to-copy code pill, hides itself when the sale ends. Rules live in promo.js.
import React, { useState, useEffect, useRef } from "react";
import { IS_THEATRE4U, IS_BINTROVE } from "./config.js";
import { IS_NATIVE_APP } from "./native.js";
import { activeSale, SALE_NAME } from "./promo.js";

// The live sale for the brand this page is on. Never inside the phone apps, where outside checkout isn't offered.
function currentSale() {
  if (IS_NATIVE_APP) return null;
  return activeSale(IS_BINTROVE ? "bintrove" : IS_THEATRE4U ? "theatre4u" : null);
}

// Same, for components: a page left open past the end drops the sale by itself. It checks the clock
// every 30 seconds because one long timer would overflow the browser's 24-day limit.
export function useCurrentSale() {
  const [sale, setSale] = useState(currentSale);
  const on = !!sale;
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => { if (!currentSale()) setSale(null); }, 30000);
    return () => clearInterval(t);
  }, [on]);
  return sale;
}

const LOOK = {
  theatre4u: {
    emoji: "🎭",
    headline: "20% off Theatre4u Pro for a year",
    sub: "$12/month for 12 months, or $120 for the first year",
    bg: "linear-gradient(90deg,#140d00 0%,#241800 50%,#140d00 100%)",
    accent: "#E7B64A", text: "#F6ECD2", pillBg: "#E7B64A", pillText: "#1a1200",
  },
  bintrove: {
    emoji: "📦",
    headline: "20% off your first year on yearly plans",
    sub: "From $19.20",
    bg: "linear-gradient(90deg,#083f3c 0%,#0F6E6B 50%,#083f3c 100%)",
    accent: "#F2C45B", text: "#F3FBF9", pillBg: "#F2C45B", pillText: "#0A3F3C",
  },
};

export function PromoBar() {
  const sale = useCurrentSale();
  const d = sale ? { ...LOOK[sale.brand], code: sale.code } : null;
  const bar = useRef(null);
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem("sale_dismissed") === (d ? d.code : ""); } catch (e) { return false; }
  });
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);

  // The Theatre4u landing menu is fixed to the top of the screen; tell it how much of the bar is on screen so it sits just below.
  const showing = !!d && !hidden;
  useEffect(() => {
    const root = document.documentElement;
    if (!showing || !bar.current) return;
    const measure = () => root.style.setProperty("--promo-h", Math.max(0, bar.current?.getBoundingClientRect().bottom || 0) + "px");
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure); root.style.removeProperty("--promo-h"); };
  }, [showing]);

  if (!showing) return null;

  const copy = () => {
    try { navigator.clipboard.writeText(d.code); setCopied(true); } catch (e) { setCopied(true); }
  };
  const dismiss = () => {
    try { localStorage.setItem("sale_dismissed", d.code); } catch (e) {}
    setHidden(true);
  };

  return (
    <div ref={bar} className="promo-bar" style={{
      position: "sticky", top: 0, zIndex: 9999, width: "100%",
      background: d.bg, color: d.text, borderBottom: "2px solid " + d.accent,
      fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
      boxShadow: "0 2px 14px rgba(0,0,0,.28)",
    }}>
      {/* Phones: keep it to two short lines so the page below stays visible */}
      <style>{"@media(max-width:600px){.promo-bar .pb-wide{display:none}.promo-bar .pb-row{gap:5px 10px!important;padding:7px 34px 7px 12px!important}}"}</style>
      <div className="pb-row" style={{
        maxWidth: 1100, margin: "0 auto", padding: "9px 44px 9px 16px",
        display: "flex", alignItems: "center", justifyContent: "center", gap: 12, flexWrap: "wrap",
        textAlign: "center", position: "relative", minHeight: 24,
      }}>
        <span className="pb-wide" style={{ fontSize: 17, lineHeight: 1 }} aria-hidden="true">{d.emoji}</span>
        <span className="pb-wide" style={{
          fontWeight: 800, letterSpacing: ".14em", fontSize: 12, color: d.accent, textTransform: "uppercase",
        }}>{SALE_NAME}</span>
        <span style={{ fontWeight: 700, fontSize: 14.5 }}>{d.headline}</span>
        <span className="pb-wide" style={{ fontSize: 13, opacity: .85 }}>{d.sub}</span>
        <button onClick={copy} title="Click to copy code" style={{
          display: "inline-flex", alignItems: "center", gap: 7, cursor: "pointer",
          background: d.pillBg, color: d.pillText, border: "none", borderRadius: 999,
          padding: "4px 12px", fontWeight: 800, fontSize: 13, letterSpacing: ".04em",
        }}>
          <span style={{ fontWeight: 600, opacity: .8 }}>CODE</span>
          {d.code}
          <span style={{ fontSize: 11, fontWeight: 700 }}>{copied ? "✓ Copied" : "⧉"}</span>
        </button>
        <span style={{ fontSize: 12, opacity: .8 }}>Offer&nbsp;ends&nbsp;Jan&nbsp;31</span>
        <button onClick={dismiss} aria-label="Dismiss" style={{
          position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)",
          background: "none", border: "none", color: d.text, opacity: .7, fontSize: 20,
          lineHeight: 1, cursor: "pointer", padding: 4,
        }}>&times;</button>
      </div>
    </div>
  );
}

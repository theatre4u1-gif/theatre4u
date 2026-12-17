// "Show your listings on your website" card for My Profile: builds the embed
// code for widget.js and copies it. Basic embed on every plan; the rent-only
// rental mode (with in-widget details and the request form) is Pro and up —
// the server decides that too (public-listings), this card only explains it.
import React, { useState } from "react";

export function buildEmbedCode({ appUrl, slug, rentOnly = false }) {
  const s = String(slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
  return [
    '<div id="t4u-widget"></div>',
    `<script src="${appUrl}/widget.js"`,
    `        data-org="${s}"`,
    '        data-target="t4u-widget"' + (rentOnly ? "" : "></script>"),
    ...(rentOnly ? ['        data-mode="rent"></script>'] : []),
  ].join("\n");
}

export function WebsiteEmbedCard({ appUrl, exchangeName = "Exchange", slug, isPublic, isPro, listedCount = 0 }) {
  const [rentOnly, setRentOnly] = useState(false);
  const [copied, setCopied] = useState(false);
  const ready = !!slug && isPublic;
  const code = buildEmbedCode({ appUrl, slug, rentOnly: isPro && rentOnly });
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000); }
    catch (e) { /* clipboard blocked: the code is still selectable in the box */ }
  };
  return (
    <div className="card card-p" style={{ marginBottom: 20 }} data-testid="website-embed-card">
      <div style={{ fontWeight: 700, fontSize: 15 }}>🧩 Show your listings on your website</div>
      <div style={{ fontSize: 13, color: "var(--muted)", marginTop: 4, marginBottom: 12 }}>
        Paste this code into your own website (WordPress, Wix, Squarespace, Google Sites and most school sites).
        It shows the items you have listed for rent, sale or loan, and updates by itself. Private inventory never shows.
      </div>
      {!ready ? (
        <div style={{ fontSize: 13, color: "var(--muted)", padding: "10px 12px", background: "var(--parch)", borderRadius: 8 }}>
          {!slug ? "Save your profile first to get your profile address." : "Turn your profile to Public (above) to use the website listing."}
        </div>
      ) : (<>
        {isPro ? (
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13, marginBottom: 10, cursor: "pointer" }}>
            <input type="checkbox" checked={rentOnly} onChange={e => setRentOnly(e.target.checked)} />
            Only show items for rent
          </label>
        ) : (
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10 }}>
            On Pro, visitors can search, see item details without leaving your site, and send you a rental request by email.
          </div>
        )}
        <textarea readOnly value={code} onFocus={e => e.target.select()} aria-label="Website embed code"
          style={{ width: "100%", minHeight: 104, fontFamily: "monospace", fontSize: 12, padding: 10, borderRadius: 8,
            border: "1px solid var(--border)", background: "var(--parch)", color: "inherit", resize: "vertical" }} />
        <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button className="btn btn-o btn-sm" onClick={copy}>{copied ? "✓ Copied!" : "📋 Copy embed code"}</button>
          <a className="btn btn-o btn-sm" href={`${appUrl}/help.html#embed-widget`} target="_blank" rel="noreferrer">How to add it</a>
          {listedCount === 0 && <span style={{ fontSize: 12, color: "var(--muted)" }}>Nothing is listed yet. List items on the {exchangeName} to show them.</span>}
        </div>
      </>)}
    </div>
  );
}

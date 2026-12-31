// BinTrove Home (dashboard) — shown for home accounts instead of the theatre Dashboard.
// Separate file; the school Dashboard is never touched. Home-branded, no theatre imagery/terms.
import React, { useState, useEffect } from "react";
import { SB } from "./supabase.js";
import { getCat } from "../lib/verticals.js";
import { itemCat } from "./inventory.js";
import { BINTROVE_PLANS_DEF } from "./plans.js";
import { GarageBinCard } from "./bintrove-garage-bin.jsx";

const TEAL = "#0F6E6B", TEAL_D = "#0A5450", GOLD = "#D3A13C", INK = "#163230", CREAM = "#FBF4E6", LINE = "#e7e2d7", MUT = "#5d706d";

export function BinTroveHome({ items = [], org, goInventory, openAdd, openAddBin, openPhoto }) {
  const add = openAdd || goInventory;
  const [bins, setBins] = useState(null);
  const orgId = org?.id;
  const guest = !!org?._isMember; // this home is shared with them; they don't own it
  const firstName = (org?.director_name || "").trim().split(" ")[0] || "";
  const plan = (org?.home_plan) || "free";
  const planDef = BINTROVE_PLANS_DEF[plan] || BINTROVE_PLANS_DEF.free;
  const itemCount = (items || []).length;

  // ── Onboarding ladder (the activation fix). Printing is always optional & skippable. ──
  const [labelDone, setLabelDone] = useState(() => { try { return localStorage.getItem("bt_onb_label_" + orgId) === "1"; } catch (e) { return false; } });
  const markLabel = () => { try { localStorage.setItem("bt_onb_label_" + orgId, "1"); } catch (e) {} setLabelDone(true); };
  const step1 = itemCount >= 1;      // added first item (BinTrove's add flow is camera-first)
  const step2 = itemCount >= 3;      // built the habit — enough to actually search later
  const coreDone = step1 && step2;   // onboarding "complete" never depends on printing

  // ── Share whole inventory: get-or-create orgs.inventory_share_token, copy the public link. ──
  const [shareMsg, setShareMsg] = useState("");
  const [sharing, setSharing] = useState(false);
  const shareInventory = async () => {
    if (!orgId) return;
    setSharing(true);
    try {
      let token = null;
      const { data: cur } = await SB.from("orgs").select("inventory_share_token").eq("id", orgId).maybeSingle();
      token = cur?.inventory_share_token || null;
      if (!token) {
        token = (crypto.randomUUID && crypto.randomUUID()) || null;
        const { error } = await SB.from("orgs").update({ inventory_share_token: token }).eq("id", orgId);
        if (error || !token) { setShareMsg("Couldn't create a link — please try again."); setTimeout(() => setShareMsg(""), 3500); setSharing(false); return; }
      }
      const link = "https://bintrove.com/share.html?t=" + token;
      let copied = false;
      try { await navigator.clipboard.writeText(link); copied = true; } catch (e) {}
      if (!copied) { try { window.prompt("Copy this link to share your inventory:", link); copied = true; } catch (e) {} }
      setShareMsg(copied ? "🔗 Share link copied — anyone with it can view your items (read-only)." : "Share link ready.");
      setTimeout(() => setShareMsg(""), 4000);
    } finally { setSharing(false); }
  };

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const b = await SB.from("storage_locations").select("*", { count: "exact", head: true }).eq("org_id", orgId);
        if (live) setBins(b.count ?? 0);
      } catch (e) { if (live) setBins(0); }
    })();
    return () => { live = false; };
  }, [orgId]);

  const recent = (items || []).slice(0, 8);
  const wrap = { maxWidth: 920, margin: "0 auto", padding: "6px 4px 44px", color: INK, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" };
  const card = { background: "#fff", border: "1px solid " + LINE, borderRadius: 16, padding: 20 };

  const stat = (val, label, ico, sub = null) => (
    <div style={{ ...card, flex: 1, minWidth: 140, textAlign: "center" }}>
      <div style={{ fontSize: 24 }}>{ico}</div>
      <div style={{ fontSize: 30, fontWeight: 800, color: TEAL, lineHeight: 1.1, margin: "4px 0 2px" }}>{val}</div>
      <div style={{ fontSize: 13, color: MUT, fontWeight: 600 }}>{label}</div>
      {sub && <div style={{ fontSize: 11, color: MUT, marginTop: 3, opacity: .85 }}>{sub}</div>}
    </div>
  );
  // Free-plan usage meter: show what's used vs. the cap, so the wall is never a surprise.
  const binsSub  = plan === "free" && bins != null && isFinite(planDef.maxBins)  ? bins + " of " + planDef.maxBins + " free"  : null;
  const itemsSub = plan === "free" && isFinite(planDef.maxItems) ? itemCount + " of " + planDef.maxItems + " free" : null;
  const action = (label, ico, onClick) => (
    <button onClick={onClick} style={{ flex: 1, minWidth: 150, background: "#fff", border: "1.5px solid " + LINE, borderRadius: 14, padding: "16px 12px", cursor: "pointer", textAlign: "center", fontWeight: 700, color: INK }}>
      <div style={{ fontSize: 26, marginBottom: 6 }}>{ico}</div>{label}
    </button>
  );

  return (
    <div style={wrap}>
      {/* Hero */}
      <div style={{ background: "linear-gradient(135deg," + TEAL + "," + TEAL_D + ")", borderRadius: 18, padding: "26px 24px", color: "#fff", marginBottom: 18 }}>
        <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: .4, color: "#bfe3dd" }}>🏠 BINTROVE</div>
        <h1 style={{ fontSize: "clamp(22px,4vw,30px)", margin: "6px 0 4px" }}>{guest ? org.name : firstName ? "Welcome back, " + firstName + "." : "Welcome to BinTrove."}</h1>
        <p style={{ margin: 0, color: "#d6ece8", fontSize: 15 }}>Find what's in every bin — without opening a single one.</p>
        <button onClick={() => goInventory && goInventory()} style={{ marginTop: 16, background: GOLD, color: INK, border: "none", padding: "11px 20px", borderRadius: 11, fontWeight: 800, cursor: "pointer" }}>Find something →</button>
      </div>

      {/* Onboarding ladder — the activation fix. Shows until the two core steps are done;
          printing is optional and skippable so people without a printer still finish. */}
      {!coreDone && (
        <div style={{ ...card, marginBottom: 18, borderColor: TEAL, borderWidth: 1.5 }}>
          <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 4 }}>Get set up in 3 steps</div>
          <div style={{ fontSize: 13.5, color: MUT, marginBottom: 14 }}>Takes about two minutes. You'll never have to dig through a bin again.</div>

          {[
            { done: step1, n: 1, title: "Take a photo of what's in one bin", body: "BinTrove lists what it sees. You check the list and name the bin.", cta: "📸 Take a photo", onClick: () => (openPhoto || add)?.(), optional: false },
            { done: step2, n: 2, title: "Add a couple more", body: "A handful of items is all it takes to start finding things by search.", cta: "➕ Add another", onClick: () => add && add(), optional: false },
            { done: labelDone, n: 3, title: "Print a QR label", body: "Optional — stick a label on a bin to scan it open later. No printer? Skip this.", cta: "🏷️ Print labels", onClick: () => { markLabel(); goInventory && goInventory(); }, optional: true, skip: markLabel },
          ].map((s) => (
            <div key={s.n} style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "11px 0", borderTop: s.n > 1 ? "1px solid " + LINE : "none" }}>
              <div style={{ flexShrink: 0, width: 26, height: 26, borderRadius: "50%", background: s.done ? TEAL : "#eef3f2", color: s.done ? "#fff" : MUT, display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 14 }}>{s.done ? "✓" : s.n}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 14.5, color: s.done ? MUT : INK, textDecoration: s.done ? "line-through" : "none" }}>{s.title}{s.optional && <span style={{ fontWeight: 600, fontSize: 11.5, color: MUT, marginLeft: 7, textDecoration: "none", display: "inline-block" }}>Optional</span>}</div>
                {!s.done && <div style={{ fontSize: 12.5, color: MUT, marginTop: 2, lineHeight: 1.45 }}>{s.body}</div>}
              </div>
              {!s.done && (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-end", flexShrink: 0 }}>
                  <button onClick={s.onClick} style={{ background: s.optional ? "#fff" : TEAL, color: s.optional ? TEAL : "#fff", border: s.optional ? "1.5px solid " + TEAL : "none", padding: "7px 13px", borderRadius: 9, fontWeight: 700, fontSize: 12.5, cursor: "pointer", whiteSpace: "nowrap" }}>{s.cta}</button>
                  {s.optional && s.skip && <button onClick={s.skip} style={{ background: "none", border: "none", color: MUT, fontSize: 11.5, cursor: "pointer", padding: 0 }}>Skip for now</button>}
                </div>
              )}
            </div>
          ))}

          {/* Non-destructive example of a finished bin, so a new user sees the goal. */}
          {itemCount === 0 && (
            <div style={{ marginTop: 14, border: "1.5px dashed " + LINE, borderRadius: 12, padding: 13, background: CREAM }}>
              <div style={{ fontSize: 11.5, fontWeight: 700, color: TEAL, letterSpacing: .3, marginBottom: 7 }}>EXAMPLE — THIS IS WHAT A BIN LOOKS LIKE</div>
              <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                <div style={{ width: 44, height: 44, borderRadius: 10, background: "#fff", border: "1px solid " + LINE, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 22, flexShrink: 0 }}>🎄</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>Holiday Decorations</div>
                  <div style={{ fontSize: 12.5, color: MUT }}>6 items · Garage, Shelf B · 🏷️ labeled</div>
                </div>
                <div style={{ fontSize: 26, flexShrink: 0 }}>📦</div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Quick actions */}
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
        {action("Add an item", "📸", () => add && add())}
        {action("Add a bin", "➕", () => (openAddBin || add)?.())}
        {action("Browse my bins", "🔎", () => goInventory && goInventory())}
      </div>

      <GarageBinCard orgId={orgId} itemCount={itemCount} guest={guest} />

      {/* Stats */}
      <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
        {stat(bins == null ? "…" : bins, "Bins", "📦", binsSub)}
        {stat(itemCount, "Items", "🏷️", itemsSub)}
        {stat((items || []).filter(i => i && (i.img || i.images?.length)).length, "With photos", "📷")}
      </div>

      {/* Share whole inventory — read-only link; the viral hook. Only once there's something to show.
          Making a public link is the owner's call, so people a home is shared with don't see it. */}
      {itemCount > 0 && !guest && (
        <div style={{ marginBottom: 22 }}>
          <button onClick={shareInventory} disabled={sharing} style={{ display: "inline-flex", alignItems: "center", gap: 7, background: "#fff", border: "1.5px solid " + TEAL, color: TEAL, borderRadius: 11, padding: "9px 16px", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}>
            {sharing ? "Preparing…" : "🔗 Share my inventory"}
          </button>
          <span style={{ fontSize: 12, color: MUT, marginLeft: 10 }}>Send family or a helper a read-only link — no account needed.</span>
          {shareMsg && <div style={{ marginTop: 8, fontSize: 12.5, color: TEAL, fontWeight: 600 }}>{shareMsg}</div>}
        </div>
      )}

      {/* Recent */}
      <div style={card}>
        <div style={{ fontWeight: 800, fontSize: 17, marginBottom: 12 }}>Recently added</div>
        {recent.length === 0 ? (
          <div style={{ color: MUT, fontSize: 15, lineHeight: 1.5 }}>
            Nothing here yet. Create your first bin, snap a photo of what's inside, and stick on a QR label — then you'll be able to find anything in seconds.
            <div style={{ marginTop: 12 }}>
              <button onClick={() => (openPhoto || add)?.()} style={{ background: TEAL, color: "#fff", border: "none", padding: "10px 18px", borderRadius: 10, fontWeight: 700, cursor: "pointer" }}>📸 Add your first item →</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: 10 }}>
            {recent.map((it, i) => {
              const c = itemCat("home", it.category);
              return (
                <div key={it.id || i} style={{ border: "1px solid " + LINE, borderRadius: 11, padding: "11px 13px" }}>
                  <div style={{ fontWeight: 700, fontSize: 14, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{it.name || "Untitled"}</div>
                  <div style={{ fontSize: 12.5, color: MUT, marginTop: 3 }}>{c ? c.icon + " " + c.label : "📦 Item"}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

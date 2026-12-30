// "Garage Sale Bin, coming soon. Want it?" — asks BinTrove owners whether they'd use it, before it is built.
// Nothing here sells, lists or charges. Answers are kept in feature_interest, once per home, so the count is
// homes and not taps. If that table isn't there or can't be read, the card stays hidden. The phone page has
// its own copy in src/public/app.html: keep the words the same.
import React, { useState, useEffect, useRef } from "react";
import { SB } from "./supabase.js";
import { readInterest, saveInterest } from "./bintrove-interest.js";

const GARAGE_MIN_ITEMS = 3; // the same point where the getting-started steps go away
// Homes that answered are remembered on this device, so no space is held for the card on later visits.
const doneKey = (orgId) => "bt_garage_done_" + orgId;
const isDone = (orgId) => { try { return localStorage.getItem(doneKey(orgId)) === "1"; } catch (e) { return false; } };
const markDone = (orgId) => { try { localStorage.setItem(doneKey(orgId), "1"); } catch (e) { /* private mode */ } };

export function GarageBinCard({ orgId, itemCount, guest }) {
  const [state, setState] = useState("loading"); // loading | hidden | ask | saving | thanks | failed
  const [unseen, setUnseen] = useState(false);
  const box = useRef(null);
  const ready = !!orgId && !guest && itemCount >= GARAGE_MIN_ITEMS;

  useEffect(() => {
    setState("loading");
    if (!ready || isDone(orgId)) return;
    let live = true;
    const tooSlow = setTimeout(() => { live = false; setState("hidden"); }, 3000); // no reply: close the space, and ignore a late one
    readInterest(SB, orgId).then((had) => {
      if (!live) return;
      clearTimeout(tooSlow);
      const answered = !!had && (had.includes("want") || had.includes("no"));
      if (answered) markDone(orgId);
      if (!had || answered) { setState("hidden"); return; }
      setState("ask");
      setUnseen(!had.includes("seen"));
    });
    return () => { live = false; clearTimeout(tooSlow); };
  }, [orgId, ready]);

  // The card can start below the screen, so "seen" waits until half of it has really been on screen.
  const showing = state !== "hidden" && state !== "loading";
  useEffect(() => {
    if (!showing || !unseen || !box.current || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((es) => {
      if (es.some((e) => e.intersectionRatio >= 0.5)) { io.disconnect(); setUnseen(false); saveInterest(SB, orgId, "seen"); }
    }, { threshold: 0.5 });
    io.observe(box.current);
    return () => io.disconnect();
  }, [showing, unseen, orgId]);

  const answer = async (a) => {
    setState("saving");
    const ok = await saveInterest(SB, orgId, a);
    if (ok) markDone(orgId);
    setState(!ok ? "failed" : a === "want" ? "thanks" : "hidden");
  };

  const loading = state === "loading"; // hold the card's exact space, so the page doesn't jump under someone's finger
  if (!ready || state === "hidden" || (loading && isDone(orgId))) return null;
  const busy = loading || state === "saving";
  return (
    <div ref={box} data-testid={loading ? "bt-garage-space" : "bt-garage"} aria-hidden={loading || undefined} style={{ background: "#FBF4E6", border: "1px solid #ecdcb6", borderRadius: 16, padding: "16px 18px", marginBottom: 18, color: "#163230" }}>
      <div style={{ visibility: loading ? "hidden" : "visible" }}>
      {state === "thanks" ? (
        <div role="status" style={{ fontSize: 14.5, fontWeight: 700 }}>Thanks! We counted your vote. If we build it, you'll see it here.</div>
      ) : (<>
        <div style={{ fontWeight: 800, fontSize: 16 }}>🪧 Garage Sale Bin, coming soon. Want it?</div>
        <div style={{ fontSize: 13.5, color: "#5d706d", lineHeight: 1.5, margin: "4px 0 12px" }}>Found things you don't need? Move them to a Garage Sale Bin. BinTrove would help write the listing and suggest a price, and you'd post it where you like. Tell us if you'd use it, so we know what to build next.</div>
        {state === "failed" && <div role="alert" style={{ marginBottom: 8, fontSize: 13, color: "#8a2a2a" }}>That didn't save. Please try again.</div>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <button onClick={() => answer("want")} disabled={busy} style={{ minHeight: 44, background: "#0F6E6B", color: "#fff", border: "none", borderRadius: 11, padding: "10px 20px", fontWeight: 800, fontSize: 14, cursor: "pointer" }}>Yes, I want it</button>
          <button onClick={() => answer("no")} disabled={busy} style={{ minHeight: 44, background: "none", color: "#5d706d", border: "none", padding: "10px 8px", fontWeight: 600, fontSize: 13.5, cursor: "pointer" }}>No thanks</button>
        </div>
      </>)}
      </div>
    </div>
  );
}

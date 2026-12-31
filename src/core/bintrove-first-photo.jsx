// BinTrove: the one-button first screen, and "What's inside?" after a bin is made.
// Scanning, checking the list and saving stay in inventory-page.jsx (BatchScanModal); this is only how it starts.
import React, { useState, useEffect, useRef } from "react";
import { SB } from "./supabase.js";
import { isInAppBrowser } from "./bintrove-signup.js";
import { noteStep, readReminder, askReminder, reminderLabel, dayWords } from "./bintrove-first-steps.js";

const TEAL = "#0F6E6B", TEAL_D = "#0A5450", INK = "#163230", MUT = "#4f625f";
const hasCamera = () => { try { return window.matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } };

export const bigButton = { display: "block", width: "100%", minHeight: 60, padding: "16px 18px", border: "none", borderRadius: 14, background: TEAL, color: "#fff", fontFamily: "inherit", fontSize: 19, fontWeight: 800, cursor: "pointer", boxShadow: "0 6px 18px rgba(15,110,107,.3)" };
export const linkButton = { background: "none", border: "none", padding: "11px 8px", minHeight: 44, color: TEAL_D, fontFamily: "inherit", fontSize: 15, fontWeight: 700, textDecoration: "underline", cursor: "pointer" };
const softButton = { minHeight: 46, padding: "10px 14px", border: "1.5px solid " + TEAL, borderRadius: 11, background: "#fff", color: TEAL_D, fontFamily: "inherit", fontSize: 15, fontWeight: 700, cursor: "pointer", flex: "1 1 180px" };

// Opens the camera or the photo library and hands back the photo. If nothing comes back, `stuck` turns on.
export function usePhotoInputs(orgId, onFile) {
  const cam = useRef(null), lib = useRef(null), timer = useRef(null);
  const [stuck, setStuck] = useState(false);
  useEffect(() => () => clearTimeout(timer.current), []);
  const open = (ref, step) => {
    noteStep(SB, orgId, step);
    clearTimeout(timer.current); timer.current = setTimeout(() => setStuck(true), 2500);
    ref.current?.click();
  };
  const got = e => {
    const f = e.target.files && e.target.files[0]; e.target.value = "";
    if (!f) return;
    clearTimeout(timer.current); setStuck(false);
    noteStep(SB, orgId, "photo_chosen"); onFile(f);
  };
  const inputs = <>
    <input ref={cam} data-testid="bt-first-camera" type="file" accept="image/*" capture="environment" hidden onChange={got} />
    {/* no "capture" here: with it, phones open the camera and skip the photo library */}
    <input ref={lib} data-testid="bt-first-library" type="file" accept="image/*" hidden onChange={got} />
  </>;
  return { inputs, stuck, camera: () => open(cam, "camera_opened"), practice: () => open(cam, "practice_opened"), library: () => open(lib, "library_opened") };
}

function Stuck({ show }) {
  if (!show) return null;
  return <div role="status" data-testid="bt-first-stuck" style={{ background: "#FFF8E8", border: "1px solid #E5C77A", borderRadius: 10, padding: "10px 12px", fontSize: 14, lineHeight: 1.45, color: "#6b4e00", margin: "12px 0 0" }}>
    No photo yet? Tap the button again, or choose a photo you already have.{isInAppBrowser(navigator.userAgent) ? " If the camera won't open inside this app, open bintrove.com in Safari or Chrome and sign in there." : ""}
  </div>;
}

export function RemindMe({ orgId, email }) {
  const [state, setState] = useState(null); // null: not offered
  useEffect(() => { let live = true; readReminder(SB, orgId).then(r => { if (live && r) setState(r.row ? (r.row.status === "waiting" ? { on: r.row.send_on } : null) : {}); }); return () => { live = false; }; }, [orgId]);
  if (!state) return null;
  if (state.on) return <div role="status" data-testid="bt-remind-set" style={{ flex: "1 1 100%", fontSize: 14.5, lineHeight: 1.45, fontWeight: 700, color: TEAL_D, overflowWrap: "anywhere" }}>✓ We'll send one email on {dayWords(state.on)}{email ? " to " + email : ""}.</div>;
  if (state.error) return <div role="status" style={{ flex: "1 1 100%", fontSize: 14, color: "#8a2a2a" }}>{state.error === "opted_out" ? "You've turned off emails from BinTrove, so we can't send a reminder." : "Couldn't set that reminder. Please try again later."}</div>;
  const ask = async () => { setState({ busy: true }); const r = await askReminder(SB, orgId); if (r.on) noteStep(SB, orgId, "reminder_asked"); setState(r); };
  return <button type="button" data-testid="bt-remind" style={softButton} disabled={state.busy} onClick={ask}>{state.busy ? "One moment…" : "✉️ " + reminderLabel()}</button>;
}

export function FirstPhotoStart({ orgId, email, binName, fresh, err, onFile, onType, onLeave }) {
  const { inputs, stuck, camera, practice, library } = usePhotoInputs(orgId, onFile);
  const phone = hasCamera();
  return (
    <div data-testid="bt-first-photo" style={{ textAlign: "center", color: INK }}>
      <div aria-hidden="true" style={{ fontSize: 52, lineHeight: 1, margin: "4px 0 12px" }}>📦</div>
      <h1 style={{ fontSize: "clamp(24px,6.6vw,32px)", lineHeight: 1.2, fontWeight: 800, margin: "0 0 8px", color: TEAL_D, overflowWrap: "anywhere" }}>{binName ? "What's inside " + binName + "?" : "Take a photo of what's in one bin"}</h1>
      <p style={{ fontSize: 16, lineHeight: 1.5, color: MUT, margin: "0 0 18px" }}>BinTrove lists the things it sees. You check the list{binName ? "" : ", name the bin"}, and you're done.</p>
      {err && <div role="alert" style={{ background: "#fff4f4", border: "1px solid #e0a0a0", borderRadius: 10, padding: "10px 12px", fontSize: 14, color: "#8a2a2a", marginBottom: 12, textAlign: "left" }}>{err}</div>}
      <button type="button" data-testid="bt-first-main" style={bigButton} onClick={phone ? camera : library}>{phone ? "📸 Take a photo" : "🖼 Choose a photo"}</button>
      <Stuck show={stuck} />
      {inputs}
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: 10, marginTop: 8 }}>
        {phone && <button type="button" data-testid="bt-first-choose" style={linkButton} onClick={library}>Choose a photo you have</button>}
        <button type="button" data-testid="bt-first-type" style={linkButton} onClick={onType}>Type it in instead</button>
      </div>
      {fresh && <div style={{ background: "#F3FBF9", border: "1px solid #BFE3DC", borderRadius: 14, padding: "14px 16px", marginTop: 14, textAlign: "left" }}>
        <div style={{ fontSize: 15.5, fontWeight: 800, color: TEAL_D, marginBottom: 3 }}>Not near your bins?</div>
        <div style={{ fontSize: 14, lineHeight: 1.45, color: MUT, marginBottom: 10 }}>{phone ? "Try it on something close by, like a kitchen drawer. You can undo it after." : "It's quickest on your phone: open bintrove.com there, sign in, and point the camera at a bin."}</div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {phone && <button type="button" data-testid="bt-first-practice" style={softButton} onClick={practice}>Try a drawer</button>}
          <RemindMe orgId={orgId} email={email} />
        </div>
      </div>}
      <button type="button" data-testid="bt-first-leave" style={{ ...linkButton, marginTop: 8, color: MUT, fontWeight: 600, fontSize: 14 }} onClick={onLeave}>{fresh ? "Look around first" : "Not now"}</button>
    </div>
  );
}

// Asked as soon as a bin is made, so it doesn't stay empty.
export function BinAsk({ orgId, bin, onFile, onNo }) {
  const { inputs, stuck, camera, library } = usePhotoInputs(orgId, onFile);
  const phone = hasCamera();
  useEffect(() => { noteStep(SB, orgId, "bin_ask_shown"); }, [orgId]);
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="bt-bin-ask-title" data-testid="bt-bin-ask" style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(10,30,28,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, overflowY: "auto" }}>
      <div style={{ background: "#fff", borderRadius: 18, padding: "24px 20px 14px", maxWidth: 420, width: "100%", textAlign: "center", color: INK }}>
        <h2 id="bt-bin-ask-title" style={{ fontSize: 24, lineHeight: 1.25, fontWeight: 800, margin: "0 0 8px", color: TEAL_D, overflowWrap: "anywhere" }}>{"What's inside " + bin.name + "?"}</h2>
        <p style={{ fontSize: 15.5, lineHeight: 1.5, color: MUT, margin: "0 0 16px" }}>One photo is all it takes. BinTrove lists what it sees, and you check it before anything is saved.</p>
        <button type="button" data-testid="bt-bin-ask-photo" style={bigButton} onClick={phone ? camera : library}>{phone ? "📸 Take a photo" : "🖼 Choose a photo"}</button>
        <Stuck show={stuck} />
        {inputs}
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", columnGap: 10, marginTop: 6 }}>
          {phone && <button type="button" style={linkButton} onClick={library}>Choose a photo you have</button>}
          <button type="button" data-testid="bt-bin-ask-no" style={{ ...linkButton, color: MUT, fontWeight: 600 }} onClick={() => { noteStep(SB, orgId, "bin_ask_no"); onNo(); }}>Not now</button>
        </div>
      </div>
    </div>
  );
}

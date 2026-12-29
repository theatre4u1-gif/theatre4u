// BinTrove "Close my account": the owner's own request on the Account page, and the screen a closed
// account sees at sign-in. The work happens in the close-home function on BinTrove's own project.
import React, { useState } from "react";
import { SB } from "./supabase.js";
import { SUPABASE_URL } from "./config.js";

const TEAL = "#0F6E6B", INK = "#163230", LINE = "#e7e2d7", MUT = "#5d706d", RED = "#b0493e";
const btn = { border: "none", padding: "12px 18px", borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer" };
const plain = { ...btn, background: "#fff", color: INK, border: "1.5px solid " + LINE };
const HELP = "Something went wrong. Please try again, or email hello@bintrove.com.";
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

async function ask(body) {
  try {
    const { data: { session } } = await SB.auth.getSession();
    const r = await fetch(SUPABASE_URL + "/functions/v1/close-home", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + (session?.access_token || "") },
      body: JSON.stringify(body),
    });
    const d = await r.json();
    return r.ok && d.ok ? d : { ok: false, message: d.message || HELP };
  } catch (e) { return { ok: false, message: HELP }; }
}

// A paid plan is canceled on closing; a Move pass isn't a subscription.
export function CloseAccount({ plan, onSignOut }) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [closed, setClosed] = useState(null); // the day everything is removed
  const ready = typed.trim().toUpperCase() === "CLOSE";
  const close = async () => {
    if (busy || !ready) return;
    setBusy(true); setErr("");
    const d = await ask({ action: "close", confirm: "CLOSE" });
    setBusy(false);
    if (d.ok) setClosed(d.removal_date); else setErr(d.message);
  };
  if (closed) return (
    <div role="status" data-testid="bt-closed-now" style={{ fontSize: 14, color: INK, lineHeight: 1.6 }}>
      <b>Your account is closed.</b> Everything will be permanently removed on {day(closed)}. Until then you can sign in and reopen it.
      <div><button onClick={onSignOut} style={{ ...plain, marginTop: 12 }}>Sign out</button></div>
    </div>
  );
  if (!open) return (
    <>
      <button onClick={() => setOpen(true)} style={{ background: "none", border: "none", padding: "8px 0", color: RED, fontSize: 13, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}>Close my account</button>
      <div style={{ fontSize: 12, color: MUT }}>Removes your bins, items and photos after a 29-day wait, in case you change your mind.</div>
    </>
  );
  return (
    <div data-testid="bt-close-panel" style={{ border: "1.5px solid " + RED, borderRadius: 12, padding: 16 }}>
      <div style={{ fontWeight: 800, fontSize: 16, color: INK }}>Close your account?</div>
      <ul style={{ margin: "10px 0 14px", paddingLeft: 20, fontSize: 14, color: INK, lineHeight: 1.6 }}>
        <li>Your bins, items and photos are hidden now and permanently removed in 29 days.</li>
        <li>You can sign in and reopen your account before then.</li>
        <li>Anyone you share your home with loses access, you leave homes shared with you, and public bin links stop working.</li>
        {["starter", "home", "home_plus"].includes(plan) && <li><b>Your paid plan is canceled today, and you lose the time left on it.</b> Reopening doesn't bring it back. If you bought a yearly plan in the last 30 days, email hello@bintrove.com first to ask for a refund.</li>}
      </ul>
      <div style={{ fontSize: 13, color: MUT, marginBottom: 12 }}>Want a copy of your list? Tap Export PDF in My Bins first.</div>
      <label htmlFor="bt-close-confirm" style={{ display: "block", fontSize: 13, fontWeight: 700, color: INK, marginBottom: 6 }}>Type CLOSE to confirm</label>
      <input id="bt-close-confirm" className="fi" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(e) => setTyped(e.target.value)} style={{ maxWidth: 220 }} />
      {err && <div role="alert" style={{ color: RED, fontSize: 13.5, fontWeight: 600, marginTop: 10 }}>{err}</div>}
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 14 }}>
        <button onClick={() => { setOpen(false); setTyped(""); setErr(""); }} disabled={busy} style={plain}>Keep my account</button>
        <button onClick={close} disabled={busy || !ready} style={{ ...btn, background: RED, color: "#fff", opacity: busy || !ready ? .5 : 1 }}>{busy ? "Closing…" : "Close my account"}</button>
      </div>
    </div>
  );
}

// Everything a closed account sees after signing in.
export function ClosedHome({ home, onSignOut }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const canReopen = home.account_status === "closed" && home.closed_by === "owner";
  const reopen = async () => {
    setBusy(true); setErr("");
    const d = await ask({ action: "reopen" });
    if (d.ok) { window.location.reload(); return; }
    setBusy(false); setErr(d.message);
  };
  return (
    <div data-testid="bt-closed-home" style={{ minHeight: "100vh", background: "#FBF4E6", display: "flex", alignItems: "center", justifyContent: "center", padding: 18, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" }}>
      <div style={{ background: "#fff", border: "1px solid " + LINE, borderRadius: 16, padding: 26, maxWidth: 440, width: "100%", color: INK, textAlign: "center" }}>
        <img src="/logo-bintrove.png" alt="BinTrove" style={{ height: 60 }} />
        <h1 style={{ fontSize: 24, margin: "14px 0 8px" }}>Your account is closed</h1>
        <p style={{ fontSize: 15, lineHeight: 1.6, color: MUT, margin: "0 0 18px" }}>
          {canReopen
            ? <>Your bins, items and photos are still here. They'll be permanently removed on <b style={{ color: INK }}>{home.deletion_scheduled_at ? day(home.deletion_scheduled_at) : "the date in your email"}</b>.</>
            : <>Email <a href="mailto:hello@bintrove.com" style={{ color: TEAL, fontWeight: 700 }}>hello@bintrove.com</a> if you need help.</>}
        </p>
        {err && <div role="alert" style={{ color: RED, fontSize: 14, fontWeight: 600, marginBottom: 12 }}>{err}</div>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
          {canReopen && <button onClick={reopen} disabled={busy} style={{ ...btn, background: TEAL, color: "#fff" }}>{busy ? "Reopening…" : "Reopen my account"}</button>}
          <button onClick={onSignOut} style={plain}>Sign out</button>
        </div>
      </div>
    </div>
  );
}

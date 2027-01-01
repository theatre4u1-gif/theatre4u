// BinTrove consumer sign-up / sign-in (home-inventory door).
// SEPARATE from the school AuthScreen/AuthOverlay — those are never edited.
// Only rendered when IS_BINTROVE (app.bintrove.com). Email/password only for v1
// (Google sign-in is a fast-follow). Creates the org as kind='home', home_plan='free'.
import React, { useState } from "react";
import { SB } from "./supabase.js";
import { EM } from "./messages.js";
import { CSS } from "./styles.js";
import { APP_NAME, APP_EMAIL, SUPABASE_URL, APPLE_SIGNIN_ENABLED } from "./config.js";
import { LegalModal } from "./ui.jsx";
import { TERMS_CONTENT, PRIVACY_CONTENT } from "./legal.js";
import { authErrKey } from "./helpers.js";
import { captureHomeInvite, inviteError, inviteLink } from "./home-sharing.js";
import { recordSignup, isInAppBrowser, isHolidayPath } from "./bintrove-signup.js";
import { photoLinkWaiting } from "./bintrove-first-steps.js";
import { BinTroveHolidayHeader, BinTroveHolidayMore } from "./bintrove-holiday.jsx";

// BinTrove palette (kept inline so it never depends on the school CSS vars).
const TEAL = "#0F6E6B", TEAL_D = "#0A5450", GOLD = "#D3A13C", INK = "#163230", CREAM = "#FBF4E6", LINE = "#e7e2d7";

// scanned: "bin" | "item" when a QR label brought them here. Labels are mostly scanned by the
// household that printed them, so those visits open on sign-in instead of sign-up.
// invite: what home_invite_info said about the household invite link that brought them here.
export function BinTroveAuthScreen({ onAuth, scanned = null, invite = null }) {
  const [mode, setMode] = useState(scanned || photoLinkWaiting() ? "login" : "signup"); // consumers land on sign-up; a label or the reminder email means they have an account
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [name, setName] = useState("");               // the person's name
  const [household, setHousehold] = useState("");      // optional household label
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);             // false, "confirm" (new account) or "reset" (forgot password)
  const [legal, setLegal] = useState(null);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const inApp = typeof navigator !== "undefined" && isInAppBrowser(navigator.userAgent);
  const holiday = typeof window !== "undefined" && isHolidayPath(window.location.pathname);
  const [collision, setCollision] = useState(false); // email already registered somewhere in the company

  const submit = async () => {
    setErr("");
    if (!email.trim()) { setErr("Please enter your email address."); return; }
    if (!pass) { setErr("Please enter a password."); return; }
    const em = email.trim().toLowerCase();
    if (mode === "signup") {
      if (!name.trim()) { setErr("Please enter your name."); return; }
      if (pass.length < 6) { setErr("Password must be at least 6 characters."); return; }
      if (!ageConfirmed) { setErr("Please confirm you are 18 or older."); return; }
      if (!termsAccepted) { setErr("Please agree to the Terms and Privacy Policy to continue."); return; }
    }
    setLoading(true);
    try {
      if (mode === "signup") {
        const homeName = household.trim() || (name.trim() ? name.trim() + "'s Home" : "My Home");
        const redirect = (typeof window !== "undefined" && window.location) ? window.location.origin : undefined;
        const { data, error } = await SB.auth.signUp({
          email: em, password: pass,
          options: { data: { org_name: homeName }, emailRedirectTo: redirect },
        });
        if (error) {
          if (error.message?.toLowerCase().includes("already registered") || error.message?.toLowerCase().includes("already exists")) {
            setErr(""); setCollision(true); setLoading(false); return;
          }
          throw error;
        }
        // Supabase anti-enumeration: duplicate signup → no error, empty identities array.
        if (data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
          setErr(""); setCollision(true); setLoading(false); return;
        }
        if (data.user) {
          // Create the HOME org. The caps trigger keys off kind='home'; home_plan='free'.
          // No temp_pro, no vertical, no state/ZIP — this is a household, not a school.
          await SB.from("orgs").upsert({
            id: data.user.id,
            name: homeName,
            email: em,
            director_name: name.trim() || null,
            type: "", phone: "", location: "", bio: "",
            kind: "home", home_plan: "free",
            vertical: "home", verticals_enabled: ["home"],
            org_type: "home", // audience for email/messaging branching — home accounts
            terms_accepted_at: new Date().toISOString(),
            terms_version: "2026-12",
          }, { onConflict: "id", ignoreDuplicates: false });
          // Source + ad-conversion tracking (fire-and-forget). With no session yet (email
          // confirmation on), app-root records it on the first sign-in instead.
          if (data.session) recordSignup(SB, data.user.id, "email");
          // Fire the welcome email + admin notice (same path as the school signup).
          // send-sequence-email resolves the BinTrove brand + home series from the org (org_type=home).
          try {
            fetch(`${SUPABASE_URL}/functions/v1/signup-notify`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ org_id: data.user.id, org_email: em, is_team_member: false }),
            }).catch(() => {}); // fire and forget — never block signup
          } catch (e) {}
          if (data.session) { if (typeof onAuth === "function") onAuth(data.user); }
          else { setDone("confirm"); }
        }
      } else {
        const { data, error } = await SB.auth.signInWithPassword({ email: em, password: pass });
        if (error) throw error;
        onAuth(data.user);
      }
    } catch (e) {
      const k = authErrKey(e.message);
      setErr(k ? EM[k].body : EM.generic.body);
    }
    setLoading(false);
  };

  // Keep any campaign tags on the copied link so the visit is still credited to its source.
  const copyLink = async () => {
    // An invite's secret has left the address, so put it back in the copy; a new browser needs it to join.
    const token = invite && captureHomeInvite();
    const link = token ? inviteLink(token, window.location.origin) : window.location.href;
    try { await navigator.clipboard.writeText(link); setLinkCopied(true); }
    catch (e) { window.prompt("Copy this link:", link); }
  };

  const oauthSignIn = async (provider) => {
    setErr("");
    try { sessionStorage.setItem("t4u_oauth_flow", "1"); } catch (e) {}
    const opts = provider === "google"
      ? { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } }
      : { redirectTo: window.location.origin };
    const { error } = await SB.auth.signInWithOAuth({ provider, options: opts });
    if (error) setErr("Couldn't start " + (provider === "google" ? "Google" : "Apple") + " sign-in. Please try again.");
    // On success the browser redirects to the provider; a brand-new user gets a home org
    // created automatically on return (see app-root's BinTrove no-org bootstrap).
  };

  const resetPass = async () => {
    if (!email) { setErr("Enter your email above first."); return; }
    try {
      const { error } = await SB.auth.resetPasswordForEmail(email.trim().toLowerCase(), { redirectTo: window.location.origin });
      if (error) throw error;
      setErr(""); setDone("reset");
    } catch (e) { setErr("Could not send the reset email. Try again."); }
  };

  const field = { width: "100%", padding: "13px 14px", fontSize: 16, border: "1.5px solid " + LINE, borderRadius: 11, background: "#fff", marginTop: 10, boxSizing: "border-box" };
  const wrap = { minHeight: "100vh", background: CREAM, display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", color: INK };
  const card = { width: "100%", maxWidth: 420, background: "#fff", border: "1px solid " + LINE, borderRadius: 18, padding: "28px 24px", boxShadow: "0 10px 40px rgba(15,110,107,.10)" };

  // Email comes first when signing up: Google's own screens led a new person away from the form.
  // Signing in keeps Google and Apple on top, for people who joined that way.
  const orLine = (
            <div style={{ display: "flex", alignItems: "center", gap: 12, margin: mode === "signup" ? "16px 0 12px" : "4px 0 6px" }}>
              <div style={{ flex: 1, height: 1, background: LINE }} />
              <span style={{ fontSize: 11, color: "#9aa29e", textTransform: "uppercase", letterSpacing: 1 }}>or</span>
              <div style={{ flex: 1, height: 1, background: LINE }} />
            </div>
  );
  const oauthButtons = !collision && !inApp && (
          <div style={{ marginTop: 6 }}>
            {mode === "signup" && orLine}
            <button onClick={() => oauthSignIn("google")} disabled={loading}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, background: "#fff", color: "#1f1f1f", border: "1.5px solid " + LINE, borderRadius: 11, padding: "12px", fontSize: 15, fontWeight: 600, cursor: loading ? "default" : "pointer", marginBottom: 10 }}>
              <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>
              Continue with Google
            </button>
            {APPLE_SIGNIN_ENABLED && (
            <button onClick={() => oauthSignIn("apple")} disabled={loading}
              style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center", gap: 10, background: "#000", color: "#fff", border: "1.5px solid #000", borderRadius: 11, padding: "12px", fontSize: 15, fontWeight: 600, cursor: loading ? "default" : "pointer", marginBottom: 10 }}>
              <svg width="16" height="18" viewBox="0 0 384 512" aria-hidden="true" fill="#fff"><path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/></svg>
              Continue with Apple
            </button>
            )}
            {mode === "login" && orLine}
          </div>
  );

  if (done) return (
    <><style>{CSS}</style>
      <div style={wrap}><div style={{ ...card, textAlign: "center" }}>
        <img src="/logo-bintrove.png" alt={APP_NAME} style={{ height: 56, marginBottom: 14 }} />
        <h2 style={{ margin: "0 0 8px", color: TEAL }}>Check your email</h2>
        <p style={{ color: "#5d706d", fontSize: 15 }}>{done === "reset"
          ? <>If <b>{email}</b> has a BinTrove account, a link to set a new password is on its way. Check your spam folder if you don't see it.</>
          : <>We sent a confirmation link to <b>{email}</b>. Click it to finish setting up your BinTrove account.</>}</p>
        <button onClick={() => { setDone(false); setMode("login"); }} style={{ marginTop: 14, background: "none", border: "none", color: TEAL, fontWeight: 700, cursor: "pointer" }}>Back to sign in</button>
      </div></div>
    </>
  );

  return (
    <><style>{CSS}</style>
      <style>{`
        .btl-row{display:flex;gap:16px;justify-content:center;align-items:center;flex-wrap:wrap;width:100%;margin-top:12px}
        .btl-card{order:1}
        .btl-a{order:2}
        .btl-b{order:3}
        .btl-side{width:250px;max-width:90%;height:auto;border-radius:14px;border:1px solid #e7e2d7;box-shadow:0 6px 22px rgba(15,110,107,.08);display:block}
        @media(min-width:1000px){.btl-a{order:1}.btl-card{order:2}.btl-b{order:3}}
      `}</style>
      <div style={{ minHeight: "100vh", background: CREAM, backgroundImage: "url(/bintrove-bg-pattern.jpg)", backgroundRepeat: "repeat", backgroundSize: "680px", padding: "28px 20px 52px", fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif", color: INK }}>
        <div style={{ maxWidth: 1040, margin: "0 auto", display: "flex", flexDirection: "column", alignItems: "center" }}>
        {mode === "signup" && (holiday ? <BinTroveHolidayHeader /> : <BinTroveHeader />)}
        <div className="btl-row">
        {mode === "signup" && !holiday && <img className="btl-side btl-a" src="/bintrove-ba-bins.jpg" alt="Before and after — every bin QR-labeled" loading="lazy" />}
        <div className="btl-card" id="bt-signup" style={card}>
          {mode === "login" && (
          <div style={{ textAlign: "center", marginBottom: 6 }}>
            <img src="/logo-bintrove.png" alt={APP_NAME} style={{ height: 58 }} />
            <div style={{ color: GOLD, fontWeight: 700, fontSize: 13, marginTop: 6 }}>Home storage, organized.</div>
          </div>
          )}
          <h2 style={{ textAlign: "center", margin: "14px 0 2px", fontSize: 22 }}>{mode === "signup" ? "Create your free account" : "Welcome back"}</h2>
          <p style={{ textAlign: "center", color: "#5d706d", fontSize: 14, margin: "0 0 10px" }}>
            {mode === "signup" ? "3 bins free forever. No credit card." : scanned ? "Sign in to open the " + scanned + " you scanned." : "Sign in to find what's in every bin."}
          </p>
          {invite && (
            <div data-testid="bt-invite-banner" style={{ background: "#F3FBF9", border: "1px solid #BFE3DC", borderRadius: 11, padding: "11px 14px", fontSize: 13.5, lineHeight: 1.5, color: INK, marginBottom: 14, overflowWrap: "anywhere" }}>
              {invite.ok
                ? <><b style={{ color: TEAL_D }}>{invite.owner || "Someone"} invited you to share {invite.home}.</b> {mode === "signup" ? "Create your free account to join, or sign in if you already have one." : "Sign in to join."}</>
                : invite.error === "used" ? <>This invite link has already been used. <b style={{ color: TEAL_D }}>If you're the one who joined, sign in to open the home.</b></>
                : inviteError(invite.error)}
            </div>
          )}
          {scanned && mode === "login" && (
            <div data-testid="bt-scan-note" style={{ margin: "0 0 14px", background: "#F3FBF9", border: "1px solid #BFE3DC", borderRadius: 11, padding: "11px 13px", fontSize: 13.5, lineHeight: 1.5, color: "#44534f" }}>
              <b style={{ color: TEAL_D }}>Not your {scanned}?</b> Only the household it belongs to can see {scanned === "bin" ? "what's inside. They can send you a share link to this bin." : "this item."}
            </div>
          )}

          {mode === "login" && oauthButtons}

          {mode === "signup" && (
            <input style={field} placeholder="Your name" value={name} onChange={e => setName(e.target.value)} />
          )}
          <input style={field} type="email" placeholder="you@email.com" value={email} onChange={e => { setEmail(e.target.value); if (collision) setCollision(false); }} />
          <input style={field} type="password" placeholder={mode === "signup" ? "Create a password (6+ characters)" : "Password"} value={pass} onChange={e => setPass(e.target.value)} onKeyDown={e => { if (e.key === "Enter") submit(); }} />
          {mode === "signup" && (
            <input style={field} placeholder="Household name (optional)" value={household} onChange={e => setHousehold(e.target.value)} />
          )}

          {mode === "signup" && (
            <div style={{ marginTop: 14, fontSize: 13, color: "#44534f" }}>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 8, cursor: "pointer" }}>
                <input type="checkbox" checked={ageConfirmed} onChange={e => setAgeConfirmed(e.target.checked)} style={{ marginTop: 2 }} />
                <span>I am 18 years of age or older.</span>
              </label>
              <label style={{ display: "flex", gap: 8, alignItems: "flex-start", cursor: "pointer" }}>
                <input type="checkbox" checked={termsAccepted} onChange={e => setTermsAccepted(e.target.checked)} style={{ marginTop: 2 }} />
                <span>I agree to the <a onClick={() => setLegal("terms")} style={{ color: TEAL, cursor: "pointer", textDecoration: "underline" }}>Terms</a> and <a onClick={() => setLegal("privacy")} style={{ color: TEAL, cursor: "pointer", textDecoration: "underline" }}>Privacy Policy</a>.</span>
              </label>
            </div>
          )}

          {err && <div style={{ marginTop: 12, background: "#fdecec", border: "1px solid #f3b4b4", color: "#9b2c2c", padding: "10px 12px", borderRadius: 10, fontSize: 14 }}>{err}</div>}

          {collision && (
            <div style={{ marginTop: 12, background: "#eef6f5", border: "1px solid " + TEAL, borderRadius: 12, padding: "14px 15px", fontSize: 14, color: INK, lineHeight: 1.55 }}>
              <div style={{ fontWeight: 700, color: TEAL_D, marginBottom: 6 }}>This email already has an account</div>
              <p style={{ margin: "0 0 12px" }}>
                BinTrove, Theatre4u, and ArtsTracker are one company and share a single login. Sign in with this email, or use a different one to create a separate BinTrove account.
              </p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button onClick={() => { setCollision(false); setErr(""); setPass(""); setMode("login"); }}
                  style={{ flex: "1 1 140px", background: TEAL, color: "#fff", border: "none", padding: "10px 12px", fontSize: 14, fontWeight: 700, borderRadius: 9, cursor: "pointer" }}>
                  Sign in instead
                </button>
                <button onClick={() => { setCollision(false); setErr(""); setEmail(""); }}
                  style={{ flex: "1 1 140px", background: "#fff", color: TEAL_D, border: "1.5px solid " + TEAL, padding: "10px 12px", fontSize: 14, fontWeight: 700, borderRadius: 9, cursor: "pointer" }}>
                  Use a different email
                </button>
              </div>
            </div>
          )}

          {!collision && (
          <button onClick={submit} disabled={loading} style={{ width: "100%", marginTop: 16, background: loading ? TEAL_D : TEAL, color: "#fff", border: "none", padding: "14px", fontSize: 16, fontWeight: 700, borderRadius: 11, cursor: loading ? "default" : "pointer" }}>
            {loading ? "One moment…" : (mode === "signup" ? "Start Free →" : "Sign In →")}
          </button>
          )}

          {mode === "signup" && oauthButtons}

          {inApp && !collision && (
            <div data-testid="bt-inapp-note" style={{ marginTop: 14, background: "#F3FBF9", border: "1px solid #BFE3DC", borderRadius: 11, padding: "11px 13px", fontSize: 13, lineHeight: 1.5, color: "#44534f" }}>
              Prefer to use Google or Apple? Open this page in Safari or Chrome instead.{" "}
              <button onClick={copyLink} style={{ background: "none", border: "none", padding: 0, font: "inherit", color: TEAL, fontWeight: 700, cursor: "pointer", textDecoration: "underline" }}>{linkCopied ? "Link copied" : "Copy the link"}</button>
            </div>
          )}

          {mode === "login" && (
            <div style={{ textAlign: "center", marginTop: 10 }}>
              <button onClick={resetPass} style={{ background: "none", border: "none", color: "#5d706d", fontSize: 13, cursor: "pointer", textDecoration: "underline" }}>Forgot password?</button>
            </div>
          )}

          <div style={{ textAlign: "center", marginTop: 16, fontSize: 14, color: "#5d706d" }}>
            {mode === "signup" ? "Already have an account? " : "New to BinTrove? "}
            <button onClick={() => { setErr(""); setMode(mode === "signup" ? "login" : "signup"); }} style={{ background: "none", border: "none", color: TEAL, fontWeight: 700, cursor: "pointer" }}>
              {mode === "signup" ? "Sign in" : "Create a free account"}
            </button>
          </div>

          <div style={{ textAlign: "center", marginTop: 14, fontSize: 12.5, color: "#7b8a86" }}>
            <a href="/blog/" style={{ color: TEAL, fontWeight: 600, textDecoration: "none" }}>Blog</a>
            <span style={{ margin: "0 7px", color: "#c9cfca" }}>·</span>
            <a href="/help-bintrove.html" style={{ color: TEAL, fontWeight: 600, textDecoration: "none" }}>Help</a>
            <span style={{ margin: "0 7px", color: "#c9cfca" }}>·</span>
            Questions? {APP_EMAIL}
          </div>
        </div>
        {mode === "signup" && !holiday && <img className="btl-side btl-b" src="/bintrove-ba-hero.jpg" alt="Scan a bin to see what's inside" loading="lazy" />}
        </div>
        {mode === "signup" && (holiday ? <BinTroveHolidayMore /> : <BinTroveChips />)}
        </div>
      </div>
      {legal === "terms" && <LegalModal title="Terms of Service" onClose={() => setLegal(null)}>{TERMS_CONTENT.map(([h, b]) => <div key={h} style={{ marginBottom: 16 }}><div style={{ fontWeight: 700, color: "#d4a843", marginBottom: 4, fontSize: 13 }}>{h}</div><div>{b}</div></div>)}</LegalModal>}
      {legal === "privacy" && <LegalModal title="Privacy Policy" onClose={() => setLegal(null)}>{PRIVACY_CONTENT.map(([h, b]) => <div key={h} style={{ marginBottom: 16 }}><div style={{ fontWeight: 700, color: "#d4a843", marginBottom: 4, fontSize: 13 }}>{h}</div><div>{b}</div></div>)}</LegalModal>}
    </>
  );
}

// Header shown ABOVE the flanked signup row for new visitors: brand + pitch.
function BinTroveHeader() {
  const TEALc = "#0F6E6B", GOLDc = "#D3A13C", MUTc = "#5d706d", INKc = "#163230";
  return (
    <div style={{ textAlign: "center", marginBottom: 2 }}>
      <img src="/logo-bintrove.png" alt="BinTrove" style={{ height: 92 }} />
      <div style={{ color: GOLDc, fontWeight: 700, fontSize: 13, marginTop: 6 }}>Home storage, organized.</div>
      <h1 style={{ fontSize: 30, fontWeight: 800, letterSpacing: "-.02em", color: INKc, margin: "14px auto 0", maxWidth: 640, lineHeight: 1.15 }}>
        Know what's in <span style={{ color: TEALc }}>every bin</span> — without opening a single one.
      </h1>
      <p style={{ color: MUTc, fontSize: 16, maxWidth: 560, margin: "10px auto 0", lineHeight: 1.5 }}>
        Snap a photo, print a QR label, and scan any bin to see everything inside. Garage, closet, attic, or a whole move.
      </p>
    </div>
  );
}

// Trust chips shown below the flanked signup row.
function BinTroveChips() {
  const chip = { color: "#5d706d", fontSize: 13.5, fontWeight: 600 };
  return (
    <div style={{ display: "flex", gap: 18, flexWrap: "wrap", justifyContent: "center", margin: "18px auto 0" }}>
      <span style={chip}>&#10003; 3 bins free forever</span>
      <span style={chip}>&#10003; No credit card</span>
      <span style={chip}>&#10003; Set up in minutes</span>
    </div>
  );
}

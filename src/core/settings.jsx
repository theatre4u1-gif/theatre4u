// SETTINGS — extracted from App.jsx (modularization).
// Components: TeamSettings, QRPrivacySettings, SelfServiceDeleteAccount,
// CustomCategoriesManager, Settings (+ ROLES, ROLE_MAP). Only Settings is
// rendered by App.jsx; the rest are module-internal.
import React, { useState, useEffect, useCallback } from "react";
import { SB, callEdgeFn } from "./supabase.js";
import { EM } from "./messages.js";
import { Ic } from "./icons.jsx";
import { UpgradePlans, AccountInvoices } from "./billing.jsx";
import { isAdminEmail, APP_NAME, APP_EMAIL, APP_HOST } from "./config.js";
import { setCustomCats } from "./inventory.js";
import { VERTICALS_LIST, getCats } from "../lib/verticals.js";
import { PLANS_DEF } from "./plans.js";
import { QR } from "./qr.js";
import { JOIN_CODE_MONTHS, joinCodeExpiry, joinCodeState, joinCodeDate } from "../lib/join-code.js";
import { BG, usp } from "../lib/backgrounds.js";
import { US_STATES, STATE_NAMES, geocodeLocation } from "../lib/geo.js";

// ══════════════════════════════════════════════════════════════════════════════
// TEAM SETTINGS — Org member management with backstage roles
// ══════════════════════════════════════════════════════════════════════════════
const ROLES = [
  { id: "stage_manager", label: "Stage Manager", icon: "📋", desc: "Add, edit, delete items · Funding Tracker · Backstage Exchange · Community" },
  { id: "crew",          label: "Crew",          icon: "🔧", desc: "Add items with photos · Check items out and in · Can't edit or delete" },
  { id: "house",         label: "House",         icon: "🎟", desc: "View and look up items only" },
];
const ROLE_MAP = Object.fromEntries(ROLES.map(r => [r.id, r]));

// Owner-only: hand this program to another account. Runs through the secure
// transfer_program_owner RPC (checks the caller is the owner/facilitator/admin server-side).
function TransferOwnership({ orgId, orgName }) {
  const [open, setOpen]   = useState(false);
  const [email, setEmail] = useState("");
  const [keepDir, setKeepDir] = useState(true);
  const [busy, setBusy]   = useState(false);
  const [msg, setMsg]     = useState("");
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 6000); };

  const doTransfer = async () => {
    const to = email.trim().toLowerCase();
    if (!to) { flash("Enter the new owner's email"); return; }
    if (!confirm(`Transfer ownership of "${orgName}" to ${to}?\n\nThey become the owner with full control. ` +
      (keepDir ? "You will stay on as a Director." : "You will lose access to this program.") +
      `\n\nTo undo, the new owner would have to transfer it back.`)) return;
    setBusy(true);
    const { data, error } = await SB.rpc("transfer_program_owner", {
      p_org_id: orgId, p_new_owner_email: to, p_keep_previous_as_director: keepDir });
    setBusy(false);
    if (error) {
      const m = /no_account/.test(error.message) ? "No account found for that email. Ask them to sign up first, then transfer."
        : /already_owner/.test(error.message) ? "That person already owns this program."
        : /not_authorized/.test(error.message) ? "You do not have permission to transfer this program."
        : "Transfer failed: " + error.message;
      flash(m); return;
    }
    flash("✓ Ownership transferred to " + to + (keepDir ? ". You remain a Director." : ". You no longer have access; reloading…"));
    if (!keepDir) { setTimeout(() => window.location.reload(), 1800); }
    else { setOpen(false); setEmail(""); }
  };

  return (
    <div className="card card-p">
      <div className="sh">
        <h2>Transfer Ownership</h2>
        <p>Hand this program to another {APP_NAME} account, for when a new teacher takes over. The new owner must already have an account.</p>
      </div>
      {!open
        ? <button className="btn btn-o" style={{ marginTop: 8 }} onClick={() => setOpen(true)}>Transfer this program…</button>
        : <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12, maxWidth: 460 }}>
            <div className="fg">
              <label className="fl">New owner's account email</label>
              <input className="fi" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="successor@school.edu" />
            </div>
            <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--muted)" }}>
              <input type="checkbox" checked={keepDir} onChange={e => setKeepDir(e.target.checked)} />
              Keep me on as a Director after the transfer
            </label>
            {msg && <div style={{ fontSize: 13, fontWeight: 600, color: msg.startsWith("✓") ? "var(--green,#1a7f37)" : "var(--red,#c0392b)" }}>{msg}</div>}
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn btn-o" onClick={() => { setOpen(false); setEmail(""); }} disabled={busy}>Cancel</button>
              <button className="btn btn-g" onClick={doTransfer} disabled={busy || !email.trim()}>{busy ? "Transferring…" : "Transfer ownership →"}</button>
            </div>
          </div>}
      {!open && msg && <div style={{ marginTop: 8, fontSize: 13, fontWeight: 600, color: msg.startsWith("✓") ? "var(--green,#1a7f37)" : "var(--red,#c0392b)" }}>{msg}</div>}
    </div>
  );
}

function TeamSettings({ userId, orgName, plan, org }) {
  const [members,  setMembers]  = useState([]);
  const [invites,  setInvites]  = useState([]);
  const [codeRow,  setCodeRow]  = useState(null); // newest join code for this program, live or expired
  const [codeBusy, setCodeBusy] = useState(false);
  const [loading,  setLoading]  = useState(true);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole,  setInviteRole]  = useState("crew");
  const [inviteVertical, setInviteVertical] = useState(""); // "" = whole school (all departments); else a specific department
  const [sending,  setSending]  = useState(false);
  const [msg,      setMsg]      = useState("");
  const [showCode, setShowCode] = useState(false);
  const [qrUrl,    setQrUrl]    = useState(null);

  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(""), 3500); };

  // Departments this school has open (ArtsTracker multi-department). When there are
  // 2+, a team member can be assigned to one department (they then see only that
  // department's inventory) or left school-wide. Labels honor the account's renames.
  const enabledDepts = ((org?.verticals_enabled)||[]).filter(Boolean);
  const multiDept = enabledDepts.length > 1;
  const vLabel = (vid) => (org?.vertical_labels?.[vid]?.label) || (VERTICALS_LIST.find(x=>x.id===vid)||{}).label || vid;
  const vIcon  = (vid) => (org?.vertical_labels?.[vid]?.icon)  || (VERTICALS_LIST.find(x=>x.id===vid)||{}).icon  || "📁";

  const codeState = codeRow ? joinCodeState(codeRow.expires_at) : null;
  const codeEnds  = joinCodeDate(codeRow?.expires_at);
  const joinCode  = codeRow && codeState !== "expired" ? codeRow.join_code : null; // only a code that still works
  const inviteUrl = joinCode ? `https://${APP_HOST}/invite.html?code=${joinCode}` : null;

  // Generate a QR image for the join link whenever the code is available.
  // Retries a few times — the QR generator loads from a CDN and can fail the
  // first time; if it never succeeds we just fall back to the code + link.
  useEffect(() => {
    if (!joinCode) { setQrUrl(null); return; }
    let cancelled = false;
    (async () => {
      for (let attempt = 0; attempt < 4 && !cancelled; attempt++) {
        const url = await QR.toDataURL(inviteUrl, 240);
        if (cancelled) return;
        if (url) { setQrUrl(url); return; }
        await new Promise(r => setTimeout(r, 700));
      }
    })();
    return () => { cancelled = true; };
  }, [joinCode]); // eslint-disable-line

  // Open a print-ready sheet for posting in the costume room. Includes the QR if
  // it generated; otherwise prints the code + link so the sheet is still usable.
  const printQR = () => {
    const w = window.open("", "_blank");
    if (!w) return;
    const qrBlock = qrUrl
      ? `<p style="font-size:15px;color:#555;margin:0 0 24px">Scan with your phone camera to sign up as crew.</p>
         <img src="${qrUrl}" width="300" height="300" style="display:block;margin:0 auto"/>`
      : `<p style="font-size:15px;color:#555;margin:0 0 24px">Open the web address below on your phone or computer to sign up as crew.</p>`;
    w.document.write(`<!DOCTYPE html><html><head><title>Join ${orgName} on ${APP_NAME}</title></head>
      <body style="font-family:Arial,sans-serif;text-align:center;padding:48px 24px;color:#1a1200">
        <div style="font-size:13px;font-weight:700;letter-spacing:2px;text-transform:uppercase;color:#d4a843">${APP_NAME}</div>
        <h1 style="font-size:26px;margin:10px 0 4px">Join the ${orgName} team</h1>
        ${qrBlock}
        <p style="font-size:22px;font-weight:800;letter-spacing:4px;margin:18px 0 2px">${joinCode}</p>
        <p style="font-size:13px;color:#888;margin:0">Or visit ${APP_HOST}/invite.html?code=${joinCode}</p>
        ${codeEnds ? `<p style="font-size:13px;color:#555;margin:14px 0 0">This code works through ${codeEnds}. After that, ask your director for a new one.</p>` : ""}
      </body></html>`);
    w.document.close();
    setTimeout(() => w.print(), 300);
  };

  // Load team
  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    const [{ data: mData }, { data: iData }] = await Promise.all([
      SB.from("org_members").select("*").eq("org_id", userId).order("created_at"),
      SB.from("org_invites").select("*").eq("org_id", userId)
        .is("accepted_at", null).order("created_at", { ascending: false }),
    ]);
    setMembers(mData || []);
    // Find existing join code invite
    const code = (iData || []).find(i => i.invite_type === "code");
    setCodeRow(code || null);
    setInvites((iData || []).filter(i => i.invite_type === "email"));
    setLoading(false);
  }, [userId]);

  useEffect(() => { load(); }, [load]);

  // Create a join code. Any earlier code for this program stops working, so only
  // one code is ever live. People who already joined are not affected.
  const createJoinCode = async () => {
    if (joinCode && !confirm("Create a new join code?\n\nThe current code, its link and any printed QR sheets will stop working right away. People already on your team stay on it.")) return;
    setCodeBusy(true);
    // DB trigger generates join_code and caps how long it can last
    const { data, error } = await SB.from("org_invites").insert({
      org_id: userId,
      role: "crew",
      invite_type: "code",
      is_permanent: true, // reusable by many people until expires_at
      expires_at: joinCodeExpiry().toISOString(),
    }).select().single();
    if (error || !data?.join_code) {
      setCodeBusy(false);
      flash("❌ Could not create a join code. Try again.");
      return;
    }
    const { error: retireErr } = await SB.from("org_invites")
      .update({ expires_at: new Date().toISOString(), is_permanent: false })
      .eq("org_id", userId).eq("invite_type", "code").neq("id", data.id)
      .is("accepted_at", null);
    setCodeRow(data);
    setShowCode(true);
    setCodeBusy(false);
    flash(retireErr ? "❌ New code made, but the old one may still work. Try again." : "✓ New join code created");
  };

  // Send email invite
  const sendInvite = async () => {
    if (!inviteEmail.trim()) return;
    setSending(true);
    // Step 1: Insert the invite row
    const { data, error } = await SB.from("org_invites").insert({
      org_id: userId,
      email: inviteEmail.trim().toLowerCase(),
      role: inviteRole,
      vertical: (multiDept && inviteVertical) ? inviteVertical : null,
      invite_type: "email",
    }).select().single();
    if (error || !data) {
      flash("❌ " + EM.sendInvite.body);
      setSending(false);
      return;
    }
    setInvites(p => [data, ...p]);
    setInviteEmail("");
    // Step 2: Call edge function to send the email
    try {
      const { data: { session } } = await SB.auth.getSession();
      const res = await fetch(
        "https://ldmmphwivnnboyhlxipl.supabase.co/functions/v1/team-invite",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": "Bearer " + session?.access_token,
          },
          body: JSON.stringify({ invite_id: data.id }),
        }
      );
      const result = await res.json();
      if (result.email_sent) {
        flash("✓ Invite email sent to " + data.email);
      } else {
        flash("✓ Invite saved — copy the link below to share manually");
      }
    } catch {
      flash("✓ Invite saved — copy the link below to share manually");
    }
    setSending(false);
  };

  // Remove a member
  const removeMember = async (memberId, name) => {
    if (!confirm(`Remove ${name} from your team?`)) return;
    await SB.from("org_members").delete().eq("id", memberId);
    setMembers(p => p.filter(m => m.id !== memberId));
    flash("✓ Removed from team");
  };

  // Cancel a pending invite
  const cancelInvite = async (inviteId) => {
    await SB.from("org_invites").delete().eq("id", inviteId);
    setInvites(p => p.filter(i => i.id !== inviteId));
    flash("✓ Invite cancelled");
  };

  // Change a member's department (vertical). "" = whole school (all departments).
  const changeVertical = async (memberId, newVertical) => {
    const v = newVertical || null;
    await SB.from("org_members").update({ vertical: v }).eq("id", memberId);
    setMembers(p => p.map(m => m.id === memberId ? { ...m, vertical: v } : m));
    flash("✓ Department updated");
  };

  // Change a member's role
  const changeRole = async (memberId, newRole) => {
    await SB.from("org_members").update({ role: newRole }).eq("id", memberId);
    setMembers(p => p.map(m => m.id === memberId ? { ...m, role: newRole } : m));
    flash("✓ Role updated");
  };

  const joinUrl = joinCode ? `${APP_HOST}/invite.html?code=${joinCode}` : null;

  return (
    <div className="card card-p" style={{ marginBottom: 20 }}>
      <div className="sh">
        <h2>🎭 Your Backstage Team</h2>
        <p>Invite people to help manage your inventory. Each role has different access levels.</p>
      </div>

      {/* Role legend */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 20 }}>
        {[{ id: "director", label: "Director", icon: "🎬", desc: "Full access — that's you" }, ...ROLES].map(r => (
          <div key={r.id} style={{ background: "var(--parch)", border: "1px solid var(--border)",
            borderRadius: 10, padding: "8px 12px", minWidth: 160 }}>
            <div style={{ fontWeight: 700, fontSize: 13, marginBottom: 2 }}>{r.icon} {r.label}</div>
            <div style={{ fontSize: 11, color: "var(--faint)", lineHeight: 1.4 }}>{r.desc}</div>
          </div>
        ))}
      </div>

      {/* Current members */}
      {loading ? (
        <div style={{ color: "var(--faint)", fontSize: 13, padding: "12px 0" }}>Loading team…</div>
      ) : members.length > 0 ? (
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1,
            color: "var(--faint)", marginBottom: 8 }}>Current Team</div>
          {members.map(m => {
            const r = ROLE_MAP[m.role] || { label: m.role, icon: "👤" };
            return (
              <div key={m.id} style={{ display: "flex", alignItems: "center", gap: 10,
                padding: "9px 0", borderBottom: "1px solid var(--bd)" }}>
                <div style={{ width: 34, height: 34, borderRadius: "50%", background: "var(--parch)",
                  display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16,
                  flexShrink: 0 }}>{r.icon}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 13 }}>{m.email}</div>
                  <div style={{ fontSize: 11, color: "var(--faint)" }}>
                    {multiDept && <><strong style={{color:"var(--muted)"}}>{m.vertical ? (vIcon(m.vertical)+" "+vLabel(m.vertical)) : "🏫 Whole school"}</strong> · </>}
                    Joined {new Date(m.joined_at).toLocaleDateString()}
                  </div>
                </div>
                {multiDept && (
                  <select value={m.vertical || ""} onChange={e => changeVertical(m.id, e.target.value)}
                    title="Department this member manages (controls which inventory they see)"
                    style={{ background: "var(--parch)", border: "1px solid var(--bd)", borderRadius: 6,
                      padding: "4px 8px", color: "var(--text)", fontSize: 12, fontFamily: "inherit" }}>
                    <option value="">🏫 Whole school</option>
                    {enabledDepts.map(v => <option key={v} value={v}>{vIcon(v)} {vLabel(v)}</option>)}
                  </select>
                )}
                <select value={m.role} onChange={e => changeRole(m.id, e.target.value)}
                  style={{ background: "var(--parch)", border: "1px solid var(--bd)", borderRadius: 6,
                    padding: "4px 8px", color: "var(--text)", fontSize: 12, fontFamily: "inherit" }}>
                  {[{ id: "director", label: "Co-Director", icon: "🎬" }, ...ROLES].map(ro => <option key={ro.id} value={ro.id}>{ro.icon} {ro.label}</option>)}
                </select>
                <button onClick={() => removeMember(m.id, m.email)}
                  style={{ background: "none", border: "none", color: "var(--faint)", cursor: "pointer",
                    fontSize: 18, lineHeight: 1, padding: "0 4px" }} title="Remove">×</button>
              </div>
            );
          })}
        </div>
      ) : (
        <div style={{ color: "var(--faint)", fontSize: 13, marginBottom: 20, fontStyle: "italic" }}>
          No team members yet — invite someone below.
        </div>
      )}

      {/* Pending invites */}
      {invites.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1,
            color: "var(--faint)", marginBottom: 8 }}>Pending Invites</div>
          {invites.map(inv => (
            <div key={inv.id} style={{ display: "flex", alignItems: "center", gap: 10,
              padding: "8px 0", borderBottom: "1px solid var(--bd)" }}>
              <div style={{ fontSize: 15 }}>✉️</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{inv.email}</div>
                <div style={{ fontSize: 11, color: "var(--faint)" }}>
                  {ROLE_MAP[inv.role]?.label || inv.role}{multiDept && <> · {inv.vertical ? (vIcon(inv.vertical)+" "+vLabel(inv.vertical)) : "🏫 Whole school"}</>} · Expires {new Date(inv.expires_at).toLocaleDateString()}
                </div>
              </div>
              <button onClick={() => {
                const url = `https://${APP_HOST}/invite.html?token=${inv.token}`;
                if (navigator.clipboard?.writeText) {
                  navigator.clipboard.writeText(url)
                    .then(() => flash("✓ Invite link copied!"))
                    .catch(() => { prompt("Copy this link:", url); });
                } else { prompt("Copy this link:", url); }
              }} style={{ background: "var(--parch)", border: "1px solid var(--bd)", borderRadius: 6,
                color: "var(--muted)", padding: "4px 10px", cursor: "pointer", fontSize: 11,
                fontFamily: "inherit" }}>Copy Link</button>
              <button onClick={() => cancelInvite(inv.id)}
                style={{ background: "none", border: "none", color: "var(--faint)", cursor: "pointer",
                  fontSize: 18, lineHeight: 1, padding: "0 4px" }}>×</button>
            </div>
          ))}
        </div>
      )}

      {/* Invite by email */}
      <div style={{ marginBottom: 20 }}>
        <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1,
          color: "var(--faint)", marginBottom: 8 }}>Invite by Email</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <input className="fi" value={inviteEmail} onChange={e => setInviteEmail(e.target.value)}
            placeholder="colleague@school.edu" type="email"
            onKeyDown={e => e.key === "Enter" && sendInvite()}
            style={{ flex: "1 1 200px", minWidth: 0 }}/>
          <select value={inviteRole} onChange={e => setInviteRole(e.target.value)}
            className="fs" style={{ flex: "0 0 auto", minWidth: 130 }}>
            {[{ id: "director", label: "Co-Director", icon: "🎬" }, ...ROLES].map(r => <option key={r.id} value={r.id}>{r.icon} {r.label}</option>)}
          </select>
          {multiDept && (
            <select value={inviteVertical} onChange={e => setInviteVertical(e.target.value)}
              className="fs" style={{ flex: "0 0 auto", minWidth: 150 }} title="Which department this person manages">
              <option value="">🏫 Whole school</option>
              {enabledDepts.map(v => <option key={v} value={v}>{vIcon(v)} {vLabel(v)}</option>)}
            </select>
          )}
          <button className="btn bp" onClick={sendInvite} disabled={sending || !inviteEmail.trim()}
            style={{ whiteSpace: "nowrap" }}>
            {sending ? "Sending…" : "Send Invite"}
          </button>
        </div>
        {inviteEmail && (
          <div style={{ fontSize: 11, color: "var(--faint)", marginTop: 6 }}>
            They'll get a link to join your team at <strong>{orgName}</strong> as <strong>{ROLE_MAP[inviteRole]?.label || (inviteRole === "director" ? "Co-Director" : inviteRole)}</strong>
            {multiDept && (inviteVertical
              ? <> for <strong>{vLabel(inviteVertical)}</strong> only — they'll see only that department's inventory.</>
              : <> with access to <strong>all departments</strong>.</>)}
            {!multiDept && <>.</>}
          </div>
        )}
      </div>

      {/* Join code */}
      <div>
        <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 1,
          color: "var(--faint)", marginBottom: 8 }}>Join Code — For Groups & Students</div>
        <div style={{ display:"flex", gap:8, alignItems:"flex-start", background:"rgba(212,168,67,.08)", border:"1px solid rgba(212,168,67,.3)", borderRadius:8, padding:"9px 12px", marginBottom:12, fontSize:12, color:"var(--muted)", lineHeight:1.5 }}>
          <span style={{ fontSize:15, lineHeight:1 }}>💡</span>
          <span>By default, team members and students can add inventory and photos right away. If you'd rather review student photos before they appear, turn on approval under <strong>Settings → Student &amp; Team Uploads</strong>. You'll get an email and a badge when something is waiting.</span>
        </div>
        {!loading && !codeRow && (
          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 10, lineHeight: 1.5 }}>
            A join code lasts {JOIN_CODE_MONTHS} months. After that, you create a new one here.
          </div>
        )}
        {codeState === "expired" && (
          <div role="status" style={{ background: "rgba(194,24,91,.08)", border: "1px solid rgba(194,24,91,.35)", borderRadius: 8,
            padding: "10px 12px", marginBottom: 12, fontSize: 13, color: "var(--text)", lineHeight: 1.5 }}>
            <strong>Your join code stopped working on {codeEnds}.</strong> Create a new one to add more people, then
            replace any printed QR sheets. Everyone already on your team stays on it.
          </div>
        )}
        {codeState === "soon" && (
          <div role="status" style={{ background: "rgba(212,168,67,.12)", border: "1px solid rgba(212,168,67,.5)", borderRadius: 8,
            padding: "10px 12px", marginBottom: 12, fontSize: 13, color: "var(--text)", lineHeight: 1.5 }}>
            <strong>Your join code stops working after {codeEnds}.</strong> If more people still need to join, create a new
            code and replace any printed QR sheets.
          </div>
        )}
        {!joinCode ? (
          <button className="btn bs" onClick={createJoinCode} disabled={loading || codeBusy}>
            🔑 {codeBusy ? "Creating…" : codeRow ? "Create New Join Code" : "Create Join Code"}
          </button>
        ) : !showCode ? (
          <button className="btn bs" onClick={() => setShowCode(true)}>
            🔑 Show Join Code
          </button>
        ) : (
          <div style={{ background: "var(--parch)", border: "1px solid var(--bd)", borderRadius: 12,
            padding: "16px 20px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
              {qrUrl && (
                <div style={{ textAlign: "center" }}>
                  <img src={qrUrl} alt="Join QR code" width={108} height={108}
                    style={{ display: "block", borderRadius: 8, background: "#fff", padding: 4 }}/>
                  <div style={{ fontSize: 10, color: "var(--faint)", marginTop: 3 }}>Scan to join</div>
                </div>
              )}
              <div>
                <div style={{ fontSize: 11, color: "var(--faint)", marginBottom: 4 }}>Share this code</div>
                <div style={{ fontFamily: "monospace", fontSize: 28, fontWeight: 900,
                  letterSpacing: 4, color: "var(--goldink)" }}>{joinCode}</div>
              </div>
              <div style={{ flex: 1, minWidth: 160 }}>
                <div style={{ fontSize: 11, color: "var(--faint)", marginBottom: 4 }}>Or share this link</div>
                <div style={{ fontSize: 12, color: "var(--muted)", wordBreak: "break-all" }}>
                  {APP_HOST}/invite.html?code={joinCode}
                </div>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <button className="btn bs bsm" onClick={() => {
                  navigator.clipboard?.writeText(inviteUrl)
                    .then(() => flash("✓ Link copied to clipboard!"))
                    .catch(() => flash("✓ Link: " + inviteUrl));
                  flash("✓ Link copied!");
                }}>Copy Link</button>
                <button className="btn bs bsm" onClick={printQR}>🖨 Print {qrUrl ? "QR" : "Code"}</button>
                <button className="btn bs bsm" onClick={createJoinCode} disabled={codeBusy}>{codeBusy ? "Creating…" : "Create New Code"}</button>
              </div>
            </div>
            <div style={{ fontSize: 11, color: "var(--faint)", marginTop: 12, lineHeight: 1.5 }}>
              Anyone with this code joins as <strong>Crew</strong> — they can add items, but not edit or delete them. To give someone more access, change their role above.
              Post it in your costume room or send it to your team.
              {codeEnds && <> <strong>This code works through {codeEnds}.</strong> Join codes last up to {JOIN_CODE_MONTHS} months; after that, create a new one here.</>}
            </div>
          </div>
        )}
      </div>

      {msg && (
        <div style={{
          position: "fixed", bottom: 24, left: "50%", transform: "translateX(-50%)",
          zIndex: 9999, background: msg.startsWith("❌") ? "#7f1d1d" : "#14532d",
          color: "#fff", padding: "10px 22px", borderRadius: 10,
          fontSize: 14, fontWeight: 700, boxShadow: "0 4px 20px rgba(0,0,0,.35)",
          whiteSpace: "nowrap", pointerEvents: "none",
        }}>
          {msg}
        </div>
      )}
    </div>
  );
}



// ── QR Code Privacy Settings ─────────────────────────────────────────────────
function QRPrivacySettings({ org, setOrg, userId }) {
  const [saving, setSaving] = useState(false);
  const [saved,  setSaved]  = useState(false);

  const privacy       = org?.qr_privacy       ?? "contact";
  const contactFields = org?.qr_contact_fields ?? ["name","email"];

  const togglePrivacy = async (val) => {
    setSaving(true);
    const { error } = await SB.from("orgs").update({ qr_privacy: val }).eq("id", userId);
    if (!error) setOrg(p => ({ ...p, qr_privacy: val }));
    setSaving(false);
  };

  const toggleField = async (field) => {
    const current = Array.isArray(contactFields) ? contactFields : ["name","email"];
    const next    = current.includes(field) ? current.filter(f => f !== field) : [...current, field];
    setSaving(true);
    const { error } = await SB.from("orgs").update({ qr_contact_fields: next }).eq("id", userId);
    if (!error) { setOrg(p => ({ ...p, qr_contact_fields: next })); setSaved(true); setTimeout(()=>setSaved(false),2000); }
    setSaving(false);
  };

  const fields = [
    { key:"name",     label:"Organization Name",  always: true },
    { key:"email",    label:"Email Address" },
    { key:"phone",    label:"Phone Number" },
    { key:"location", label:"City / Location" },
    { key:"bio",      label:"About / Bio" },
  ];

  return (
    <div style={{display:"flex",flexDirection:"column",gap:14}}>

      {/* Privacy mode toggle */}
      <div style={{display:"flex",gap:0,border:"1px solid var(--border)",borderRadius:8,overflow:"hidden",width:"fit-content"}}>
        {[{v:"contact",label:"🔒 Contact Only",desc:"Show org contact info only"},{v:"public",label:"🌐 Public Details",desc:"Show full item details"}].map(opt=>(
          <button key={opt.v} onClick={()=>togglePrivacy(opt.v)} style={{
            background: privacy===opt.v ? "var(--gold)" : "transparent",
            color:      privacy===opt.v ? "#1a0f00" : "var(--muted)",
            border:"none", padding:"9px 18px", cursor:"pointer",
            fontFamily:"inherit", fontSize:13, fontWeight:700, transition:"all .15s"
          }}>{opt.label}</button>
        ))}
      </div>
      <p style={{fontSize:12.5,color:"var(--muted)",lineHeight:1.6,margin:0}}>
        {privacy === "contact"
          ? "When someone scans a QR label they are NOT a team member of, they will see your contact info and a prompt to sign in or request access."
          : "Full item details are visible to anyone who scans a QR label — no sign-in required."}
      </p>

      {/* Contact fields (only relevant in contact mode) */}
      {privacy === "contact" && (
        <div>
          <div style={{fontSize:12,fontWeight:700,textTransform:"uppercase",letterSpacing:1,color:"var(--muted)",marginBottom:10}}>
            Information shown to scanner
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:8}}>
            {fields.map(f => {
              const checked = f.always || (Array.isArray(contactFields) && contactFields.includes(f.key));
              return (
                <label key={f.key} style={{display:"flex",alignItems:"center",gap:10,cursor:f.always?"default":"pointer",opacity:f.always?.6:1}}>
                  <div onClick={()=>!f.always&&toggleField(f.key)} style={{
                    width:18, height:18, borderRadius:4,
                    background: checked ? "var(--gold)" : "transparent",
                    border: checked ? "2px solid var(--gold)" : "2px solid var(--border)",
                    display:"flex", alignItems:"center", justifyContent:"center",
                    flexShrink:0, cursor:f.always?"default":"pointer", transition:"all .15s"
                  }}>
                    {checked && <svg width="10" height="10" viewBox="0 0 10 10"><polyline points="1.5,5 4,7.5 8.5,2.5" fill="none" stroke="#1a0f00" strokeWidth="1.8" strokeLinecap="round"/></svg>}
                  </div>
                  <span style={{fontSize:13.5,color:"var(--text)"}}>{f.label}</span>
                  {f.always && <span style={{fontSize:11,color:"var(--faint)"}}>always shown</span>}
                </label>
              );
            })}
          </div>
          {saved && <div style={{fontSize:12,color:"var(--grn,#4caf50)",marginTop:8,fontWeight:600}}>✓ Saved</div>}
          <p style={{fontSize:12,color:"var(--faint)",lineHeight:1.6,marginTop:10}}>
            Only the fields you check above will be visible to someone who scans a QR label. Your email is always the primary way for them to request access.
          </p>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════════════════════
// SELF-SERVICE ACCOUNT DELETION (owner-initiated, 30-day soft close)
// ══════════════════════════════════════════════════════════════════════════════
function SelfServiceDeleteAccount({ user, org }) {
  const [open,    setOpen]    = useState(false);
  const [reason,  setReason]  = useState("");
  const [confirm, setConfirm] = useState("");
  const [working, setWorking] = useState(false);
  const [done,    setDone]    = useState(false);
  const [err,     setErr]     = useState("");
  const CONFIRM_WORD = "CLOSE";

  if (done) return (
    <div style={{ background:"rgba(76,175,80,.08)",border:"1px solid rgba(76,175,80,.25)",
      borderRadius:9,padding:"14px 16px",fontSize:13,lineHeight:1.7 }}>
      <div style={{ fontWeight:700,fontSize:15,marginBottom:4 }}>✅ Account Closed</div>
      <div>Your subscription has been canceled and your account is now closed.
        A confirmation email has been sent to <strong>{org?.email}</strong>.</div>
      <div style={{ marginTop:8,color:"var(--muted)" }}>
        Your data will be permanently deleted in 30 days.
        To restore your account before then, email <strong>{APP_EMAIL}</strong>.
      </div>
    </div>
  );

  if (!open) return (
    <button onClick={() => setOpen(true)}
      style={{ padding:"9px 18px",borderRadius:8,fontFamily:"inherit",fontWeight:700,
        fontSize:13,cursor:"pointer",background:"rgba(194,24,91,.08)",
        border:"1px solid rgba(194,24,91,.3)",color:"var(--red)" }}>
      Close My Account →
    </button>
  );

  const submit = async () => {
    if (confirm !== CONFIRM_WORD) { setErr(`Type ${CONFIRM_WORD} to confirm`); return; }
    setWorking(true); setErr("");
    const { data: { session } } = await SB.auth.getSession();
    const result = await callEdgeFn("close-org", {
      org_id: org?.id || user.id, reason: reason || "Owner requested", action: "close", is_admin_action: false
    }, session?.access_token);
    if (result?.success) {
      setDone(true);
      // Sign out after a short delay
      setTimeout(() => SB.auth.signOut(), 3500);
    } else {
      setErr(result?.error || "Something went wrong. Email "+APP_EMAIL+" for help.");
      setWorking(false);
    }
  };

  return (
    <div style={{ background:"rgba(194,24,91,.05)",border:"1px solid rgba(194,24,91,.2)",
      borderRadius:10,padding:"16px" }}>
      <div style={{ fontWeight:700,fontSize:14,marginBottom:10,color:"var(--red)" }}>
        Confirm Account Closure
      </div>
      <div className="fg" style={{ marginBottom:12 }}>
        <label className="fl">Why are you closing your account? (optional)</label>
        <textarea className="ft" value={reason} onChange={e=>setReason(e.target.value)}
          placeholder="Switching tools, program ended, budget cuts…" rows={2} />
      </div>
      <div className="fg" style={{ marginBottom:12 }}>
        <label className="fl">
          Type <strong style={{ color:"var(--red)",fontFamily:"monospace",letterSpacing:2 }}>{CONFIRM_WORD}</strong> to confirm
        </label>
        <input className="fi" value={confirm}
          onChange={e=>setConfirm(e.target.value.toUpperCase())}
          placeholder={CONFIRM_WORD}
          style={{ fontFamily:"monospace",letterSpacing:3 }} />
      </div>
      {err && <div style={{ color:"var(--red)",fontSize:12,marginBottom:10 }}>{err}</div>}
      <div style={{ display:"flex",gap:8 }}>
        <button onClick={()=>{setOpen(false);setConfirm("");setReason("");setErr("");}}
          className="btn btn-o">Cancel</button>
        <button onClick={submit} disabled={working || confirm !== CONFIRM_WORD}
          style={{ padding:"8px 18px",borderRadius:8,fontFamily:"inherit",fontWeight:800,
            fontSize:13,cursor:working||confirm!==CONFIRM_WORD?"not-allowed":"pointer",
            background:confirm===CONFIRM_WORD?"rgba(194,24,91,.8)":"rgba(194,24,91,.15)",
            color:confirm===CONFIRM_WORD?"#fff":"var(--red)",border:"1px solid rgba(194,24,91,.4)",
            opacity:working?.5:1 }}>
          {working ? "Closing account…" : "Close My Account"}
        </button>
      </div>
    </div>
  );
}

function CustomFieldsManager({ org, setOrg, userId, memberRole=null }){
  const primary = org?.vertical || "theatre";
  const enabled = (org?.verticals_enabled?.length ? org.verticals_enabled : [primary]);
  const canManage = !memberRole || memberRole==="director" || memberRole==="program_director";
  const [scope,setScope] = useState("all"); // "all" or a vertical id
  const [label,setLabel] = useState("");
  const [placeholder,setPlaceholder] = useState("");
  const [busy,setBusy] = useState(false);
  const [err,setErr] = useState("");
  const fields = org?.item_fields || [];
  const vName = (vid) => (org?.vertical_labels && org.vertical_labels[vid] && org.vertical_labels[vid].label) || (VERTICALS_LIST.find(x=>x.id===vid)||{}).label || vid;

  const persist = async(next)=>{
    setBusy(true); setErr("");
    const { error } = await SB.from("orgs").update({ item_fields: next }).eq("id", userId);
    setBusy(false);
    if(error){ setErr("Couldn't save. Please try again."); return false; }
    if(setOrg) setOrg(p=>({ ...p, item_fields: next }));
    return true;
  };
  const add = async()=>{
    const nm = label.trim();
    if(!nm) return;
    const vertical = scope==="all" ? null : scope;
    if(fields.some(f=>f.label===nm && (f.vertical||null)===vertical)){ setErr("That field already exists for this department."); return; }
    const next = [...fields, { label:nm, placeholder:placeholder.trim()||"", vertical }];
    if(await persist(next)){ setLabel(""); setPlaceholder(""); }
  };
  const del = async(i)=>{
    const f = fields[i];
    if(!window.confirm(`Remove the field "${f.label}"? Existing items keep any value already entered; the field just stops appearing on the form.`)) return;
    const next = fields.filter((_,idx)=>idx!==i);
    persist(next);
  };

  if(!canManage) return <p style={{fontSize:13,color:"var(--muted)"}}>Only the account owner or a director can manage custom fields.</p>;

  const rowStyle = {display:"flex",alignItems:"center",justifyContent:"space-between",padding:"8px 12px",background:"rgba(255,255,255,.04)",borderRadius:6};
  return(
    <div>
      {enabled.length>1 && (
        <div style={{marginBottom:12}}>
          <label style={{fontSize:12,fontWeight:700,color:"var(--muted)",display:"block",marginBottom:4}}>Shows on</label>
          <select className="fs" value={scope} onChange={e=>setScope(e.target.value)}>
            <option value="all">All departments</option>
            {enabled.map(vid=><option key={vid} value={vid}>{vName(vid)} only</option>)}
          </select>
        </div>
      )}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:8}}>
        <input className="fs" style={{flex:1,minWidth:160}} placeholder="Field name (e.g. Bust, Waist, Inseam)" value={label}
          onChange={e=>setLabel(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add();}} maxLength={40}/>
        <input className="fs" style={{flex:1,minWidth:160}} placeholder="Hint (optional, e.g. in inches)" value={placeholder}
          onChange={e=>setPlaceholder(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add();}} maxLength={60}/>
        <button className="btn btn-g" onClick={add} disabled={busy||!label.trim()}>Add field</button>
      </div>
      {err&&<p style={{color:"#ff7043",fontSize:12,marginBottom:8}}>{err}</p>}
      {fields.length===0
        ? <p style={{fontSize:13,color:"var(--muted)",margin:"6px 0"}}>No custom fields yet. Add measurements, serial numbers, or any detail you want on every item — it becomes searchable and shows on the item card.</p>
        : <div style={{display:"flex",flexDirection:"column",gap:6,marginTop:4}}>
            {fields.map((f,i)=>(
              <div style={rowStyle} key={f.label+"_"+(f.vertical||"all")+"_"+i}>
                <span style={{fontWeight:600}}>{f.label}
                  {f.placeholder?<span style={{color:"var(--muted)",fontWeight:400,fontSize:12}}> — {f.placeholder}</span>:null}
                  <span style={{marginLeft:8,fontSize:11,color:"var(--faint)"}}>{f.vertical?vName(f.vertical):"All departments"}</span>
                </span>
                <button style={{background:"none",border:"none",cursor:"pointer",color:"#ff7043",fontSize:12,fontFamily:"inherit",padding:2}} onClick={()=>del(i)}>Remove</button>
              </div>
            ))}
          </div>}
      <p style={{fontSize:11,color:"var(--muted)",marginTop:12,fontStyle:"italic"}}>Custom fields appear on the item form under Size. Values are fully searchable and show on each item card.</p>
    </div>
  );
}

function CustomCategoriesManager({ org, setOrg, userId, memberRole=null }){
  const primary = org?.vertical || "theatre";
  const enabled = (org?.verticals_enabled?.length ? org.verticals_enabled : [primary]);
  const canManage = !memberRole || memberRole==="director" || memberRole==="program_director";
  const [vertical,setVertical] = useState(primary);
  const [list,setList] = useState([]);
  const [label,setLabel] = useState("");
  const [busy,setBusy] = useState(false);
  const [err,setErr] = useState("");
  const CAT_EXAMPLE = { theatre:"Concessions", music:"Sheet Music", dance:"Recital Props", art:"Canvases", booster:"Merchandise" };
  const catExample = CAT_EXAMPLE[vertical] || "Concessions";
  const clabels = org?.category_labels || {};
  const biLabel = (id, def) => clabels[vertical+":"+id] || def;
  const vName = (vid) => (org?.vertical_labels && org.vertical_labels[vid] && org.vertical_labels[vid].label) || (VERTICALS_LIST.find(x=>x.id===vid)||{}).label || vid;

  const refresh = async()=>{
    if(!org?.id) return;
    const { data } = await SB.from("org_categories").select("id,vertical,label").eq("org_id", org.id);
    const all = data||[];
    setCustomCats(all);
    setList(all.filter(c=>c.vertical===vertical));
  };
  useEffect(()=>{ refresh(); },[org?.id, vertical]);

  const add = async()=>{
    const name = label.trim();
    if(!name) return;
    setBusy(true); setErr("");
    const { error } = await SB.from("org_categories").insert({ org_id:org.id, vertical, label:name, created_by:userId });
    setBusy(false);
    if(error){ setErr((error.code==="23505"||(error.message||"").includes("duplicate")) ? "That category already exists." : "Couldn't add category. Please try again."); return; }
    setLabel(""); refresh();
  };
  const del = async(id,nm)=>{
    if(!window.confirm("Delete the category \""+nm+"\"? Items already in it will show as \"Other\" until you re-categorize them.")) return;
    const { error } = await SB.from("org_categories").delete().eq("id", id);
    if(!error) refresh();
  };
  const renameCustom = async(id,cur)=>{
    const nx = window.prompt("Rename this category.", cur);
    if(nx===null) return; const val=nx.trim(); if(!val||val===cur) return;
    const { error } = await SB.from("org_categories").update({ label: val }).eq("id", id);
    if(!error) refresh();
  };
  const renameBuiltin = async(id,def)=>{
    const cur = biLabel(id,def);
    const nx = window.prompt(`Rename the "${def}" category for this account. Leave blank to reset to the default.`, cur);
    if(nx===null) return; const val=nx.trim();
    const map = { ...(org?.category_labels||{}) }; const key = vertical+":"+id;
    if(!val || val===def) delete map[key]; else map[key]=val;
    const { error } = await SB.from("orgs").update({ category_labels: map }).eq("id", org.id);
    if(!error && setOrg) setOrg(p=>({ ...p, category_labels: map }));
  };

  if(!canManage) return <p style={{fontSize:13,color:"var(--muted)"}}>Only the account owner or a director can manage categories.</p>;

  const builtins = getCats(vertical);
  const rowStyle = {display:"flex",alignItems:"center",justifyContent:"space-between",padding:"8px 12px",background:"rgba(255,255,255,.04)",borderRadius:6};
  const renameBtn = {background:"none",border:"none",cursor:"pointer",color:"var(--muted)",fontSize:12,fontFamily:"inherit",padding:2};
  return(
    <div>
      {enabled.length>1 && (
        <div style={{marginBottom:12}}>
          <label style={{fontSize:12,fontWeight:700,color:"var(--muted)",display:"block",marginBottom:4}}>Department</label>
          <select className="fs" value={vertical} onChange={e=>setVertical(e.target.value)}>
            {enabled.map(vid=><option key={vid} value={vid}>{vName(vid)}</option>)}
          </select>
        </div>
      )}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
        <input className="fs" style={{flex:1,minWidth:200}} placeholder={`New category name (e.g. ${catExample})`} value={label}
          onChange={e=>setLabel(e.target.value)} onKeyDown={e=>{if(e.key==="Enter")add();}} maxLength={40}/>
        <button className="btn btn-p" disabled={busy||!label.trim()} onClick={add}>Add</button>
      </div>
      {err&&<p style={{fontSize:12,color:"var(--red)",marginBottom:8}}>{err}</p>}
      {list.length>0 && <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:16}}>
        {list.map(c=>(
          <div key={c.id} style={rowStyle}>
            <span style={{fontSize:14}}>📦 {c.label}</span>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <button style={renameBtn} onClick={()=>renameCustom(c.id,c.label)}>✏️ Rename</button>
              <button className="btn btn-d btn-sm" onClick={()=>del(c.id,c.label)}>Remove</button>
            </div>
          </div>
        ))}
      </div>}
      <div style={{fontSize:12,fontWeight:700,color:"var(--muted)",marginBottom:6}}>Built-in categories <span style={{fontWeight:400}}>— rename any to fit your program</span></div>
      <div style={{display:"flex",flexDirection:"column",gap:6}}>
        {builtins.map(c=>{ const cur=biLabel(c.id,c.label); const changed=cur!==c.label; return(
          <div key={c.id} style={rowStyle}>
            <span style={{fontSize:14}}>{c.icon} {cur}{changed&&<span style={{fontSize:11,color:"var(--muted)",marginLeft:6}}>· was {c.label}</span>}</span>
            <button style={renameBtn} onClick={()=>renameBuiltin(c.id,c.label)}>✏️ Rename</button>
          </div>
        );})}
      </div>
      <p style={{fontSize:11,color:"var(--muted)",marginTop:12,fontStyle:"italic"}}>Renames apply to this program's {vName(vertical)} department. Custom categories use a default 📦 icon.</p>
    </div>
  );
}
function DepartmentsManager({ org, setOrg, userId, plan="free", memberRole=null }){
  const canManage = !memberRole || memberRole==="director" || memberRole==="program_director";
  const primary = org?.vertical || "theatre";
  const enabled = (org?.verticals_enabled?.length ? org.verticals_enabled : [primary]);
  const multiAllowed = !!PLANS_DEF[plan]?.allVerticals || enabled.length > 1; // ArtsTracker plan, or already multi (e.g. comped)
  const [saving,setSaving] = useState(null);
  const toggle = async(vid)=>{
    if(vid===primary || !multiAllowed) return;            // home department always on; locked on single plans
    const next = enabled.includes(vid) ? enabled.filter(v=>v!==vid) : [...enabled, vid];
    if(next.length===0) return;                            // never empty
    setSaving(vid);
    const { error } = await SB.from("orgs").update({ verticals_enabled: next }).eq("id", userId);
    setSaving(null);
    if(!error) setOrg(p=>({ ...p, verticals_enabled: next }));
  };
  const vlabels = org?.vertical_labels || {};
  const dLabel = (v)=> (vlabels[v.id] && vlabels[v.id].label) || v.label;
  const dIcon  = (v)=> (vlabels[v.id] && vlabels[v.id].icon)  || v.icon;
  const rename = async(v)=>{
    const nm = window.prompt(`Rename the "${v.label}" department as it appears in this account. Leave blank to reset to the default.`, dLabel(v));
    if(nm===null) return;
    const label = nm.trim();
    let icon = dIcon(v);
    const ic = window.prompt("Optional: set an emoji/icon for this department. Leave as is to keep the current one.", icon);
    if(ic!==null && ic.trim()) icon = ic.trim();
    const next = { ...(org?.vertical_labels||{}) };
    if(!label || (label===v.label && icon===v.icon)) delete next[v.id];
    else next[v.id] = { label: label||v.label, icon };
    const { error } = await SB.from("orgs").update({ vertical_labels: next }).eq("id", userId);
    if(!error) setOrg(p=>({ ...p, vertical_labels: next }));
  };
  if(!canManage) return <p style={{fontSize:13,color:"var(--muted)"}}>Only the account owner or a director can manage departments.</p>;
  return(
    <div>
      <p style={{fontSize:13,color:"var(--muted)",marginBottom:12}}>
        {multiAllowed
          ? "Choose which arts departments are open in your account. Toggle any on or off — your home department always stays on, and you can rename any open department (for example, Organization to CTE Woodshop). Switch between open departments from the sidebar."
          : "Your plan includes one department. Upgrade to ArtsTracker to open Music, Dance, Visual Art, and Organizations too."}
      </p>
      <div style={{display:"flex",flexDirection:"column",gap:6}}>
        {VERTICALS_LIST.map(v=>{
          const isPrimary=v.id===primary, isOn=enabled.includes(v.id), locked=!multiAllowed&&!isPrimary;
          return(
            <div key={v.id} style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 12px",background:"rgba(255,255,255,.04)",borderRadius:6,opacity:locked?0.6:1}}>
              <span style={{fontSize:14}}>{dIcon(v)} {dLabel(v)}{isPrimary&&<span style={{fontSize:11,color:"var(--muted)",marginLeft:6}}>· home</span>}</span>
              <div style={{display:"flex",alignItems:"center",gap:10,flexShrink:0}}>
                {isOn && !locked && <button onClick={()=>rename(v)} title="Rename this department" style={{background:"none",border:"none",cursor:"pointer",color:"var(--muted)",fontSize:12,fontFamily:"inherit",padding:2}}>✏️ Rename</button>}
                {locked
                  ? <span style={{fontSize:11,color:"var(--goldink)",fontWeight:700}}>🔒 ArtsTracker</span>
                  : <button onClick={()=>toggle(v.id)} disabled={isPrimary||saving===v.id}
                      title={isPrimary?"Your home department is always open":(isOn?"Turn off":"Turn on")}
                      style={{width:44,height:24,borderRadius:99,border:"none",cursor:isPrimary?"default":"pointer",position:"relative",flexShrink:0,
                        background:isOn?"var(--gold)":"rgba(255,255,255,.18)",transition:"background .2s",opacity:isPrimary?0.7:1}}>
                      <span style={{position:"absolute",top:2,left:isOn?22:2,width:20,height:20,borderRadius:"50%",background:"#fff",transition:"left .2s",boxShadow:"0 1px 3px rgba(0,0,0,.3)"}}/>
                    </button>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
export function Settings({ org, setOrg, onSeed, user, userId, items, setItems, plan="free", userEmail="", setPlan, memberRole=null }) {
  const [f,setF]       = useState(org);
  const [saved,setSaved] = useState(false);
  const upd = (k,v) => setF(p=>({...p,[k]:v}));
  const save = async() => {
    // Geocode location if it changed so community posts are proximity-sorted correctly
    let geoUpdate = {};
    if (f.location && f.location !== org?.location) {
      const geo = await geocodeLocation(f.location);
      if (geo) geoUpdate = { lat: geo.lat, lng: geo.lng };
    } else if (f.zipcode && f.zipcode !== org?.zipcode) {
      const geo = await geocodeLocation(f.zipcode + ", USA");
      if (geo) geoUpdate = { lat: geo.lat, lng: geo.lng };
    }
    // Persist ONLY the editable profile fields (never spread the whole org row or
    // route through an async setter — that was the tab-freeze cause). Then update
    // local app state with the plain setter.
    const patch = {
      name: f.name, type: f.type, email: f.email, phone: f.phone,
      location: f.location, bio: f.bio, state: f.state, zipcode: f.zipcode,
      ...geoUpdate,
    };
    const { error } = await SB.from("orgs").update(patch).eq("id", userId);
    if (error) { console.error("Settings save failed:", error.message); return; }
    setOrg(o => ({ ...o, ...patch }));
    setSaved(true);
    setTimeout(()=>setSaved(false),2200);
  };

  return(
    <div style={{position:"relative"}}>
      <img src={usp(BG.settings,1400,900)} alt="" className="page-bg-img"/>

      <div style={{padding:"32px 36px 0"}}>
        <div className="hero-wrap" style={{height:210}}>
          <img src={usp(BG.settings,1100,260)} alt="Settings" loading="lazy"/>
          <div className="hero-fade"/>
          <div className="hero-body">
            <div className="hero-eyebrow">⚙️ Configuration</div>
            <h1 className="hero-title" style={{fontSize:44}}>Profile</h1>
            <p className="hero-sub">{f.name||"Your program"} — manage your profile and data.</p>
          </div>
          <div className="hero-bar"/>
        </div>
      </div>

      <div style={{padding:"24px 36px 48px",position:"relative",zIndex:1,maxWidth:760}}>

        {/* Org Profile */}
        <div className="card card-p" style={{marginBottom:20}}>
          <div className="sh"><h2>Organization Profile</h2><p>This information appears on your Exchange listings.</p></div>
          <div className="fg2">
            <div className="fg fu"><label className="fl">Organization Name</label><input className="fi" value={f.name||""} onChange={e=>upd("name",e.target.value)} placeholder="e.g. Lorraine Hansberry High School Drama"/></div>
            <div className="fg">
              <label className="fl">Type</label>
              <select className="fs" value={f.type||""} onChange={e=>upd("type",e.target.value)}>
                <option value="">Select…</option>
                {["School","District","Community Theatre","College","Professional","Other"].map(t=><option key={t}>{t}</option>)}
              </select>
            </div>
            <div className="fg"><label className="fl">Email</label><input className="fi" type="email" value={f.email||""} onChange={e=>upd("email",e.target.value)} placeholder="drama@school.edu"/></div>
            <div className="fg"><label className="fl">Phone</label><input className="fi" value={f.phone||""} onChange={e=>upd("phone",e.target.value)} placeholder="(555) 123-4567"/></div>
            <div className="fg"><label className="fl">City / Location</label><input className="fi" value={f.location||""} onChange={e=>upd("location",e.target.value)} placeholder="Huntington Beach, CA"/></div>
            <div className="fg">
              <label className="fl">State</label>
              <select className="fs" value={f.state||""} onChange={e=>upd("state",e.target.value)}>
                <option value="">Select state…</option>
                {US_STATES.map(s=><option key={s} value={s}>{STATE_NAMES[s]} ({s})</option>)}
              </select>
            </div>
            <div className="fg">
              <label className="fl">Zip Code</label>
              <input className="fi" value={f.zipcode||""} onChange={e=>upd("zipcode",e.target.value.replace(/[^0-9]/g,"").slice(0,5))} placeholder="e.g. 92648" maxLength={5}/>
              <div style={{fontSize:11,color:"var(--muted)",marginTop:3}}>Used to sort Community Board posts by proximity to you</div>
            </div>
            <div className="fg fu"><label className="fl">About Your Program</label><textarea className="ft" value={f.bio||""} onChange={e=>upd("bio",e.target.value)} placeholder="Tell others about your program…"/></div>
          </div>
          <div style={{display:"flex",gap:10,alignItems:"center",marginTop:18,paddingTop:14,borderTop:"1.5px solid var(--border)"}}>
            <button className="btn btn-p" onClick={save}><span style={{width:14,height:14,display:"flex"}}>{Ic.check}</span>Save Profile</button>
            {saved&&<span style={{color:"var(--green)",fontWeight:800,fontSize:13.5}}>✓ Saved!</span>}
          </div>
        </div>

        {/* Plans */}
        <div className="card card-p" style={{marginBottom:20}}>
          <div className="sh"><h2>Plans</h2><p>Choose the right plan for your program.</p></div>
          {/* Billing toggle */}
          <UpgradePlans userId={userId} userEmail={userEmail} plan={plan} isMember={!!memberRole}/>
          {/* Manage / Cancel billing — only for users with a real Stripe subscription */}
          {org?.stripe_subscription_id && !isAdminEmail(userEmail) && (
            <div style={{marginTop:20,paddingTop:16,borderTop:"1px solid var(--bd)"}}>
              <div style={{fontSize:12,color:"var(--muted)",marginBottom:10}}>
                You are on the <strong style={{color:"var(--goldink)",textTransform:"capitalize"}}>{plan}</strong> plan.
                Your subscription renews automatically. Cancel anytime — you keep access until the end of your billing period.
              </div>
              <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                <a
                  href={"https://billing.stripe.com/p/login/aFa4gydAZ2X1cpZ6UHgA800" + (userEmail ? "?prefilled_email=" + encodeURIComponent(userEmail) : "")}
                  target="_blank" rel="noopener noreferrer"
                  className="btn btn-o btn-sm"
                  style={{fontSize:12}}>
                  💳 Manage Billing &amp; Cancel
                </a>
              </div>
              <div style={{fontSize:11,color:"var(--faint)",marginTop:8,lineHeight:1.6}}>
                Paying by check/PO, or having trouble with the billing portal? Email <a href={"mailto:"+APP_EMAIL+"?subject=Cancel Subscription"} style={{color:"var(--goldink)"}}>{APP_EMAIL}</a> and we'll take care of it personally.
              </div>
              <div style={{marginTop:14,paddingTop:12,borderTop:"1px solid var(--bd)",fontSize:12,color:"var(--muted)",lineHeight:1.7}}>
                <span style={{fontWeight:700,color:"var(--text)"}}>🏛️ Paying by check or PO?</span> Email{" "}
                <a href={"mailto:"+APP_EMAIL+"?subject=Check/PO Subscription Request"} style={{color:"var(--goldink)"}}>{APP_EMAIL}</a>
                {" "}and we'll send a formal invoice. Payment made payable to <strong>Artstracker LLC</strong>. Net-30 available for districts.
              </div>
            </div>
          )}
          {/* temp_pro (or comped) with no Stripe subscription — honest complimentary-access status */}
          {!org?.stripe_subscription_id && plan !== "free" && !isAdminEmail(userEmail) && (
            <div style={{marginTop:20,paddingTop:16,borderTop:"1px solid var(--bd)",fontSize:12,color:"var(--muted)",lineHeight:1.7}}>
              <span style={{fontWeight:700,color:"var(--goldink)"}}>Complimentary access.</span>
              You have full <strong style={{textTransform:"capitalize",color:"var(--text)"}}>{plan}</strong> access at no cost right now, and no card is on file, so nothing is charged automatically. You can choose a paid plan any time, or stay on Free.
              <div style={{marginTop:10,fontSize:11,color:"var(--faint)"}}>Questions about billing, or paying by check or PO for a district? Email <a href={"mailto:"+APP_EMAIL} style={{color:"var(--goldink)"}}>{APP_EMAIL}</a>.</div>
            </div>
          )}
        </div>

        {/* Invoices — payment history + downloadable receipts (only shown to the account owner) */}
        {!memberRole && <AccountInvoices orgId={userId} />}

        {/* Data */}
        {/* Admin Test Panel — only visible to admin email */}
        {isAdminEmail(userEmail)&&(
          <div className="card card-p" style={{marginBottom:20,border:"1px solid rgba(212,168,67,.4)",background:"rgba(212,168,67,.04)"}}>
            <div className="sh">
              <h2 style={{color:"var(--goldink)"}}>🔧 Admin: Plan Test Mode</h2>
              <p>Simulate any subscription level. Changes are saved to the database so you can test the full flow.</p>
            </div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginBottom:12}}>
              <span style={{fontSize:12,color:"var(--muted)",fontWeight:600}}>Current plan:</span>
              <span style={{padding:"3px 10px",background:"var(--gold)",color:"#1a0f00",borderRadius:9,fontSize:12,fontWeight:700,textTransform:"uppercase"}}>{plan}</span>
            </div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
              {["free","pro","district"].map(p=>(
                <button key={p} className={"btn "+(plan===p?"btn-g":"btn-o")} style={{textTransform:"capitalize",opacity:plan===p?.6:1}}
                  onClick={()=>plan!==p&&setPlan(p)}
                  disabled={plan===p}>
                  {plan===p?"✓ ":""}{p.charAt(0).toUpperCase()+p.slice(1)}{plan===p?" (active)":""}
                </button>
              ))}
            </div>
            <div style={{marginTop:10,fontSize:11.5,color:"var(--faint)",lineHeight:1.6}}>
              <strong>Free:</strong> 25 item cap, no Exchange or Reports · <strong>Pro:</strong> unlimited items, Backstage Exchange · <strong>District:</strong> all Pro features + multi-org (future)
            </div>
          </div>
        )}

        {!memberRole&&<TeamSettings userId={userId} orgName={org?.name||"Your Program"} plan={plan} org={org}/>}

        {!memberRole&&<TransferOwnership orgId={userId} orgName={org?.name||"Your Program"}/>}

        {/* ── Participation Toggles ─────────────────────────────────────── */}
        {!memberRole&&(
        <div className="card card-p">
          <div className="sh">
            <h2>Participation Settings</h2>
            <p>Choose which {APP_NAME} features your program participates in. These settings are private and only visible to your account.</p>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:14,marginTop:16}}>
            {[
              {key:"community_enabled",  icon:"🎪", label:"Community Board",  desc:"Appear in the community directory and post to the shared board. Other programs can see your posts."},
              {key:"marketplace_enabled",icon:"🏪", label:"Backstage Exchange",  desc:"Share selected items with other theatre programs in the region. You control exactly which items are posted. Browse what others have available."},
              {key:"scan_enabled",       icon:"📷", label:"AI item scanning",  desc:"Let you and your team photograph an item (or a whole shelf or rack) and have the details filled in for you to review before saving. Uses your plan's monthly scan allowance. Turn off to hide the Scan buttons entirely."},
            ].map(({key,icon,label,desc})=>(
              <div key={key} style={{display:"flex",alignItems:"flex-start",gap:14,padding:"12px 0",borderBottom:"1px solid var(--border)"}}>
                <div style={{fontSize:22,marginTop:2}}>{icon}</div>
                <div style={{flex:1}}>
                  <div style={{fontWeight:700,fontSize:14,marginBottom:3}}>{label}</div>
                  <div style={{fontSize:12,color:"var(--muted)",lineHeight:1.5}}>{desc}</div>
                </div>
                <label style={{display:"flex",alignItems:"center",cursor:"pointer",flexShrink:0}}>
                  <input type="checkbox"
                    checked={key==="scan_enabled" ? (org?.scan_enabled!==false) : !!(org&&org[key])}
                    onChange={async e=>{
                      const val = e.target.checked;
                      const updated = {...org,[key]:val};
                      setOrg(updated);
                      await SB.from("orgs").update({[key]:val}).eq("id",userId);
                    }}
                    style={{width:18,height:18,cursor:"pointer",accentColor:"var(--gold)"}}
                  />
                  <span style={{marginLeft:8,fontSize:13,color:"var(--muted)",fontWeight:600}}>
                    {(key==="scan_enabled" ? (org?.scan_enabled!==false) : (org&&org[key]))?"On":"Off"}
                  </span>
                </label>
              </div>
            ))}
          </div>
          <p style={{fontSize:11,color:"var(--muted)",marginTop:14,fontStyle:"italic"}}>
            Changes take effect immediately. Turning off Community or Backstage Exchange removes your content from shared views but does not delete it. The Funding Tracker is always private to your account.
          </p>
        </div>
        )}

        {(!memberRole||memberRole==="director"||memberRole==="program_director")&&(
        <div className="card card-p">
          <div className="sh">
            <h2>📸 Student &amp; Team Uploads</h2>
            <p>Control whether students and helpers (crew and house roles) can add items and photos, and whether their submissions need your approval first.</p>
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:10,marginTop:14}}>
            {[
              {v:"direct", label:"Allow direct uploads (default)", desc:"Students and crew can add items and photos that appear immediately, with no approval step."},
              {v:"review", label:"Require approval first", desc:"Students and crew can submit items with photos, but nothing appears in your catalog until you approve it. You get an email and an in-app badge when something is waiting."},
              {v:"off",    label:"Staff only", desc:"Students and crew cannot add items or upload photos at all. They can still browse the inventory."},
            ].map(({v,label,desc})=>{
              const cur=(org&&org.student_uploads_mode)||"direct";
              const on=cur===v;
              return (
                <label key={v} style={{display:"flex",gap:12,alignItems:"flex-start",padding:"12px",border:"1.5px solid",borderColor:on?"var(--gold)":"var(--border)",borderRadius:10,cursor:"pointer",background:on?"rgba(212,168,67,.08)":"transparent"}}>
                  <input type="radio" name="student_uploads_mode" checked={on}
                    onChange={async()=>{ const updated={...org,student_uploads_mode:v}; setOrg(updated); await SB.from("orgs").update({student_uploads_mode:v}).eq("id",userId); }}
                    style={{marginTop:2,accentColor:"var(--gold)",width:16,height:16,flexShrink:0}}/>
                  <div>
                    <div style={{fontWeight:700,fontSize:14}}>{label}</div>
                    <div style={{fontSize:12,color:"var(--muted)",lineHeight:1.5}}>{desc}</div>
                  </div>
                </label>
              );
            })}
          </div>
          <p style={{fontSize:11,color:"var(--muted)",marginTop:12,fontStyle:"italic"}}>Changes take effect immediately. Any items already awaiting approval stay in your review queue until you act on them.</p>
        </div>
        )}

        <div className="card card-p">
          <div className="sh"><h2>🔒 QR Code Privacy</h2><p>Control what others see when they scan your item QR labels.</p></div>
          <QRPrivacySettings org={org} setOrg={setOrg} userId={userId}/>
        </div>

        <div className="card card-p">
          <div className="sh"><h2>🎭 Departments</h2><p>Choose which arts departments are open in your account, and switch between them from the sidebar.</p></div>
          <DepartmentsManager org={org} setOrg={setOrg} userId={userId} plan={plan} memberRole={memberRole}/>
        </div>

        <div className="card card-p">
          <div className="sh"><h2>🗂️ Custom Categories</h2><p>Add your own inventory categories alongside the built-in ones.</p></div>
          <CustomCategoriesManager org={org} setOrg={setOrg} userId={userId} memberRole={memberRole}/>
        </div>

        <div className="card card-p">
          <div className="sh"><h2>📋 Custom Fields</h2><p>Add extra details to every item — measurements, serial numbers, anything your program tracks. Each field is searchable and shows on the item card.</p></div>
          <CustomFieldsManager org={org} setOrg={setOrg} userId={userId} memberRole={memberRole}/>
        </div>

        <div className="sc">
          <div className="sh"><h2>Data Management</h2><p>Load sample data to explore, or reset everything to start fresh.</p></div>
          <div style={{display:"flex",gap:10,flexWrap:"wrap"}}>
            <button className="btn btn-o" onClick={onSeed}><span style={{width:14,height:14,display:"flex"}}>{Ic.box}</span>Load Sample Data</button>
            <button className="btn btn-d" onClick={async()=>{
              if(!window.confirm("This will permanently delete ALL your inventory items from the database. Your account and organization profile will remain. This cannot be undone.")) return;
              // Get current item IDs from state and delete each by primary key
              // (more reliable than bulk delete against org_id with RLS)
              const currentItems = items;
              if(currentItems.length===0){window.alert("No items to delete.");return;}
              let failed=0;
              for(const item of currentItems){
                const{error}=await SB.from("items").delete().eq("id",item.id);
                if(error) failed++;
              }
              // Also try a bulk delete by org_id as belt-and-suspenders
              const { error: bulkErr } = await SB.from("items").delete().eq("org_id",userId);
              if(bulkErr) console.warn("bulk delete fallback failed:", bulkErr.message);
              setItems([]);
              if(failed>0) window.alert("Deleted with "+failed+" error(s). Refresh if items remain.");
              else window.alert("All inventory items deleted.");
            }}><span style={{width:14,height:14,display:"flex"}}>{Ic.trash}</span>Delete All Items</button>
          </div>
        </div>

        {/* ── Delete My Account (self-service) ── */}
        <div className="card card-p" style={{ borderColor:"rgba(194,24,91,.25)",background:"rgba(194,24,91,.02)" }}>
          <div className="sh">
            <h2 style={{ color:"var(--red)" }}>⚠️ Close My Account</h2>
            <p>
              Permanently close your {APP_NAME} account. Your Stripe subscription will be canceled immediately.
              Your data will be preserved for 30 days — email <strong>{APP_EMAIL}</strong> within
              30 days to restore your account. After 30 days, all data is permanently deleted.
            </p>
          </div>
          <SelfServiceDeleteAccount user={user} org={org} />
        </div>

      </div>
    </div>
  );
}

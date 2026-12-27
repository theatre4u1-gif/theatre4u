// BinTrove household sharing screens: the owner's invite list, the homes shared with me, and the
// "Join this home?" question an invite link opens. BinTrove only.
import React, { useState, useEffect, useCallback } from "react";
import { SB } from "./supabase.js";
import { APP_URL } from "./config.js";
import { IS_NATIVE_APP } from "./native.js";
import { allSharedHomes, dropHomeInvite, inviteLink, inviteError } from "./home-sharing.js";

const TEAL = "#0F6E6B", TEAL_D = "#0A5450", INK = "#163230", LINE = "#e7e2d7", MUT = "#5d706d", RED = "#b0493e";
const card = { background: "#fff", border: "1px solid " + LINE, borderRadius: 16, padding: 22, marginBottom: 18 };
const solid = { background: TEAL, color: "#fff", border: "none", padding: "11px 18px", borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer" };
const ghost = { background: "#fff", color: TEAL_D, border: "1.5px solid " + TEAL, padding: "10px 16px", borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer" };
const textBtn = { background: "none", border: "none", color: RED, fontWeight: 700, fontSize: 13, cursor: "pointer", padding: "6px 4px", flexShrink: 0 };
const row = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 0", borderTop: "1px solid " + LINE };
const setActiveHome = (id) => { try { localStorage.setItem("t4u_active_program", id); } catch (e) { /* private mode */ } };
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "long", day: "numeric" });

// Owner only: who the home is shared with, and links to invite more people.
export function ShareHomeCard({ orgId, homeName }) {
  const [data, setData] = useState(null);
  const [label, setLabel] = useState("");
  const [link, setLink] = useState(null); // { url, label } — shown once, right after it's made
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { const { data: d } = await SB.rpc("get_home_sharing", { p_org: orgId }); if (Array.isArray(d?.members) && Array.isArray(d?.invites)) setData(d); } catch (e) { /* card stays hidden */ }
  }, [orgId]);
  useEffect(() => { load(); }, [load]);
  if (!data) return null;
  const { limit, members, invites } = data;
  if (!limit && !members.length) return null; // Free and Starter: the plan cards already say who can share

  const left = Math.max(0, limit - members.length - invites.length);
  const invite = async () => {
    setBusy(true); setMsg("");
    try {
      const { data: r, error } = await SB.rpc("create_home_invite", { p_org: orgId, p_label: label.trim() });
      if (error || !r?.ok) setMsg(r?.error === "full" ? "Your plan's places are all taken. Remove someone or cancel an invite first." : "Couldn't make a link. Please try again.");
      else { setLink({ url: inviteLink(r.token, IS_NATIVE_APP ? APP_URL : window.location.origin), label: label.trim() }); setLabel(""); }
    } catch (e) { setMsg("Couldn't make a link. Please try again."); }
    await load(); setBusy(false);
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(link.url); setMsg("Link copied. Paste it into a text or email."); }
    catch (e) { window.prompt("Copy this link:", link.url); }
  };
  const send = async () => { try { await navigator.share({ title: "BinTrove", text: `Join ${homeName || "our home"} on BinTrove so you can see and add to our bins.`, url: link.url }); } catch (e) { /* closed the share sheet */ } };
  const cancel = async (id) => { setBusy(true); try { await SB.rpc("cancel_home_invite", { p_invite: id }); } catch (e) { /* list reloads below */ } setLink(null); setMsg(""); await load(); setBusy(false); };
  const remove = async (m) => {
    if (!window.confirm(`Stop sharing your home with ${m.name || m.email}? They lose access right away. Everything they added stays.`)) return;
    setBusy(true);
    const { error } = await SB.rpc("remove_home_member", { p_org: orgId, p_user: m.user_id });
    setMsg(error ? "Couldn't remove them. Please try again." : ""); await load(); setBusy(false);
  };

  return (
    <div style={card} data-testid="bt-share-home">
      <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 4 }}>Share your home</div>
      <div style={{ color: MUT, fontSize: 14, lineHeight: 1.5, marginBottom: 14 }}>
        {limit
          ? <>Your plan includes sharing with {limit} people. They sign in with their own account and can see, add, edit and delete anything in this home. They can't see your billing or invite others.</>
          : <>Sharing is paused because your plan doesn't include it. The people below get access again if you upgrade to Home or Home Plus.</>}
      </div>
      {members.map((m) => (
        <div key={m.user_id} style={row}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, overflowWrap: "anywhere" }}>{m.name || m.email}</div>
            <div style={{ fontSize: 12.5, color: MUT, overflowWrap: "anywhere" }}>{m.name ? m.email + " · " : ""}{m.active ? "Joined " + day(m.joined_at) : "Paused by your plan's limit"}</div>
          </div>
          <button style={textBtn} disabled={busy} onClick={() => remove(m)} aria-label={"Remove " + (m.name || m.email)}>Remove</button>
        </div>
      ))}
      {invites.map((i) => (
        <div key={i.id} style={row}>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 14, overflowWrap: "anywhere" }}>{i.label || "Invite link"}</div>
            <div style={{ fontSize: 12.5, color: MUT }}>Waiting for them to join. The link works until {day(i.expires_at)}.</div>
          </div>
          <button style={textBtn} disabled={busy} onClick={() => cancel(i.id)} aria-label={"Cancel invite" + (i.label ? " for " + i.label : "")}>Cancel</button>
        </div>
      ))}

      {link && (
        <div data-testid="bt-invite-link" style={{ marginTop: 12, background: "#F3FBF9", border: "1px solid #BFE3DC", borderRadius: 12, padding: 14 }}>
          <div style={{ fontWeight: 700, fontSize: 14, color: TEAL_D }}>Send this link{link.label ? " to " + link.label : ""}</div>
          <div style={{ fontSize: 13, color: "#44534f", lineHeight: 1.5, margin: "4px 0 10px" }}>It works for one person, for 7 days. Whoever opens it first can join, so send it only to them. For your privacy we can't show it again.</div>
          <input readOnly value={link.url} aria-label="Invite link" onFocus={(e) => e.target.select()} style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", border: "1px solid " + LINE, borderRadius: 9, fontSize: 13, color: INK, background: "#fff" }} />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
            {typeof navigator !== "undefined" && navigator.share && <button style={solid} onClick={send}>Send link</button>}
            <button style={ghost} onClick={copy}>Copy link</button>
          </div>
        </div>
      )}
      {!link && left > 0 && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Who is it for? (optional)" aria-label="Who is the invite for?"
            onKeyDown={(e) => { if (e.key === "Enter" && !busy) invite(); }}
            style={{ flex: "1 1 180px", minWidth: 0, padding: "10px 12px", border: "1.5px solid " + LINE, borderRadius: 10, fontSize: 16 }} />
          <button style={{ ...solid, opacity: busy ? .6 : 1 }} disabled={busy} onClick={invite}>{busy ? "One moment…" : "Make an invite link"}</button>
        </div>
      )}
      {link && left > 0 && <button style={{ ...textBtn, color: TEAL, marginTop: 6 }} onClick={() => { setLink(null); setMsg(""); }}>Invite someone else</button>}
      {msg && <div role="status" style={{ marginTop: 10, fontSize: 13, color: TEAL_D, fontWeight: 600 }}>{msg}</div>}
    </div>
  );
}

// Homes other people share with me, wherever I am in the app. Leaving is always possible.
export function SharedWithMeCard({ user, activeId }) {
  const [homes, setHomes] = useState([]);
  const [msg, setMsg] = useState("");
  useEffect(() => { let live = true; allSharedHomes(SB).then((h) => { if (live) setHomes(h); }); return () => { live = false; }; }, []);
  if (!homes.length) return null;
  const leave = async (h) => {
    if (!window.confirm(`Leave ${h.name}? You'll need a new invite to come back. Anything you added stays there.`)) return;
    const { error } = await SB.rpc("remove_home_member", { p_org: h.id, p_user: user.id });
    if (error) { setMsg("Couldn't leave that home. Please try again."); return; }
    if (h.id === activeId) { setActiveHome(user.id); window.location.reload(); return; }
    setHomes((p) => p.filter((x) => x.id !== h.id));
  };
  return (
    <div style={card} data-testid="bt-shared-with-me">
      <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 8 }}>Shared with you</div>
      {homes.map((h) => (
        <div key={h.id} style={{ ...row, flexWrap: "wrap" }}>
          <div style={{ minWidth: 0, flex: "1 1 180px" }}>
            <div style={{ fontWeight: 700, fontSize: 14, overflowWrap: "anywhere" }}>{h.name}{h.id === activeId ? " (open now)" : ""}</div>
            <div style={{ fontSize: 12.5, color: MUT }}>{h.active ? (h.owner_name ? "Shared by " + h.owner_name : "Shared home") : "Paused: the owner's plan doesn't cover this right now."}</div>
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {h.active && h.id !== activeId && <button style={ghost} onClick={() => { setActiveHome(h.id); window.location.reload(); }}>Open</button>}
            <button style={textBtn} onClick={() => leave(h)} aria-label={"Leave " + h.name}>Leave</button>
          </div>
        </div>
      ))}
      {msg && <div role="status" style={{ marginTop: 8, fontSize: 13, color: RED }}>{msg}</div>}
    </div>
  );
}

export function openOwnHome(userId) { setActiveHome(userId); window.location.reload(); }

// Opened by an invite link once the person is signed in. Joining is always a choice, never automatic:
// on a shared computer the person signed in may not be the one who was invited.
export function JoinHome({ token, info, email, onClose }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const open = useCallback((orgId) => {
    setActiveHome(orgId);
    try { sessionStorage.removeItem("bt_open_add_first"); } catch (e) { /* ignore */ }
    dropHomeInvite(); window.location.reload();
  }, []);
  // Reopening the text message after joining: the link is used, but if it was used by this person it
  // still opens the home. Accepting a used link never adds anyone; the database answers "already" or "used".
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    if (!info) return;
    if (info.error !== "used") { setChecking(false); return; }
    let live = true;
    (async () => {
      try {
        const { data: r } = await SB.rpc("accept_home_invite", { p_token: token });
        if (!live) return;
        if (r?.ok) { open(r.org_id); return; }
      } catch (e) { /* shown as used below */ }
      if (live) setChecking(false);
    })();
    return () => { live = false; };
  }, [info, token, open]);
  const join = async () => {
    setBusy(true); setErr("");
    try {
      const { data: r, error } = await SB.rpc("accept_home_invite", { p_token: token });
      if (error || !r?.ok) { setErr(inviteError(r?.error)); setBusy(false); return; }
      open(r.org_id);
    } catch (e) { setErr(inviteError()); setBusy(false); }
  };
  const ready = info && !checking, good = ready && info.ok;
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 9000, background: "rgba(10,30,28,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div role="dialog" aria-modal="true" aria-labelledby="bt-join-title" style={{ ...card, margin: 0, maxWidth: 420, width: "100%", color: INK, boxShadow: "0 20px 60px rgba(0,0,0,.3)", maxHeight: "90vh", overflowY: "auto", boxSizing: "border-box" }}>
        <h2 id="bt-join-title" style={{ margin: "0 0 8px", fontSize: 21, color: TEAL_D, overflowWrap: "anywhere" }}>
          {!ready ? "Opening your invite…" : good ? `Join ${info.home}?` : "This invite can't be used"}
        </h2>
        {good && <p style={{ margin: "0 0 16px", fontSize: 14.5, lineHeight: 1.55, color: MUT, overflowWrap: "anywhere" }}>
          {info.owner || "Its owner"} invited you to share this home. You'll both see the same bins and items, and either of you can add, edit or delete them. Your own home stays separate and private.
          <br /><br />You're signed in as <b style={{ color: INK }}>{email}</b>. {info.owner || "The owner"} will see your name and email address.
        </p>}
        {ready && !good && <p style={{ margin: "0 0 16px", fontSize: 14.5, lineHeight: 1.55, color: MUT }}>{inviteError(info.error)}</p>}
        {err && <p role="alert" style={{ margin: "0 0 14px", fontSize: 14, color: RED }}>{err}</p>}
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          {good && <button style={{ ...solid, opacity: busy ? .6 : 1 }} disabled={busy} onClick={join}>{busy ? "Joining…" : "Join this home"}</button>}
          <button style={ghost} disabled={busy} onClick={onClose}>{good ? "Not now" : "Close"}</button>
        </div>
      </div>
    </div>
  );
}

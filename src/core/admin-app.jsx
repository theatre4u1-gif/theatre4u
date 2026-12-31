// Standalone admin app (Phase 8) — served on admin.artstracker.org (see IS_ADMIN_HOST in config.js).
// Self-contained: email/password sign-in, platform_admins gate, then the admin modules.
// First module: Content & Brand editor. Future: billing dashboard, business finance, etc.
import React, { useState, useEffect, useRef, useCallback } from "react";
import { SB } from "./supabase.js";
import { AdminBackContext } from "./admin-back.js";
import { CSS } from "./styles.js";
import { ContentBrandEditor } from "./content-editor.jsx";
import { OverviewDashboard } from "./admin-overview.jsx";
import { ProgramsDashboard } from "./admin-programs.jsx";
import { UsageDashboard } from "./admin-usage.jsx";
import { WatchDashboard } from "./admin-watch.jsx"; // reports + at-risk + data health + feedback
import { MoneyDashboard } from "./admin-money.jsx"; // Billing + Break-even + Bookkeeping
import { ItemsShortNotice } from "./ui.jsx";
import { AdminHub } from "./admin.jsx"; // the full in-app operations hub (users, leads, payments, feedback, labels, programs, accounts, districts, tools)

const PAGE_BG = "#f4f1ea";

const box = { fontFamily: "'DM Sans', -apple-system, Segoe UI, Roboto, sans-serif", color: "#2a2a2a" };

function Centered({ children }) {
  return (
    <div style={{ ...box, minHeight: "100vh", background: PAGE_BG, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
      {children}
    </div>
  );
}

function Login({ onSignedIn }) {
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e?.preventDefault?.();
    setBusy(true); setErr("");
    const { error } = await SB.auth.signInWithPassword({ email: email.trim(), password: pass });
    if (error) { setErr(error.message); setBusy(false); return; }
    onSignedIn?.();
    setBusy(false);
  };
  const signInGoogle = async () => {
    setBusy(true); setErr("");
    const { error } = await SB.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.href } });
    if (error) { setErr(error.message); setBusy(false); }
    // on success the browser redirects to Google, then back here
  };
  const inp = { width: "100%", padding: "11px 12px", borderRadius: 8, border: "1px solid #d5cfc4", fontSize: 14, boxSizing: "border-box", marginBottom: 12, fontFamily: "inherit" };
  return (
    <Centered>
      <form onSubmit={submit} style={{ background: "#fff", border: "1px solid #e6e0d6", borderRadius: 14, padding: 30, width: "100%", maxWidth: 380, boxShadow: "0 8px 40px rgba(0,0,0,.08)" }}>
        <div style={{ fontSize: 20, fontWeight: 800, marginBottom: 4 }}>Admin</div>
        <div style={{ fontSize: 13, color: "#888", marginBottom: 20 }}>Theatre4u · ArtsTracker — platform admin only</div>
        <button type="button" onClick={signInGoogle} disabled={busy}
          style={{ width: "100%", padding: "11px 12px", borderRadius: 8, border: "1px solid #d5cfc4", background: "#fff", color: "#333", fontWeight: 700, fontSize: 14, cursor: busy ? "default" : "pointer", fontFamily: "inherit", display: "flex", alignItems: "center", justifyContent: "center", gap: 9, marginBottom: 16 }}>
          <span style={{ fontWeight: 800, color: "#4285F4", fontSize: 16 }}>G</span> Continue with Google
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 10, margin: "0 0 16px", color: "#bbb", fontSize: 12 }}>
          <div style={{ flex: 1, height: 1, background: "#e6e0d6" }} />or<div style={{ flex: 1, height: 1, background: "#e6e0d6" }} />
        </div>
        <input style={inp} type="email" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
        <input style={inp} type="password" placeholder="Password" value={pass} onChange={e => setPass(e.target.value)} />
        {err && <div style={{ color: "#c0392b", fontSize: 13, marginBottom: 12 }}>{err}</div>}
        <button type="submit" disabled={busy} style={{ width: "100%", padding: "11px 12px", borderRadius: 8, border: "none", background: busy ? "#c9bfa0" : "#c4922a", color: "#fff", fontWeight: 800, fontSize: 14, cursor: busy ? "default" : "pointer", fontFamily: "inherit" }}>
          {busy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    </Centered>
  );
}

const MODULES = [
  { id: "overview", label: "Pulse" },
  { id: "programs", label: "Programs" },
  { id: "money", label: "Money" },
  { id: "watch", label: "Watch" },
  { id: "usage", label: "Usage" },
  { id: "districts", label: "Districts" },
  { id: "tools", label: "Tools" },
  { id: "content", label: "Content & Brand" },
];

export function AdminApp() {
  const [phase, setPhase] = useState("loading"); // loading | login | denied | ok
  const [user, setUser] = useState(null);
  const [mod, setMod] = useState("overview");
  const [door, setDoor] = useState("all"); // all | theatre4u | artstracker — filters the org-based modules
  const [refreshKey, setRefreshKey] = useState(0); // bump to remount the active module (refetch)
  const [refreshedAt, setRefreshedAt] = useState(() => Date.now());

  // Keep the admin app out of search engines (belt-and-suspenders to the X-Robots-Tag header in middleware.js).
  useEffect(() => {
    let m = document.querySelector('meta[name="robots"]');
    if (!m) { m = document.createElement("meta"); m.setAttribute("name", "robots"); document.head.appendChild(m); }
    m.setAttribute("content", "noindex, nofollow");
    document.title = "Admin — Theatre4u / ArtsTracker";
  }, []);

  const check = async () => {
    const { data: { session } } = await SB.auth.getSession();
    const u = session?.user || null;
    setUser(u);
    if (!u) { setPhase("login"); return; }
    const { data } = await SB.from("platform_admins").select("id").eq("id", u.id).maybeSingle();
    setPhase(data ? "ok" : "denied");
  };

  useEffect(() => {
    check();
    const { data: sub } = SB.auth.onAuthStateChange(() => check());
    return () => { try { sub?.subscription?.unsubscribe?.(); } catch (e) {} };
  }, []);

  // ── Browser Back guard: keep Back inside admin, stepping through internal screens ──
  const backHandlers = useRef([]); // stack of module handlers for open consoles/drills
  const registerBack = useCallback((fn) => {
    backHandlers.current.push(fn);
    return () => { backHandlers.current = backHandlers.current.filter(h => h !== fn); };
  }, []);
  const tabStack = useRef(["overview"]);
  const goTab = (id) => {
    if (id !== mod) { tabStack.current.push(id); try { window.history.pushState({ adm: 1 }, ""); } catch (e) {} setRefreshedAt(Date.now()); }
    setMod(id);
  };
  const doRefresh = () => { setRefreshKey(k => k + 1); setRefreshedAt(Date.now()); };
  // Auto-refresh the active tab when you return to it — but never while a console/drill is open.
  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState !== "visible") return;
      if (backHandlers.current.length) return;
      if (Date.now() - refreshedAt < 60000) return;
      doRefresh();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [refreshedAt]);
  useEffect(() => {
    try { window.history.pushState({ adm: 1 }, ""); } catch (e) {}
    const onPop = () => {
      try { window.history.pushState({ adm: 1 }, ""); } catch (e) {} // re-seed so Back never leaves admin
      const hs = backHandlers.current;
      if (hs.length) { hs[hs.length - 1](); return; } // 1) close the deepest open console/drill
      if (tabStack.current.length > 1) { tabStack.current.pop(); setMod(tabStack.current[tabStack.current.length - 1]); } // 2) previous tab
      // 3) nothing to go back to → stay put
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const signOut = async () => { await SB.auth.signOut(); setUser(null); setPhase("login"); };

  if (phase === "loading") return <Centered><div style={{ color: "#999" }}>Loading…</div></Centered>;
  if (phase === "login")   return <Login onSignedIn={check} />;
  if (phase === "denied")  return (
    <Centered>
      <div style={{ background: "#fff", border: "1px solid #e6e0d6", borderRadius: 14, padding: 30, maxWidth: 420, textAlign: "center" }}>
        <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 8 }}>Not authorized</div>
        <div style={{ fontSize: 13, color: "#777", marginBottom: 18 }}>{user?.email} is not a platform admin.</div>
        <button onClick={signOut} style={{ padding: "9px 20px", borderRadius: 8, border: "1px solid #d5cfc4", background: "#fff", cursor: "pointer", fontFamily: "inherit", fontWeight: 700 }}>Sign out</button>
      </div>
    </Centered>
  );

  // Authorized admin shell
  return (
    <AdminBackContext.Provider value={registerBack}>
    <div style={{ ...box, minHeight: "100vh", background: PAGE_BG }}>
      {/* Load the shared app stylesheet so the embedded Admin Hub (which uses the app's CSS
          variables and classes) renders correctly. The standalone dashboards use only inline
          styles, so they are unaffected. */}
      <style>{CSS}</style>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "14px 24px", background: "#1a0f06", color: "#f0e6d3" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          <span style={{ fontWeight: 800, fontSize: 16, color: "#e8b85d" }}>Admin</span>
          <nav style={{ display: "flex", gap: 6 }}>
            {MODULES.map(m => (
              <button key={m.id} onClick={() => goTab(m.id)}
                style={{ padding: "6px 14px", borderRadius: 7, border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 13, fontWeight: 700, background: mod === m.id ? "#c4922a" : "transparent", color: mod === m.id ? "#1a0f06" : "rgba(240,230,211,.75)" }}>
                {m.label}
              </button>
            ))}
          </nav>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 12 }}>
          <span style={{ color: "rgba(240,230,211,.4)" }}>updated {new Date(refreshedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
          <button onClick={doRefresh} style={{ padding: "5px 12px", borderRadius: 7, border: "1px solid rgba(240,230,211,.25)", background: "transparent", color: "rgba(240,230,211,.85)", cursor: "pointer", fontFamily: "inherit", fontSize: 12 }}>↻ Refresh</button>
          <span style={{ color: "rgba(240,230,211,.6)" }}>{user?.email}</span>
          <button onClick={signOut} style={{ padding: "5px 12px", borderRadius: 7, border: "1px solid rgba(240,230,211,.25)", background: "transparent", color: "rgba(240,230,211,.85)", cursor: "pointer", fontFamily: "inherit", fontSize: 12 }}>Sign out</button>
        </div>
      </header>
      {["overview", "programs", "usage", "money", "watch"].includes(mod) && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 24px", background: "#241608", borderBottom: "1px solid rgba(240,230,211,.08)" }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "rgba(240,230,211,.5)", textTransform: "uppercase", letterSpacing: .5, marginRight: 2 }}>Site</span>
          {[["all", "All"], ["theatre4u", "Theatre4u"], ["artstracker", "ArtsTracker"], ["bintrove", "BinTrove"]].map(([id, label]) => (
            <button key={id} onClick={() => setDoor(id)}
              style={{ padding: "5px 14px", borderRadius: 7, border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, background: door === id ? "#c4922a" : "rgba(240,230,211,.08)", color: door === id ? "#1a0f06" : "rgba(240,230,211,.75)" }}>{label}</button>
          ))}
        </div>
      )}
      <ItemsShortNotice/>
      <main style={{ padding: "26px 20px 60px" }}>
        {mod === "overview" && <OverviewDashboard key={refreshKey} door={door} />}
        {mod === "programs" && <ProgramsDashboard key={refreshKey} door={door} />}
        {mod === "money" && <MoneyDashboard key={refreshKey} door={door} userId={user?.id} />}
        {mod === "watch" && <WatchDashboard key={refreshKey} door={door} />}
        {mod === "usage" && <UsageDashboard key={refreshKey} door={door} />}
        {mod === "districts" && <AdminHub key={refreshKey} currentUser={user} org={null} only={["districts"]} initialTab="districts" />}
        {mod === "tools" && <AdminHub key={refreshKey} currentUser={user} org={null} only={["labels", "tools"]} initialTab="labels" />}
        {mod === "content" && <ContentBrandEditor key={refreshKey} userId={user?.id} />}
      </main>
    </div>
    </AdminBackContext.Provider>
  );
}

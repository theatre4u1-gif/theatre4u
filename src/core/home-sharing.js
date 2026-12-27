// BinTrove household sharing: invite links and the homes shared with a person. BinTrove only.
// The rules (who may join, plan limits, what a guest can touch) live in the database:
// backends/bintrove/staged-sql/20261227_home_sharing.sql
const KEY = "bt_home_invite";
const DAYS_7 = 7 * 86400000;
const device = () => { try { return window.localStorage; } catch (e) { return null; } };

export function inviteTokenFrom(hash) {
  return (/^#\/join\/([0-9a-f]{64})$/i.exec(String(hash || "")) || [])[1] || null;
}

// The link opens /#/join/<secret>. It's kept on the device, not the tab, because Google sign-in and
// password-reset emails both come back without it. home-bintrove.html does the same before any
// tracking script loads, so the secret never stays in the address bar.
export function captureHomeInvite(fromHashOnly = false, { store = device(), loc = window.location, history = window.history, now = Date.now() } = {}) {
  const token = inviteTokenFrom(loc.hash);
  if (token) {
    try { store.setItem(KEY, JSON.stringify({ token, at: now })); } catch (e) { /* private mode */ }
    history.replaceState(history.state, "", loc.pathname + (loc.search || ""));
    return token;
  }
  if (fromHashOnly) return null;
  try {
    const saved = JSON.parse(store.getItem(KEY) || "null");
    if (saved && inviteTokenFrom("#/join/" + saved.token) && now - saved.at < DAYS_7) return saved.token;
    store.removeItem(KEY);
  } catch (e) { /* nothing saved */ }
  return null;
}
export function dropHomeInvite(store = device()) { try { store.removeItem(KEY); } catch (e) { /* ignore */ } }

export const inviteLink = (token, origin) => origin + "/#/join/" + token;

const INVITE_ERRORS = {
  used: "This invite link has already been used. Ask for a new one.",
  expired: "This invite link has expired. Ask for a new one.",
  not_found: "This invite link doesn't work any more. Ask for a new one.",
  full: "This home is already shared with as many people as its plan allows. Ask its owner to make room or upgrade.",
  own_home: "This is your own home. Send the link to the person you want to share it with.",
};
export const inviteError = (code) => INVITE_ERRORS[code] || "Something went wrong. Please check your connection and try again.";

export async function inviteInfo(SB, token) {
  try {
    const { data, error } = await SB.rpc("home_invite_info", { p_token: token });
    return error || !data ? { ok: false, error: "network" } : data;
  } catch (e) { return { ok: false, error: "network" }; }
}

// With no home chosen yet on this device, open the person's own home if they already keep things in it,
// so they don't add to someone else's by mistake. Otherwise the shared home opens. (app.html does the same.)
export async function ownHomeInUse(SB, userId) {
  try {
    const { data } = await SB.from("items").select("id").eq("org_id", userId).limit(1);
    return Array.isArray(data) && data.length > 0;
  } catch (e) { return false; }
}

export async function allSharedHomes(SB) {
  try {
    const { data, error } = await SB.rpc("my_shared_homes");
    return error || !Array.isArray(data) ? [] : data;
  } catch (e) { return []; }
}

// Same shape as an org_members row, so the app's existing "active program" code can use it.
// role stays null: someone a home is shared with can add, edit and remove things like its owner can.
export async function loadSharedHomes(SB) {
  return (await allSharedHomes(SB)).filter((h) => h.active).map((h) => ({ org_id: h.id, role: null, vertical: null, orgs: h }));
}

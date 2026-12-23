// BinTrove sign-up helpers: where a new household came from, first-run hand-off, and
// detecting browsers built into social apps. BinTrove only — school doors never call these.
import { IS_BINTROVE } from "./config.js";

const SRC_KEY = "bt_signup_source";
const loggedKey = (orgId) => "bt_signup_logged_" + orgId;
const NEW_ACCOUNT_MS = 10 * 60 * 1000;

const session = () => { try { return window.sessionStorage; } catch (e) { return null; } };
const local = () => { try { return window.localStorage; } catch (e) { return null; } };

// bintrove.com/holiday — the seasonal "pack it away" landing page.
export function isHolidayPath(pathname) {
  return /^\/holiday\/?$/i.test(String(pathname || ""));
}

// Facebook, Instagram, TikTok etc. open links in a browser built into their own app. Google
// refuses to sign people in there, so the sign-up form offers email first instead.
export function isInAppBrowser(ua) {
  return /FBAN|FBAV|FB_IAB|Instagram|musical_ly|BytedanceWebview|TikTok|Pinterest\/|Snapchat|LinkedInApp|Line\//i.test(String(ua || ""));
}

// First touch wins: the outside site and campaign that brought this visit, kept for the tab so
// it survives moving between pages and the round trip to Google/Apple. Our own pages and the
// sign-in providers are never a "source".
export function readSource(search, referrer) {
  const p = new URLSearchParams(search || "");
  const clean = (v) => (v ? String(v).slice(0, 120) : null);
  let ref = null;
  try {
    const u = new URL(referrer);
    if (!/(^|\.)bintrove\.com$|^accounts\.google\.|^appleid\.apple\.com$|\.supabase\.co$/i.test(u.hostname)) ref = u.origin + u.pathname;
  } catch (e) { /* no referrer */ }
  return { utm_source: clean(p.get("utm_source")), utm_medium: clean(p.get("utm_medium")), utm_campaign: clean(p.get("utm_campaign")), referrer: ref };
}

export function captureSource(search, referrer, store = session()) {
  if (!store) return;
  try {
    const now = readSource(search, referrer);
    const had = JSON.parse(store.getItem(SRC_KEY) || "null");
    if (had && (had.utm_source || had.referrer)) return;
    store.setItem(SRC_KEY, JSON.stringify(now));
  } catch (e) { /* private mode */ }
}

export function savedSource(store = session()) {
  try { return JSON.parse(store.getItem(SRC_KEY) || "null") || {}; } catch (e) { return {}; }
}

// Called for every brand-new household, from the email form and after a Google/Apple return.
// Both can run for the same person, so the mark is set first and only one of them records.
// Returns true when this call was the one that recorded the sign-up.
export function recordSignup(SB, orgId, method, { store = local(), track = typeof window !== "undefined" ? window.btTrack : null, source = savedSource() } = {}) {
  if (!orgId) return false;
  try {
    if (store) {
      if (store.getItem(loggedKey(orgId))) return false;
      store.setItem(loggedKey(orgId), "1");
    }
  } catch (e) { /* private mode: still record */ }
  try {
    Promise.resolve(SB.from("signup_events").insert({
      org_id: orgId,
      referrer: source.referrer || null,
      utm_source: source.utm_source || null,
      utm_medium: source.utm_medium || null,
      utm_campaign: source.utm_campaign || null,
    })).catch(() => {});
  } catch (e) { /* tracking never blocks sign-up */ }
  try { if (track) track("sign_up", { method }); } catch (e) { /* ad blockers */ }
  return true;
}

export function isBrandNew(createdAt, now = Date.now()) {
  const t = createdAt ? Date.parse(createdAt) : NaN;
  // Both ways, so a device clock that runs slow doesn't make an old account look new.
  return Number.isFinite(t) && Math.abs(now - t) < NEW_ACCOUNT_MS;
}

// What opens first for a new household: people from the holiday page land on the one-photo
// scan it promised; everyone else on Add Item. Read once by app-root after the account loads.
export function setHolidayVisitor(store = session()) { try { store.setItem("bt_from_holiday", "1"); } catch (e) { /* ignore */ } }
export function firstRunStep(store = session()) {
  try { return store.getItem("bt_from_holiday") === "1" ? "scan" : "add"; } catch (e) { return "add"; }
}
// Ask app-root to open that step, once per household on this device.
export function startFirstRun(orgId, { tab = session(), device = local() } = {}) {
  try {
    const k = "bt_first_run_" + orgId;
    if (device.getItem(k)) return;
    device.setItem(k, "1");
    tab.setItem("bt_open_add_first", firstRunStep(tab));
  } catch (e) { /* ignore */ }
}

if (IS_BINTROVE && typeof window !== "undefined") {
  captureSource(window.location.search, document.referrer);
  if (isHolidayPath(window.location.pathname)) setHolidayVisitor();
}

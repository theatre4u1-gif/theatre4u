// BinTrove: which simple step a new home reached ("camera_opened"), and the one-time weekend reminder.
// Never what is in a photo, never the name of an item or a bin. Each step is kept once per home.
// Until the tables exist (backends/bintrove/staged-sql/20261230_*), steps go nowhere and the reminder stays hidden.
import { IS_BINTROVE } from "./config.js";

export const STEPS = ["first_screen_shown", "camera_opened", "library_opened", "practice_opened", "photo_chosen", "scan_failed", "scan_stopped",
  "list_shown", "list_closed", "items_saved", "type_instead", "form_closed", "looked_around", "bin_made", "bin_ask_shown", "bin_ask_no", "reminder_asked"];

const session = () => { try { return window.sessionStorage; } catch (e) { return null; } };
const local = () => { try { return window.localStorage; } catch (e) { return null; } };
const get = (s, k) => { try { return s.getItem(k); } catch (e) { return null; } };
const set = (s, k, v) => { try { s.setItem(k, v); } catch (e) { /* private mode */ } };

// Never waited for, and never shown to the person if it fails. A step is only remembered as sent once it's
// stored (or already was, 23505), so one lost to a bad connection is sent again the next time it happens.
const sending = new Set();
export function noteStep(sb, orgId, step, store = local()) {
  if (!orgId || !STEPS.includes(step)) return false;
  const k = "bt_step_" + orgId + "_" + step;
  if (sending.has(k) || get(store, k)) return false;
  sending.add(k);
  const done = (r) => { if (r && (!r.error || r.error.code === "23505")) set(store, k, "1"); sending.delete(k); };
  try { Promise.resolve(sb.from("first_steps").insert({ org_id: orgId, step })).then(done, () => done()); } catch (e) { done(); }
  return true;
}

// The first screen and the "What's inside?" question each stay away for the rest of a visit once turned down.
export const quiet = (what, orgId, tab = session()) => get(tab, "bt_quiet_" + what + "_" + orgId) === "1";
export const setQuiet = (what, orgId, tab = session()) => set(tab, "bt_quiet_" + what + "_" + orgId, "1");

// bintrove.com/?photo=1, the link in the reminder. Kept for the tab, so it survives signing in.
export function capturePhotoLink(search, tab = session()) {
  const p = new URLSearchParams(search || "");
  if (p.get("photo") !== "1") return null;
  set(tab, "bt_open_photo", "1");
  p.delete("photo");
  return p.toString();
}
export const photoLinkWaiting = (tab = session()) => get(tab, "bt_open_photo") === "1";
export function takePhotoLink(tab = session()) {
  const on = get(tab, "bt_open_photo") === "1";
  try { tab.removeItem("bt_open_photo"); } catch (e) { /* ignore */ }
  return on;
}

// The first screen opens for an owner with nothing saved, or for anyone who followed the reminder's link.
export function wantsFirstPhoto({ org, itemCount, itemsKnown, fromLink, busy, tab = session() }) {
  if (!org?.id || org._isMember || busy) return false;
  if (org.account_status && org.account_status !== "active") return false;
  if (fromLink) return true;
  return !!itemsKnown && itemCount === 0 && !quiet("first", org.id, tab);
}

// The database picks the day, in Pacific time. This only picks matching words for the button.
export function reminderLabel(now = new Date()) {
  const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Los_Angeles" }).format(now);
  return day === "Sun" ? "Remind me next weekend" : day === "Sat" ? "Remind me tomorrow" : "Remind me this weekend";
}
export function dayWords(date) {
  const [y, m, d] = String(date || "").split("-").map(Number);
  if (!y || !m || !d) return "this weekend";
  return new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}
// null: can't be offered (no table yet, or no connection). Otherwise {row}, where row is null until it's asked for.
export async function readReminder(sb, orgId) {
  try {
    const { data, error } = await sb.from("weekend_reminders").select("send_on,status").eq("org_id", orgId);
    return error || !Array.isArray(data) ? null : { row: data[0] || null };
  } catch (e) { return null; }
}
export async function askReminder(sb, orgId) {
  try {
    const { data, error } = await sb.rpc("remind_me_this_weekend", { p_org_id: orgId });
    if (error) return { error: /BINTROVE_OPTED_OUT/.test(error.message || "") ? "opted_out" : "failed" };
    return data ? { on: data } : { error: "failed" };
  } catch (e) { return { error: "failed" }; }
}

if (IS_BINTROVE && typeof window !== "undefined") {
  const rest = capturePhotoLink(window.location.search);
  if (rest !== null) { try { window.history.replaceState({}, "", window.location.pathname + (rest ? "?" + rest : "") + window.location.hash); } catch (e) { /* ignore */ } }
}

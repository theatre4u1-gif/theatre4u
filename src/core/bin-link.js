// BinTrove: link items to bins by id (storage_locations.id → items.location_id).
// Scanning a bin's QR label opens /#/location/<id>, which lists items by location_id, so an
// item only "shows up in its bin" when location_id is set. The free-text items.location is
// kept in sync with the bin's name for display and search.
//
// The phone app (src/public/app.html) can't import this module, so it carries an inline copy
// between BEGIN_BIN_HELPERS / END_BIN_HELPERS. src/core/bin-link.test.js runs the same tests
// against both copies to keep them identical in behaviour.

const keyFor = (orgId) => "bt_last_bin_" + (orgId || "");

// Remember the last bin the user filed into, per household. Storage failures are ignored.
export function rememberBin(orgId, binId, store) {
  const s = store || (typeof localStorage !== "undefined" ? localStorage : null);
  if (!s || !orgId) return;
  try { binId ? s.setItem(keyFor(orgId), String(binId)) : s.removeItem(keyFor(orgId)); } catch (e) { /* private mode etc. */ }
}

export function recallBin(orgId, store) {
  const s = store || (typeof localStorage !== "undefined" ? localStorage : null);
  if (!s || !orgId) return "";
  try { return s.getItem(keyFor(orgId)) || ""; } catch (e) { return ""; }
}

// Which bin should a new item start in? An explicit preset (the bin being filled, or the bin
// the user is looking at) wins; otherwise the remembered bin. Either one only counts if it is
// in `bins` — the household's own, already-loaded bins — so a scanned label for someone else's
// bin or a deleted bin is never preselected. Callers must wait for bins to load first.
export function pickDefaultBin(bins, presetId, rememberedId) {
  const list = Array.isArray(bins) ? bins : [];
  const has = (id) => !!id && list.some((b) => b && String(b.id) === String(id));
  if (has(presetId)) return String(presetId);
  if (has(rememberedId)) return String(rememberedId);
  return "";
}

// Someone who chose "Skip for now" isn't asked for a bin again on this device.
const skipKey = (orgId) => "bt_bin_skip_" + (orgId || "");
export function skipBinAsk(orgId, store) {
  const s = store || (typeof localStorage !== "undefined" ? localStorage : null);
  if (!s || !orgId) return;
  try { s.setItem(skipKey(orgId), "1"); } catch (e) { /* private mode etc. */ }
}
export function binAskSkipped(orgId, store) {
  const s = store || (typeof localStorage !== "undefined" ? localStorage : null);
  if (!s || !orgId) return false;
  try { return s.getItem(skipKey(orgId)) === "1"; } catch (e) { return false; }
}

// Apply a bin choice to an item row: sets location_id and mirrors the bin name into location.
// Choosing "no bin" clears location_id and, if the text still named the old bin, the text too.
export function withBin(row, bin, prevBin) {
  const r = { ...(row || {}) };
  if (bin && bin.id) {
    r.location_id = bin.id;
    r.location = bin.name || "";
  } else {
    r.location_id = null;
    if (prevBin && (r.location || "") === (prevBin.name || "")) r.location = "";
  }
  return r;
}

const norm = (s) => String(s == null ? "" : s).trim().toLowerCase().replace(/\s+/g, " ");

// Match free text (an old "location" value) to exactly one bin by name or label code.
// Returns the bin, or null when there is no match or more than one candidate.
export function matchBinByText(bins, text) {
  const t = norm(text);
  if (!t) return null;
  const hits = (Array.isArray(bins) ? bins : []).filter((b) => b && (norm(b.name) === t || (b.code && norm(b.code) === t)));
  return hits.length === 1 ? hits[0] : null;
}

// Friendly text for the server-side plan cap (BINTROVE_CAP:<items|bins>:<plan>).
export function capMessage(errMsg) {
  const m = /BINTROVE_CAP:(items|bins)/.exec(String(errMsg || ""));
  if (!m) return null;
  return m[1] === "bins"
    ? "You've used all the bins on your plan. Upgrade in Account to add more bins."
    : "You've reached your plan's item limit. Upgrade in Account to add more items.";
}

// Said after a bin is made or deleted, so the BinTrove menu can count again. Nothing listens on the school sites.
export const BINS_CHANGED = "bt-bins-changed";
export const binsChanged = () => { try { window.dispatchEvent(new Event(BINS_CHANGED)); } catch (e) { /* no window */ } };

// "3 bins · 14 items" under My Bins in the BinTrove menu. bins is null until it has been counted.
const count = (n, word) => n.toLocaleString("en-US") + " " + word + (n === 1 ? "" : "s");
export const menuCounts = (bins, items) => (!bins && !items ? "" : [bins == null ? "" : count(bins, "bin"), count(items, "item")].filter(Boolean).join(" · "));

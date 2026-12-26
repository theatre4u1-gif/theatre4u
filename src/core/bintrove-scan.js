// BinTrove: a scanned QR label, held on to until the person is signed in.
// A label opens /#/location/<bin id> or /#/item/<item id>. What's in someone's home is private,
// so both need a sign-in first. Google and Apple sign-in leave the page and come back without
// that part of the address, so the scan waits in this tab's storage. BinTrove only.
const KEY = "bt_scan";
const tab = () => { try { return window.sessionStorage; } catch (e) { return null; } };

export function saveScan(scan, store = tab()) {
  try { store.setItem(KEY, JSON.stringify(scan)); } catch (e) { /* private mode */ }
}

// Read once: a scan never opens a second time.
export function takeScan(store = tab()) {
  try {
    const s = JSON.parse(store.getItem(KEY) || "null");
    store.removeItem(KEY);
    return s && (s.kind === "bin" || s.kind === "item") && s.id ? s : null;
  } catch (e) { return null; }
}

// Row security makes someone else's bin or item look the same as one that was deleted, so the
// message covers both.
export function notYoursMessage(kind) {
  return kind === "bin"
    ? "That bin isn't in your BinTrove account. If it's someone else's, ask them to send you its share link. If it was yours, it may have been deleted."
    : "That item isn't in your BinTrove account. It may belong to someone else, or it may have been deleted.";
}

// Where the sign-in is kept: the browser's own storage, plus a copy in this page's memory.
//
// Why: an iPhone can empty a site's storage while the page is still open (seen Dec 31 2026: the person
// left the page for a minute, came back, and both localStorage and sessionStorage were blank). The
// screen still looked signed in, but every request went out signed out: photos were refused and
// changes were dropped without a word. With the copy, an open page keeps working.
//
// A real sign-out must still win. MARK is written next to the sign-in, so:
//   sign-in gone, MARK still there → someone signed out (this tab, another tab, any page) → forget it
//   sign-in gone, MARK gone too    → the whole storage was emptied → use the copy
// The copy is never written back, not even when the sign-in renews, so clearing the browser's data
// still ends the sign-in on reload and in new tabs. Signing out writes MARK, for tabs holding a copy.
//
// src/public/app.html carries its own copy of this block; session-store.test.js runs both.
// BEGIN_SESSION_STORE
const SESSION_MARK = "t4u_storage_ok";
function makeSessionStore(getStore) {
  const copy = new Map();
  const read = (k) => { try { return getStore().getItem(k); } catch (e) { return null; } };
  const drop = (k) => { try { getStore().removeItem(k); } catch (e) { /* storage blocked */ } };
  const mark = () => { try { getStore().setItem(SESSION_MARK, "1"); } catch (e) { /* storage full or blocked */ } };
  return {
    getItem(k) {
      const v = read(k);
      if (v !== null) { copy.set(k, v); if (read(SESSION_MARK) === null) mark(); return v; }
      if (!copy.has(k)) return null;
      if (read(SESSION_MARK) !== null) { copy.delete(k); return null; }
      return copy.get(k);
    },
    setItem(k, v) {
      const emptied = copy.has(k) && read(k) === null && read(SESSION_MARK) === null;
      copy.set(k, v);
      if (emptied) return; // the storage was emptied under this page: a renewal stays in memory
      try { getStore().setItem(k, v); mark(); }
      catch (e) { drop(k); drop(SESSION_MARK); } // couldn't be saved: leave no old sign-in behind, use the copy
    },
    removeItem(k) { copy.delete(k); drop(k); if (/-auth-token$/.test(k)) mark(); }, // tell tabs that hold a copy
    forget() { copy.clear(); }, // signed out in another tab
  };
}
// END_SESSION_STORE
export { makeSessionStore, SESSION_MARK };

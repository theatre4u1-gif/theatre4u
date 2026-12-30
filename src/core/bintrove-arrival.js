// Keeping a home's plan up to date around a checkout, so nobody pays twice. Stripe sends buyers back to
// ?paid=1, and stripe-webhook saves the plan. If that is late, or a tab was open from before the purchase,
// the page would still show the checkout links to a home that has already paid.
import { useState, useEffect } from "react";
import { SB } from "./supabase.js";
import { IS_BINTROVE } from "./config.js";

const COLUMNS = "id,home_plan,plan_expires_at,stripe_customer_id,stripe_subscription_id,subscription_status";
const KEEP_MS = 24 * 3600 * 1000; // stop hiding the links after a day, in case nothing was really bought
const SLOW_MS = 2 * 60 * 1000;    // when to say it's taking too long
const key = (id) => "bt_paid_" + id;

// "plan" or "move": noted as someone leaves for Stripe, because a home on a Move pass can also buy a plan.
export const noteCheckout = (kind) => { try { sessionStorage.setItem("bt_checkout", kind); } catch (e) {} };

// Read as the page loads, because the app clears the address right after it opens. Kept until we know who is signed in.
try {
  if (IS_BINTROVE && new URLSearchParams(window.location.search).get("paid") === "1") {
    sessionStorage.setItem("bt_returned", JSON.stringify({ at: Date.now(), want: sessionStorage.getItem("bt_checkout") }));
    sessionStorage.removeItem("bt_checkout");
  }
} catch (e) {}

export function hasArrived(org, want) {
  return !!org?.stripe_subscription_id || (want !== "plan" && (org?.home_plan || "free") !== "free");
}

function readMark(id) {
  try {
    const back = sessionStorage.getItem("bt_returned");
    if (back) { localStorage.setItem(key(id), back); sessionStorage.removeItem("bt_returned"); }
    const mark = JSON.parse(localStorage.getItem(key(id)) || "null");
    return mark && Date.now() - mark.at < KEEP_MS ? mark : null;
  } catch (e) { return null; }
}

// Returns "" normally, "waiting" just after a purchase that hasn't reached this home yet, then "slow".
export function usePlanArrival({ enabled, user, org, setOrg }) {
  const own = enabled && !!user?.id && org?.id === user.id;
  const id = own ? user.id : null;
  const [mark, setMark] = useState(null);
  const [slow, setSlow] = useState(false);
  const waiting = !!id && !!mark && !hasArrived(org, mark.want);
  const subscribed = !!org?.stripe_subscription_id;

  useEffect(() => { setMark(id ? readMark(id) : null); }, [id]);
  useEffect(() => {
    if (!id || !mark || waiting) return;
    try { localStorage.removeItem(key(id)); } catch (e) {}
    setMark(null);
  }, [id, mark, waiting]);

  useEffect(() => {
    if (!id || subscribed) return;
    let live = true, timer = null;
    const read = async () => {
      try {
        const { data } = await SB.from("orgs").select(COLUMNS).eq("id", id).maybeSingle();
        if (live && data) setOrg((o) => (o?.id === data.id ? { ...o, ...data } : o));
      } catch (e) {}
    };
    // A tab that was left open: look again whenever the person comes back to it.
    const back = () => { if (document.visibilityState === "visible") read(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    window.addEventListener("pageshow", back);
    if (waiting) {
      const next = () => {
        const age = Date.now() - mark.at;
        setSlow(age > SLOW_MS);
        timer = setTimeout(async () => { await read(); if (live) next(); }, age > SLOW_MS ? 30000 : 3000);
      };
      read(); next();
    }
    return () => {
      live = false; clearTimeout(timer);
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
      window.removeEventListener("pageshow", back);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, subscribed, waiting, mark]);

  return waiting ? (slow ? "slow" : "waiting") : "";
}

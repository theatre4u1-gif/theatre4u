// Billing for a home that already pays for BinTrove: what it pays, moving to a bigger or yearly plan, and
// canceling. Buying through a payment link again would start a second subscription, so a paying home never
// sees those links; the home-plan function changes the subscription it already has.
import React, { useState, useEffect } from "react";
import { SB, callEdgeFn } from "./supabase.js";
import { BINTROVE_PLANS_DEF } from "./plans.js";

const TEAL = "#0F6E6B", INK = "#163230", LINE = "#e7e2d7", MUT = "#5d706d", RED = "#b0493e";
const btn = { padding: "11px 16px", borderRadius: 10, fontWeight: 700, fontSize: 14, cursor: "pointer", fontFamily: "inherit" };
const solid = { ...btn, background: TEAL, color: "#fff", border: "1.5px solid " + TEAL };
const plain = { ...btn, background: "#fff", color: INK, border: "1.5px solid " + LINE };
const HELP = "Something went wrong. Please try again, or email hello@bintrove.com.";
const money = (cents) => "$" + (cents % 100 ? (cents / 100).toFixed(2) : cents / 100);
const each = (interval) => (interval === "annual" ? "a year" : "a month");
const day = (unix) => new Date(unix * 1000).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });

async function ask(body) {
  try {
    const { data } = await SB.auth.getSession();
    const d = await callEdgeFn("home-plan", body, data?.session?.access_token || "");
    return d?.ok ? d : { ok: false, error: d?.error, message: d?.message || HELP };
  } catch (e) { return { ok: false, message: HELP }; }
}

// { has, info, error, load }. "has" stays true if Stripe can't be reached, so the payment links stay hidden.
export function usePaidPlan(org) {
  const subId = org?.stripe_subscription_id || null;
  const [info, setInfo] = useState(null);
  const [error, setError] = useState("");
  const [none, setNone] = useState(false); // Stripe says that subscription is over
  const load = async () => {
    setError("");
    const d = await ask({ action: "status" });
    if (!d.ok) setError(d.message); else if (d.plan) setInfo(d); else { setInfo(null); setNone(true); }
  };
  useEffect(() => { setInfo(null); setNone(false); if (subId) load(); /* eslint-disable-next-line */ }, [subId]);
  return { has: !!subId && !none, info, error, load };
}

export function PaidPlanLine({ paid }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!paid.has) return null;
  const { info } = paid;
  const manage = async () => {
    setBusy(true); setErr("");
    const d = await ask({ action: "portal" });
    if (d.ok) { window.location.href = d.url; return; }
    setBusy(false); setErr(d.message);
  };
  return (
    <div data-testid="bt-paid-plan" style={{ borderBottom: "1px solid " + LINE, paddingBottom: 16, marginBottom: 16, fontSize: 14, lineHeight: 1.55 }}>
      {info && <div style={{ color: INK, marginBottom: 10 }}>
        <b>{money(info.amount_cents)} {each(info.interval)}.</b>{" "}
        {info.ends_at
          ? <>Your plan is canceled and ends on {day(info.ends_at)}. After that your home is on Free, and nothing you added is deleted.</>
          : info.past_due
            ? <span style={{ color: RED, fontWeight: 600 }}>Your last payment didn't go through. Update your card to keep your plan.</span>
            : <>Renews on {day(info.renews_at)}, and you can cancel anytime before then.</>}
        <AfterCancel info={info} />
      </div>}
      {paid.error && <div role="alert" style={{ color: MUT, marginBottom: 10 }}>We couldn't load your billing details. <button onClick={paid.load} style={{ background: "none", border: "none", padding: 0, color: TEAL, fontWeight: 700, fontSize: 14, cursor: "pointer" }}>Try again</button></div>}
      <button onClick={manage} disabled={busy} style={{ ...plain, opacity: busy ? .6 : 1 }}>{busy ? "Opening…" : info?.ends_at ? "Manage or keep my plan" : "Manage or cancel"}</button>
      {err && <div role="alert" style={{ color: RED, fontWeight: 600, marginTop: 10 }}>{err}</div>}
    </div>
  );
}

// Changes aren't offered on a plan that is ending, so say how to get them back. Turning the plan back on brings
// back only bigger or yearly plans (and it renews), so anyone who wants less is told to wait instead.
function AfterCancel({ info }) {
  const yearly = info.interval === "annual", top = info.plan === "home_plus", least = info.plan === "starter";
  if (!info.ends_at || info.past_due || (top && yearly)) return null;
  const more = yearly ? "a bigger plan" : top ? "to pay yearly" : "a bigger plan, or to pay yearly";
  const less = [!least && "For a smaller plan", yearly && (least ? "To pay monthly" : "to pay monthly")].filter(Boolean).join(", or ");
  return (
    <div data-testid="bt-change-after-cancel" style={{ marginTop: 6 }}>
      Want {more} before then? Press the button below and turn your plan back on. {top || (yearly && info.plan === "home") ? "That choice" : "Those choices"} will then show on this page.{less && " " + less + ", wait until this one ends, then pick it."}
    </div>
  );
}

export function ChangePlan({ paid, cardStyle, onChanged }) {
  const [pick, setPick] = useState(null); // the move being looked at, with its price once Stripe answers
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState("");
  const { info } = paid;
  if (done) return (
    <div role="status" style={cardStyle}>
      <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 6 }}>{done}</div>
      <div style={{ color: MUT, fontSize: 14, marginBottom: 14 }}>We'll email your receipt.</div>
      <button onClick={() => window.location.reload()} style={solid}>Done</button>
    </div>
  );
  if (!info?.moves?.length) return null;
  const name = (m) => BINTROVE_PLANS_DEF[m.plan].label;
  const show = async (m) => {
    if (busy) return;
    setPick(m); setErr(""); setBusy(true);
    const d = await ask({ action: "preview", plan: m.plan, interval: m.interval });
    setBusy(false);
    if (d.ok) setPick({ ...m, due_cents: d.due_cents, at: d.at }); else { setPick(null); setErr(d.message); }
  };
  const confirm = async () => {
    if (busy) return;
    setBusy(true); setErr("");
    const d = await ask({ action: "change", plan: pick.plan, interval: pick.interval, due_cents: pick.due_cents, at: pick.at });
    setBusy(false);
    if (d.ok) { setDone(`You're now on ${name(pick)}, ${money(pick.amount_cents)} ${each(pick.interval)}.`); paid.load(); onChanged?.(pick.plan); return; } // the menu shows the plan too
    // Look the price up again before another try. Stripe repeats its first answer to an identical request,
    // so a card that has since been fixed would be refused again.
    setErr(d.message); setPick(null);
  };
  return (
    <div style={cardStyle} data-testid="bt-change-plan">
      <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 4 }}>Change your plan</div>
      <div style={{ color: MUT, fontSize: 14, marginBottom: 14 }}>You'll see the exact price before you pay anything.</div>
      {info.moves.map((m) => {
        const t = BINTROVE_PLANS_DEF[m.plan], open = pick && pick.plan === m.plan && pick.interval === m.interval;
        return (
          <div key={m.plan + m.interval} style={{ borderTop: "1px solid " + LINE, padding: "14px 0" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 200px" }}>
                <div style={{ fontWeight: 700 }}>{t.label}, {money(m.amount_cents)} {each(m.interval)}</div>
                <div style={{ fontSize: 13, color: MUT }}>{t.maxBins === Infinity ? "Unlimited bins and items" : `${t.maxBins} bins · ${t.maxItems} items`}{m.interval === "annual" ? ` · saves $${t.monthlyPrice * 12 - t.annualPrice} over paying monthly` : ""}</div>
              </div>
              {!open && <button onClick={() => show(m)} disabled={busy} style={plain}>{m.plan === info.plan ? "Switch to yearly" : "Choose " + t.label}</button>}
            </div>
            {open && (
              <div style={{ background: "#F3FBF9", border: "1px solid " + TEAL, borderRadius: 12, padding: 16, marginTop: 12, fontSize: 14, lineHeight: 1.6 }}>
                {pick.due_cents == null ? "Working out your price…" : <>
                  <div><b>You pay {money(pick.due_cents)} today.</b> That already takes off what's left of your current plan. After that it's {money(m.amount_cents)} {each(m.interval)} until you cancel.</div>
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
                    <button onClick={confirm} disabled={busy} style={{ ...solid, opacity: busy ? .6 : 1 }}>{busy ? "Changing…" : `Pay ${money(pick.due_cents)} and switch`}</button>
                    <button onClick={() => { setPick(null); setErr(""); }} disabled={busy} style={plain}>Keep my plan</button>
                  </div>
                </>}
              </div>
            )}
          </div>
        );
      })}
      {err && <div role="alert" style={{ color: RED, fontWeight: 600, fontSize: 14, margin: "4px 0 10px" }}>{err}</div>}
      <div style={{ fontSize: 12.5, color: MUT, lineHeight: 1.55, borderTop: "1px solid " + LINE, paddingTop: 12 }}>Want a smaller plan{info.interval === "annual" ? ", or to pay monthly" : ""}? Cancel above. Your plan keeps going until the end of the time you've paid for, and then you can pick another.</div>
    </div>
  );
}

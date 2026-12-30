// BinTrove Account page (home accounts only). Shows plan + usage vs caps + plans to buy (payment
// links) or, for a paying home, to move to (bintrove-billing.jsx) + sign out. Rendered instead of the school profile page
// when IS_BINTROVE. Separate file — school profile/settings are never touched.
import React, { useState, useEffect } from "react";
import { SB } from "./supabase.js";
import { BINTROVE_PLANS_DEF, BINTROVE_LINKS, stripeLink, scanLimitFor } from "./plans.js";
import { AccountInvoices } from "./billing.jsx";
import { useCurrentSale } from "./promo-bar.jsx";
import { ShareHomeCard, SharedWithMeCard, openOwnHome } from "./bintrove-sharing.jsx";
import { CloseAccount } from "./bintrove-close.jsx";
import { usePaidPlan, PaidPlanLine, ChangePlan } from "./bintrove-billing.jsx";
import { noteCheckout } from "./bintrove-arrival.js";
import { canBuyOnSale, salePrice, withSaleCode } from "./promo.js";

// Start of the current scan period for a plan (mirrors scan-item edge function).
function scanPeriodStart(plan, planExpiresAt) {
  const def = scanLimitFor(plan);
  const now = new Date();
  if (def.period === "lifetime") return new Date(0);
  if (def.period === "month") return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  if (planExpiresAt) return new Date(new Date(planExpiresAt).getTime() - 30 * 86400000);
  return new Date(now.getTime() - 30 * 86400000);
}

const TEAL = "#0F6E6B", TEAL_D = "#0A5450", GOLD = "#D3A13C", INK = "#163230", CREAM = "#FBF4E6", LINE = "#e7e2d7", MUT = "#5d706d";
const ORDER = ["starter", "home", "home_plus"];
const fmtCap = (n) => (n === Infinity || n === null ? "Unlimited" : n);

// Someone a home is shared with: whose home this is, and their own sign-in. Nothing here can change
// the owner's plan, billing or account, so none of the owner's cards below are shown to them.
export function BinTroveAccount({ user, org, setOrg, hasOwnHome = false, arrival = "" }) {
  return org?._isMember ? <GuestAccount user={user} org={org} hasOwnHome={hasOwnHome} /> : <OwnerAccount user={user} org={org} setOrg={setOrg} arrival={arrival} />;
}

const accountWrap = { maxWidth: 820, margin: "0 auto", padding: "8px 4px 40px", color: INK, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif" };
const accountCard = { background: "#fff", border: "1px solid " + LINE, borderRadius: 16, padding: 22, marginBottom: 18 };
const accountBtn = { background: "none", border: "1.5px solid " + LINE, color: INK, padding: "10px 18px", borderRadius: 10, fontWeight: 700, cursor: "pointer" };
const signOut = async () => { try { await SB.auth.signOut(); } catch (e) {} window.location.href = "/"; };

function GuestAccount({ user, org, hasOwnHome }) {
  return (
    <div style={accountWrap}>
      <div style={accountCard}>
        <div style={{ fontSize: 13, color: MUT, fontWeight: 700, letterSpacing: .3 }}>YOU'RE IN A SHARED HOME</div>
        <div style={{ fontSize: 24, fontWeight: 800, margin: "2px 0 8px", color: TEAL, overflowWrap: "anywhere" }}>{org.name}</div>
        <div style={{ fontSize: 14, color: MUT, lineHeight: 1.55 }}>
          {org.owner_name ? org.owner_name + " shares this home with you." : "This home is shared with you."} You can see, add, edit and delete its bins and items. Its owner looks after the plan, billing and who it's shared with.
        </div>
        {hasOwnHome && <button onClick={() => openOwnHome(user.id)} style={{ ...accountBtn, marginTop: 14 }}>Open my own home</button>}
      </div>
      <SharedWithMeCard user={user} activeId={org.id} />
      <div style={accountCard}>
        <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 12 }}>Account</div>
        <div style={{ fontSize: 14, color: MUT, marginBottom: 4 }}>Signed in as</div>
        <div style={{ fontSize: 15, marginBottom: 16, overflowWrap: "anywhere" }}>{user?.email}</div>
        <button onClick={signOut} style={accountBtn}>Sign out</button>
        {hasOwnHome && <div style={{ fontSize: 12, color: MUT, marginTop: 12 }}>To upgrade your own home or close your account, open your own home first.</div>}
      </div>
    </div>
  );
}

function OwnerAccount({ user, org, setOrg, arrival }) {
  const paid = usePaidPlan(org); // only for a home with a subscription
  const plan = paid.info?.plan || org?.home_plan || "free";
  const def = BINTROVE_PLANS_DEF[plan] || BINTROVE_PLANS_DEF.free;
  const [bins, setBins] = useState(null);
  const [items, setItems] = useState(null);
  const [scans, setScans] = useState(null);
  const orgId = org?.id || user?.id;
  const scanDef = scanLimitFor(plan);
  const liveSale = useCurrentSale();
  const sale = canBuyOnSale(org) ? liveSale : null;

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const since = scanPeriodStart(plan, org?.plan_expires_at).toISOString();
        const [b, i, s] = await Promise.all([
          SB.from("storage_locations").select("*", { count: "exact", head: true }).eq("org_id", orgId),
          SB.from("items").select("*", { count: "exact", head: true }).eq("org_id", orgId),
          SB.from("ai_scan_log").select("id", { count: "exact", head: true }).eq("org_id", orgId).eq("status", "ok").gte("created_at", since),
        ]);
        if (live) { setBins(b.count ?? 0); setItems(i.count ?? 0); setScans(s.count ?? 0); }
      } catch (e) { if (live) { setBins(0); setItems(0); setScans(0); } }
    })();
    return () => { live = false; };
  }, [orgId, plan]);

  const wrap = accountWrap, card = accountCard;
  const Bar = ({ used, cap }) => {
    const pct = (cap === Infinity || cap === null || !cap) ? (used ? 8 : 0) : Math.min(100, Math.round((used / cap) * 100));
    const full = cap !== Infinity && cap !== null && used >= cap;
    return (
      <div style={{ height: 9, background: "#eee6d6", borderRadius: 5, overflow: "hidden", margin: "6px 0 2px" }}>
        <div style={{ width: pct + "%", height: "100%", background: full ? "#c0453a" : TEAL, transition: "width .3s" }} />
      </div>
    );
  };

  const tierCard = (id) => {
    const t = BINTROVE_PLANS_DEF[id];
    const isCurrent = id === plan;
    const buy = (interval, saleNow) => withSaleCode(stripeLink(BINTROVE_LINKS[id][interval], user?.id, user?.email), saleNow);
    const save = t.monthlyPrice * 12 - t.annualPrice;
    const small = { fontSize: 11.5, color: MUT, marginTop: 5, lineHeight: 1.45 };
    return (
      <div key={id} data-testid={"bt-plan-" + id} style={{ ...card, marginBottom: 0, flex: 1, minWidth: 210, textAlign: "center", display: "flex", flexDirection: "column", borderColor: id === "home" ? TEAL : LINE, boxShadow: id === "home" ? "0 8px 24px rgba(15,110,107,.12)" : "none" }}>
        <div style={{ fontWeight: 800, fontSize: 18 }}>{t.label}</div>
        <div style={{ fontSize: 13, color: MUT, margin: "4px 0 8px" }}>{fmtCap(t.maxBins)} bins · {fmtCap(t.maxItems)} items</div>
        <div style={{ fontSize: 12.5, color: INK, lineHeight: 1.5, marginBottom: 10, minHeight: 36 }}>{t.blurb}</div>
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 14px", textAlign: "left" }}>
          {t.features.map((f, i) => (
            <li key={i} style={{ fontSize: 12.5, color: MUT, marginBottom: 4, paddingLeft: 18, position: "relative" }}>
              <span style={{ position: "absolute", left: 0, color: TEAL, fontWeight: 800 }}>✓</span>{f}
            </li>
          ))}
        </ul>
        <div style={{ marginTop: "auto" }}>
          {isCurrent
            ? <div style={{ padding: "9px 0", fontWeight: 700, color: TEAL, border: "1.5px solid " + TEAL, borderRadius: 10 }}>Your plan</div>
            : <>
                <div style={{ display: "inline-block", fontSize: 11, fontWeight: 800, letterSpacing: .4, color: TEAL_D, background: "#E6F4F1", borderRadius: 999, padding: "3px 10px", marginBottom: 6 }}>BEST VALUE</div>
                <a href={buy("annual", sale)} onClick={() => noteCheckout("plan")} style={{ display: "block", padding: "11px 4px", background: TEAL, color: "#fff", fontWeight: 700, borderRadius: 10, textDecoration: "none" }}>
                  {sale ? <><s style={{ fontWeight: 500, opacity: .8 }}>${t.annualPrice}</s> {salePrice(t.annualPrice)} for a year</> : <>${t.annualPrice} a year</>}
                </a>
                <div style={small}>{sale ? <>Then ${t.annualPrice} a year</> : <>Saves ${save} over paying monthly</>}</div>
                <a href={buy("monthly", null)} onClick={() => noteCheckout("plan")} style={{ display: "block", padding: "10px 4px", marginTop: 12, background: "#fff", color: TEAL, border: "1.5px solid " + TEAL, fontWeight: 700, borderRadius: 10, textDecoration: "none" }}>${t.monthlyPrice} a month</a>
                <div style={small}>Cancel anytime</div>
              </>}
        </div>
      </div>
    );
  };

  const moveLink = BINTROVE_LINKS.move ? stripeLink(BINTROVE_LINKS.move, user?.id, user?.email) : null;
  const moveDaysLeft = (plan === "move" && org?.plan_expires_at)
    ? Math.max(0, Math.ceil((new Date(org.plan_expires_at).getTime() - Date.now()) / 86400000)) : null;

  return (
    <div style={wrap}>
      {plan === "move" && (
        <div style={{ ...card, background: "linear-gradient(135deg,#0A5450,#0F6E6B)", color: "#fff", border: "none" }}>
          <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: .3, opacity: .9 }}>📦 MOVE PASS ACTIVE</div>
          <div style={{ fontSize: 22, fontWeight: 800, margin: "4px 0 6px" }}>Unlimited bins & items{moveDaysLeft != null ? ` · ${moveDaysLeft} day${moveDaysLeft !== 1 ? "s" : ""} left` : ""}</div>
          <div style={{ fontSize: 13.5, opacity: .92, lineHeight: 1.5 }}>When your 30 days end, your account returns to Free and <b>everything you cataloged stays safe</b>. Want to keep unlimited access? Pick a monthly or yearly plan below anytime.</div>
        </div>
      )}
      <div style={card}>
        <div style={{ fontSize: 13, color: MUT, fontWeight: 700, letterSpacing: .3 }}>YOUR PLAN</div>
        <div style={{ fontSize: 24, fontWeight: 800, margin: "2px 0 14px", color: TEAL }}>{def.label}</div>
        <PaidPlanLine paid={paid} />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
          <span><b>Bins</b></span><span style={{ color: MUT }}>{bins == null ? "…" : bins} of {fmtCap(def.maxBins)}</span>
        </div>
        <Bar used={bins || 0} cap={def.maxBins} />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, marginTop: 12 }}>
          <span><b>Items</b></span><span style={{ color: MUT }}>{items == null ? "…" : items} of {fmtCap(def.maxItems)}</span>
        </div>
        <Bar used={items || 0} cap={def.maxItems} />
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14, marginTop: 12 }}>
          <span><b>AI scans</b> <span style={{ fontWeight: 400, color: MUT, fontSize: 12 }}>{scanDef.period === "lifetime" ? "(trial)" : scanDef.period === "month" ? "(this month)" : "(this move)"}</span></span>
          <span style={{ color: MUT }}>{scans == null ? "…" : scans} of {scanDef.limit}</span>
        </div>
        <Bar used={scans || 0} cap={scanDef.limit} />
        <div style={{ fontSize: 12, color: MUT, marginTop: 6 }}>
          {scans != null && scans >= scanDef.limit
            ? (plan === "home_plus" ? "You've used this month's scans — they refresh on the 1st." : "Out of scans — upgrade for more, or keep adding items by hand.")
            : "Snap a photo of an item and AI fills in the details for you."}
        </div>
      </div>

      <ShareHomeCard orgId={orgId} homeName={org?.name} />
      <SharedWithMeCard user={user} activeId={orgId} />

      {/* Just paid, but the plan isn't here yet: no checkout links, so nobody pays twice. */}
      {arrival && (
        <div role="status" data-testid="bt-plan-arriving" style={{ ...card, borderColor: TEAL }}>
          <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 4 }}>{arrival === "slow" ? "This is taking longer than usual" : "Turning on your plan…"}</div>
          <div style={{ color: MUT, fontSize: 14, lineHeight: 1.55 }}>{arrival === "slow"
            ? <>Please don't pay again. Email <a href="mailto:hello@bintrove.com" style={{ color: TEAL, fontWeight: 700 }}>hello@bintrove.com</a> and we'll sort it out for you.</>
            : "Thanks for your purchase. This usually takes a few seconds, and this page will update by itself."}</div>
        </div>
      )}

      {arrival ? null : paid.has ? <ChangePlan paid={paid} cardStyle={card} onChanged={(id) => setOrg?.((o) => (o?.id === org.id ? { ...o, home_plan: id } : o))} /> : plan !== "home_plus" && (
        <div style={card}>
          <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 4 }}>Need more room?</div>
          <div style={{ color: MUT, fontSize: 14, marginBottom: 16 }}>Pay by the year or by the month. More bins, more items, household sharing.</div>
          {sale && <div style={{ background: "#FBF4E6", border: "1px solid " + GOLD, borderRadius: 10, padding: "10px 14px", fontSize: 14, marginBottom: 16 }}><b>New Year: 20% off your first year on yearly plans.</b> Code {sale.code} is added at checkout. Offer ends January 31.</div>}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
            {ORDER.map(tierCard)}
          </div>
          <div style={{ color: MUT, fontSize: 12.5, lineHeight: 1.55, marginTop: 14 }}>Plans renew by themselves, each year or each month, until you cancel. Cancel anytime on this page and keep your plan until the end of the time you've paid for.</div>
        </div>
      )}

      {/* Free homes only: the pass never replaces a paid plan, so a subscriber would pay for nothing. */}
      {moveLink && plan === "free" && !arrival && (
        <div style={{ ...card, borderColor: TEAL, background: "linear-gradient(135deg,#F3FBF9,#E6F4F1)" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
            <div style={{ flex: "1 1 280px" }}>
              <div style={{ fontWeight: 800, fontSize: 18, color: TEAL_D }}>📦 Moving soon?</div>
              <div style={{ color: INK, fontSize: 14, lineHeight: 1.55, margin: "6px 0 0" }}>
                Get <b>unlimited bins & items for 30 days</b> plus 150 AI scans to catalog every box before the truck arrives — one payment, no subscription. After 30 days you’re back on Free with everything saved.
              </div>
            </div>
            <a href={moveLink} onClick={() => noteCheckout("move")} style={{ whiteSpace: "nowrap", padding: "12px 20px", background: TEAL, color: "#fff", fontWeight: 800, borderRadius: 10, textDecoration: "none", fontSize: 15 }}>Get Move — $29 →</a>
          </div>
        </div>
      )}

      <AccountInvoices orgId={org?.id || user?.id} accent={TEAL} ink={INK} />

      <div style={card}>
        <div style={{ fontWeight: 800, fontSize: 18, marginBottom: 12 }}>Account</div>
        <div style={{ fontSize: 14, color: MUT, marginBottom: 4 }}>Signed in as</div>
        <div style={{ fontSize: 15, marginBottom: 16 }}>{user?.email}</div>
        <button onClick={signOut} style={accountBtn}>Sign out</button>
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid " + LINE }}>
          <CloseAccount plan={plan} onSignOut={signOut} />
        </div>
      </div>
    </div>
  );
}

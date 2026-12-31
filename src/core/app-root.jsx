// APP ROOT — the main authenticated app shell/router. Extracted from App.jsx.
import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { SB, activateDemoStore, callEdgeFn } from "./supabase.js";
import { loadAll } from "./load-all.js";
import { getVertical, getCats, getCatGfx, VERTICALS_LIST, getExchangeName, getTerm } from "../lib/verticals.js";
import { US_STATES, STATE_NAMES, zipToCoords, milesBetween, geocodeLocation } from "../lib/geo.js";
import { BG, usp } from "../lib/backgrounds.js";
import { CSS } from "./styles.js";
import { EM } from "./messages.js";
import { TERMS_CONTENT, PRIVACY_CONTENT } from "./legal.js";
import { authErrKey, getRefCode, isDemoMode, fmt$, parseCSV, autoMatch, postShareText, resizeImg, fbShare, getPointsName, itemShareUrl, itemShareText, CSV_FIELDS, uid } from "./helpers.js";
import { AuthOverlay, GoogleProfileSetup } from "./auth.jsx";
import { STRIPE_LINKS, stripeLink, PLANS_DEF, BINTROVE_PLANS_DEF, UPGRADE_PLANS, betaPhase, graceEndDate } from "./plans.js";
import { UpgradePrompt, UpgradePlans } from "./billing.jsx";
import { CAT_GFX, CATS, CAT, CAT_MAP, CONDS, SIZES, AVAIL, MKT, setCustomCats, customCatsFor, getCatsMerged, setOrgLabels, vLabelOf, vIconOf, catLabelOf } from "./inventory.js";
import { AdminHub, DistrictDashboard, SchoolCoordinatorDashboard } from "./admin.jsx";
import { LabelsPage } from "./labels.jsx";
import { OrgProfilePage } from "./profile.jsx";
import { Prop28Page } from "./prop28.jsx";
import { Messages } from "./chat.jsx";
import { CreditsPage } from "./points.jsx";
import { Reports } from "./reports.jsx";
import { FundingPage } from "./funding.jsx";
import { ExternalLoans } from "./external-loans.jsx";
import { HOSTNAME, IS_THEATRE4U, IS_ARTSTRACKER, IS_BINTROVE, APP_NAME, APP_SUBTITLE, APP_EMAIL, APP_URL, ADMIN_EMAILS, isAdminEmail, ADMIN_EMAIL, LOGO_ICON, FAVICON, TOUCH_ICON, LOGO_FULL, LOGO_MARK, SUPABASE_URL } from "./config.js";
import { BinTroveAuthScreen } from "./bintrove-auth.jsx";
import { ClosedHome } from "./bintrove-close.jsx";
import { recordSignup, isBrandNew, startFirstRun } from "./bintrove-signup.js";
import { saveScan, takeScan } from "./bintrove-scan.js";
import { PromoBar, useCurrentSale } from "./promo-bar.jsx";
import { canBuyOnSale, withSaleCode } from "./promo.js";
import { BinTroveAccount } from "./bintrove-account.jsx";
import { usePlanArrival } from "./bintrove-arrival.js";
import { BinsAndItems } from "./bintrove-nav.jsx";
import { BinTroveHome } from "./bintrove-home.jsx";
import { JoinHome } from "./bintrove-sharing.jsx";
import { captureHomeInvite, dropHomeInvite, loadSharedHomes, ownHomeInUse, inviteInfo as homeInviteInfo } from "./home-sharing.js";
import { POINT_EARN_RATES, POINTS_PER_DOLLAR, POINTS_FREE_MONTH, POINTS_MAX_BALANCE, POINTS_EXPIRE_DAYS, PLATFORM_FEE_PCT, POINTS_MIN_REDEEM, MILESTONE_POINTS } from "./points-config.js";
import { Ic } from "./icons.jsx";
import { Pager, Modal, FbShareBtn, HeroImg, CatCard, CatThumb, LegalModal, LogoMarkDark, LogoMarkLight } from "./ui.jsx";
import { PIN_COLORS, ROW_LABELS, COL_LABELS } from "./storage-map.js";
import { QR } from "./qr.js";
import { ItemForm, ItemDetail } from "./items.jsx";
import { FeedbackWidget } from "./feedback.jsx";
import { Dashboard } from "./dashboard.jsx";
import { Inventory } from "./inventory-page.jsx";
import { MarketplaceGate, CSVImport } from "./marketplace.jsx";
import { Requests } from "./requests.jsx";
import { Productions } from "./productions.jsx";
import { CommunityGate } from "./community.jsx";
import { Settings } from "./settings.jsx";
import { LandingPage, PublicOrgPage, PublicItemPage } from "./public.jsx";
import { AIHelpBubble, PreviewMode } from "./preview.jsx";
import { OnboardingOverlay } from "./onboarding.jsx";
import { LocationsPanel } from "./locations.jsx";
import { IS_NATIVE_APP, openExternal, nativeScan, initOAuthDeepLink } from "./native.js";
import { MobileHome } from "./mobile-home.jsx";
import { MobileNav } from "./mobile-nav.jsx";

function makeSamples(){
  const home=[
    {name:"Holiday Lights (LED, 3 boxes)", category:"holiday",   condition:"Good",     size:"N/A",qty:3, location:"Garage — Shelf A",   notes:"Warm white, tested last season", vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:45, avail:"Stored",tags:["christmas"],  img:null},
    {name:"Artificial Christmas Tree 7ft", category:"holiday",   condition:"Good",     size:"N/A",qty:1, location:"Attic",             notes:"Pre-lit, in original box",       vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:180,avail:"Stored",tags:["christmas"],  img:null},
    {name:"Cordless Drill — DeWalt",       category:"tools",     condition:"Excellent",size:"N/A",qty:1, location:"Garage — Workbench", notes:"2 batteries + charger",          vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:129,avail:"Stored",tags:["power tools"],img:null},
    {name:"Camping Tent (4-person)",       category:"sports",    condition:"Good",     size:"N/A",qty:1, location:"Garage — Shelf B",   notes:"Poles in the side bag",          vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:110,avail:"Stored",tags:["camping"],    img:null},
    {name:"KitchenAid Stand Mixer",        category:"kitchen",   condition:"Excellent",size:"N/A",qty:1, location:"Kitchen Pantry",     notes:"Red — whisk + dough hook",       vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:299,avail:"Stored",tags:[],             img:null},
    {name:"Kids' Winter Coats (bin)",      category:"clothing",  condition:"Good",     size:"N/A",qty:1, location:"Hall Closet",        notes:"Sizes 4–8, outgrown",            vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:0,  avail:"Stored",tags:["seasonal"],   img:null},
    {name:"Board Games (assorted, 12)",    category:"kids",      condition:"Good",     size:"N/A",qty:12,location:"Family Room Cabinet",notes:"",                               vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:0,  avail:"Stored",tags:[],             img:null},
    {name:"Patio String Lights",           category:"outdoor",   condition:"Good",     size:"N/A",qty:2, location:"Garage — Shelf A",   notes:"",                               vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:35, avail:"Stored",tags:["outdoor"],    img:null},
    {name:"Family Photo Albums (5)",       category:"keepsakes", condition:"Good",     size:"N/A",qty:5, location:"Office — Closet",    notes:"",                               vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:0,  avail:"Stored",tags:["memories"],   img:null},
    {name:"Documents & Warranties Folder", category:"documents", condition:"Good",     size:"N/A",qty:1, location:"Office — File Cabinet",notes:"Appliance manuals + receipts",  vertical:"home", mkt:"Not Listed",rent:0,sale:0,purchase_cost:0,  avail:"Stored",tags:[],             img:null},
  ];
  const theatre=[
    {name:"Victorian Ball Gown – Blue",   category:"costumes", condition:"Good",     size:"M",       qty:1, location:"Storage Room A",notes:"Used in A Christmas Carol 2024",mkt:"For Rent",   rent:25,sale:0, avail:"In Stock",tags:["period","formal"],img:null},
    {name:"Pirate Hat Collection (6 pc)", category:"costumes", condition:"Fair",     size:"One Size",qty:6, location:"Storage Room B",notes:"Assorted styles",              mkt:"Not Listed", rent:0, sale:0, avail:"In Stock",tags:["adventure"],      img:null},
    {name:"Wireless Mic – Shure SM58",    category:"sound",    condition:"Excellent",size:"N/A",     qty:4, location:"Sound Booth",     notes:"4 channels, wireless",         mkt:"For Rent",   rent:15,sale:0, avail:"In Stock",tags:["audio"],          img:null},
    {name:"LED Par Can RGBW 54×3W",       category:"lighting", condition:"New",      size:"N/A",     qty:12,location:"Lighting Storage",notes:"DMX controllable",             mkt:"Rent or Sale",rent:10,sale:85,avail:"In Stock",tags:["dmx","led"],      img:null},
    {name:"Wooden Throne Chair",          category:"furniture",condition:"Good",     size:"N/A",     qty:1, location:"Workroom",      notes:"Gold painted, red velvet",     mkt:"For Rent",   rent:30,sale:0, avail:"In Stock",tags:["royalty"],         img:null},
    {name:"Fog Machine 1000W",            category:"effects",  condition:"Good",     size:"N/A",     qty:2, location:"Effects Cage",    notes:"Includes remote",              mkt:"For Rent",   rent:20,sale:0, avail:"In Stock",tags:["atmosphere"],      img:null},
    {name:"Romeo & Juliet Scripts (30)",  category:"scripts",  condition:"Fair",     size:"N/A",     qty:30,location:"Library",        notes:"Director annotated",            mkt:"For Sale",   rent:0, sale:5, avail:"In Stock",tags:["shakespeare"],     img:null},
    {name:"Forest Backdrop Flat 8×12ft",  category:"sets",     condition:"Good",     size:"N/A",     qty:2, location:"Workroom",      notes:"Painted muslin on frame",      mkt:"For Rent",   rent:40,sale:0, avail:"In Stock",tags:["outdoor"],         img:null},
    {name:"Ben Nye Master Makeup Kit",    category:"makeup",   condition:"Good",     size:"N/A",     qty:3, location:"Dressing Room 1", notes:"Full spectrum",                mkt:"Not Listed", rent:0, sale:0, avail:"In Stock",tags:["professional"],    img:null},
    {name:"Foam Rubber Swords (8 pc)",    category:"props",    condition:"Fair",     size:"N/A",     qty:8, location:"Props Table",     notes:"Safe for stage combat",        mkt:"For Sale",   rent:0, sale:12,avail:"In Stock",tags:["combat"],          img:null},
  ];
  return (IS_BINTROVE?home:theatre).map(i=>({...i,id:uid(),added:new Date().toISOString()}));
}

export function AppRoot({ demoStore = null, demoUser = null, onEnterDemo = null }){
  const isDemo = !!demoStore;
  activateDemoStore(demoStore);
  // In demo mode, use the pre-built demo user if provided
  const [user,setUser] = useState(demoUser);
  // ── Hash routing: #/item/:id and #/location/:id (storage location QR codes) ──
  const _parseHash = (h) => ({
    itemId:     (h.match(/^#\/item\/(.+)$/)     || [])[1] || null,
    locationId: (h.match(/^#\/location\/(.+)$/) || [])[1] || null,
    orgSlug:    (h.match(/^#\/org\/(.+)$/)      || [])[1] || null,
  });
  const [publicItemId,     setPublicItemId]     = useState(() => _parseHash(window.location.hash).itemId);
  const [deepLinkLocation, setDeepLinkLocation] = useState(() => _parseHash(window.location.hash).locationId);
  // BinTrove: a link inviting this person to share someone's home (/#/join/<secret>), kept until used.
  const [homeInvite, setHomeInvite] = useState(() => IS_BINTROVE ? captureHomeInvite() : null);
  const [homeInviteFor, setHomeInviteFor] = useState(null); // whose home it is, or why the link doesn't work
  useEffect(()=>{
    if(!homeInvite){ setHomeInviteFor(null); return; }
    let live = true;
    homeInviteInfo(SB, homeInvite).then(r=>{ if(live) setHomeInviteFor(r); });
    return ()=>{ live = false; };
  },[homeInvite]);
  const closeHomeInvite = () => { dropHomeInvite(); setHomeInvite(null); };
  const [deepLinkCategory, setDeepLinkCategory] = useState(null);
  const [publicOrgSlug,    setPublicOrgSlug]    = useState(() => _parseHash(window.location.hash).orgSlug);
  useEffect(()=>{
    const onHash = () => {
      if (IS_BINTROVE) { const inv = captureHomeInvite(true); if (inv) { setHomeInvite(inv); return; } }
      const { itemId, locationId, orgSlug } = _parseHash(window.location.hash);
      setPublicItemId(itemId);
      setDeepLinkLocation(locationId);
      setPublicOrgSlug(orgSlug);
      if (locationId && !itemId) setPage("inventory");
    };
    window.addEventListener("hashchange", onHash);
    // Also handle the case where the page loads with an existing hash
    // (e.g. second scan: browser already at #/item/X, so hashchange doesn't fire)
    // We handle this by watching document visibility — when user returns from camera
    const onVisible = () => {
      const { itemId } = _parseHash(window.location.hash);
      if(itemId) setPublicItemId(p => p === itemId ? itemId + " " : itemId); // force re-render
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  const [items,setItems]   = useState([]);
  const [itemsShort,setItemsShort] = useState(false); // some items could not be loaded, so totals would be wrong
  const [org,setOrg]       = useState({name:"",type:"",email:"",phone:"",location:"",bio:""});
  const [plan,setPlanState] = useState("free"); // derived from org.plan
  const [page,setPage]     = useState("dashboard");
  const [addSignal,setAddSignal] = useState(0); // bump to auto-open the Add-Item form on the inventory page
  const [closedHome,setClosedHome] = useState(null); // BinTrove: this person closed their account
  const [binSignal,setBinSignal] = useState(0); // BinTrove: bump to open "Add a bin" there. All three go back to 0 once used.
  const [scanSignal,setScanSignal] = useState(0); // BinTrove: bump to auto-open "Scan several items" there
  const [deepLinkItem,setDeepLinkItem] = useState(null); // scanned item id → open its detail in-app
  const [legalPage,setLegalPage] = useState(null);
  const [mob,setMob]       = useState(false);
  const [loaded,setLoaded] = useState(false);
  const [authChk,setAuthChk] = useState(false);
  // Preview mode -- ?preview=1 in URL shows the platform with sample data (no login required)
  const [previewMode, setPreviewMode] = useState(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("preview") === "1"
  );
  // District: activeSchool = null means "own account", otherwise = school org object
  const [activeSchool,setActiveSchool]   = useState(null);
  const [isCoord,     setIsCoord]        = useState(false); // user is a School Coordinator of >=1 school → show "My School"
  const [memberRole,  setMemberRole]    = useState(null); // null=owner/director, or stage_manager/crew/house/program_director
  const [memberships, setMemberships]   = useState([]); // all program memberships (for multi-program directors)
  const [memberVerticals, setMemberVerticals] = useState(null); // dept-scoped member → array of accessible verticals; null = full access (owner / coordinator / site-wide)
  const [activeVertical, setActiveVertical] = useState(null); // active department for multi-vertical accounts; null until org loads
  const [unreadCount,   setUnreadCount]   = useState(0);
  const [openConvId,    setOpenConvId]    = useState(null);
  const [pendingReqCount, setPendingReqCount] = useState(0);
  const [creditBalance, setCreditBalance] = useState(0);
  const [onboardingStep, setOnboardingStep] = useState(null); // null=loading, 0-4
  const [schoolItems,setSchoolItems]     = useState([]);
  const [schoolItemsShort,setSchoolItemsShort] = useState(false);
  const wantedSchool = useRef(null);
  const [schoolLoading,setSchoolLoading] = useState(false);
  const [custCatVer,setCustCatVer] = useState(0); // bumped when custom categories reload, forces re-render
  const [facDistrict,setFacDistrict]= useState(null); // district this user facilitates (full-edit browse), or null
  const [facSchools, setFacSchools] = useState([]);   // schools in the facilitated district
  const [ownsDistrict,setOwnsDistrict] = useState(false); // true if this user owns a district — show District tab from any of their orgs
  const [needsProfile,setNeedsProfile] = useState(false); // Google-OAuth signup with no org yet — show finish-setup step
  // Invite token from URL — persisted in localStorage so it survives
  // Supabase's email confirmation redirect (which strips query params)
  const [pendingInvite,setPendingInvite] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    const fromUrl = p.get("invite") || p.get("token");
    // Also capture join codes from URL e.g. ?code=Y8H-YMH
    const codeFromUrl = p.get("code");
    if (codeFromUrl && !codeFromUrl.includes("-0") && codeFromUrl.length < 12) {
      // Looks like a join code (not a label code like OVHS-0001)
      localStorage.setItem("t4u_pending_join_code", codeFromUrl.toUpperCase().trim());
    }
    if (fromUrl) {
      localStorage.setItem("t4u_pending_invite", fromUrl);
      const itype = p.get("token") ? "team" : "district";
      localStorage.setItem("t4u_pending_invite_type", itype);
      return fromUrl;
    }
    return localStorage.getItem("t4u_pending_invite") || null;
  });
  const pendingInviteType = localStorage.getItem("t4u_pending_invite_type") || "district";
  const [inviteInfo, setInviteInfo] = useState(null);
  useEffect(()=>{
    if(!pendingInvite||user) return;
    (async()=>{
      try{const{data}=await SB.rpc("get_invite_by_token",{p_token:pendingInvite});if(data&&data.length>0)setInviteInfo(data[0]);}
      catch(e){console.warn("invite info:",e);}
    })();
  },[pendingInvite,user]);

  // ── Auth listener ────────────────────────────────────────────────────────
  // Tracks the currently loaded user id so tab-refocus auth events (which re-fire
  // SIGNED_IN / TOKEN_REFRESHED for the same user) don't trigger a reload/reset.
  const authedUserIdRef = useRef(null);
  useEffect(()=>{
    // Demo mode: user is pre-set, skip all real auth checks
    if(isDemo){ setAuthChk(true); return; }

    SB.auth.getSession().then(({data:{session}})=>{
      authedUserIdRef.current = session?.user?.id || null;
      setUser(session?.user||null);
      setAuthChk(true);
      if(!session){
        try{
          const keys=Object.keys(localStorage).filter(k=>k.startsWith("sb-"));
          if(keys.length>0){keys.forEach(k=>localStorage.removeItem(k));}
        }catch(e){}
      }
    });
    const{data:{subscription}}=SB.auth.onAuthStateChange((_event,session)=>{
      const u = session?.user||null;
      if(!session){
        // Real sign-out — clear everything.
        authedUserIdRef.current = null;
        setUser(null);
        setItems([]); setOrg({name:"",type:"",email:"",phone:"",location:"",bio:""});
        setLoaded(false); setNeedsProfile(false);
        return;
      }
      // Supabase re-fires SIGNED_IN / TOKEN_REFRESHED every time the browser tab
      // regains focus. If it's the SAME signed-in user, do nothing — reloading here
      // would reset the current page and wipe any in-progress form the user is on.
      if(authedUserIdRef.current === u.id) return;
      // Genuinely new account (or first sign-in) — load their data.
      authedUserIdRef.current = u.id;
      setUser(u);
      setLoaded(false);
    });
    return()=>subscription.unsubscribe();
  },[]);

  // First-run activation: once a brand-new BinTrove account finishes loading, jump straight
  // to the inventory page with the Add-Item dialog open, so the user lands on "add your first
  // item" instead of hunting for it. One-shot, gated by a flag set at account creation.
  useEffect(()=>{
    if(!loaded || !IS_BINTROVE) return;
    let flag=null; try{ flag=sessionStorage.getItem("bt_open_add_first"); }catch(e){}
    if(flag){
      try{ sessionStorage.removeItem("bt_open_add_first"); }catch(e){}
      setPage("inventory");
      if(flag==="scan") setScanSignal(n=>n+1); else setAddSignal(n=>n+1);
    }
  },[loaded]);

  // ── On load: if ?signin=1 or ?signup=1 in URL, open auth modal immediately ──
  useEffect(()=>{
    try {
      const params = new URLSearchParams(window.location.search);
      const mode = params.get("signin")==="1" ? "login"
                 : params.get("signup")==="1" ? "signup"
                 : null;
      if(mode) {
        const nextHash = params.get("next") || "";
        const cleanUrl = window.location.pathname + (nextHash ? nextHash : "");
        window.history.replaceState({}, "", cleanUrl);
        if(nextHash && nextHash.startsWith("#/item/")) {
          try { localStorage.setItem("t4u_post_auth_hash", nextHash); } catch(e) {}
        }
        setTimeout(()=>{
          if(typeof window.__t4u_show_auth === "function") {
            window.__t4u_show_auth(mode);
          }
        }, 400);
      }
    } catch(e) {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── BinTrove ad-conversion: fire a purchase event on return from Stripe ──
  // (no-op until the GA4/Meta/TikTok IDs are set in home-bintrove.html)
  useEffect(()=>{
    if(!IS_BINTROVE) return;
    try {
      const params = new URLSearchParams(window.location.search);
      if(params.get("paid")==="1" || params.get("payment_success") || params.get("session_id")) {
        if(typeof window !== "undefined" && window.btTrack) window.btTrack("purchase");
      }
    } catch(e) {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const planArrival = usePlanArrival({ enabled: IS_BINTROVE && loaded && !demoStore, user, org, setOrg });

  // ── Detect post-Stripe-payment redirect and refresh org plan ────────────────
  const [paymentSuccessMsg, setPaymentSuccessMsg] = useState("");
  const [billingPaused, setBillingPaused] = useState(false); // admin kill-switch (site_content global/billing_paused)
  useEffect(()=>{
    if(!user) return;
    try {
      const params = new URLSearchParams(window.location.search);
      const paymentSuccess = params.get("payment_success") || params.get("session_id");
      if(paymentSuccess) {
        // Clean the URL immediately
        window.history.replaceState({}, "", window.location.pathname + window.location.hash);
        // Refresh org data — try immediately then again after 3s for webhook processing
        const refresh = async () => {
          // Refresh the org that was ACTIVE when checkout began (not necessarily the
          // owner's primary org == user.id) — read the saved active-program id.
          const activeId = (()=>{ try { return localStorage.getItem("t4u_active_program"); } catch(e){ return null; } })() || user.id;
          const { data: freshOrg } = await SB.from("orgs").select("*").eq("id", activeId).single();
          if(freshOrg) {
            setOrg(prev => ({ ...prev, ...freshOrg }));
            const ep = freshOrg.stripe_subscription_id ? freshOrg.plan
              : freshOrg.temp_pro ? (betaPhase(freshOrg) === "expired" ? "free" : "pro") : (freshOrg.plan || "free");
            setPlanState(ep);
          }
        };
        refresh();
        setTimeout(refresh, 3000);
        setPaymentSuccessMsg("🎉 Welcome to Pro! Your subscription is now active.");
        setTimeout(() => setPaymentSuccessMsg(""), 8000);
      }
    } catch(e) {}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);
  useEffect(()=>{
    let alive = true;
    SB.from("site_content").select("cvalue").eq("vertical","global").eq("ckey","billing_paused").maybeSingle()
      .then(({ data }) => { if (alive) setBillingPaused(data?.cvalue === "1"); });
    return () => { alive = false; };
  }, []);
  useEffect(()=>{
    if(!user) return;
    try {
      const savedHash = localStorage.getItem("t4u_post_auth_hash");
      if(savedHash && savedHash.startsWith("#/item/")) {
        localStorage.removeItem("t4u_post_auth_hash");
        // Small delay to let auth state settle, then navigate to item
        setTimeout(()=>{ window.location.hash = savedHash; }, 300);
      }
    } catch(e) {}
  }, [user]);

  // ── Load data once logged in ─────────────────────────────────────────────
  useEffect(()=>{
    if(!user||loaded) return;
    (async()=>{
      // Link any memberships that were pre-staged by email (e.g. a district coordinator
      // added before they first signed in). Backfills org_members.user_id by email so the
      // membership queries below see them. No-op for users with nothing pending.
      try { await SB.rpc("claim_pending_memberships"); } catch (e) { /* non-fatal */ }
      // Check if user is a member of one or more orgs (team member or program director)
      // BinTrove homes shared with someone come through a function that leaves out the owner's
      // billing, email and notes; the row itself stays private to the owner.
      const { data: memberRows } = IS_BINTROVE ? { data: await loadSharedHomes(SB) } : await SB.from("org_members")
        .select("org_id, role, vertical, orgs(*)")
        .eq("user_id", user.id);
      // Load EVERY org this user OWNS (owner_id-based, Phase 8) — a multi-program owner
      // now sees all owned programs in the switcher, not just the one whose id === user.id.
      // Owned entries take precedence over a membership on the same org (owner > member).
      const { data: ownedOrgs } = await SB.from("orgs").select("*").eq("owner_id", user.id);
      // BinTrove: closing covers the whole sign-in, so this comes before any home, shared ones too.
      const closed = IS_BINTROVE && (ownedOrgs || []).find(o => o.id === user.id && o.account_status && o.account_status !== "active");
      if (closed) { setClosedHome(closed); setLoaded(true); return; }
      let memberList = (ownedOrgs || []).map(o => ({ org_id: o.id, role: null, orgs: o, _own: true }));
      for (const m of (memberRows || [])) {
        if (!memberList.some(e => e.org_id === m.org_id)) memberList = [...memberList, m];
      }
      setMemberships(memberList);

      // Pick the active program: a saved preference if still valid, else the prior
      // default (first REAL membership), else the first owned org.
      let savedId = (()=>{ try { return localStorage.getItem("t4u_active_program"); } catch(e){ return null; } })();
      if (IS_BINTROVE && !savedId && memberRows.length && await ownHomeInUse(SB, user.id)) savedId = user.id;
      const firstRealRow = (memberRows && memberRows.length) ? memberRows[0] : null;
      const defaultEntry = firstRealRow
        ? (memberList.find(e => e.org_id === firstRealRow.org_id) || memberList[0] || null)
        : (memberList[0] || null);
      const activeEntry = memberList.find(e => e.org_id === savedId) || defaultEntry;
      // Owned entries = owner access (memberRole null, not a member); real memberships keep their role.
      const isOwned = !!(activeEntry && activeEntry._own);
      const realMembership = (activeEntry && !isOwned) ? activeEntry : null;
      const targetOrgId = activeEntry ? activeEntry.org_id : user.id;
      const memberRole  = realMembership ? realMembership.role : null;
      // Department scoping. A member whose org_members row(s) for this org all carry a
      // specific vertical (e.g. a teacher over one department) is limited to those
      // departments. A NULL vertical (coordinator / site-wide) or an owner = full access.
      // Mirrors the items RLS (is_org_member_for_vertical: vertical IS NULL OR vertical = item.vertical).
      const _myRowsForActiveOrg = (memberRows||[]).filter(m => m.org_id === targetOrgId);
      const _siteWide = isOwned || _myRowsForActiveOrg.some(m => !m.vertical);
      const _memberVerticals = (realMembership && !_siteWide)
        ? [...new Set(_myRowsForActiveOrg.map(m => m.vertical).filter(Boolean))]
        : null;
      setMemberVerticals(_memberVerticals);

      const{data:orgRow}=(IS_BINTROVE && realMembership) ? {data:realMembership.orgs}
        : await SB.from("orgs").select("*").eq("id",targetOrgId).single();
      // Guard the legacy "org.id === user.id ⇒ owner" fallback. If the user owns no orgs
      // (owner_id) and holds no membership, and the org that happens to share their user id
      // has been handed to someone else (owner_id now points to another user), it is no
      // longer theirs — don't grant back-door owner access to a transferred-away program.
      const notMine = !activeEntry && orgRow && orgRow.owner_id && orgRow.owner_id !== user.id;
      const orgData = notMine ? null : orgRow;
      // Google-OAuth signups arrive authenticated but with NO org row and no
      // memberships — send them to the finish-setup step instead of an empty app.
      // (Password signups always create the org at signup, so they never hit this.)
      if(!orgData && !realMembership && user.user_metadata?.is_team_member !== true){
        // BinTrove (home product) social sign-ins arrive with no org. There's no program
        // "finish setup" step for a household — create the home org inline and reload.
        if(IS_BINTROVE){
          const nm = user.user_metadata?.full_name || user.user_metadata?.name || "";
          const homeName = nm ? nm + "'s Home" : "My Home";
          await SB.from("orgs").upsert({
            id:user.id, name:homeName, email:user.email, director_name:nm||null,
            type:"", phone:"", location:"", bio:"",
            kind:"home", home_plan:"free", vertical:"home", verticals_enabled:["home"], org_type:"home",
            terms_accepted_at:new Date().toISOString(), terms_version:"2026-12",
          },{onConflict:"id",ignoreDuplicates:false});
          try { fetch(`${SUPABASE_URL}/functions/v1/signup-notify`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({org_id:user.id,org_email:user.email,is_team_member:false})}).catch(()=>{}); } catch(e){}
          setLoaded(false); return; // reload; the org now exists, so this branch won't re-enter
        }
        const { count: facCount } = await SB.from("district_members")
          .select("id",{count:"exact",head:true}).eq("user_id",user.id);
        if(!facCount){ setNeedsProfile(true); setLoaded(true); return; }
      }
      // Admin emails always get District plan regardless of what is stored
      // temp_pro = true gives Pro access during beta (no payment required)
      const effectivePlan = isAdminEmail(user?.email) ? "district"
        : orgData?.temp_pro ? (betaPhase(orgData) === "expired" ? "free" : "pro")
        : (orgData?.plan || "free");
      if(orgData){
        setOrg({...orgData, _memberRole: memberRole, _isMember: !!realMembership});
        setMemberRole(memberRole);
        setPlanState(effectivePlan);
        // Load onboarding step — 0 = brand new user
        setOnboardingStep(orgData.onboarding_step ?? 0);
        // Multi-vertical: choose the active department — saved pref if still enabled, else the org's primary
        const _enabled = (orgData.verticals_enabled?.length ? orgData.verticals_enabled : [orgData.vertical || "theatre"]);
        // A dept-scoped member only lands in (and can pick) a department they can access.
        const _pool = (_memberVerticals && _memberVerticals.length) ? _enabled.filter(v=>_memberVerticals.includes(v)) : _enabled;
        const _poolSafe = _pool.length ? _pool : _enabled;
        const _savedV = (()=>{ try { return localStorage.getItem("t4u_active_vertical_"+targetOrgId); } catch(e){ return null; } })();
        setActiveVertical(_poolSafe.includes(_savedV) ? _savedV
          : ((_memberVerticals && _memberVerticals.length) ? _poolSafe[0] : (orgData.vertical || _poolSafe[0] || "theatre")));
      } else { setPlanState(effectivePlan); }
      // BinTrove: first load of a brand-new household. A database trigger creates the org with
      // the login, so this (not the "no org" branch above) is where every new home passes through.
      if(IS_BINTROVE && orgData && !realMembership && isBrandNew(orgData.created_at)){
        if(!homeInvite) startFirstRun(orgData.id); // someone joining another home isn't here to add a first item
        recordSignup(SB, orgData.id, user.app_metadata?.provider || "email");
      }
      // OAuth (Google) login tracking — the password path logs at sign-in; OAuth redirects skip
      // it, so log here once per OAuth round-trip. Uses the same record_login RPC (owners + members).
      try{
        if(sessionStorage.getItem("t4u_oauth_flow")==="1"){
          sessionStorage.removeItem("t4u_oauth_flow");
          const sid = window.__t4u_sid || sessionStorage.getItem("t4u_sid") || "";
          await SB.rpc("record_login", { p_session: sid, p_user_agent: navigator.userAgent, p_referrer: document.referrer||null, p_utm_source: window.__t4u_utm?.source||null });
          // Instant new-signup alert for Google OAuth. The org is auto-created server-side, so the
          // finish-setup path that normally fires signup-notify is skipped. This gives the direct,
          // reliable call the password path already has. signup-notify dedupes, and the freshness
          // gate keeps returning users from re-firing it.
          try{
            const _created = orgData?.created_at ? Date.parse(orgData.created_at) : 0;
            if(orgData && !realMembership && (Date.now()-_created) < 10*60*1000){
              fetch(`${SUPABASE_URL}/functions/v1/signup-notify`,{
                method:"POST", headers:{"Content-Type":"application/json"},
                body:JSON.stringify({org_id:orgData.id, org_email:orgData.email, is_team_member:false}),
              }).catch(()=>{});
              try { if(window.gtag && !IS_BINTROVE) window.gtag('event','sign_up',{ method:'google', brand: IS_BINTROVE?'bintrove':(IS_THEATRE4U?'theatre4u':'artstracker') }); } catch(e){}
            }
          }catch(_){}
        }
      }catch(_){}
      const{data:itemData,error:itemErr}=await loadAll(()=>SB.from("items").select("*").eq("org_id",targetOrgId).order("added",{ascending:false}));
      if(itemData) setItems(itemData);
      setItemsShort(!!itemErr);
      // Facilitator detection — if this user facilitates a district, load it + its schools (full-edit browse)
      const { data: facRows } = await SB.from("district_members")
        .select("district_id").eq("user_id", user.id).eq("role","facilitator").limit(1);
      if (facRows && facRows.length) {
        const fdId = facRows[0].district_id;
        const { data: fDist } = await SB.from("districts").select("*").eq("id", fdId).single();
        setFacDistrict(fDist || null);
        const { data: fSch } = await SB.from("orgs").select("*").eq("district_id", fdId).order("name");
        setFacSchools(fSch || []);
      } else { setFacDistrict(null); setFacSchools([]); }
      // District-owner detection — lets the District tab show from ANY of the owner's orgs
      // (e.g. while viewing a school they direct), not only from their own-org context.
      const { data: ownDist } = await SB.from("districts").select("id").eq("owner_id", user.id).maybeSingle();
      setOwnsDistrict(!!ownDist);
      // School Coordinator detection — they oversee a school's departments (org_members role=coordinator)
      const { data: coordRows } = await SB.from("org_members").select("org_id").eq("user_id", user.id).eq("role","coordinator").limit(1);
      setIsCoord(!!(coordRows && coordRows.length));
      setLoaded(true);
      // Load unread message count — scoped to THIS org's conversations only. Without the
      // conversation scope, a message sent from another org the user owns (e.g. Ocean View)
      // was counted as unread on an unrelated org's view (e.g. HB APA), showing a phantom
      // badge with no matching conversation in the list.
      const { data: myConvs } = await SB.from("conversations")
        .select("id").or(`org_a.eq.${targetOrgId},org_b.eq.${targetOrgId}`);
      const myConvIds = (myConvs || []).map(c => c.id);
      let unread = 0;
      if (myConvIds.length) {
        const { count } = await SB.from("messages")
          .select("id", { count: "exact", head: true })
          .eq("read", false)
          .neq("sender_id", targetOrgId)
          .in("conversation_id", myConvIds);
        unread = count || 0;
      }
      setUnreadCount(unread || 0);
      // Load pending request count (incoming)
      const { count: reqCount } = await SB.from("rental_requests")
        .select("id", { count: "exact", head: true })
        .eq("owner_id", targetOrgId)
        .eq("status", "pending");
      setPendingReqCount(reqCount || 0);
      // Stage Points balance — loaded at login so it shows in nav/dashboard
      SB.rpc("get_credit_balance", { p_org_id: targetOrgId }).then(({data})=>{ if(data!=null) setCreditBalance(data||0); }).catch(()=>{});
      // Stage Points balance — also refreshed on Credits page visit
      // (removed from startup to reduce login query count)
    })();
  },[user]);

  // ── CRUD ─────────────────────────────────────────────────────────────────
  // Active org to write to: the org currently being viewed (own org for owners,
  // or the org a team member belongs to). NEVER user.id directly — a crew member's
  // uid is not an orgs row, which violates items_org_id_fkey. (Coppell fix 2026-06-15)
  const activeOrgId = org?.id || user?.id;
  const beforeLaunch = Date.now() < Date.parse("2026-09-01T07:00:00Z"); // billing begins Sept 1 (PT) — gate early charges
  const gated = beforeLaunch || billingPaused; // gate paid subscribe when pre-launch OR admin-paused
  const liveSale = useCurrentSale();
  const sale = canBuyOnSale(org) ? liveSale : null; // seasonal sale, only for programs that can use it

  // ── Session heartbeat (time-spent analytics) ──────────────────────────────
  // While a logged-in user has the app open and visible, bump app_sessions ~every 60s so the
  // admin can measure real session length. One row per browser session (reuses t4u_sid).
  useEffect(() => {
    if (!user?.id) return;
    const sid = window.__t4u_sid || (typeof sessionStorage !== "undefined" && sessionStorage.getItem("t4u_sid"));
    if (!sid) return;
    let stopped = false;
    const nowIso = () => new Date().toISOString();
    // Create the session row once; no-op if it already exists (preserves started_at).
    // Plain insert, NOT upsert: PostgREST's upsert emits INSERT ... ON CONFLICT, and the
    // ON CONFLICT arbiter is rejected by RLS for non-admin users (app_sessions has only an
    // is_platform_admin() SELECT policy), so every heartbeat row was silently dropped. A plain
    // insert passes the permissive INSERT policy; a repeat session_id just fails on the unique
    // key, which the ignored rejection below swallows — started_at is preserved either way.
    SB.from("app_sessions").insert(
      { session_id: sid, org_id: activeOrgId || user.id, email: user?.email || null, plan: org?.plan || null, vertical: org?.vertical || null, user_agent: navigator.userAgent, started_at: nowIso(), last_seen_at: nowIso() }
    ).then(() => {}, () => {});
    const beat = () => {
      if (stopped || (typeof document !== "undefined" && document.visibilityState !== "visible")) return;
      SB.from("app_sessions").update({ last_seen_at: nowIso(), org_id: activeOrgId || user.id, plan: org?.plan || null }).eq("session_id", sid).then(() => {}, () => {});
    };
    const iv = setInterval(beat, 60000);
    const onVis = () => { if (document.visibilityState === "visible") beat(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stopped = true; clearInterval(iv); document.removeEventListener("visibilitychange", onVis); };
  }, [user?.id, activeOrgId, org?.plan, org?.vertical]);
  // Multi-vertical view state: the enabled departments, the active one, and a view-org +
  // filtered items for working-context pages. Single-vertical accounts are unaffected
  // (multiVertical=false → viewOrg=org, vItems=items, no switcher shown).
  const _allEnabled = (org?.verticals_enabled?.length ? org.verticals_enabled : [org?.vertical || "theatre"]);
  // Dept-scoped members only ever see their own department(s) — in the switcher, the
  // inventory department filter (viewOrg.verticals_enabled), and everywhere downstream.
  const enabledVerticals = (memberVerticals && memberVerticals.length)
    ? (_allEnabled.filter(v=>memberVerticals.includes(v)).length ? _allEnabled.filter(v=>memberVerticals.includes(v)) : memberVerticals)
    : _allEnabled;
  const curVertical = activeVertical && enabledVerticals.includes(activeVertical) ? activeVertical : (enabledVerticals[0] || org?.vertical || "theatre");
  const multiVertical = enabledVerticals.length > 1;
  const viewOrg = { ...org, vertical: curVertical, verticals_enabled: enabledVerticals };
  const vItems = (multiVertical || (memberVerticals && memberVerticals.length))
    ? items.filter(i => (i.vertical||"theatre") === curVertical) : items;
  // Empty string → null for optional numeric/date/uuid columns Postgres would reject.
  // Shared by the main add/edit and the district school-context handlers so neither drifts.
  const sanitizeItemRow = (row) => {
    if(!row.purchase_cost || row.purchase_cost==="")    row.purchase_cost    = null;
    else row.purchase_cost = parseFloat(row.purchase_cost) || null;
    if(!row.purchase_date  || row.purchase_date==="")   row.purchase_date    = null;
    if(!row.purchase_vendor|| row.purchase_vendor==="") row.purchase_vendor  = null;
    if(!row.funding_source_id||row.funding_source_id==="") row.funding_source_id = null;
    if(!row.location_id    || row.location_id==="")     row.location_id      = null;
    if(!row.pin_id         || row.pin_id==="")           row.pin_id           = null;
    if(!row.rack_slot      || row.rack_slot==="")        row.rack_slot        = null;
    return row;
  };
  const add = useCallback(async(item,{stay=false}={})=>{
    const row=sanitizeItemRow({...item,org_id:activeOrgId, vertical: item.vertical || activeVertical || org?.vertical || "theatre"});
    const{data,error}=await SB.from("items").insert(row).select().single();
    if(error){
      if(IS_BINTROVE && /BINTROVE_CAP/.test(error.message||"")){
        if(org?._isMember){ alert("This home has reached its plan's item limit. Its owner can upgrade to add more."); return null; }
        if(stay){ alert("You've reached your plan's item limit. Upgrade on the Account page to add more."); return null; } // a scanned list is still open
        alert("You've reached your plan's item limit. Upgrade to add more — opening your account.");
        setMob(false); setPage("profile"); return null;
      }
      alert("Could not save item: "+error.message); console.error(error); return null;
    }
    if(data){
      setItems(p=>[data,...p]);
      // GA conversion signal: an item was successfully added (the core activation moment).
      try{ if(window.gtag) window.gtag('event','add_item',{brand: IS_BINTROVE?'bintrove':(IS_THEATRE4U?'theatre4u':'artstracker')}); }catch(e){}
      // Auto-create funding expenditure if a funding source and cost were provided
      if(item.funding_source_id && item.purchase_cost && parseFloat(item.purchase_cost)>0){
        await SB.from("funding_expenditures").insert({
          org_id:           activeOrgId,
          vertical:         row.vertical,
          funding_source_id: item.funding_source_id,
          item_id:          data.id,
          amount:           parseFloat(item.purchase_cost),
          description:      item.name || "Inventory item",
          vendor:           item.purchase_vendor || null,
          purchase_date:    item.purchase_date || new Date().toISOString().slice(0,10),
          category:         "Supplies",
        });
      }
    }
    return data || null; // saved row, or null — lets "Add & next" tell success from failure
  },[user,activeOrgId,activeVertical,org]);

  const edit = useCallback(async(item)=>{
    const payload={...item};
    // Strip immutable fields and any joined org_ fields from Exchange cross-org queries
    delete payload.id; delete payload.org_id; delete payload.added;
    Object.keys(payload).forEach(k=>{ if(k.startsWith('org_')||k==='orgs') delete payload[k]; });
    // Sanitize optional numeric/date/uuid fields — empty string → null
    if(payload.purchase_cost===""||payload.purchase_cost===null||isNaN(parseFloat(payload.purchase_cost)))
      payload.purchase_cost = null;
    else payload.purchase_cost = parseFloat(payload.purchase_cost);
    if(!payload.purchase_date    ||payload.purchase_date==="")    payload.purchase_date    = null;
    if(!payload.purchase_vendor  ||payload.purchase_vendor==="")  payload.purchase_vendor  = null;
    if(!payload.funding_source_id||payload.funding_source_id==="")payload.funding_source_id= null;
    if(!payload.location_id      ||payload.location_id==="")      payload.location_id      = null;
    if(!payload.pin_id           ||payload.pin_id===""           )payload.pin_id           = null;
    if(!payload.rack_slot        ||payload.rack_slot===""        )payload.rack_slot         = null;
    const{data,error}=await SB.from("items").update(payload).eq("id",item.id).select().single();
    if(error){ alert("Could not update item: "+error.message); console.error(error); return; }
    if(data){
      setItems(p=>p.map(x=>x.id===item.id?data:x));
      // If a funding source + cost is set, upsert the expenditure linked to this item
      // (only create if none exists yet for this item — avoid duplicating on every edit)
      if(item.funding_source_id && item.purchase_cost && parseFloat(item.purchase_cost)>0){
        const{data:existing}=await SB.from("funding_expenditures").select("id").eq("item_id",item.id).maybeSingle();
        if(!existing){
          await SB.from("funding_expenditures").insert({
            org_id:           activeOrgId,
            vertical:         item.vertical || activeVertical || org?.vertical || "theatre",
            funding_source_id: item.funding_source_id,
            item_id:          item.id,
            amount:           parseFloat(item.purchase_cost),
            description:      item.name || "Inventory item",
            vendor:           item.purchase_vendor || null,
            purchase_date:    item.purchase_date || new Date().toISOString().slice(0,10),
            category:         "Supplies",
          });
        } else {
          // Update existing expenditure amount/source if changed
          await SB.from("funding_expenditures").update({
            funding_source_id: item.funding_source_id,
            amount:           parseFloat(item.purchase_cost),
            vendor:           item.purchase_vendor || null,
            purchase_date:    item.purchase_date || existing.purchase_date,
          }).eq("id",existing.id);
        }
      }
    }
  },[user,activeOrgId]);

  const del = useCallback(async(id)=>{
    const { error } = await SB.from("items").delete().eq("id",id);
    if(error){ alert("Couldn't delete that item — please try again."); return; }
    setItems(p=>p.filter(x=>x.id!==id));
  },[]);

  const seed = useCallback(async()=>{
    if(items.length>0){
      if(!window.confirm("You already have "+items.length+" item(s). Add sample data anyway?")) return;
    }
    const samples=makeSamples().map(i=>({...i,org_id:activeOrgId,vertical:i.vertical||activeVertical||org?.vertical||"theatre"}));
    const{data,error}=await SB.from("items").insert(samples).select();
    if(error){alert(EM.sampleLoad.title+"\n\n"+EM.sampleLoad.body);return;}
    if(data) setItems(p=>[...data,...p]);
  },[user,items,activeOrgId,activeVertical,org]);

  // setPlan — used by admin test panel to override plan
  const setPlan = useCallback(async(newPlan)=>{
    setPlanState(newPlan);
    setOrg(p=>({...p,plan:newPlan}));
    const { error } = await SB.from("orgs").update({plan:newPlan}).eq("id",activeOrgId);
    if(error){ console.warn("setPlan failed:", error.message); alert("Couldn't update the plan — please try again."); }
  },[activeOrgId]);

  // Founding members: one-click $9.99 checkout (forever coupon pre-applied, first charge Sept 1).
  const [foundingBusy, setFoundingBusy] = useState(false);
  const claimFounding = useCallback(async()=>{
    setFoundingBusy(true);
    try {
      const { data } = await SB.auth.getSession();
      const r = await callEdgeFn("founding-checkout", { org_id: org?.id || user?.id, origin: window.location.origin }, data?.session?.access_token);
      if (r?.checkout_url) { window.location.href = r.checkout_url; return; }
      alert(r?.error === "not_founding" ? "This program isn't marked as a founding member yet." : "Couldn't start founding checkout — please try again or email hello@theatre4u.org.");
    } catch(e) { alert("Couldn't start founding checkout — please try again."); }
    setFoundingBusy(false);
  },[org,user]);

  // NOTE: Profile + Settings receive the plain `setOrg` state setter (stable identity)
  // and persist through their own explicit save handlers. The former `saveOrg` wrapper
  // (an async DB writer passed in as `setOrg`) was the source of the tab-freeze on those
  // two pages, so it has been removed.

  const signOut = async()=>{ await SB.auth.signOut(); };

  const nav = p => {
    // Handle special onboarding actions
    if (p === "inventory-csv") { setPage("inventory"); setMob(false); setActiveSchool(null);
      window.history.pushState({ t4uPage: "inventory" }, "", window.location.pathname);
      // Signal inventory to open CSV modal after mount
      setTimeout(()=>window.__t4u_open_csv&&window.__t4u_open_csv(), 400); return; }
    if (p === "sample") { setPage("dashboard"); setMob(false); setActiveSchool(null);
      window.history.pushState({ t4uPage: "dashboard" }, "", window.location.pathname);
      setTimeout(()=>window.__t4u_load_samples&&window.__t4u_load_samples(), 400); return; }
    setPage(p); setMob(false); setActiveSchool(null);
    // Push a history entry so browser back button navigates within the app
    window.history.pushState({ t4uPage: p }, "", window.location.pathname);
  };
  // Onboarding: auto-advance when item milestones are hit
  useEffect(()=>{
    if (onboardingStep === null) return;
    // Step 2 triggers after first item is added
    if (onboardingStep === 2 && items.length === 0) return; // wait for item
    // Step 3 triggers after 5+ items
    if (onboardingStep === 3 && items.length < 5) return;
  },[onboardingStep, items.length]);

  // Redirect to dashboard if current page's flag gets turned off

  useEffect(()=>{
    if(page==="marketplace"&& !org?.marketplace_enabled) setPage("dashboard");
  },[org?.marketplace_enabled, page]);
  // Expose for cross-component navigation
  useEffect(()=>{
    window.__t4u_nav_messages = (convId) => { setOpenConvId(convId); setPage("messages"); setMob(false); };
    window.__t4u_nav_requests = ()       => { setPage("requests"); setMob(false); };
    window.__t4u_nav_labels   = (opts)   => { window.__t4u_labels_init = opts || {}; setPage("labels"); setMob(false); };
    return () => { delete window.__t4u_nav_messages; delete window.__t4u_nav_requests; delete window.__t4u_nav_labels; };
  },[]);
  // Back button: intercept popstate and navigate within the app
  useEffect(()=>{
    // Seed initial history entry so there's always somewhere to go back to
    window.history.replaceState({ t4uPage: "dashboard" }, "", window.location.pathname);
    const onPop = (e) => {
      const p = e.state?.t4uPage;
      // BinTrove: a label scanned into an open tab also lands here, with no state. Leave the
      // address alone so the hashchange handler above can read which label it was.
      if (!p && IS_BINTROVE && /^#\/(item|location|join)\//.test(window.location.hash)) return;
      if (p) {
        setPage(p); setMob(false); setActiveSchool(null);
      } else {
        // No state means we've gone back past our first entry — push again to trap
        window.history.pushState({ t4uPage: page }, "", window.location.pathname);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);
  const isDesk = typeof window !== "undefined" && window.innerWidth > 900;
  // Inside the native app, tag the page so the mobile-only stylesheet applies.
  useEffect(()=>{ if(IS_NATIVE_APP && typeof document!=="undefined"){
    document.body.classList.add("t4u-native"); document.documentElement.classList.add("t4u-native");
    // Lock the webview to scale 1 so content can't drift larger / cut off at the
    // edges (iOS "shrink to fit" on overflow, or an accidental pinch). viewport-fit
    // cover lets us pad for the notch/home-indicator via env(safe-area-*).
    try {
      let vp = document.querySelector('meta[name="viewport"]');
      if(!vp){ vp=document.createElement('meta'); vp.setAttribute('name','viewport'); document.head.appendChild(vp); }
      vp.setAttribute('content','width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
    } catch(e){}
  } },[]);
  // Native app: finish Google sign-in when the OS returns via the deep link.
  useEffect(()=>{ if(IS_NATIVE_APP){ initOAuthDeepLink(SB); } },[]);
  const listed = items.filter(i=>i.mkt!=="Not Listed").length;

  // Switch into a school's context (district admin only)
  const switchSchool = useCallback(async (school) => {
    wantedSchool.current = school?.id || null;
    setSchoolItemsShort(false);
    if (!school) { setActiveSchool(null); setSchoolItems([]); return; }
    setActiveSchool(school);
    setSchoolLoading(true);
    const { data, error } = await loadAll(() => SB.from("items").select("*").eq("org_id", school.id).order("added", { ascending: false }));
    if (wantedSchool.current !== school.id) return; // they have already moved on to another school
    setSchoolItems(data || []);
    setSchoolItemsShort(!!error);
    setSchoolLoading(false);
    setPage("inventory");
    setMob(false);
  }, []);

  // Keep custom inventory categories in sync with whichever org is currently active
  // (own account OR a district school being viewed) — so switching never needs a page refresh.
  useEffect(()=>{
    const oid = activeSchool?.id || org?.id;
    if(!oid){ setCustomCats([]); setOrgLabels(null,null); return; }
    let cancelled=false;
    SB.from("org_categories").select("id,vertical,label").eq("org_id", oid).then(({data})=>{
      if(cancelled) return;
      setCustomCats(data||[]);
      setCustCatVer(v=>v+1);
    });
    if(IS_BINTROVE && org?._isMember){ setOrgLabels(org.vertical_labels||null, org.category_labels||null); return ()=>{ cancelled=true; }; }
    // Per-org department/category name overrides for the active org.
    SB.from("orgs").select("vertical_labels,category_labels").eq("id", oid).maybeSingle().then(({data})=>{
      if(cancelled) return;
      setOrgLabels(data?.vertical_labels||null, data?.category_labels||null);
      setCustCatVer(v=>v+1);
    });
    return ()=>{ cancelled=true; };
  },[activeSchool, org?.id]);

  // Handle invite token — after login, accept the invite. District invites link the loaded
  // program, so they wait for it; team invites don't need one.
  const inviteReady = pendingInviteType === "team" || loaded;
  useEffect(() => {
    if (!user || !pendingInvite || !inviteReady) return;
    const itype = localStorage.getItem("t4u_pending_invite_type") || "district";

    const clearInvite = () => {
      localStorage.removeItem("t4u_pending_invite");
      localStorage.removeItem("t4u_pending_invite_type");
      setPendingInvite(null);
      window.history.replaceState({}, "", window.location.pathname);
    };

    (async () => {
      // ── TEAM INVITE (org_invites) ──────────────────────────────────────
      if (itype === "team") {
        // Use SECURITY DEFINER RPC to bypass RLS — handles insert + mark accepted
        const { data: result, error: rpcErr } = await SB.rpc("accept_team_invite", {
          p_token: pendingInvite,
        });

        if (rpcErr || result?.error) {
          console.error("accept_team_invite error:", rpcErr || result?.error);
          clearInvite();
          const msg = result?.error || "Something went wrong accepting the invite.";
          if (msg.includes("Already a member")) {
            alert("You're already a member of this team!");
          } else if (msg.includes("expired")) {
            alert("This invite has expired. Ask the director to send a new invite.");
          } else {
            alert(msg + " Please try again or contact "+APP_EMAIL+".");
          }
          return;
        }

        clearInvite();
        const orgName = result?.org_name || "the program";
        const roleLabel = result?.role === "stage_manager" ? "Stage Manager"
          : result?.role === "crew" ? "Crew" : "House";
        alert(`✓ Welcome to ${orgName}'s Backstage Team! You've joined as ${roleLabel}. The page will reload to show your team inventory.`);
        window.location.reload();
        return;
      }

      // ── JOIN CODE (persisted from URL or signup) ──────────────────────
      const pendingCode = localStorage.getItem("t4u_pending_join_code");
      if (pendingCode) {
        localStorage.removeItem("t4u_pending_join_code");
        clearInvite();
        const { data: codeResult, error: codeErr } = await SB.rpc("accept_team_invite_by_code", {
          p_code: pendingCode,
        });
        if (!codeErr && codeResult?.success) {
          const orgName   = codeResult.org_name || "the program";
          const roleLabel = codeResult.role === "stage_manager" ? "Stage Manager"
            : codeResult.role === "crew" ? "Crew"
            : codeResult.role === "co_director" ? "Co-Director" : "House";
          alert(`✓ Welcome to ${orgName}'s Backstage Team! You've joined as ${roleLabel}. The page will reload.`);
          window.location.reload();
        } else if (codeResult?.error?.includes("Already a member")) {
          // Silent — they're already in, just reload
          window.location.reload();
        }
        return;
      }

      // ── DISTRICT INVITE (district_invites) ────────────────────────────
      // Returns only the invite matching this token — district_invites is not publicly readable
      const { data: invite } = await SB.rpc("get_district_invite", { p_token: pendingInvite }).maybeSingle();
      if (!invite) {
        clearInvite();
        alert("This invite link has expired or has already been used. Ask your district administrator to send a fresh invite link.");
        return;
      }

      // ── FACILITATOR INVITE (grants district-wide facilitator, not a school link) ──
      if (invite.member_role === "facilitator") {
        const { data: fr } = await SB.rpc("accept_facilitator_invite", { p_token: pendingInvite });
        clearInvite();
        if (fr?.success) {
          alert(`✓ You're now an Arts Facilitator for ${fr.district_name || "the district"}. The page will reload to show the district.`);
          window.location.reload();
        } else {
          alert(fr?.error || "Couldn't accept the facilitator invite. Ask your district administrator to send a fresh link.");
        }
        return;
      }

      // Link a program this person owns: the open one, or else their own when the app opened
      // another program where they are only a team member.
      const ownedPrograms = memberships.filter(m => m._own).map(m => m.orgs);
      const program = (org?.id && !org._isMember) ? org
        : (ownedPrograms.find(o => o.id === user.id) || ownedPrograms[0]);
      if (!program) {
        if (needsProfile) return; // keep the invite; it runs on the next page load after they finish setup
        clearInvite();
        alert("This invite links a program to a district, and your account doesn't own a program. Ask your district administrator for help.");
        return;
      }

      // Check if this org is already in a different district
      const { data: currentOrg } = await SB.from("orgs").select("district_id,name").eq("id", program.id).single();
      if (currentOrg?.district_id && currentOrg.district_id !== invite.district_id) {
        const districtName = invite.district_name || "this district";
        const confirmed = window.confirm(
          `Your account (${currentOrg.name || user.email}) is currently linked to another district.\n\n` +
          `Accepting this invite will move your account to "${districtName}".\n\n` +
          `Your inventory and data will move with you. Continue?`
        );
        if (!confirmed) { clearInvite(); return; }
      }

      // Link org to district + mark invite accepted
      const { data: joined, error: joinErr } = await SB.rpc("accept_district_invite", { p_token: pendingInvite, p_org_id: program.id });
      if (joinErr) { alert("Couldn't join the district — please try again."); return; }
      if (!joined?.success) { clearInvite(); alert(joined?.error || "Couldn't join the district. Ask your district administrator for help."); return; }
      clearInvite();
      // Reload org data to pick up new district_id
      const { data: updatedOrg } = await SB.from("orgs").select("*").eq("id", program.id).single();
      if (updatedOrg && program.id === org?.id) setOrg(updatedOrg);
      alert(`✓ You've joined ${invite.district_name || "the district"}! ${currentOrg?.name || "Your program"} and its inventory are now linked. Welcome to ${APP_NAME}.`);
    })();
  // org, memberships and needsProfile are read once the program has loaded; re-running on them would accept twice.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, pendingInvite, inviteReady]);

  // BinTrove: a scanned label belongs to another home this person can open, so open that home there.
  const openOtherHome = (orgId, scan) => {
    if (!memberships.some(m=>m.org_id===orgId)) return;
    try { localStorage.setItem("t4u_active_program", orgId); } catch(e) { return; }
    saveScan(scan);
    window.location.reload();
  };

  // Navigate to inventory when location QR is scanned and user is logged in
  useEffect(()=>{
    if (deepLinkLocation && loaded && user) {
      setPage("inventory");
      window.history.replaceState({}, "", window.location.pathname);
    }
  }, [deepLinkLocation, loaded, user]);

  // BinTrove: an item label opens that item inside the household's own account. (The public item
  // page below reads the schools' database, which never holds BinTrove items.) A scan made while
  // signed out is kept through sign-in, including the round trip to Google or Apple.
  const btScan = !IS_BINTROVE ? null
    : publicItemId ? { kind:"item", id:publicItemId.trim() }
    : deepLinkLocation ? { kind:"bin", id:deepLinkLocation } : null;
  useEffect(()=>{
    if (!IS_BINTROVE || !authChk) return;
    if (!user) { if (btScan) saveScan(btScan); return; }
    if (!loaded) return;
    const saved = takeScan();
    const scan = btScan || saved;
    if (!scan) return;
    if (scan.kind==="bin") { if (!deepLinkLocation) setDeepLinkLocation(scan.id); return; }
    setPublicItemId(null);
    setDeepLinkItem(scan.id);
    setPage("inventory");
    window.history.replaceState({}, "", window.location.pathname);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [btScan?.kind, btScan?.id, authChk, user, loaded]);

  const isAdmin = isAdminEmail(user?.email);
  // Count of student-submitted items awaiting review — only reviewers (owner/director/
  // program director) see the badge.
  const canReviewPending = (memberRole === null || memberRole === "director" || memberRole === "program_director");
  const pendingReviewCount = canReviewPending ? items.filter(i => i && i.review_status === "pending").length : 0;
  const NAV = (() => {
    // BinTrove (home accounts): trimmed consumer nav — no org muscle (productions,
    // Exchange, funding, district, community, reports, points, messages, requests).
    // Only triggers for IS_BINTROVE; school hosts are byte-identical.
    if (IS_BINTROVE) return [
      { id:"dashboard", label:"Home",       ico:Ic.home },
      { id:"inventory", label:"My Bins",    ico:Ic.box  },
      { id:"labels",    label:"Bin Labels", ico:"🏷"    },
      { id:"reports",   label:"Reports",    ico:"📊"    },
      { id:"profile",   label:"Account",    ico:"👤"    },
    ];
    const role = memberRole; // null=director/owner, stage_manager, crew, house
    const isCrew  = role === "crew"  || role === "house";
    const isStage = role === "stage_manager";
    const isMember = !!role; // any team member (not the owner)
    return [
      { id:"dashboard",   label:"Dashboard",   ico:Ic.home    },
      ...(!isCrew  ? [{ id:"messages",    label:"Messages",    ico:"💬"       }] : []),
      ...(!isCrew  ? [{ id:"requests",    label:"Requests",    ico:"📋"       }] : []),
      { id:"inventory",   label:"Inventory",   ico:Ic.box     },
      ...(!isCrew && org?.marketplace_enabled ? [{ id:"marketplace", label:getExchangeName(curVertical), ico:Ic.store   }] : []),
      ...(!isCrew && org?.community_enabled   ? [{ id:"community",   label:"Community",   ico:"🎪", community:true }] : []),
      { id:"productions", label:getTerm(curVertical,"productions"), ico:getVertical(curVertical)?.icon || "🎭" },
      ...(!isMember? [{ id:"reports",     label:"Reports",     ico:Ic.chart   }] : []),
      ...(!isMember? [{ id:"funding",     label:"Funding Tracker", ico:"💰"  }] : []),
      // Prop 28 nav hidden — legacy data accessible via Funding Tracker migration banner
      { id:"profile",     label:"My Profile",  ico:"👤"       },
      ...(!isMember ? [{ id:"labels",  label:"QR Labels",    ico:"🏷" }] : []),
      ...(!isMember ? [{ id:"points", label:getPointsName(curVertical), ico:"🪙" }] : []),
      ...(((!isMember && plan === "district") || ownsDistrict || (!isMember && facDistrict)) ? [{ id:"district", label:"District", ico:"🏢", district:true }] : []),
      ...(!isMember && facDistrict ? [{ id:"facschools", label:"District Schools", ico:"🏫" }] : []),
      ...(isCoord ? [{ id:"myschool", label:"My School", ico:"🏫" }] : []),
      ...(!isMember && isAdmin ? [{ id:"admin", label:"Admin", ico:Ic.settings, admin:true }] : []),
    ];
  })();
  const TITLES = { home:"Home", messages:"Messages", prop28:"Prop 28", requests:"Requests", dashboard:"Dashboard", inventory: activeSchool ? `📦 ${activeSchool.name}` : "Inventory", marketplace:getExchangeName(curVertical), productions:getTerm(curVertical,"productions"), reports:"Reports", settings:"Settings", admin:"Admin Dashboard", district:"District", credits:getPointsName(curVertical), points:getPointsName(curVertical), community:"Community Board", labels:"QR Labels", facschools:"District Schools", myschool:"My School" };
  // BinTrove: consumer titles (mutates the object, not a reassignment; only for IS_BINTROVE).
  if (IS_BINTROVE) Object.assign(TITLES, { dashboard:"Home", inventory:"My Bins", labels:"Bin Labels", reports:"Reports", profile:"Account" });

  // ── Public item page — no auth required ─────────────────────────────────────
  if (publicOrgSlug) return <PublicOrgPage slug={publicOrgSlug} />;
  if (publicItemId && !IS_BINTROVE) return <PublicItemPage itemId={publicItemId} />;

  // ── Native app: mobile home screen ──────────────────────────────────────
  // Only inside the iOS/Android shell, and only once signed in. The website
  // never reaches this (IS_NATIVE_APP is false there).
  const handleNativeScan = async () => {
    try {
      const raw = await nativeScan();
      if (!raw) return;
      let m;
      if ((m = raw.match(/[#/]location\/([^/?#\s]+)/))) { setDeepLinkLocation(decodeURIComponent(m[1])); nav("inventory"); return; }
      if ((m = raw.match(/[#/]item\/([^/?#\s]+)/)))     { setDeepLinkItem(decodeURIComponent(m[1])); nav("inventory"); return; }
      // Not a Theatre4u item/bin code. For safety we never auto-open arbitrary
      // scanned links (they can be spam/scam) — just show the not-found notice.
      setDeepLinkItem(raw); nav("inventory");
    } catch (e) {
      alert("Couldn't open the scanner: " + (e?.message || e));
    }
  };
  // ── Auth gate ────────────────────────────────────────────────────────────
  if(!authChk) return(
    <div style={{minHeight:"100vh",background:"var(--ink)",display:"flex",alignItems:"center",justifyContent:"center",gap:16,flexDirection:"column"}}>
      <style>{CSS}</style>
      <img src={LOGO_MARK} alt="" style={{width:96,height:72,objectFit:"contain",display:"block"}}/>
      <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,color:"var(--goldink)"}}>{"Loading "+APP_NAME+"…"}</div>
      <div style={{width:32,height:32,border:"2.5px solid var(--linen)",borderTopColor:"var(--gold)",borderRadius:"50%",animation:"spin .7s linear infinite"}}/>
    </div>
  );

  if(!user && previewMode && !IS_NATIVE_APP) return <PreviewMode onSignUp={()=>{ setPreviewMode(false); window.__t4u_show_auth&&window.__t4u_show_auth("signup"); }}/>;

  // BinTrove (app.bintrove.com): logged-out users get the consumer sign-up/sign-in — NOT the school landing.
  // Only triggers when IS_BINTROVE; Theatre4u/ArtsTracker are byte-identical.
  if(!user && IS_BINTROVE) return(<><style>{CSS}</style><PromoBar/><BinTroveAuthScreen key={btScan?.kind||"visit"} scanned={btScan?.kind} invite={homeInvite?homeInviteFor:null} onAuth={u=>{setUser(u);}}/></>);

  if(closedHome) return <ClosedHome home={closedHome} onSignOut={async()=>{ try{ await SB.auth.signOut(); }catch(e){} window.location.href="/"; }}/>;

  // Native app, not signed in → full-screen mobile sign-in (no desktop landing page).
  if(!user && IS_NATIVE_APP) return(
    <>
      <style>{CSS}</style>
      <AuthOverlay nativeMode onAuth={u=>{setUser(u);}} pendingInvite={pendingInvite} inviteInfo={inviteInfo}/>
    </>
  );

  if(!user) return(
    <>
      <style>{CSS}</style>
      <PromoBar/>
      <LandingPage
        onSignIn={()=>{
          // Show auth screen in signin mode by mounting AuthScreen with initial mode
          const el=document.getElementById("t4u-auth-overlay");
          if(el) el.style.display="flex";
          window.__t4u_auth_mode="login";
          window.__t4u_show_auth&&window.__t4u_show_auth("login");
        }}
        onSignUp={()=>{
          window.__t4u_show_auth&&window.__t4u_show_auth("signup");
        }}
        onTakeTour={()=>{ window.location.href = window.location.href.split("?")[0] + "?preview=1"; }}
      />
      <AuthOverlay onAuth={u=>{setUser(u);}} pendingInvite={pendingInvite} inviteInfo={inviteInfo}/>
      {user && !isDemo && !IS_BINTROVE && <AIHelpBubble user={user} />}
    </>
  );

  return (
    <>
      <style>{CSS}</style>
      <div className="shell">
        {/* Sidebar */}
        <aside className={`sidebar ${isDesk ? "" : mob ? "open" : "hidden"}`}
               style={isDesk ? {position:"relative",transform:"none"} : {}}>
          <div className="sb-root">
            <div className="sb-photo" style={{background:"linear-gradient(180deg,#0F0B0A 0%,#1a1208 50%,#0F0B0A 100%)",position:"relative",overflow:"hidden"}}>
              <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",opacity:.06,userSelect:"none"}}>
                <svg width="180" height="180" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
                  <rect x="5" y="5" width="90" height="90" rx="14" stroke="#D4A64A" fill="none" strokeWidth="3"/>
                  <path d="M20 50 Q37 22 54 50 Q37 72 20 50Z" fill="#D4A64A"/>
                  <path d="M46 50 Q63 78 80 50 Q63 28 46 50Z" fill="#D4A64A"/>
                </svg>
              </div>
            </div>
            <div className="sb-inner">
              <div className="sb-logo">
                <div style={{display:"flex",alignItems:"center",gap:12}}>
                  <LogoMarkDark size={54}/>
                  <div>
                    <div className="sb-name">{APP_NAME}</div>
                    <div style={{fontSize:10,letterSpacing:2,textTransform:"uppercase",color:"rgba(212,168,67,.5)",marginTop:2,fontFamily:"'Raleway',sans-serif",fontWeight:700}}>{APP_SUBTITLE}</div>
                  </div>
                </div>
                <div style={{marginTop:8,display:"flex",alignItems:"center",gap:6}}>
                  {/* In a home someone shares with me, its plan isn't mine to see or change. */}
                  <span style={{display:IS_BINTROVE&&org?._isMember?"none":undefined,padding:"2px 8px",background:plan==="free"?"rgba(255,255,255,.08)":plan==="pro"?"rgba(212,168,67,.2)":"rgba(66,165,245,.2)",color:plan==="free"?"rgba(255,255,255,.35)":plan==="pro"?"var(--gold)":"#42a5f5",borderRadius:9,fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:1}}>
                    {IS_BINTROVE?(BINTROVE_PLANS_DEF[org?.home_plan]||BINTROVE_PLANS_DEF.free).label+" Plan":plan==="free"?"Free Plan":plan==="pro"?"Pro":"District"}
                  </span>
                  {IS_ARTSTRACKER && org?.vertical && (
                    <span style={{padding:"2px 8px",background:"rgba(212,168,67,.15)",color:"var(--goldink)",borderRadius:9,fontSize:10,fontWeight:700,textTransform:"uppercase",letterSpacing:1,display:"inline-flex",alignItems:"center",gap:4}}>
                      {vIconOf(org.vertical)} {vLabelOf(org.vertical)}
                    </span>
                  )}
                </div>
                {/* Program switcher — only for directors assigned to 2+ programs */}
                {memberships.length >= 2 && (
                  <select
                    value={org?.id || ""}
                    onChange={e=>{ try{ localStorage.setItem("t4u_active_program", e.target.value);}catch(err){} window.location.reload(); }}
                    style={{marginTop:8,width:"100%",padding:"6px 8px",borderRadius:7,border:"1px solid var(--border)",background:"var(--surface)",color:"var(--linen)",fontSize:12,fontFamily:"inherit",cursor:"pointer"}}
                    title={IS_BINTROVE ? "Switch between homes" : "Switch between the programs you direct"} aria-label={IS_BINTROVE ? "Home" : "Program"}>
                    {memberships.map(m=>(
                      <option key={m.org_id} value={m.org_id}>{IS_BINTROVE ? (m.orgs?.name || "My Home") + (m._own ? "" : " (shared with you)") : (m.orgs?.name || "Program")}</option>
                    ))}
                  </select>
                )}
                {/* Department switcher — only when the account has 2+ verticals enabled */}
                {multiVertical && (
                  <select
                    value={curVertical}
                    onChange={e=>{ setActiveVertical(e.target.value); try{ localStorage.setItem("t4u_active_vertical_"+(org?.id||""), e.target.value); }catch(err){} }}
                    style={{marginTop:8,width:"100%",padding:"6px 8px",borderRadius:7,border:"1px solid var(--border)",background:"var(--surface)",color:"var(--linen)",fontSize:12,fontFamily:"inherit",cursor:"pointer"}}
                    title="Switch between departments">
                    {enabledVerticals.map(v=>(
                      <option key={v} value={v}>{vIconOf(v)} {vLabelOf(v)}</option>
                    ))}
                  </select>
                )}
              </div>

              {/* Member banner — shown when logged in as a team member */}
              {memberRole && org && (
                <div style={{
                  margin:"8px 12px 4px",
                  background:"rgba(212,168,67,.08)",
                  border:"1px solid rgba(212,168,67,.2)",
                  borderRadius:8,
                  padding:"8px 12px",
                  fontSize:11,
                  lineHeight:1.4,
                }}>
                  <div style={{color:"var(--goldink)",fontWeight:700,marginBottom:2}}>
                    {memberRole==="stage_manager"?"📋 Stage Manager":
                     memberRole==="crew"?("🔧 "+getTerm(curVertical,"crewRole")):
                     memberRole==="house"?"🎟 House":
                     memberRole==="program_director"?"🎯 Program Director":"Team Member"}
                  </div>
                  <div style={{color:"rgba(255,255,255,.5)"}}>
                    Viewing <strong style={{color:"rgba(255,255,255,.75)"}}>{org.name}</strong>
                  </div>
                </div>
              )}

              <nav className="sb-nav">
                {/* School context banner when browsing a school as district admin */}
                {activeSchool && (
                  <div style={{ padding: "8px 10px", marginBottom: 6, background: "rgba(66,165,245,.12)", border: "1px solid rgba(66,165,245,.25)", borderRadius: 8, fontSize: 12 }}>
                    <div style={{ color: "#42a5f5", fontWeight: 700, marginBottom: 3 }}>📋 Viewing School</div>
                    <div style={{ color: "rgba(255,255,255,.75)", lineHeight: 1.3, marginBottom: 6 }}>{activeSchool.name}</div>
                    <button onClick={() => { setActiveSchool(null); setPage(plan==="district" ? "district" : "facschools"); }}
                      style={{ fontSize: 11, color: "rgba(255,255,255,.6)", background: "none", border: "1px solid rgba(255,255,255,.2)", borderRadius: 5, padding: "3px 8px", cursor: "pointer", fontFamily: "inherit" }}>
                      {plan==="district" ? "← Back to District" : "← Back to Schools"}
                    </button>
                  </div>
                )}
                {NAV.map(n=>(
                  <div key={n.id}
                    className={`sb-item ${page===n.id?"on":""}`}
                    onClick={()=>nav(n.id)}
                    style={n.admin ? {marginTop:12, borderTop:"1px solid rgba(212,168,67,.15)", paddingTop:12, color: page===n.id ? undefined : "rgba(212,168,67,.65)"}
                         : n.district ? {marginTop:4, color: page===n.id ? undefined : "rgba(66,165,245,.75)"}
                         
                         : n.credits  ? {color: page===n.id ? undefined : "rgba(212,168,67,.75)"}
                         : n.community ? {color: page===n.id ? undefined : "rgba(82,153,224,.85)"}
                         : {}}>
                    <span className="sb-ico">{n.admin ? "🔧" : n.district ? "🏢" : n.ico}</span>
                    {IS_BINTROVE && n.id==="inventory" ? <span><span>{n.label}</span><BinsAndItems orgId={org?.id} items={items.length} page={page}/></span> : <span>{n.label}</span>}
                    {n.admin && <span style={{marginLeft:"auto",fontSize:9,padding:"1px 5px",background:"rgba(212,168,67,.2)",color:"var(--goldink)",borderRadius:4,fontWeight:700,letterSpacing:1}}>ADMIN</span>}
                    {n.district && <span style={{marginLeft:"auto",fontSize:9,padding:"1px 5px",background:"rgba(66,165,245,.2)",color:"#42a5f5",borderRadius:4,fontWeight:700,letterSpacing:1}}>DIST</span>}
                    {n.id==="messages"   && unreadCount>0    && <span className="sb-badge" style={{background:"var(--red)",color:"#fff"}}>{unreadCount}</span>}
                    {n.id==="requests"   && pendingReqCount>0 && <span className="sb-badge" style={{background:"var(--red)",color:"#fff"}}>{pendingReqCount}</span>}
                    {n.id==="inventory"  && !IS_BINTROVE && items.length>0 && <span className="sb-badge">{activeSchool ? schoolItems.length : items.length}</span>}
                    {n.id==="inventory"  && pendingReviewCount>0 && <span className="sb-badge" style={{background:"var(--red)",color:"#fff"}} title="Submissions awaiting your approval">{pendingReviewCount} to review</span>}
                    {n.id==="marketplace"&& listed>0       && <span className="sb-badge">{listed}</span>}
                    {n.id==="productions"&& <span className="sb-badge" style={{background:"rgba(212,168,67,.2)",color:"var(--goldink)"}}>{getVertical(curVertical)?.icon || "🎭"}</span>}
                    
                    {n.id==="points"    && creditBalance>0 && <span className="sb-badge" style={{background:"rgba(212,168,67,.2)",color:"var(--goldink)"}}>{creditBalance}</span>}
                  </div>
                ))}
              </nav>

              <div className="sb-foot">
                <div style={{display:"flex",gap:5,flexDirection:"column"}}>
                  {(plan==="pro"||plan==="district"||isAdmin)&&!isDemo&&!IS_NATIVE_APP&&(
                    <a href="/app.html" target="_blank" rel="noreferrer" className="btn btn-o btn-sm btn-full"
                      style={{color:"var(--goldink)",borderColor:"rgba(212,168,67,.3)",fontSize:12,padding:"7px 12px",textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:5}}>
                      📱 Mobile App
                    </a>
                  )}
                  {/* BinTrove: open the dedicated mobile app (app.html) — it shows Add-to-Home-Screen install. */}
                  {IS_BINTROVE && !isDemo && !IS_NATIVE_APP && (
                    <a href="/app.html" target="_blank" rel="noreferrer" className="btn btn-o btn-sm btn-full"
                      style={{color:"var(--goldink)",borderColor:"rgba(211,161,60,.4)",fontSize:12,padding:"7px 12px",textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:5}}>
                      📱 Mobile App
                    </a>
                  )}
                  {/* BinTrove: a Help & FAQ link for every home user (the theatre help page is gated to paid school plans). */}
                  {IS_BINTROVE && !isDemo && (
                    <a href="/help-bintrove.html" target="_blank" rel="noreferrer" className="btn btn-o btn-sm btn-full"
                      onClick={e=>{ if(IS_NATIVE_APP){ e.preventDefault(); openExternal(APP_URL+"/help-bintrove.html"); } }}
                      style={{color:"rgba(255,255,255,.6)",borderColor:"rgba(255,255,255,.12)",fontSize:12,padding:"7px 12px",textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:5}}>
                      ❓ Help & FAQ
                    </a>
                  )}
                  {!IS_BINTROVE && (plan==="pro"||plan==="district"||isAdmin)&&!isDemo&&(
                    <a href="/help.html" target="_blank" rel="noreferrer" className="btn btn-o btn-sm btn-full"
                      onClick={e=>{ if(IS_NATIVE_APP){ e.preventDefault(); openExternal(APP_URL+"/help.html"); } }}
                      style={{color:"rgba(255,255,255,.6)",borderColor:"rgba(255,255,255,.12)",fontSize:12,padding:"7px 12px",textDecoration:"none",display:"flex",alignItems:"center",justifyContent:"center",gap:5}}>
                      ❓ Help & Tutorials
                    </a>
                  )}
                  {plan==="free"&&!isAdmin&&!(IS_BINTROVE&&(org?._isMember||org?.home_plan==="home_plus"))&&(
                    <button className="btn btn-sm btn-full" style={{background:"linear-gradient(135deg,var(--gold),var(--amber))",border:"none",color:"#1a0f00",fontSize:13,fontWeight:800,padding:"9px 12px",letterSpacing:.2}} onClick={()=>nav(IS_BINTROVE?"profile":"settings")}>
                      ⭐ Upgrade Plan
                    </button>
                  )}
                  {/* BinTrove: Settings → the consumer Account page (plan, usage, sign out, close account);
                      the theatre Settings page (team, departments, Exchange) never shows for home accounts. */}
                  <button className="btn btn-o btn-sm btn-full" style={{color:"rgba(255,255,255,.85)",borderColor:"rgba(255,255,255,.28)",fontSize:13,padding:"8px 12px"}} onClick={()=>nav(IS_BINTROVE?"profile":"settings")}>
                    <span style={{width:13,height:13,display:"flex"}}>{Ic.settings}</span>{IS_BINTROVE?"Account":"Settings"}</button>
                  {/* Subscribe / founding-claim button — temp_pro users who haven't paid yet, not in demo */}
                  {org?.temp_pro && !org?.stripe_subscription_id && !isAdmin && !isDemoMode() && (
                    org?.founding_member
                    ? <button onClick={claimFounding} disabled={foundingBusy}
                        style={{display:"flex",alignItems:"center",justifyContent:"center",
                          gap:7,padding:"9px 12px",borderRadius:8,fontSize:13,fontWeight:800,
                          background:"linear-gradient(135deg,var(--gold),#a37f2c)",color:"#1a0f00",
                          border:"none",cursor:foundingBusy?"default":"pointer",marginBottom:0,width:"100%",fontFamily:"inherit"}}>
                        {foundingBusy ? "Starting…" : "⭐ Claim your $9.99 founding rate"}
                      </button>
                    : gated
                    ? <div style={{display:"flex",alignItems:"center",justifyContent:"center",textAlign:"center",
                        gap:6,padding:"9px 12px",borderRadius:8,fontSize:12,fontWeight:700,lineHeight:1.3,
                        background:"rgba(212,168,67,.14)",border:"1px solid rgba(212,168,67,.35)",color:"rgba(240,230,211,.85)"}}>
                        {billingPaused && !beforeLaunch ? "Subscriptions paused — check back soon" : "Free plan available"}
                      </div>
                    : <a href={withSaleCode(stripeLink(STRIPE_LINKS.pro?.monthly, user?.id, user?.email), sale)}
                        target="_blank" rel="noreferrer"
                        style={{display:"flex",alignItems:"center",justifyContent:"center",
                          gap:7,padding:"9px 12px",borderRadius:8,fontSize:13,fontWeight:700,
                          background:"linear-gradient(135deg,var(--gold),#a37f2c)",color:"#1a0f00",
                          textDecoration:"none",border:"none",cursor:"pointer",marginBottom:0}}>
                        {sale ? "⭐ Subscribe — $12/mo for a year, then $15" : "⭐ Subscribe — $15/mo"}
                      </a>
                  )}
                  <button className="btn btn-sm btn-full" style={{background:"rgba(139,26,42,.22)",border:"1px solid rgba(139,26,42,.38)",color:"rgba(255,255,255,.85)",fontSize:13,padding:"8px 12px"}} onClick={signOut}>
                    Sign Out
                  </button>
                </div>
                <div style={{display:"flex",gap:10,justifyContent:"center",marginTop:10}}>
                  <span onClick={()=>setLegalPage("terms")} style={{fontSize:10,color:"rgba(255,255,255,.3)",cursor:"pointer"}}>Terms</span>
                  <span style={{color:"rgba(255,255,255,.15)"}}>·</span>
                  <span onClick={()=>setLegalPage("privacy")} style={{fontSize:10,color:"rgba(255,255,255,.3)",cursor:"pointer"}}>Privacy</span>
                </div>
              </div>
            </div>
          </div>
        </aside>

        {mob && !isDesk && <div className="mob-overlay" onClick={()=>setMob(false)}/>}

        <div className="main">
          <div style={{height:3,background:"linear-gradient(90deg,var(--gold),var(--amber),var(--gilt) 55%,transparent 82%)",flexShrink:0}}/>
          <div className="topbar">
            <button className="menu-btn" onClick={()=>setMob(!mob)}>{mob?Ic.x:Ic.menu}</button>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <LogoMarkLight size={32}/>
              <span className="topbar-title">{TITLES[page]}</span>
            </div>
          </div>
          <div className="scroll-area" onClick={()=>mob&&setMob(false)}>
            {/* Seasonal sale: free Theatre4u owners, on the dashboard only, so new sign-ups don't lose the offer */}
            {loaded && page==="dashboard" && sale && !IS_BINTROVE && plan==="free" && !memberRole && !gated && !isAdmin && !isDemoMode() && (
              <div style={{background:"linear-gradient(135deg,rgba(212,168,67,.16),rgba(212,168,67,.05))",border:"1px solid rgba(212,168,67,.4)",
                borderRadius:10,margin:"16px 24px 0",padding:"12px 18px",display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
                <div style={{flex:"1 1 240px",fontSize:13.5,lineHeight:1.5}}>
                  <strong>New Year offer: 20% off Pro for a year.</strong> $12/month for 12 months, then $15/month. Or $120 for the first year, then $150/year. Offer ends January 31.
                </div>
                <button className="btn btn-g btn-sm" onClick={()=>nav("settings")}>See plans</button>
              </div>
            )}
            {(activeSchool ? schoolItemsShort : itemsShort)&&(
              <div data-testid="items-short" role="alert" style={{background:"rgba(212,168,67,.14)",border:"1px solid rgba(212,168,67,.45)",borderRadius:10,margin:"16px 24px 0",padding:"12px 18px",display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
                <div style={{flex:"1 1 240px",fontSize:13.5,lineHeight:1.5}}><strong>Some of your items didn't load.</strong> Nothing is lost, but totals, reports and labels may be missing items until you reload.</div>
                <button className="btn btn-g btn-sm" onClick={()=>window.location.reload()}>Reload</button>
              </div>
            )}
            {/* Post-payment success banner */}
            {paymentSuccessMsg&&(
              <div style={{background:"linear-gradient(135deg,rgba(76,175,80,.15),rgba(76,175,80,.08))",
                border:"1px solid rgba(76,175,80,.35)",borderRadius:10,margin:"16px 24px 0",
                padding:"12px 18px",display:"flex",gap:12,alignItems:"center"}}>
                <span style={{fontSize:20}}>🎉</span>
                <div style={{flex:1}}>
                  <div style={{fontWeight:700,fontSize:14,color:"#4caf50"}}>
                    Subscription active!
                  </div>
                  <div style={{fontSize:13,color:"var(--muted)",marginTop:2}}>
                    {paymentSuccessMsg.replace("🎉 ","")}
                  </div>
                </div>
                <button onClick={()=>setPaymentSuccessMsg("")}
                  style={{background:"none",border:"none",color:"var(--muted)",
                    cursor:"pointer",fontSize:18,padding:"0 4px",lineHeight:1}}>✕</button>
              </div>
            )}
            {/* Beta-ended billing prompt — unpaid beta accounts, on every page, after Sept 1.
                "grace" = free access continues through graceEnd; "expired" = dropped to Free. */}
            {loaded && org?.temp_pro && !org?.stripe_subscription_id && !isAdmin && !isDemoMode() && (()=>{
              const ph = betaPhase(org);
              if(ph!=="grace" && ph!=="expired") return null;
              const expired = ph==="expired";
              const gEnd = graceEndDate(org);
              const gTxt = gEnd ? gEnd.toLocaleDateString(undefined,{month:"long",day:"numeric"}) : "";
              const founding = org?.founding_member;
              const cta = founding
                ? <button onClick={claimFounding} disabled={foundingBusy}
                    style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:7,padding:"9px 14px",borderRadius:8,fontSize:13,fontWeight:800,background:"linear-gradient(135deg,var(--gold),#a37f2c)",color:"#1a0f00",border:"none",cursor:foundingBusy?"default":"pointer",fontFamily:"inherit",whiteSpace:"nowrap"}}>
                    {foundingBusy ? "Starting…" : "⭐ Claim your $9.99 rate"}
                  </button>
                : <a href={withSaleCode(stripeLink(STRIPE_LINKS.pro?.monthly, user?.id, user?.email), sale)} target="_blank" rel="noreferrer"
                    style={{display:"inline-flex",alignItems:"center",justifyContent:"center",gap:7,padding:"9px 14px",borderRadius:8,fontSize:13,fontWeight:700,background:"linear-gradient(135deg,var(--gold),#a37f2c)",color:"#1a0f00",textDecoration:"none",border:"none",cursor:"pointer",whiteSpace:"nowrap"}}>
                    {sale ? "⭐ Subscribe — $12/mo for a year, then $15" : "⭐ Subscribe — $15/mo"}
                  </a>;
              return (
                <div style={{
                  background: expired ? "linear-gradient(135deg,rgba(139,26,42,.18),rgba(139,26,42,.07))" : "linear-gradient(135deg,rgba(212,168,67,.16),rgba(212,168,67,.05))",
                  border: "1px solid " + (expired ? "rgba(139,26,42,.4)" : "rgba(212,168,67,.4)"),
                  borderRadius:10, margin:"16px 24px 0", padding:"14px 18px",
                  display:"flex", gap:14, alignItems:"center", flexWrap:"wrap"}}>
                  <span style={{fontSize:22,flexShrink:0}}>{expired ? "🔔" : "⭐"}</span>
                  <div style={{flex:1, minWidth:220}}>
                    <div style={{fontWeight:800, fontSize:14, color: expired ? "#e08a8a" : "var(--goldink)"}}>
                      {expired ? "Your complimentary period has ended — your account is now on the Free plan" : "Your complimentary period has ended"}
                    </div>
                    <div style={{fontSize:12.5, color:"var(--muted)", lineHeight:1.55, marginTop:3}}>
                      {expired
                        ? <>Add payment to restore unlimited items and Pro features. {founding ? <>Your founding rate of <strong style={{color:"var(--text)"}}>$9.99/month</strong> is still available.</> : sale ? <>Pro is <strong style={{color:"var(--text)"}}>$12/month</strong> for 12 months with the New Year offer, then $15/month. Offer ends January 31.</> : <>Pro is <strong style={{color:"var(--text)"}}>$15/month</strong>.</>}</>
                        : <>Add your payment to keep Pro. You have full access through <strong style={{color:"var(--text)"}}>{gTxt}</strong>, then your account moves to the Free plan (25-item limit).{founding ? <> Lock in your <strong style={{color:"var(--goldink)"}}>$9.99/month</strong> founding rate.</> : null}</>}
                    </div>
                  </div>
                  <div style={{flexShrink:0}}>{cta}</div>
                </div>
              );
            })()}
            {!loaded
              ? <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",height:"100%",gap:18,color:"var(--faint)"}}>
                  <img src={LOGO_MARK} alt="" style={{width:96,height:72,objectFit:"contain",display:"block"}}/>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:24,color:"var(--muted)"}}>Loading your collection…</div>
                  <div style={{width:32,height:32,border:"2.5px solid var(--linen)",borderTopColor:"var(--gold)",borderRadius:"50%",animation:"spin .7s linear infinite"}}/>
                </div>
              : <div className="fin">
                  {page==="home" && IS_NATIVE_APP && <MobileHome
                    appName={APP_NAME}
                    orgName={org?.name}
                    onScan={handleNativeScan}
                    onInventory={()=>setPage("inventory")}
                    onAddItem={()=>{ setAddSignal(n=>n+1); setPage("inventory"); }}
                    onOpenWeb={()=>openExternal(APP_URL)}
                  />}
                  {page==="requests"    && <Requests userId={org?.id || user?.id} orgName={org?.name} orgEmail={org?.email}
                    onUnreadChange={async()=>{
                      const{count}=await SB.from("rental_requests").select("id",{count:"exact",head:true}).eq("owner_id",activeOrgId).eq("status","pending");
                      setPendingReqCount(count||0);
                    }}/>}
                  {page==="messages"    && <Messages userId={activeOrgId} orgName={org?.name} openConvId={openConvId} onClearOpenConv={()=>setOpenConvId(null)} onUnreadChange={async()=>{ const{count}=await SB.from("messages").select("id",{count:"exact",head:true}).eq("read",false).neq("sender_id",activeOrgId); setUnreadCount(count||0); }}/>}
                  {page==="dashboard"   && (IS_BINTROVE
                    ? <BinTroveHome items={vItems} org={viewOrg} goInventory={(cat)=>{ if(cat) setDeepLinkCategory(cat); nav("inventory"); }} openAdd={()=>{ setAddSignal(n=>n+1); nav("inventory"); }} openAddBin={()=>{ setBinSignal(n=>n+1); nav("inventory"); }}/>
                    : <Dashboard   items={vItems} org={viewOrg} plan={plan} pointBalance={creditBalance} goInventory={(cat)=>{ if(cat) setDeepLinkCategory(cat); nav("inventory"); }} goMarketplace={()=>nav("marketplace")} goCommunity={()=>nav("community")} goProfile={()=>nav("profile")} goPoints={()=>nav("points")}/>)}
                  {page==="inventory"   && !activeSchool && <Inventory   items={vItems} onAdd={add} onEdit={edit} onDelete={del} userId={org?.id || user?.id} plan={plan} memberRole={memberRole} org={viewOrg} enableLoans={!memberRole && !IS_BINTROVE} onImported={(data)=>setItems(data)} onItemSync={(id,av)=>setItems(p=>p.map(x=>x.id===id?{...x,avail:av}:x))} deepLinkLocationId={deepLinkLocation} onDeepLinkConsumed={()=>setDeepLinkLocation(null)} deepLinkCategory={deepLinkCategory} onDeepLinkCategoryConsumed={()=>setDeepLinkCategory(null)} openAddSignal={addSignal} openScanSignal={scanSignal} deepLinkItemId={deepLinkItem} onDeepLinkItemConsumed={()=>setDeepLinkItem(null)} onUpgrade={()=>{ setMob(false); setPage("profile"); }} onOtherHome={IS_BINTROVE?openOtherHome:null} onRemoved={ids=>{ const gone=new Set(ids); setItems(p=>p.filter(x=>!gone.has(x.id))); }} onItemsPatched={(ids,patch)=>{ const hit=new Set(ids); setItems(p=>p.map(x=>hit.has(x.id)?{...x,...patch}:x)); }} openBinSignal={binSignal} onSignalsUsed={IS_BINTROVE?()=>{ setAddSignal(0); setScanSignal(0); setBinSignal(0); }:null}/>}
                  {page==="inventory"   && activeSchool && (
                    schoolLoading
                      ? <div style={{textAlign:"center",padding:48,color:"var(--muted)"}}>Loading {activeSchool.name}…</div>
                      : <Inventory items={schoolItems}
                          onAdd={async(item)=>{ const row=sanitizeItemRow({...item,org_id:activeSchool.id}); const{data,error}=await SB.from("items").insert(row).select().single(); if(error){alert("Could not save item: "+error.message);console.error(error);return;} if(data) setSchoolItems(p=>[data,...p]); }}
                          onEdit={async(item)=>{ const pl=sanitizeItemRow({...item}); delete pl.id; delete pl.org_id; delete pl.added; const{data,error}=await SB.from("items").update(pl).eq("id",item.id).select().single(); if(error){alert("Could not update item: "+error.message);console.error(error);}else if(data) setSchoolItems(p=>p.map(x=>x.id===item.id?data:x)); }}
                          onDelete={async(id)=>{ await SB.from("items").delete().eq("id",id); setSchoolItems(p=>p.filter(x=>x.id!==id)); }}
                          onImported={(data)=>setSchoolItems(data)}
                          onItemsPatched={(ids,put)=>{ const hit=new Set(ids); setSchoolItems(p=>p.map(x=>hit.has(x.id)?{...x,...put}:x)); }}
                          userId={activeSchool.id} plan={plan} org={activeSchool}
                          schoolName={activeSchool.name}
                          headerNote={<div style={{padding:"8px 12px",background:"rgba(66,165,245,.1)",border:"1px solid rgba(66,165,245,.2)",borderRadius:7,marginBottom:12,fontSize:12,color:"#42a5f5"}}>🏫 Editing inventory for <strong>{activeSchool.name}</strong></div>}
                        />
                  )}
                  {page==="marketplace" && <MarketplaceGate items={vItems} org={viewOrg} setOrg={setOrg} plan={plan} userId={org?.id || user?.id} activeSchool={activeSchool} allSchoolsMode={plan==="district"} onEdit={edit} onDelete={del}/>}
                  {page==="productions" && <Productions userId={org?.id || user?.id} allItems={vItems} org={viewOrg} onNavigateTo={nav}/>}
                  {page==="reports"     && <Reports     items={activeSchool ? schoolItems : vItems} plan={plan} org={viewOrg} userId={org?.id || user?.id} userEmail={user?.email}/>}
                  {page==="funding"     && <FundingPage userId={org?.id || user?.id} org={viewOrg} plan={plan}/>}
                  {page==="prop28"      && <Prop28Page  userId={org?.id || user?.id} org={viewOrg} onNav={nav}/>}
                  {page==="profile"     && (IS_BINTROVE ? <BinTroveAccount user={user} org={org} setOrg={setOrg} arrival={planArrival} hasOwnHome={memberships.some(m=>m._own)}/> : <OrgProfilePage userId={org?.id || user?.id} org={org} setOrg={setOrg} plan={plan} items={items}/>)}
              {page==="settings"    && (IS_BINTROVE ? <BinTroveAccount user={user} org={org} setOrg={setOrg} arrival={planArrival} hasOwnHome={memberships.some(m=>m._own)}/> : <Settings    org={org} setOrg={setOrg} onSeed={seed} user={user} userId={org?.id || user?.id} items={items} setItems={setItems} plan={plan} userEmail={user?.email} setPlan={setPlan} memberRole={memberRole}/>)}
                  {page==="district"    && (plan==="district" || ownsDistrict || facDistrict) && <DistrictDashboard user={user} plan={plan} onSwitchSchool={switchSchool} isFacilitator={!!facDistrict}/>}
                  {page==="myschool"    && isCoord && <SchoolCoordinatorDashboard user={user} onSwitchSchool={switchSchool}/>}
                  {page==="facschools"  && facDistrict && (
                    <div style={{padding:"32px 36px 56px"}}>
                      <h1 style={{fontFamily:"var(--serif)",fontSize:32,marginBottom:4}}>District Schools</h1>
                      <p style={{color:"var(--muted)",fontSize:14,marginBottom:24}}>{facDistrict.name} — you can view and edit inventory for any school below.</p>
                      {facSchools.length===0 ? (
                        <div style={{color:"var(--muted)",fontSize:14}}>No schools in this district yet.</div>
                      ) : (
                        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))",gap:14}}>
                          {facSchools.map(sc=>(
                            <div key={sc.id} className="card card-p" style={{display:"flex",flexDirection:"column",gap:8}}>
                              <div style={{fontWeight:700,fontSize:15}}>{sc.name||"(unnamed school)"}</div>
                              <div style={{fontSize:12,color:"var(--muted)"}}>{getVertical(sc.vertical).icon} {getVertical(sc.vertical).label}{sc.location?" · "+sc.location:""}</div>
                              <button className="btn btn-g btn-sm" style={{marginTop:4}} onClick={()=>switchSchool(sc)}>Open inventory →</button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                  {page==="community"   && <CommunityGate userId={org?.id || user?.id} org={viewOrg} setOrg={setOrg} plan={plan}/>}
                  {page==="labels"     && <LabelsPage org={viewOrg} userId={org?.id || user?.id} items={vItems} isAdmin={isAdmin}/>}
                  {page==="points"     && (plan!=="free"||isAdmin) && <CreditsPage userId={org?.id || user?.id} org={viewOrg} plan={plan} balance={creditBalance} onBalanceChange={setCreditBalance}/>}
                  {page==="points"     && plan==="free"&&!isAdmin && <div style={{padding:40,textAlign:"center"}}><div style={{fontSize:44,marginBottom:14}}>🪙</div><h2 style={{fontFamily:"'Playfair Display',serif",fontSize:22,marginBottom:10}}>{getPointsName(curVertical)} is a Pro Feature</h2><p style={{color:"var(--muted)",fontSize:14,maxWidth:420,margin:"0 auto 24px",lineHeight:1.6}}>Earn credits by lending and renting your items. Spend them when you borrow. Upgrade to unlock.</p><UpgradePlans compact={true} userId={org?.id || user?.id} userEmail={user?.email}/></div>}


                  {page==="admin"       && isAdmin && <AdminHub currentUser={user} org={org}/>}
                </div>
            }
          </div>
        </div>
      </div>

      {/* ── Native app bottom tab bar ── */}
      {IS_NATIVE_APP && user && (
        <MobileNav
          page={page}
          onHome={()=>{ setMob(false); setPage("dashboard"); }}
          onInventory={()=>{ setMob(false); setPage("inventory"); }}
          onScan={handleNativeScan}
          onAdd={()=>{ setMob(false); setAddSignal(n=>n+1); setPage("inventory"); }}
          onMore={()=>setMob(m=>!m)}
        />
      )}

      {IS_BINTROVE && homeInvite && <JoinHome token={homeInvite} info={homeInviteFor} email={user?.email} onClose={closeHomeInvite}/>}

      {/* ── Legal Modals ── */}
      {legalPage==="terms"&&<LegalModal title="Terms of Service" onClose={()=>setLegalPage(null)}>{TERMS_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
      {legalPage==="privacy"&&<LegalModal title="Privacy Policy" onClose={()=>setLegalPage(null)}>{PRIVACY_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
      {user && !isDemo && !IS_BINTROVE && <AIHelpBubble user={user} />}
      {/* ── Google-OAuth finish-setup ─ new social signups with no org yet ── */}
      {user && needsProfile && !isDemo && (
        <GoogleProfileSetup user={user} onDone={()=>{ setNeedsProfile(false); setLoaded(false); }}/>
      )}
      {/* ── Onboarding overlay ─ shown once to new users ── */}
      {/* Arts-only wizard (program bio, Backstage Exchange, Community Board). BinTrove is a
          home product and has no program/community/exchange, so it never shows this. */}
      {user && !IS_BINTROVE && onboardingStep !== null && onboardingStep < 4 && (
        (onboardingStep === 0 ||
         onboardingStep === 1 ||
         (onboardingStep === 2 && items.length >= 1) ||
         (onboardingStep === 3 && items.length >= 5)
        ) ? (
          <OnboardingOverlay
            step={onboardingStep}
            org={org}
            userId={org?.id || user?.id}
            items={items}
            onUpdate={(updated) => { setOrg(p=>({...p,...updated})); setOnboardingStep(updated.onboarding_step ?? 4); }}
            onNav={nav}
          />
        ) : null
      )}

      {/* Beta feedback button — restored; auto-hides at launch (Sept 1, 2026) */}
      {user && !isDemo && new Date() < new Date("2026-09-01T00:00:00-07:00") && (
        <FeedbackWidget userId={org?.id || user?.id} orgName={org?.name} isLeadingPlayer={org?.is_leading_player} />
      )}
    </>
  );
}

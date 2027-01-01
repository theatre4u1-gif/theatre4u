import React, { useState, useEffect } from "react";
import { SB } from "./supabase.js";
import { EM } from "./messages.js";
import { CSS } from "./styles.js";
import { APP_NAME, IS_ARTSTRACKER, APP_URL, APP_EMAIL, APP_HOST, APPLE_SIGNIN_ENABLED } from "./config.js";
import { openExternal, nativeGoogleOAuth } from "./native.js";
import { LegalModal } from "./ui.jsx";
import { TERMS_CONTENT, PRIVACY_CONTENT } from "./legal.js";
import { authErrKey, getRefCode, isDemoMode } from "./helpers.js";
import { BG, usp } from "../lib/backgrounds.js";
import { VERTICALS_LIST } from "../lib/verticals.js";
import { US_STATES, STATE_NAMES } from "../lib/geo.js";

// Auth screens (sign-in / sign-up overlay + full-page login) — extracted from App.jsx.

export function AuthOverlay({onAuth, pendingInvite, inviteInfo, nativeMode=false}){
  const[visible,setVisible]=useState(nativeMode);
  const[mode,setMode]=useState("login");
  const[email,setEmail]=useState(()=>{ try { return sessionStorage.getItem("t4u_prefill_email")||""; } catch{return "";} });
  const[pass,setPass]=useState("");
  const[orgName,setOrgName]=useState(()=>{ try { return sessionStorage.getItem("t4u_prefill_org")||""; } catch{return "";} });
  const[ownerName,setOwnerName]=useState("");
  const[err,setErr]=useState("");
  const[loading,setLoading]=useState(false);
  const[done,setDone]=useState(false);
  const[legal,setLegal]=useState(null);
  const[showPass,setShowPass]=useState(false);
  const[ageConfirmed,setAgeConfirmed]=useState(false);
  const[termsAccepted,setTermsAccepted]=useState(false);
  const[vertical,setVertical]=useState("theatre");
  const[zipcode,setZipcode]=useState("");
  const[stateCode,setStateCode]=useState("");
  const[orgType,setOrgType]=useState(""); // school | college | community | other — audience for messaging

  useEffect(()=>{
    window.__t4u_show_auth=(m)=>{setMode(m||"login");setErr("");setVisible(true);};
    return()=>{delete window.__t4u_show_auth;};
  },[]);

  useEffect(()=>{
    if(pendingInvite&&!visible){
      // Default to login — existing accounts are the common case for district invites
      setMode("login");setVisible(true);
      if(inviteInfo?.email) setEmail(inviteInfo.email);
      if(inviteInfo?.school_name) setOrgName(inviteInfo.school_name);
    }
  },[pendingInvite,inviteInfo]);

  if(!visible) return null;

  const close=()=>{setVisible(false);setErr("");setEmail("");setPass("");setOrgName("");setDone(false);
    setAgeConfirmed(false);setTermsAccepted(false);setStateCode("");setZipcode("");setOwnerName("");};

  const submit=async()=>{
    if(loading) return; // guard against Enter-key double-submit
    setErr("");
    if(!email.trim()){setErr("Please enter your email address.");return;}
    if(!pass){setErr("Please enter a password.");return;}
    const em = email.trim().toLowerCase(); // normalize so login matches signup
    if(mode==="signup"&&pass.length<6){setErr("Password must be at least 6 characters.");return;}
    if(mode==="signup"&&!ageConfirmed){setErr("Please confirm you are an adult or an authorized user.");return;}
    if(mode==="signup"&&!termsAccepted){setErr("Please agree to the Terms of Service and Privacy Policy to continue.");return;}
    setLoading(true);

      // ── Demo mode fast-path ───────────────────────────────────────────────
      if(isDemoMode()){
        const demoUser = { id:"demo-user-id", email, created_at:new Date().toISOString() };
        if(mode==="signup"){
          if(!orgName.trim()){setErr("Please enter your organization name.");setLoading(false);return;}
          await SB.from("orgs").upsert({
            id:demoUser.id, name:orgName, email,
            type:"", phone:"", location:"", bio:"",
            temp_pro:true, onboarding_step:0,
            plan:"pro", created_at:new Date().toISOString(),
          },{onConflict:"id",ignoreDuplicates:false});
          if(window.__demoStore) window.__demoStore.seedItems();
        }
        onAuth(demoUser);
        close();
        return;
      }
      // ─────────────────────────────────────────────────────────────────────

    try{
      if(mode==="signup"){
        if(!ownerName.trim()){setErr("Please enter your name.");setLoading(false);return;}
        if(!orgName.trim()){setErr("Please enter your organization name.");setLoading(false);return;}
        if(!stateCode){setErr("Please select your state.");setLoading(false);return;}
        if(!/^\d{5}$/.test(zipcode)){setErr("Please enter a valid ZIP code (5 digits).");setLoading(false);return;}
        // All signups during beta get temp_pro — no access code needed
        const{data,error}=await SB.auth.signUp({email:em,password:pass,options:{data:{org_name:orgName},emailRedirectTo:APP_URL}});
        if(error){
          if(error.message?.toLowerCase().includes('already registered')||error.message?.toLowerCase().includes('already exists')){
            setMode("login");
            setErr(EM.signupEmailTaken.body);
            setLoading(false); return;
          }
          throw error;
        }
        // Supabase anti-enumeration: a duplicate signup returns NO error and an empty identities
        // array. Detect it and route to Sign In instead of a dead-end "check your email" screen.
        if(data?.user && Array.isArray(data.user.identities) && data.user.identities.length===0){
          setMode("login");
          setErr(EM.signupEmailTaken.body);
          setLoading(false); return;
        }
        if(data.user){
          // Team members arrive via invite.html — they join an existing org, no new org needed
          const isTeamMember = data.user.user_metadata?.is_team_member === true;
          if (isTeamMember) {
            const pendingCode = localStorage.getItem("t4u_pending_join_code");
            if (pendingCode) {
              localStorage.removeItem("t4u_pending_join_code");
              await SB.rpc("accept_team_invite_by_code", { p_code: pendingCode }).catch(()=>{});
            }
            setDone(true);
            return;
          }
          // Track signup conversion with UTM attribution
          const _sid = window.__t4u_sid || sessionStorage.getItem("t4u_sid") || null;
          const _utm = window.__t4u_utm || JSON.parse(sessionStorage.getItem("t4u_utm")||"{}");
          await SB.from("signup_events").insert({
            session_id: _sid, org_id: data.user.id,
            utm_source: _utm.source||null, utm_medium: _utm.medium||null, utm_campaign: _utm.campaign||null,
            referrer: document.referrer||null
          }).then(()=>{}).catch(()=>{}); // fire and forget
          // Meta Pixel: confirmed brand-new account (password signup). No PII.
          try { if (typeof window!=="undefined" && window.fbq) window.fbq("track","CompleteRegistration"); } catch(e) {}
          await SB.from("orgs").upsert({
            // Use the normalized address (em), not the raw input. Auth stores the trimmed/lowercased
            // form, so writing the raw value here left orgs.email with stray whitespace or mixed case,
            // which Resend rejects with a 422 "Invalid `to` field" on the welcome + admin emails.
            id:data.user.id, name:orgName, email:em, director_name: ownerName.trim()||null,
            type:"", phone:"", location:"", bio:"",
            state: stateCode, zipcode: zipcode,
            vertical: vertical, verticals_enabled: [vertical],
            org_type: orgType || null, // audience for email/messaging branching (school/college/community/other)
            signup_domain: (typeof window!=="undefined" && window.location && window.location.hostname.includes("artstracker")) ? "artstracker.org" : "theatre4u.org",
            // Beta has ended — new signups start on the Free plan (no temp_pro),
            // so they never see the "complimentary period ended" prompt. They
            // upgrade to Pro from the normal in-app upgrade buttons.
            temp_pro: false,
            // Record acceptance of Terms + Privacy at signup (audit trail)
            terms_accepted_at: new Date().toISOString(),
            terms_version: "2026-08",
          },{onConflict:"id",ignoreDuplicates:false});
          // Notify admin of new signup — called directly from app to avoid pg_net timeout
          try {
            fetch("https://ldmmphwivnnboyhlxipl.supabase.co/functions/v1/signup-notify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                org_id:       data.user.id,
                org_email:    em,
                is_team_member: false,
              }),
            }).catch(()=>{}); // fire and forget — never block signup
          } catch(e) {}

          // Look up referrer by ref code and link them
          const refCode = getRefCode();
          if (refCode) {
            const { data: referrer } = await SB.from("org_directory")
              .select("id").eq("referral_code", refCode).single();
            if (referrer?.id && referrer.id !== data.user.id) {
              await SB.from("orgs").update({ referred_by_org: referrer.id })
                .eq("id", data.user.id);
              // Award 50 Stage Points to referrer immediately
              await SB.rpc("award_referral_points", { p_new_org_id: data.user.id });
              try { sessionStorage.removeItem("t4u_ref"); } catch(e) {}
            }
          }
          // Auto-generate label prefix
          try {
            const { data: pfxData } = await SB.rpc("generate_label_prefix", { p_name: orgName });
            if (pfxData) await SB.from("orgs").update({ label_prefix: pfxData }).eq("id", data.user.id);
          } catch(e) { /* non-fatal */ }
          // Clear any demo pre-fill data
          try { sessionStorage.removeItem("t4u_prefill_org"); sessionStorage.removeItem("t4u_prefill_email"); } catch(e) {}
          // Process any pending join code (user arrived via ?code=XYZ before signing up)
          const pendingCode = localStorage.getItem("t4u_pending_join_code");
          if (pendingCode) {
            localStorage.removeItem("t4u_pending_join_code");
            try {
              await SB.rpc("accept_team_invite_by_code", { p_code: pendingCode });
            } catch(e) { /* non-fatal */ }
          }
          setDone(true);
        }
      } else {
        const{data,error}=await SB.auth.signInWithPassword({email:em,password:pass});
        // Let the native error flow to authErrKey, which maps "invalid login/credentials"
        // to the friendly loginBadPassword message (a rewritten string broke that mapping and
        // fell through to the generic "check your internet" error).
        if(error) throw error;
        // Track login — one consistent path for owners AND members (see record_login RPC).
        // Stamps last_seen on the owner's org and every org the user is a member of, and logs
        // a login_event, so districts / multi-member programs are counted correctly.
        try {
          const sid = window.__t4u_sid || sessionStorage.getItem("t4u_sid") || "";
          await SB.rpc("record_login", { p_session: sid, p_user_agent: navigator.userAgent, p_referrer: document.referrer || null, p_utm_source: window.__t4u_utm?.source || null });
        } catch(_) {}
        onAuth(data.user);
        close();
      }
    }catch(e){const k=authErrKey(e.message);setErr(k?EM[k].body:EM.generic.body);}
    setLoading(false);
  };

  const resetPass=async()=>{
    if(!email){setErr("Enter your email above first.");return;}
    const{error:re}=await SB.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin});
    if(re){setErr(EM.resetPass.body);return;}
    setErr("✓ Password reset email sent — check your inbox.");
  };

  const googleSignIn=async()=>{
    setErr("");
    if(isDemoMode()){setErr("Google sign-in isn't available in the demo. Use the demo button instead.");return;}
    // Inside the native app, Google must go through the system browser + a deep
    // link back into the app (see native.js). The website path is unchanged.
    if(nativeMode){
      try{ await nativeGoogleOAuth(SB); }
      catch(e){ setErr("Couldn't start Google sign-in. Please try again."); }
      return;
    }
    try{ sessionStorage.setItem("t4u_oauth_flow","1"); }catch(e){}
    const{error}=await SB.auth.signInWithOAuth({
      provider:"google",
      options:{
        redirectTo: window.location.origin,
        // Always show Google's account picker — teachers often share computers
        // and Google otherwise silently reuses the remembered account.
        queryParams:{ prompt:"select_account" },
      },
    });
    if(error){ setErr("Couldn't start Google sign-in. Please try again."); }
    // On success the browser redirects to Google — nothing more to do here.
  };

  const appleSignIn=async()=>{
    setErr("");
    if(isDemoMode()){setErr("Apple sign-in isn't available in the demo. Use the demo button instead.");return;}
    // Web (and interim native): Supabase Apple OAuth redirect. A dedicated native
    // Sign in with Apple flow can replace this later for the iOS app; until then the
    // web redirect works in both. Button only renders when APPLE_SIGNIN_ENABLED is true
    // (i.e. after Apple is configured as a provider in the Supabase project).
    try{ sessionStorage.setItem("t4u_oauth_flow","1"); }catch(e){}
    const{error}=await SB.auth.signInWithOAuth({
      provider:"apple",
      options:{ redirectTo: window.location.origin },
    });
    if(error){ setErr("Couldn't start Apple sign-in. Please try again."); }
    // On success the browser redirects to Apple — nothing more to do here.
  };

  const overlayStyle=nativeMode
    ? {position:"fixed",inset:0,background:"var(--ink,#0d0b11)",zIndex:9999,display:"flex",alignItems:"flex-start",justifyContent:"center",padding:"calc(env(safe-area-inset-top,0px) + 24px) 16px calc(env(safe-area-inset-bottom,0px) + 28px)",overflowY:"auto"}
    : {position:"fixed",inset:0,background:"rgba(0,0,0,.82)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:20,backdropFilter:"blur(4px)"};
  const cardStyle=nativeMode
    ? {background:"#15121b",border:"1px solid #282333",borderRadius:16,width:"100%",maxWidth:460,padding:"28px 22px 26px",fontFamily:"'DM Sans',sans-serif",color:"#ede8df"}
    : {background:"#15121b",border:"1px solid #282333",borderRadius:16,width:"100%",maxWidth:440,padding:"36px 36px 32px",boxShadow:"0 16px 56px rgba(0,0,0,.6)",animation:"lp-rise .2s ease",fontFamily:"'DM Sans',sans-serif",color:"#ede8df",maxHeight:"92vh",overflowY:"auto"};
  const inputStyle={width:"100%",background:"#110f18",border:"1px solid #282333",borderRadius:6,padding:"10px 12px",color:"#ede8df",fontSize:14,fontFamily:"'DM Sans',sans-serif",outline:"none",boxSizing:"border-box"};
  const labelStyle={fontSize:11,fontWeight:600,color:"#9b93a8",textTransform:"uppercase",letterSpacing:1,display:"block",marginBottom:4};

  if(done) return(
    <div style={overlayStyle}>
      <div style={{...cardStyle,textAlign:"center"}}>
        <div style={{fontSize:52,marginBottom:12}}>🎭</div>
        <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:24,color:"#d4a843",marginBottom:8}}>{inviteInfo?"Almost there!":"Check your email!"}</h2>
        <p style={{color:"#9b93a8",fontSize:14,lineHeight:1.6,marginBottom:24}}>{inviteInfo?<>We sent a confirmation link to <strong style={{color:"#ede8df"}}>{email}</strong>. Click it to activate and you'll be linked to {inviteInfo.district_name||"your district"}.</>:<>We sent a confirmation link to <strong style={{color:"#ede8df"}}>{email}</strong>. Click it to activate your account.</>}</p>
        <button onClick={()=>{setDone(false);setMode("login");}} style={{background:"#1d1925",border:"1px solid #282333",color:"#ede8df",padding:"10px 24px",borderRadius:6,cursor:"pointer",fontSize:14,fontFamily:"'DM Sans',sans-serif"}}>Back to Sign In</button>
      </div>
    </div>
  );

  return(
    <div style={overlayStyle} onClick={e=>{if(!loading&&e.target===e.currentTarget)close();}}>
      <div style={cardStyle} onClick={e=>e.stopPropagation()}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:24}}>
          <div>
            <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:"#ede8df"}}>{mode==="login"?"Welcome back":"Get started free"}</div>
            <div style={{fontSize:12,color:"#685f76",marginTop:3}}>{mode==="login"?("Sign in to your "+APP_NAME+" account"):("Create your free "+APP_NAME+" account")}</div>
          </div>
          {!nativeMode&&<button onClick={close} style={{background:"none",border:"1px solid #282333",borderRadius:6,color:"#9b93a8",cursor:"pointer",padding:"4px 9px",fontSize:14,lineHeight:1}}>×</button>}
        </div>
        {pendingInvite&&inviteInfo&&(
          <div style={{background:"rgba(212,168,67,.1)",border:"1px solid rgba(212,168,67,.28)",borderRadius:10,padding:"12px 14px",marginBottom:18}}>
            <div style={{display:"flex",gap:10,alignItems:"flex-start",marginBottom:10}}>
              <span style={{fontSize:20,flexShrink:0}}>🎭</span>
              <div>
                <div style={{fontWeight:700,fontSize:13,color:"#d4a843",marginBottom:2}}>District Invite</div>
                <div style={{fontSize:12.5,color:"#c8c0d4",lineHeight:1.5}}>
                  {inviteInfo.district_name?<>Join <strong style={{color:"#ede8df"}}>{inviteInfo.district_name}</strong> on {APP_NAME}.</>:"You've been invited to join a district on Theatre4u™."}
                  {inviteInfo.school_name&&<> School: <strong style={{color:"#ede8df"}}>{inviteInfo.school_name}</strong>.</>}
                </div>
              </div>
            </div>
            <div style={{background:"rgba(0,0,0,.25)",borderRadius:7,padding:"9px 11px",fontSize:12,color:"#9b93a8",lineHeight:1.6}}>
              <strong style={{color:"#ede8df"}}>Already have a {APP_NAME} account?</strong> Sign in below — your existing inventory and data will be linked to the district automatically.<br/>
              <strong style={{color:"#ede8df"}}>New to {APP_NAME}?</strong> Switch to Create Account to set up a new school account.
            </div>
          </div>
        )}
        {/* Tabs */}
        <div style={{display:"flex",borderBottom:"2px solid #282333",marginBottom:22,gap:2}}>
          {["login","signup"].map(m=>(
            <button key={m} onClick={()=>{setMode(m);setErr("");setShowPass(false);}} style={{flex:1,background:"none",border:"none",borderBottom:`3px solid ${mode===m?"#d4a843":"transparent"}`,padding:"7px 0 9px",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13,color:mode===m?"#d4a843":"#685f76",cursor:"pointer",textTransform:"uppercase",letterSpacing:1,marginBottom:-2,transition:"all .2s"}}>
              {m==="login"?"Sign In":"Create Account"}
            </button>
          ))}
        </div>
        {/* Continue with Google (web: redirect; app: system browser + deep link) */}
        <button onClick={googleSignIn} disabled={loading}
          style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:10,
            background:"#fff",color:"#1f1f1f",border:"1px solid #282333",borderRadius:6,
            padding:"11px",fontSize:14,fontWeight:600,cursor:loading?"not-allowed":"pointer",
            fontFamily:"'DM Sans',sans-serif",marginBottom:16,opacity:loading?.7:1}}>
          <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/>
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/>
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/>
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/>
          </svg>
          Continue with Google
        </button>
        {/* Continue with Apple — only when Apple is configured as a Supabase provider */}
        {APPLE_SIGNIN_ENABLED&&(
        <button onClick={appleSignIn} disabled={loading}
          style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:10,
            background:"#000",color:"#fff",border:"1px solid #000",borderRadius:6,
            padding:"11px",fontSize:14,fontWeight:600,cursor:loading?"not-allowed":"pointer",
            fontFamily:"'DM Sans',sans-serif",marginBottom:16,opacity:loading?.7:1}}>
          <svg width="16" height="18" viewBox="0 0 384 512" aria-hidden="true" fill="#fff">
            <path d="M318.7 268.7c-.2-36.7 16.4-64.4 50-84.8-18.8-26.9-47.2-41.7-84.7-44.6-35.5-2.8-74.3 20.7-88.5 20.7-15 0-49.4-19.7-76.4-19.7C63.3 141.2 4 184.8 4 273.5q0 39.3 14.4 81.2c12.8 36.7 59 126.7 107.2 125.2 25.2-.6 43-17.9 75.8-17.9 31.8 0 48.3 17.9 76.4 17.9 48.6-.7 90.4-82.5 102.6-119.3-65.2-30.7-61.7-90-61.7-91.9zm-56.6-164.2c27.3-32.4 24.8-61.9 24-72.5-24.1 1.4-52 16.4-67.9 34.9-17.5 19.8-27.8 44.3-25.6 71.9 26.1 2 49.9-11.4 69.5-34.3z"/>
          </svg>
          Continue with Apple
        </button>
        )}
        <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
          <div style={{flex:1,height:1,background:"#282333"}}/>
          <span style={{fontSize:11,color:"#685f76",textTransform:"uppercase",letterSpacing:1}}>or</span>
          <div style={{flex:1,height:1,background:"#282333"}}/>
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {mode==="signup"&&(<>
            {IS_ARTSTRACKER&&(
              <div><label style={labelStyle}>Program Type *</label>
                <select value={vertical} onChange={e=>setVertical(e.target.value)} style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"}>
                  {VERTICALS_LIST.map(v=><option key={v.id} value={v.id}>{v.icon} {v.label}</option>)}
                </select>
              </div>
            )}
            <div><label style={labelStyle}>Your Name *</label>
              <input value={ownerName} onChange={e=>setOwnerName(e.target.value)} placeholder="e.g. Jane Smith" style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"}/>
            </div>
            <div><label style={labelStyle}>Program / Organization Name *</label>
              <input value={orgName} onChange={e=>setOrgName(e.target.value)} placeholder="William Shakespeare High School Drama" style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"}/>
            </div>
            <div><label style={labelStyle}>What kind of organization are you?</label>
              <select value={orgType} onChange={e=>setOrgType(e.target.value)} style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"}>
                <option value="">Select…</option>
                <option value="school">School (K–12)</option>
                <option value="college">College / University</option>
                <option value="community">Community theatre / company</option>
                <option value="other">Other</option>
              </select>
            </div>
            <div style={{display:"flex",gap:10}}>
              <div style={{flex:1,minWidth:0}}><label style={labelStyle}>State *</label>
                <select value={stateCode} onChange={e=>setStateCode(e.target.value)} style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"}>
                  <option value="">Select…</option>
                  {US_STATES.map(s=><option key={s} value={s}>{STATE_NAMES[s]} ({s})</option>)}
                </select>
              </div>
              <div style={{width:120,flexShrink:0}}><label style={labelStyle}>ZIP *</label>
                <input value={zipcode} onChange={e=>setZipcode(e.target.value.replace(/[^0-9]/g,"").slice(0,5))} placeholder="92648" maxLength={5} inputMode="numeric" style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"}/>
              </div>
            </div>
            <div style={{fontSize:11,color:"rgba(255,255,255,.4)",marginTop:-6,lineHeight:1.5}}>
              Used to connect you with nearby programs in the Exchange.
            </div>
          </>)}
          <div><label style={labelStyle}>Email</label>
            <input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@school.edu" style={inputStyle} onFocus={e=>e.target.style.borderColor="#d4a843"} onBlur={e=>e.target.style.borderColor="#282333"} onKeyDown={e=>e.key==="Enter"&&submit()}/>
          </div>
          <div><label style={labelStyle}>Password</label>
            <div style={{position:"relative"}}>
              <input type={showPass?"text":"password"} value={pass} onChange={e=>setPass(e.target.value)}
                placeholder={mode==="signup"?"Min. 6 characters":"••••••••"}
                style={{...inputStyle,paddingRight:42}}
                onFocus={e=>e.target.style.borderColor="#d4a843"}
                onBlur={e=>e.target.style.borderColor="#282333"}
                onKeyDown={e=>e.key==="Enter"&&submit()}/>
              <button type="button" onClick={()=>setShowPass(p=>!p)}
                style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",
                  background:"none",border:"none",cursor:"pointer",color:"#685f76",
                  fontSize:13,fontFamily:"'DM Sans',sans-serif",padding:"2px 4px",
                  fontWeight:600,userSelect:"none"}}
                title={showPass?"Hide password":"Show password"}>
                {showPass?"Hide":"Show"}
              </button>
            </div>
          </div>
        </div>
        {err&&<div style={{marginTop:12,padding:"9px 12px",background:err.includes("sent")?"rgba(76,175,80,.1)":"rgba(194,24,91,.1)",border:`1px solid ${err.includes("sent")?"rgba(76,175,80,.3)":"rgba(194,24,91,.25)"}`,borderRadius:7,fontSize:13,color:err.includes("sent")?"#4caf50":"#e57373"}}>{err}</div>}
        {mode==="signup"&&(
          <label style={{display:"flex",alignItems:"flex-start",gap:8,marginTop:14,cursor:"pointer"}}>
            <input type="checkbox" checked={ageConfirmed} onChange={e=>setAgeConfirmed(e.target.checked)}
              style={{marginTop:2,accentColor:"#d4a843",flexShrink:0,width:15,height:15}}/>
            <span style={{fontSize:12,color:"rgba(255,255,255,.55)",lineHeight:1.5}}>
              I am an <strong style={{color:"rgba(255,255,255,.75)"}}>adult (18 or older) or an authorized user</strong> creating this account for my program or organization.
            </span>
          </label>
        )}
        {mode==="signup"&&(
          <label style={{display:"flex",alignItems:"flex-start",gap:8,marginTop:10,cursor:"pointer"}}>
            <input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)}
              style={{marginTop:2,accentColor:"#d4a843",flexShrink:0,width:15,height:15}}/>
            <span style={{fontSize:12,color:"rgba(255,255,255,.55)",lineHeight:1.5}}>
              I agree to the{" "}
              <span style={{color:"var(--goldink)",cursor:"pointer",textDecoration:"underline"}} onClick={e=>{e.preventDefault();setLegal("terms");}}>Terms of Service</span>
              {" "}and acknowledge the{" "}
              <span style={{color:"var(--goldink)",cursor:"pointer",textDecoration:"underline"}} onClick={e=>{e.preventDefault();setLegal("privacy")}}>Privacy Policy</span>.
            </span>
          </label>
        )}
        <button onClick={submit} disabled={loading} style={{marginTop:12,width:"100%",background:"linear-gradient(135deg,#d4a843,#a37f2c)",color:"#1a0f00",border:"none",borderRadius:6,padding:"12px",fontSize:15,fontWeight:700,cursor:loading?"not-allowed":"pointer",fontFamily:"'DM Sans',sans-serif",opacity:loading?.7:1}}>
          {loading?"Please wait…":mode==="login"?"Sign In →":"Create Free Account →"}
        </button>

        {mode==="login"&&<button onClick={resetPass} style={{display:"block",margin:"12px auto 0",background:"none",border:"none",color:"#685f76",fontSize:12.5,cursor:"pointer",fontFamily:"'DM Sans',sans-serif",textDecoration:"underline"}}>Forgot password?</button>}
        <div style={{textAlign:"center",marginTop:14,fontSize:12.5,color:"#685f76"}}>
          {mode==="login"?<>Don&apos;t have an account? <button onClick={()=>{setMode("signup");setErr("");}} style={{background:"none",border:"none",color:"#d4a843",cursor:"pointer",fontSize:12.5,fontFamily:"'DM Sans',sans-serif",fontWeight:600}}>Sign up free</button></>:<>Already have an account? <button onClick={()=>{setMode("login");setErr("");}} style={{background:"none",border:"none",color:"#d4a843",cursor:"pointer",fontSize:12.5,fontFamily:"'DM Sans',sans-serif",fontWeight:600}}>Sign in</button></>}
        </div>
        {mode==="signup"&&(
          <p style={{textAlign:"center",fontSize:11,color:"#685f76",marginTop:14,lineHeight:1.5}}>
            Free plan to start · No credit card required · Cancel anytime
          </p>
        )}
      </div>
      {legal==="terms"&&<LegalModal title="Terms of Service" onClose={()=>setLegal(null)}>{TERMS_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
      {legal==="privacy"&&<LegalModal title="Privacy Policy" onClose={()=>setLegal(null)}>{PRIVACY_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
    </div>
  );
}

// ── Post-OAuth profile completion ─────────────────────────────────────────────
// Shown when a signed-in user (Google sign-in) has no org row, no org_members
// membership, and isn't a team member / facilitator. Collects the same required
// info as normal signup (name, program, vertical on ArtsTracker, 13+ confirm)
// and creates the org exactly like the email/password signup path.
export function GoogleProfileSetup({user, onDone}){
  const[ownerName,setOwnerName]=useState(user?.user_metadata?.full_name||user?.user_metadata?.name||"");
  const[orgName,setOrgName]=useState("");
  const[vertical,setVertical]=useState("theatre");
  const[zipcode,setZipcode]=useState("");
  const[stateCode,setStateCode]=useState("");
  const[orgType,setOrgType]=useState(""); // school | college | community | other — audience for messaging
  const[ageConfirmed,setAgeConfirmed]=useState(false);
  const[termsAccepted,setTermsAccepted]=useState(false);
  const[err,setErr]=useState("");
  const[loading,setLoading]=useState(false);
  const[legal,setLegal]=useState(null);
  const[checkingInvite,setCheckingInvite]=useState(true);

  // A pending team-invite code means this user joins an EXISTING org — no new org.
  useEffect(()=>{
    (async()=>{
      try{
        const pendingCode = localStorage.getItem("t4u_pending_join_code");
        if(pendingCode){
          localStorage.removeItem("t4u_pending_join_code");
          const{data,error}=await SB.rpc("accept_team_invite_by_code",{p_code:pendingCode});
          if(!error && (data?.success || data?.error?.includes("Already a member"))){ onDone(); return; }
          setErr("That join code isn't working. It may have expired or been replaced. Ask your director for a new one, then open the new link. Only fill this in if you are setting up your own program.");
        }
      }catch(e){}
      setCheckingInvite(false);
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[]);

  const submit=async()=>{
    setErr("");
    if(!ownerName.trim()){setErr("Please enter your name.");return;}
    if(!orgName.trim()){setErr("Please enter your program or organization name.");return;}
    if(!stateCode){setErr("Please select your state.");return;}
    if(!/^\d{5}$/.test(zipcode)){setErr("Please enter a valid ZIP code (5 digits).");return;}
    if(!ageConfirmed){setErr("Please confirm you are an adult or an authorized user.");return;}
    if(!termsAccepted){setErr("Please agree to the Terms of Service and Privacy Policy to continue.");return;}
    setLoading(true);
    try{
      const email = user?.email || "";
      const { error: saveErr } = await SB.from("orgs").upsert({
        id:user.id, name:orgName, email, director_name: ownerName.trim()||null,
        type:"", phone:"", location:"", bio:"",
        state: stateCode, zipcode: zipcode,
        vertical: vertical, verticals_enabled: [vertical],
        org_type: orgType || null, // audience for email/messaging branching (school/college/community/other)
        signup_domain: (typeof window!=="undefined" && window.location && window.location.hostname.includes("artstracker")) ? "artstracker.org" : "theatre4u.org",
        temp_pro: true,
        temp_pro_granted_at: new Date().toISOString(),
        temp_pro_note: "Beta signup — auto-granted (Google sign-in)",
        terms_accepted_at: new Date().toISOString(),
        terms_version: "2026-08",
      },{onConflict:"id",ignoreDuplicates:false});
      if(saveErr){
        // Refused by the access rules: this account's original program now belongs to someone else.
        setErr(saveErr.code==="42501"
          ? "This account's program was transferred to another owner. Contact hello@theatre4u.org and we'll set you up."
          : "Something went wrong saving your program. Please try again.");
        setLoading(false);
        return;
      }
      // Track signup conversion with UTM attribution (same as password signup)
      const _sid = window.__t4u_sid || sessionStorage.getItem("t4u_sid") || null;
      const _utm = window.__t4u_utm || JSON.parse(sessionStorage.getItem("t4u_utm")||"{}");
      await SB.from("signup_events").insert({
        session_id:_sid, org_id:user.id,
        utm_source:_utm.source||null, utm_medium:_utm.medium||null, utm_campaign:_utm.campaign||null,
        referrer:document.referrer||null
      }).then(()=>{}).catch(()=>{});
      // Meta Pixel: confirmed brand-new account (Google sign-in). No PII.
      try { if (typeof window!=="undefined" && window.fbq) window.fbq("track","CompleteRegistration"); } catch(e) {}
      // Notify admin of new signup
      try{
        fetch("https://ldmmphwivnnboyhlxipl.supabase.co/functions/v1/signup-notify",{
          method:"POST", headers:{"Content-Type":"application/json"},
          body:JSON.stringify({org_id:user.id, org_email:email, is_team_member:false}),
        }).catch(()=>{});
      }catch(e){}
      // Referral link-up (same as password signup)
      const refCode = getRefCode();
      if(refCode){
        const{data:referrer}=await SB.from("org_directory").select("id").eq("referral_code",refCode).single();
        if(referrer?.id && referrer.id!==user.id){
          await SB.from("orgs").update({referred_by_org:referrer.id}).eq("id",user.id);
          await SB.rpc("award_referral_points",{p_new_org_id:user.id});
          try{ sessionStorage.removeItem("t4u_ref"); }catch(e){}
        }
      }
      // Auto-generate label prefix
      try{
        const{data:pfxData}=await SB.rpc("generate_label_prefix",{p_name:orgName});
        if(pfxData) await SB.from("orgs").update({label_prefix:pfxData}).eq("id",user.id);
      }catch(e){ /* non-fatal */ }
      try{ sessionStorage.removeItem("t4u_oauth_flow"); }catch(e){}
      onDone();
    }catch(e){
      console.error("Profile setup failed",e);
      setErr("Something went wrong saving your program. Please try again.");
    }
    setLoading(false);
  };

  const useDifferentAccount=async()=>{ try{ await SB.auth.signOut(); }catch(e){} };

  const overlayStyle={position:"fixed",inset:0,background:"rgba(0,0,0,.82)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:20,backdropFilter:"blur(4px)"};
  const cardStyle={background:"#15121b",border:"1px solid #282333",borderRadius:16,width:"100%",maxWidth:440,padding:"36px 36px 32px",boxShadow:"0 16px 56px rgba(0,0,0,.6)",fontFamily:"'DM Sans',sans-serif",color:"#ede8df",maxHeight:"92vh",overflowY:"auto"};
  const inputStyle={width:"100%",background:"#110f18",border:"1px solid #282333",borderRadius:6,padding:"10px 12px",color:"#ede8df",fontSize:14,fontFamily:"'DM Sans',sans-serif",outline:"none",boxSizing:"border-box"};
  const labelStyle={fontSize:11,fontWeight:600,color:"#9b93a8",textTransform:"uppercase",letterSpacing:1,display:"block",marginBottom:4};

  if(checkingInvite) return(
    <div style={overlayStyle}><div style={{...cardStyle,textAlign:"center",color:"#9b93a8",fontSize:14}}>One moment…</div></div>
  );

  return(
    <div style={overlayStyle}>
      <div style={cardStyle}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:"#ede8df"}}>Almost there!</div>
        <div style={{fontSize:12.5,color:"#9b93a8",marginTop:4,marginBottom:22,lineHeight:1.6}}>
          You&apos;re signed in as <strong style={{color:"#ede8df"}}>{user?.email}</strong>. Tell us about your program to finish setting up your free {APP_NAME} account.
        </div>
        <div style={{display:"flex",flexDirection:"column",gap:14}}>
          {IS_ARTSTRACKER&&(
            <div><label style={labelStyle}>Program Type *</label>
              <select value={vertical} onChange={e=>setVertical(e.target.value)} style={inputStyle}>
                {VERTICALS_LIST.map(v=><option key={v.id} value={v.id}>{v.icon} {v.label}</option>)}
              </select>
            </div>
          )}
          <div><label style={labelStyle}>Your Name *</label>
            <input value={ownerName} onChange={e=>setOwnerName(e.target.value)} placeholder="e.g. Jane Smith" style={inputStyle}/>
          </div>
          <div><label style={labelStyle}>Program / Organization Name *</label>
            <input value={orgName} onChange={e=>setOrgName(e.target.value)} placeholder="Carol Channing High School Drama" style={inputStyle} onKeyDown={e=>e.key==="Enter"&&submit()}/>
          </div>
          <div><label style={labelStyle}>What kind of organization are you?</label>
            <select value={orgType} onChange={e=>setOrgType(e.target.value)} style={inputStyle}>
              <option value="">Select…</option>
              <option value="school">School (K–12)</option>
              <option value="college">College / University</option>
              <option value="community">Community theatre / company</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div style={{display:"flex",gap:10}}>
            <div style={{flex:1,minWidth:0}}><label style={labelStyle}>State *</label>
              <select value={stateCode} onChange={e=>setStateCode(e.target.value)} style={inputStyle}>
                <option value="">Select…</option>
                {US_STATES.map(s=><option key={s} value={s}>{STATE_NAMES[s]} ({s})</option>)}
              </select>
            </div>
            <div style={{width:120,flexShrink:0}}><label style={labelStyle}>ZIP *</label>
              <input value={zipcode} onChange={e=>setZipcode(e.target.value.replace(/[^0-9]/g,"").slice(0,5))} placeholder="92648" maxLength={5} inputMode="numeric" style={inputStyle}/>
            </div>
          </div>
          <div style={{fontSize:11,color:"#685f76",marginTop:-6,lineHeight:1.5}}>
            Used to connect you with nearby programs in the Exchange.
          </div>
        </div>
        {err&&<div style={{marginTop:12,padding:"9px 12px",background:"rgba(194,24,91,.1)",border:"1px solid rgba(194,24,91,.25)",borderRadius:7,fontSize:13,color:"#e57373"}}>{err}</div>}
        <label style={{display:"flex",alignItems:"flex-start",gap:8,marginTop:14,cursor:"pointer"}}>
          <input type="checkbox" checked={ageConfirmed} onChange={e=>setAgeConfirmed(e.target.checked)}
            style={{marginTop:2,accentColor:"#d4a843",flexShrink:0,width:15,height:15}}/>
          <span style={{fontSize:12,color:"rgba(255,255,255,.55)",lineHeight:1.5}}>
            I am an <strong style={{color:"rgba(255,255,255,.75)"}}>adult (18 or older) or an authorized user</strong> creating this account for my program or organization.
          </span>
        </label>
        <label style={{display:"flex",alignItems:"flex-start",gap:8,marginTop:10,cursor:"pointer"}}>
          <input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)}
            style={{marginTop:2,accentColor:"#d4a843",flexShrink:0,width:15,height:15}}/>
          <span style={{fontSize:12,color:"rgba(255,255,255,.55)",lineHeight:1.5}}>
            I agree to the{" "}
            <span style={{color:"var(--goldink)",cursor:"pointer",textDecoration:"underline"}} onClick={e=>{e.preventDefault();setLegal("terms");}}>Terms of Service</span>
            {" "}and acknowledge the{" "}
            <span style={{color:"var(--goldink)",cursor:"pointer",textDecoration:"underline"}} onClick={e=>{e.preventDefault();setLegal("privacy")}}>Privacy Policy</span>.
          </span>
        </label>
        <button onClick={submit} disabled={loading} style={{marginTop:12,width:"100%",background:"linear-gradient(135deg,#d4a843,#a37f2c)",color:"#1a0f00",border:"none",borderRadius:6,padding:"12px",fontSize:15,fontWeight:700,cursor:loading?"not-allowed":"pointer",fontFamily:"'DM Sans',sans-serif",opacity:loading?.7:1}}>
          {loading?"Setting up…":"Finish Setup →"}
        </button>
        <button onClick={useDifferentAccount} style={{display:"block",margin:"12px auto 0",background:"none",border:"none",color:"#685f76",fontSize:12.5,cursor:"pointer",fontFamily:"'DM Sans',sans-serif",textDecoration:"underline"}}>
          Use a different account
        </button>
      </div>
      {legal==="terms"&&<LegalModal title="Terms of Service" onClose={()=>setLegal(null)}>{TERMS_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
      {legal==="privacy"&&<LegalModal title="Privacy Policy" onClose={()=>setLegal(null)}>{PRIVACY_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
    </div>
  );
}

export function AuthScreen({onAuth}){
  const[mode,setMode]=useState("login");
  const[email,setEmail]=useState("");
  const[pass,setPass]=useState("");
  const[orgName,setOrgName]=useState("");
  const[betaCode,setBetaCode]=useState("");
  const[err,setErr]=useState("");
  const[loading,setLoading]=useState(false);
  const[done,setDone]=useState(false);
  const[legal,setLegal]=useState(null);
  const[ageConfirmed,setAgeConfirmed]=useState(false);
  const[termsAccepted,setTermsAccepted]=useState(false);

  const submit=async()=>{
    setErr("");
    if(!email.trim()){setErr("Please enter your email address.");return;}
    if(!pass){setErr("Please enter a password.");return;}
    const em = email.trim().toLowerCase(); // normalize so login matches signup (same as AuthOverlay)
    if(mode==="signup"&&pass.length<6){setErr("Password must be at least 6 characters.");return;}
    if(mode==="signup"&&!ageConfirmed){setErr("Please confirm you are an adult or an authorized user.");return;}
    if(mode==="signup"&&!termsAccepted){setErr("Please agree to the Terms of Service and Privacy Policy to continue.");return;}
    setLoading(true);

      // ── Demo mode fast-path ───────────────────────────────────────────────
      if(isDemoMode()){
        const demoUser = { id:"demo-user-id", email, created_at:new Date().toISOString() };
        if(mode==="signup"){
          if(!orgName.trim()){setErr("Please enter your organization name.");setLoading(false);return;}
          await SB.from("orgs").upsert({
            id:demoUser.id, name:orgName, email,
            type:"", phone:"", location:"", bio:"",
            temp_pro:true, onboarding_step:0,
            plan:"pro", created_at:new Date().toISOString(),
          },{onConflict:"id",ignoreDuplicates:false});
          if(window.__demoStore) window.__demoStore.seedItems();
        }
        onAuth(demoUser);
        close();
        return;
      }
      // ─────────────────────────────────────────────────────────────────────

    try{
      if(mode==="signup"){
        if(!orgName.trim()){setErr("Please enter your organization name.");setLoading(false);return;}
        // Validate beta code if provided
        let codeData = null;
        const code = betaCode.trim().toUpperCase();
        if(code){
          const{data:cd,error:codeErr}=await SB.from("beta_codes").select("code,max_uses,used_count,active").eq("code",code).eq("active",true).single();
          if(codeErr||!cd){throw new Error("Invalid or expired access code. Please check with your contact.");}
          if(cd.used_count>=cd.max_uses){throw new Error("This access code has reached its limit. Contact "+APP_EMAIL+".");}
          codeData = cd;
        }
        const{data,error}=await SB.auth.signUp({email:em,password:pass,options:{data:{org_name:orgName},emailRedirectTo:APP_URL}});
        if(error)throw error;
        if(data.user){
          const isLeadingPlayer = !!code;
          await SB.from("orgs").upsert({id:data.user.id,name:orgName,email:em,type:"",phone:"",location:"",bio:"",beta_code:code||null,is_leading_player:isLeadingPlayer,terms_accepted_at:new Date().toISOString(),terms_version:"2026-08"},{onConflict:"id",ignoreDuplicates:false});
          if(code&&codeData){
            await SB.from("beta_codes").update({used_count:codeData.used_count+1}).eq("code",code);
          }
          if(data.session){
            // Email confirmation is OFF — user is already logged in
            if(typeof onAuth==="function") onAuth(data.user);
          } else {
            setDone(true);
          }
        }
      } else {
        const{data,error}=await SB.auth.signInWithPassword({email:em,password:pass});
        if(error)throw error;
        onAuth(data.user);
      }
    }catch(e){const k=authErrKey(e.message);setErr(k?EM[k].body:EM.generic.body);}
    setLoading(false);
  };

  const resetPass=async()=>{
    if(!email){setErr("Enter your email above first.");return;}
    const{error:re}=await SB.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin});
    if(re){setErr(EM.resetPass.body);return;}
    setErr("✓ Password reset email sent — check your inbox.");
  };

  if(done) return(
    <div style={{minHeight:"100vh",background:"var(--ink)",display:"flex",alignItems:"center",justifyContent:"center",padding:24}}>
      <style>{CSS}</style>
      <div style={{background:"var(--cream)",borderRadius:16,padding:"48px 40px",maxWidth:440,width:"100%",textAlign:"center",boxShadow:"0 12px 48px rgba(0,0,0,.4)"}}>
        <div style={{fontSize:52,marginBottom:12}}>🎭</div>
        <h2 style={{fontFamily:"'Playfair Display',serif",fontSize:28,color:"var(--ink)",marginBottom:8}}>Check your email!</h2>
        <p style={{color:"var(--muted)",fontSize:15,lineHeight:1.6,marginBottom:24}}>We sent a confirmation link to <strong>{email}</strong>. Click it to activate your account and get started.</p>
        <button className="btn btn-o" onClick={()=>{setDone(false);setMode("login");}}>Back to Login</button>
      </div>
    </div>
  );

  return(
    <div style={{minHeight:"100vh",background:"var(--ink)",display:"flex",alignItems:"center",justifyContent:"center",padding:24,position:"relative",overflow:"hidden"}}>
      <style>{CSS}</style>
      <img src={usp(BG.dashboard,1400,900)} alt="" style={{position:"fixed",inset:0,width:"100%",height:"100%",objectFit:"cover",opacity:.18,filter:"sepia(.6)",pointerEvents:"none"}}/>
      <div style={{position:"relative",zIndex:1,width:"100%",maxWidth:440}}>
        {/* Logo */}
        <div style={{textAlign:"center",marginBottom:32}}>
          <div style={{fontSize:52,marginBottom:6}}>🎭</div>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:36,color:"var(--goldink)",letterSpacing:1}}>{APP_NAME}</div>
          <div style={{fontFamily:"'Lora',serif",fontStyle:"italic",fontSize:15,color:"rgba(255,255,255,.5)",marginTop:2}}>Inventory · Backstage Exchange · Community</div>
        </div>
        {/* Card */}
        <div style={{background:"var(--cream)",borderRadius:16,padding:"36px 36px 32px",boxShadow:"0 16px 56px rgba(0,0,0,.5)"}}>
          {/* Tabs */}
          <div style={{display:"flex",borderBottom:"2px solid var(--linen)",marginBottom:24,gap:2}}>
            {["login","signup"].map(m=>(
              <button key={m} onClick={()=>{setMode(m);setErr("");}} style={{flex:1,background:"none",border:"none",borderBottom:`3px solid ${mode===m?"var(--gold)":"transparent"}`,padding:"8px 0 10px",fontFamily:"'Raleway',sans-serif",fontWeight:800,fontSize:14,color:mode===m?"var(--amber)":"var(--faint)",cursor:"pointer",textTransform:"uppercase",letterSpacing:1,marginBottom:-2,transition:"all .2s"}}>
                {m==="login"?"Sign In":"Create Account"}
              </button>
            ))}
          </div>
          {/* Fields */}
          <div style={{display:"flex",flexDirection:"column",gap:14}}>
            {mode==="signup"&&(
              <div style={{display:"flex",flexDirection:"column",gap:12}}>
                <div>
                  <label style={{fontSize:11,fontWeight:800,textTransform:"uppercase",letterSpacing:1,color:"var(--muted)",display:"block",marginBottom:4}}>Organization Name</label>
                  <input value={orgName} onChange={e=>setOrgName(e.target.value)} placeholder="Harold Pinter High School Drama" style={{width:"100%",background:"var(--parch)",border:"1.5px solid var(--linen)",borderRadius:8,padding:"10px 12px",fontSize:14,fontFamily:"'Raleway',sans-serif",color:"var(--ink)",outline:"none",boxSizing:"border-box"}}
                    onFocus={e=>e.target.style.borderColor="var(--gold)"} onBlur={e=>e.target.style.borderColor="var(--linen)"}/>
                </div>
                <div>
                  <label style={{fontSize:11,fontWeight:800,textTransform:"uppercase",letterSpacing:1,color:"var(--muted)",display:"block",marginBottom:4}}>Access Code <span style={{fontWeight:400,textTransform:"none",letterSpacing:0,fontSize:10}}>(optional — leave blank if you don't have one)</span></label>
                  <input value={betaCode} onChange={e=>setBetaCode(e.target.value.toUpperCase())}
                    placeholder="e.g. LEADINGPLAYER"
                    style={{width:"100%",background:"var(--parch)",border:"1.5px solid var(--linen)",borderRadius:8,padding:"10px 12px",fontSize:14,fontFamily:"monospace",letterSpacing:2,color:"var(--ink)",outline:"none",boxSizing:"border-box"}}
                    onFocus={e=>e.target.style.borderColor="var(--gold)"} onBlur={e=>e.target.style.borderColor="var(--linen)"}/>
                  {betaCode.trim()&&<div style={{fontSize:11,color:"var(--amber)",marginTop:4}}>🎭 Leading Player access — you'll be part of shaping Theatre4u™ from the ground up.</div>}
                </div>
              </div>
            )}
            <div>
              <label style={{fontSize:11,fontWeight:800,textTransform:"uppercase",letterSpacing:1,color:"var(--muted)",display:"block",marginBottom:4}}>Email</label>
              <input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@school.edu" style={{width:"100%",background:"var(--parch)",border:"1.5px solid var(--linen)",borderRadius:8,padding:"10px 12px",fontSize:14,fontFamily:"'Raleway',sans-serif",color:"var(--ink)",outline:"none",boxSizing:"border-box"}}
                onFocus={e=>e.target.style.borderColor="var(--gold)"} onBlur={e=>e.target.style.borderColor="var(--linen)"}
                onKeyDown={e=>e.key==="Enter"&&submit()}/>
            </div>
            <div>
              <label style={{fontSize:11,fontWeight:800,textTransform:"uppercase",letterSpacing:1,color:"var(--muted)",display:"block",marginBottom:4}}>Password</label>
              <input type="password" value={pass} onChange={e=>setPass(e.target.value)} placeholder={mode==="signup"?"Min. 6 characters":"••••••••"} style={{width:"100%",background:"var(--parch)",border:"1.5px solid var(--linen)",borderRadius:8,padding:"10px 12px",fontSize:14,fontFamily:"'Raleway',sans-serif",color:"var(--ink)",outline:"none",boxSizing:"border-box"}}
                onFocus={e=>e.target.style.borderColor="var(--gold)"} onBlur={e=>e.target.style.borderColor="var(--linen)"}
                onKeyDown={e=>e.key==="Enter"&&submit()}/>
            </div>
          </div>
          {err&&<div style={{marginTop:12,padding:"9px 12px",background:err.includes("sent")?"rgba(38,94,42,.1)":"rgba(139,26,42,.08)",border:`1px solid ${err.includes("sent")?"rgba(38,94,42,.3)":"rgba(139,26,42,.2)"}`,borderRadius:7,fontSize:13,color:err.includes("sent")?"var(--green)":"var(--red)"}}>{err}</div>}
          {mode==="signup"&&(
            <label style={{display:"flex",alignItems:"flex-start",gap:8,marginTop:16,cursor:"pointer"}}>
              <input type="checkbox" checked={ageConfirmed} onChange={e=>setAgeConfirmed(e.target.checked)}
                style={{marginTop:2,accentColor:"var(--gold)",flexShrink:0,width:15,height:15}}/>
              <span style={{fontSize:12,color:"var(--muted)",lineHeight:1.5}}>
                I am an <strong>adult (18 or older) or an authorized user</strong> creating this account for my program or organization.
              </span>
            </label>
          )}
          {mode==="signup"&&(
            <label style={{display:"flex",alignItems:"flex-start",gap:8,marginTop:10,cursor:"pointer"}}>
              <input type="checkbox" checked={termsAccepted} onChange={e=>setTermsAccepted(e.target.checked)}
                style={{marginTop:2,accentColor:"var(--gold)",flexShrink:0,width:15,height:15}}/>
              <span style={{fontSize:12,color:"var(--muted)",lineHeight:1.5}}>
                I agree to the{" "}
                <span onClick={e=>{e.preventDefault();setLegal("terms");}} style={{color:"var(--goldink)",textDecoration:"underline",cursor:"pointer"}}>Terms of Service</span>
                {" "}and acknowledge the{" "}
                <span onClick={e=>{e.preventDefault();setLegal("privacy");}} style={{color:"var(--goldink)",textDecoration:"underline",cursor:"pointer"}}>Privacy Policy</span>.
              </span>
            </label>
          )}
          <button className="btn btn-g btn-full" style={{marginTop:20,padding:"12px",fontSize:15,letterSpacing:.3}} onClick={submit} disabled={loading}>
            {loading?"Please wait…":mode==="login"?"Sign In →":"Create Free Account →"}
          </button>
          {mode==="login"&&<button onClick={resetPass} style={{display:"block",margin:"12px auto 0",background:"none",border:"none",color:"var(--faint)",fontSize:12.5,cursor:"pointer",fontFamily:"'Raleway',sans-serif",textDecoration:"underline"}}>Forgot password?</button>}
          {mode==="signup"&&<p style={{fontSize:12,color:"var(--faint)",textAlign:"center",marginTop:14,lineHeight:1.6}}>Free to start — no credit card needed.</p>}
        </div>
        <p style={{textAlign:"center",color:"rgba(255,255,255,.25)",fontSize:12,marginTop:20}}>{APP_NAME} · Artstracker LLC · {APP_HOST}</p>
      </div>
      {legal==="terms"&&<LegalModal title="Terms of Service" onClose={()=>setLegal(null)}>{TERMS_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
      {legal==="privacy"&&<LegalModal title="Privacy Policy" onClose={()=>setLegal(null)}>{PRIVACY_CONTENT.map(([h,b])=><div key={h} style={{marginBottom:16}}><div style={{fontWeight:700,color:"#d4a843",marginBottom:4,fontSize:13}}>{h}</div><div>{b}</div></div>)}</LegalModal>}
    </div>
  );
}

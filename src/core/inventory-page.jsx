// INVENTORY PAGE — extracted from App.jsx (modularization).
import React, { useState, useEffect, useMemo, useRef } from "react";
import { createPortal } from "react-dom";
import { APP_HOST, IS_BINTROVE, SUPABASE_URL } from "./config.js";
import { SB, callEdgeFn } from "./supabase.js";
import { loadAll } from "./load-all.js";
import { Modal, HeroImg, CatCard, CatThumb } from "./ui.jsx";
import { Ic } from "./icons.jsx";
import { EM } from "./messages.js";
import { fmt$, uid, doorUrl } from "./helpers.js";
import { CAT, CATS, CAT_GFX, CONDS, SIZES, AVAIL, MKT, getCatsMerged, customCatsFor, vLabelOf, vIconOf } from "./inventory.js";
import { QR } from "./qr.js";
import { PLANS_DEF } from "./plans.js";
import { IS_NATIVE_APP, printHtml, shareLabelsAsImage } from "./native.js";
import { BG, usp } from "../lib/backgrounds.js";
import { getExchangeName, getVertical, getCatGfx, getCats, getTerm } from "../lib/verticals.js";
import { CSVImport } from "./marketplace.jsx";
import { ItemForm, ItemDetail, uploadPhoto, photoProblemText, logScanFailure } from "./items.jsx";
import { recallBin, pickDefaultBin, rememberBin, capMessage, binsChanged } from "./bin-link.js";
import { notYoursMessage } from "./bintrove-scan.js";
import { BulkPhotoAdd } from "./bulk-photo-add.jsx";
import { LocationsPanel } from "./locations.jsx";
import { ExternalLoans } from "./external-loans.jsx";
import { RentalsPage } from "./rentals.jsx";
import { UpgradePrompt } from "./billing.jsx";
import { BINTROVE_PLANS_DEF } from "./plans.js";
import { FirstPhotoStart, BinAsk, bigButton } from "./bintrove-first-photo.jsx";
import { noteStep, quiet, setQuiet } from "./bintrove-first-steps.js";

export function Inventory({items:itemsRaw=[],onAdd,onEdit,onDelete,userId, memberRole="director",plan="free",headerNote=null,schoolName=null,org=null, deepLinkLocationId=null, onDeepLinkConsumed=null, deepLinkCategory=null, onDeepLinkCategoryConsumed=null, enableLoans=false, onImported=null, onItemSync=null, openAddSignal=0, deepLinkItemId=null, onDeepLinkItemConsumed=null, onUpgrade=null, onOtherHome=null, onRemoved=null, onItemsPatched=null, openBinSignal=0, onSignalsUsed=null, openPhotoSignal=0, onLookAround=null}){
    const[upgradeReason,setUpgradeReason]=useState(null);
  // Well-timed free→paid nudge: shows once a free user has added enough items to have felt
  // the value (the activation milestone), but before the hard cap. Dismissible per session so
  // it never nags. Keyed per org so switching accounts re-evaluates.
  const[nudgeDismissed,setNudgeDismissed]=useState(()=>{ try{ return sessionStorage.getItem("t4u_upnudge_"+userId)==="1"; }catch(e){ return false; } });
  const dismissNudge=()=>{ try{ sessionStorage.setItem("t4u_upnudge_"+userId,"1"); }catch(e){} setNudgeDismissed(true); };
  const[pendingMsg,setPendingMsg]=useState("");
  const[showBatch,setShowBatch]=useState(false); // BinTrove AI batch (scan a box)
  // The BinTrove door is always the "home" vertical — regardless of the underlying org's
  // stored vertical (e.g. an admin viewing bintrove.com with a theatre org). This drives
  // categories, conditions, availability, the hero gradient and the sub copy, all at once.
  const vVertical=IS_BINTROVE ? "home" : (org?.vertical||"theatre");
  const scanEnabled = org?.scan_enabled !== false; // photo-scan tool; off only if a director disabled it in Settings
  // Custom item fields defined for THIS department (per-department: a field with no vertical = all departments).
  const customFields = (org?.item_fields || []).filter(ff => ff && ff.label && (!ff.vertical || ff.vertical === vVertical));
  const multiV=!IS_BINTROVE && ((org?.verticals_enabled)||[]).length>1;  // multi-department org → scope lists to the active department (never on the home door)
  const vCATS=getCatsMerged(vVertical);
  const vCfg=getVertical(vVertical);
  const vCONDS=vCfg.conditions, vAVAIL=vCfg.availability, vMKT=vCfg.marketOptions;
  const vCAT=Object.fromEntries(vCATS.map(c=>[c.id,c]));
  // Role-based permissions. Student-tier roles (crew via join code, and house) are
  // governed by the org's Student Uploads setting (Settings → Student & Team Uploads):
  //   review = submit for approval (default), direct = post immediately, off = cannot add.
  // Staff roles (director, co_director, program_director, stage_manager, or the owner
  // where memberRole is null) always manage inventory directly.
  const uploadsMode = org?.student_uploads_mode || "direct";
  const isStudentTier = memberRole === "crew" || memberRole === "house";
  const canEdit   = !isStudentTier;
  const canAdd    = isStudentTier ? (uploadsMode !== "off") : true;
  const canDelete = memberRole === null || memberRole === "director" || memberRole === "stage_manager";
  const canReview = memberRole === null || memberRole === "director" || memberRole === "program_director";
  const submitsForReview = isStudentTier && uploadsMode === "review";

  // Pending (student-submitted) items are hidden from every normal view; reviewers act
  // on them in the approval queue. Everything downstream uses the approved-only list.
  const items = (itemsRaw||[]).filter(i => (i.review_status || "approved") !== "pending");
  const pendingItems = (itemsRaw||[]).filter(i => i.review_status === "pending");

  const approveItem = async (it) => { await onEdit({ ...it, review_status: "approved" }); refetch(); };
  const rejectItem  = async (it) => { if (window.confirm("Reject and delete this submission? This cannot be undone.")) { await onDelete(it.id); refetch(); } };

  // BinTrove: a label scanned while a form is open must not throw away what was typed, so the form
  // stays and a short note shows on top. Item details left open from the last scan do close.
  const [scanHold,setScanHold]=useState("");
  useEffect(()=>{ if(!scanHold) return; const t=setTimeout(()=>setScanHold(""),6000); return()=>clearTimeout(t); },[scanHold]);
  const scanBlockedByForm=()=>{
    if(!IS_BINTROVE || !(modal==="a"||modal==="e"||showBatch||showBulk||showImport||firstPhoto||binPhoto||binAsk)) return false;
    setScanHold("Save or close this form first, then scan the label again.");
    return true;
  };
  const closeDetails=()=>setModal(m=>m==="d"?null:m);

  // BinTrove: on a phone the list starts below the banner and buttons, so a new household couldn't
  // tell that a save or a search had worked. Say what was saved, and bring the result into view.
  const [savedMsg,setSavedMsg]=useState(null);  // {text}; a new object each time, so saving the same thing twice shows twice
  const savedRef=useRef(null), searchRef=useRef(null);
  const [naming,setNaming]=useState(false); // typing a bin name in that message: it must not fade away meanwhile
  const showSaved=(count,name,bin,ids=[],mixed=false)=>{
    if(!IS_BINTROVE || !count) return;
    noteStep(SB,userId,"items_saved");
    const what=count===1&&name?`"${name}"`:`${count} item${count!==1?"s":""}`;
    setSavedMsg({text:mixed?`Saved ${what} in more than one place.`:bin?`Saved ${what} in ${bin}.`:`Saved ${what}. ${count===1?"It isn't":"They aren't"} in a bin yet.`,ids,noBin:!bin&&!mixed,what});
    // A search or filter left on would hide what was just added.
    setSrch(""); setCatF("all"); setCondF("all"); setAvailF("all"); setTagF(new Set()); setNoBinF(false);
    if(locFilter!=="all"&&(mixed||bin!==locFilterName?.name)){ setLocFilter("all"); setLocFilterName(null); }
  };
  useEffect(()=>{
    if(!savedMsg) return;
    const show=setTimeout(()=>savedRef.current?.scrollIntoView({behavior:"smooth",block:selectMode?"center":"start"}),50);
    return()=>clearTimeout(show);
  },[savedMsg]);
  useEffect(()=>{
    if(!savedMsg||naming) return;
    const hide=setTimeout(()=>setSavedMsg(null),savedMsg.ids?.length?30000:12000); // longer when there is something to undo
    return()=>clearTimeout(hide);
  },[savedMsg,naming]);
  useEffect(()=>setNaming(false),[savedMsg]);

  // ── Storage location deep link — filter items when QR scanned ────────────────
  const [locFilter,     setLocFilter]     = useState(deepLinkLocationId || "all");
  const [locFilterName, setLocFilterName] = useState(null);
  useEffect(()=>{
    if (!deepLinkLocationId) return;
    if (scanBlockedByForm()) { if (onDeepLinkConsumed) onDeepLinkConsumed(); return; }
    if (IS_BINTROVE) closeDetails();
    setLocFilter(deepLinkLocationId);
    (async()=>{
      try {
        const {data,error} = await SB.from("storage_locations")
          .select(IS_BINTROVE?"name,code,description,org_id":"name,code,description").eq("id", deepLinkLocationId).single();
        // The bin is in another home this person can open (their own, or one shared with them).
        if (IS_BINTROVE && data?.org_id && data.org_id!==userId && onOtherHome) { onOtherHome(data.org_id, {kind:"bin",id:deepLinkLocationId}); return; }
        if (data) setLocFilterName(data);
        if (IS_BINTROVE && data) {
          // The scan asks for everything in this bin, so filters left on from last time come off.
          setScanMsg(""); setSrch(""); setCatF("all"); setCondF("all"); setAvailF("all"); setMktF("all"); setTagF(new Set());
          setView(v=>v==="locations"?"grid":v);
        } else if (IS_BINTROVE) {
          // PGRST116 = no such row for this account; 22P02 = the code isn't a bin id at all.
          setLocFilter("all"); setLocFilterName(null);
          setScanMsg(error && !["PGRST116","22P02"].includes(error.code)
            ? "Couldn't open that bin. Check your connection and scan it again." : notYoursMessage("bin"));
        }
      } catch(e){}
      if (onDeepLinkConsumed) onDeepLinkConsumed();
    })();
  }, [deepLinkLocationId]);

  // Consume category deep link from dashboard Browse by Category
  useEffect(()=>{
    if (!deepLinkCategory) return;
    setCatF(deepLinkCategory);
    setView("grid");
    if (onDeepLinkCategoryConsumed) onDeepLinkCategoryConsumed();
  }, [deepLinkCategory]);

  const catKey="t4u_catf_"+(org?.id||userId||"x");
  const viewKey="t4u_view_"+(org?.id||userId||"x");
  const sortKey="t4u_sort_"+(org?.id||userId||"x");
  const[search,setSrch]=useState("");
  const searching=!!search.trim();
  useEffect(()=>{ if(IS_BINTROVE && searching && window.innerWidth<=700) searchRef.current?.scrollIntoView({behavior:"smooth",block:"start"}); },[searching]);
  // Category filter remembers the last choice per program (sticky). A costume
  // director who selects "Costumes" stays on it across visits.
  const[catF,setCatF]=useState(()=>{try{return localStorage.getItem(catKey)||"all"}catch{return "all"}});
  useEffect(()=>{try{localStorage.setItem(catKey,catF)}catch(e){}},[catF]);
  const[sortBy,setSortBy]=useState(()=>{try{return localStorage.getItem(sortKey)||"newest"}catch{return "newest"}}); // newest | number | name | location | department
  useEffect(()=>{try{localStorage.setItem(sortKey,sortBy)}catch(e){}},[sortBy]);
  const[condF,setCondF]=useState("all");const[availF,setAvailF]=useState("all");
  const[mktF,setMktF]=useState("all");const[view,setView]=useState(()=>{try{const v=localStorage.getItem(viewKey);return (v==="grid"||v==="table")?v:"grid"}catch{return "grid"}}); // grid | table | locations
  useEffect(()=>{try{if(view==="grid"||view==="table")localStorage.setItem(viewKey,view)}catch(e){}},[view]);
  // Department (vertical) filter — defaults to the active department; "all" shows every department. Resets when the active department changes.
  const[deptF,setDeptF]=useState(vVertical);
  useEffect(()=>{setDeptF(vVertical)},[vVertical]);
  // Delete confirmation is handled by an in-app modal (not window.confirm, which
  // iOS Safari can silently suppress — leaving "tap delete, nothing happens").
  const[confirmDel,setConfirmDel]=useState(null); // {id, name} | null
  const doConfirmedDelete = async () => {
    if(!confirmDel) return;
    const id = confirmDel.id;
    setConfirmDel(null);
    await del(id);
    setModal(null); setActive(null);
  };
  const deptList=((org?.verticals_enabled)||[]).filter(Boolean);
  const[hoverImg,setHoverImg]=useState(null); // full-size photo shown on card hover
  const[noBinF,setNoBinF]=useState(false); // BinTrove: show only what isn't in a bin
  const[tagF,setTagF]=useState(()=>new Set()); // active tag filters (item must have ALL selected)
  const toggleTag=(t)=>setTagF(prev=>{const n=new Set(prev);n.has(t)?n.delete(t):n.add(t);return n;});
  const[showF,setShowF]=useState(false);
  const[moreTools,setMoreTools]=useState(false);
  // Anything already in use (the table view, a filter, a different order) keeps its button in sight.
  const simple=IS_BINTROVE&&items.length<5&&!moreTools&&view!=="table"&&!showF&&catF==="all"&&condF==="all"&&availF==="all"&&sortBy==="newest";
  const[modal,setModal]=useState(null);const[active,setActive]=useState(null);
  // BinTrove "fill this bin": the bin new items go into, and a key that remounts a fresh form
  // after "Add & next item in this bin". Cleared whenever the Add form closes.
  const[fillBin,setFillBin]=useState(null);
  const[formKey,setFormKey]=useState(0);
  const[fillMsg,setFillMsg]=useState("");
  const addedRef=useRef({count:0,name:"",bin:"",ids:[]}); // what this visit to the Add form saved, shown once it closes
  useEffect(()=>{
    if(modal==="a") return;
    setFillBin(null); setFillMsg("");
    const {count,name,bin,ids,mixed}=addedRef.current;
    addedRef.current={count:0,name:"",bin:"",ids:[]};
    showSaved(count,name,bin,ids,mixed);
    if(typing.current){ typing.current=false; if(!count) noteStep(SB,userId,"form_closed"); }
  },[modal]);
  const noteAdded=(form,row)=>{ const was=addedRef.current, bin=form.location_id?form.location:""; addedRef.current={count:was.count+1,name:(form.name||"").trim(),bin,mixed:!!was.mixed||(was.count>0&&was.bin!==bin),ids:[...was.ids,row?.id].filter(Boolean)}; };
  const presetBinId = IS_BINTROVE ? (fillBin || (locFilter!=="all" ? locFilter : null)) : null;
  const[tagsOpen,setTagsOpen]=useState(false); // collapse the tag filter cloud by default
  // Mobile home "Add an item" button: when the signal bumps, open the Add form.
  useEffect(()=>{ if(openAddSignal>0 && canAdd){ setActive(null); setModal("a"); onSignalsUsed?.(); } },[openAddSignal]);
  // BinTrove's one-button first screen (and the reminder's link). With the scan turned off, it's the Add form.
  const[firstPhoto,setFirstPhoto]=useState(false);
  const typing=useRef(false); // the Add form was opened from there, so closing it empty-handed is worth knowing
  useEffect(()=>{ if(!(openPhotoSignal>0) || !canAdd) return; onSignalsUsed?.(); if(scanEnabled){ setFirstPhoto(true); if(!items.length) noteStep(SB,userId,"first_screen_shown"); } else { setQuiet("first",userId); setActive(null); setModal("a"); } },[openPhotoSignal]);
  const leaveFirst=()=>{ setQuiet("first",userId); setFirstPhoto(false); };
  const typeInstead=()=>{ noteStep(SB,userId,"type_instead"); typing.current=true; leaveFirst(); setActive(null); setModal("a"); };
  const[binAsk,setBinAsk]=useState(null);     // the bin just made
  const[binPhoto,setBinPhoto]=useState(null); // {bin,file}: its photo, on the way to the list
  const binMade=bin=>{
    noteStep(SB,userId,"bin_made");
    if(!scanEnabled || !canAdd || quiet("bin",userId) || items.length>=(BINTROVE_PLANS_DEF[org?.home_plan||"free"]?.maxItems??Infinity)) return;
    setBinAsk(bin);
  };
  const[addBin,setAddBin]=useState(false); // BinTrove's "Add a bin": opens the bins list with its form
  useEffect(()=>{ if(openBinSignal>0 && canAdd){ setView("locations"); setAddBin(true); onSignalsUsed?.(); } },[openBinSignal]);
  // Scanned item QR → open that item's detail in-app (match by display_id or id).
  const [scanMsg,setScanMsg]=useState("");
  useEffect(()=>{
    if(!deepLinkItemId) return;
    if(scanBlockedByForm()){ onDeepLinkItemConsumed && onDeepLinkItemConsumed(); return; }
    const found = (itemsRaw||[]).find(i => String(i.display_id)===String(deepLinkItemId) || String(i.id)===String(deepLinkItemId));
    if(found){ setActive(found); setModal("d"); setScanMsg(""); }
    else if(IS_BINTROVE){
      // Not in the loaded list: it may have been added on another device since. Row security
      // only returns this household's own items.
      closeDetails();
      (async()=>{
        const {data,error}=await SB.from("items").select("*").eq("id",deepLinkItemId).maybeSingle();
        if(data && data.org_id && data.org_id!==userId && onOtherHome) onOtherHome(data.org_id,{kind:"item",id:deepLinkItemId});
        else if(data){ setActive(data); setModal("d"); setScanMsg(""); }
        else setScanMsg(error?"Couldn't open that item. Check your connection and scan it again.":notYoursMessage("item"));
      })();
    }
    else { setScanMsg("That code didn't match an item in your inventory."); }
    onDeepLinkItemConsumed && onDeepLinkItemConsumed();
  },[deepLinkItemId]);
  const[showImport,setShowImport]=useState(false);
  const[showBulk,setShowBulk]=useState(false);
  const[addMenu,setAddMenu]=useState(false);
  const gsKey="t4u_gs_hide_"+(org?.id||"x");
  const[gsHide,setGsHide]=useState(()=>{try{return localStorage.getItem(gsKey)==="1"}catch{return false}});
  const dismissGs=()=>{try{localStorage.setItem(gsKey,"1")}catch(e){}setGsHide(true)};
  const[invView,setInvView]=useState("items"); // items | loans (Borrowed & Lent tab)

  // ── Server-side list state. Large catalogs page and search in the database, so a shop with
  //    100k items loads one page at a time instead of pulling everything into the browser. ──
  const[rows,setRows]=useState([]);        // the accumulated loaded page(s) for the current filter
  const[total,setTotal]=useState(0);        // total matching the current filter (from the DB count)
  const[loadingRows,setLoadingRows]=useState(true);
  const[loadingMore,setLoadingMore]=useState(false);
  const[fetchErr,setFetchErr]=useState("");
  const[srvTags,setSrvTags]=useState([]);   // all of this org's tags (not just the loaded page)
  const[reloadKey,setReloadKey]=useState(0);
  const[dsearch,setDsearch]=useState("");   // debounced search term that actually drives the query
  useEffect(()=>{const t=setTimeout(()=>setDsearch(search.trim()),300);return()=>clearTimeout(t);},[search]);
  useEffect(()=>{ if(!userId) return; (async()=>{ const {data}=await SB.rpc("get_org_item_tags",{p_org_id:userId}); if(Array.isArray(data)) setSrvTags(data); })(); },[userId,reloadKey]);

  // ── Bulk / mass edit state ───────────────────────────────────────────────
  const[selectMode, setSelectMode] = useState(false);
  const[selected,   setSelected]   = useState(new Set()); // Set of item ids
  const[bulkSaving, setBulkSaving] = useState(false);
  const[bulkMsg,    setBulkMsg]    = useState("");
  const[bulkField,  setBulkField]  = useState(""); // which field to bulk-update
  const[bulkValue,  setBulkValue]  = useState("");  // what value
  const[autoCatRunning, setAutoCatRunning] = useState(false);
  const[autoCatMsg,     setAutoCatMsg]     = useState("");

  const toggleSelect = (id) => setSelected(prev => {
    const n = new Set(prev);
    n.has(id) ? n.delete(id) : n.add(id);
    return n;
  });
  const selectAll  = () => setSelected(new Set(rows.map(i=>i.id)));
  const clearSelect = () => { setSelected(new Set()); };

  // ── BinTrove: remove or file several things at once ──
  const itemsWord = n => n + " item" + (n!==1?"s":"");
  const inChunks = ids => Array.from({length:Math.ceil(ids.length/100)},(_,i)=>ids.slice(i*100,i*100+100)); // keeps web addresses short
  const [homeBins,setHomeBins]=useState([]);
  const [binsKnown,setBinsKnown]=useState(false); // so "you have no bins" is never said before they've loaded
  const [busy,setBusy]=useState(false);
  const [confirmMany,setConfirmMany]=useState(null); // ids waiting for "Delete"
  const askingBin=IS_BINTROVE&&(!!savedMsg?.noBin||selectMode);
  useEffect(()=>{
    if(!askingBin||!userId) return;
    let live=true;
    SB.from("storage_locations").select("id,name,code").eq("org_id",userId).order("name").then(({data})=>{ if(live&&data){ setHomeBins(data); setBinsKnown(true); } });
    return ()=>{ live=false; };
  },[askingBin,userId]);
  // Returns the ids the database says it removed, so the page never claims more than happened.
  const removeItems = async (ids) => {
    setBusy(true);
    const gone=[];
    for(const part of inChunks(ids)){
      const {data,error}=await SB.from("items").delete().in("id",part).eq("org_id",userId).select("id");
      if(error) break;
      gone.push(...(data||[]).map(r=>r.id));
    }
    setBusy(false);
    if(gone.length){ onRemoved?.(gone); setSelected(new Set()); refetch(); }
    return gone;
  };
  const undoSaved = async () => {
    const ids=savedMsg.ids, gone=await removeItems(ids);
    if(gone.length===ids.length) setSavedMsg({text:"Undone. "+itemsWord(gone.length)+" removed."});
    else { setSavedMsg(m=>m&&({...m,ids:ids.filter(id=>!gone.includes(id))})); alert(gone.length?"Only "+gone.length+" of "+ids.length+" were removed. Please try again.":"Couldn't undo that. Please try again."); }
  };
  const deleteSelected = async () => {
    const ids=confirmMany, gone=await removeItems(ids);
    setConfirmMany(null);
    if(gone.length) setSavedMsg({text:itemsWord(gone.length)+" deleted."});
    if(gone.length===ids.length) setSelectMode(false);
    else alert(gone.length?(ids.length-gone.length)+" couldn't be deleted. Please try again.":"Nothing was deleted. Please try again.");
  };
  // A bin needs its id as well as its name: scanning the bin's label looks things up by id.
  const makeBin = async (name) => {
    setBusy(true);
    const {data,error}=await SB.from("storage_locations").insert({org_id:userId,vertical:vVertical,name}).select("id,name,code").single();
    setBusy(false);
    if(error||!data){ alert(capMessage(error?.message)||"Couldn't make that bin. Please try again."); return null; }
    setHomeBins(p=>[...p,data]); binsChanged(); rememberBin(userId,data.id);
    return data;
  };
  const putInBin = async (ids, binOrId) => { // a bin just made isn't in homeBins yet, so it can be passed whole
    const bin=binOrId?.id?binOrId:homeBins.find(b=>String(b.id)===String(binOrId)); if(!bin||!ids.length) return false;
    setBusy(true);
    const put={location_id:bin.id,location:bin.name||""}, done=[];
    for(const part of inChunks(ids)){
      const {data,error}=await SB.from("items").update(put).in("id",part).eq("org_id",userId).select("id");
      if(error) break;
      done.push(...(data||[]).map(r=>r.id));
    }
    setBusy(false);
    if(done.length){ onItemsPatched?.(done,put); refetch(); }
    if(done.length<ids.length) alert(done.length?"Only "+done.length+" of "+ids.length+" were moved. Please try again.":"Couldn't move those. Please try again.");
    return done.length===ids.length&&bin;
  };

  // Auto-categorize: fills in items that have no category or are in "Other". Anything already in a real
  // category is left alone, and the save checks that again in case someone picked one in the meantime.
  // Each department's items are sorted with that department's own categories. A department that renamed
  // "Other" is using it as a real category, so there only items with no category at all are sorted.
  const deptOf = i => IS_BINTROVE ? vVertical : (i.vertical||vVertical);
  const otherIsReal = dept => !!org?.category_labels?.[dept+":other"];
  const noCategory = i => !i.category || (i.category==="other"&&!otherIsReal(deptOf(i)));
  const autoCategorizeSel = async () => {
    const picked=rows.filter(i=>selected.has(i.id)), todo=picked.filter(noCategory), kept=picked.length-todo.length, hidden=selected.size-picked.length;
    const say=text=>{ if(IS_BINTROVE) setSavedMsg({text}); else { setAutoCatMsg("✅ "+text); setTimeout(()=>setAutoCatMsg(""),8000); } };
    const leftAlone=(kept?" "+(kept===1?"1 already had a category, so it was":kept+" already had a category, so they were")+" left alone.":"")
      +(hidden?" "+hidden+" you picked "+(hidden===1?"isn’t":"aren’t")+" in this list, so "+(hidden===1?"it was":"they were")+" skipped.":"");
    if(!todo.length) return say("Nothing to sort."+leftAlone);
    setAutoCatRunning(true); setAutoCatMsg("");
    const moved=[], sorry="Couldn't sort those right now. Please try again.", unsaved="Some couldn't be saved. Please try again."; let problem="", taken=0;
    try {
      const token=(await SB.auth.getSession()).data?.session?.access_token;
      for(const dept of new Set(todo.map(deptOf))){
        const categories=getCatsMerged(dept).map(c=>({id:c.id,label:c.label}));
        for(const part of inChunks(todo.filter(i=>deptOf(i)===dept).map(i=>i.id))){
          const r=await callEdgeFn("sort-items",{org_id:userId,ids:part,vertical:dept,categories},token);
          if(!r?.categories){ problem=r?.message||sorry; break; }
          const real=otherIsReal(dept)||!!r.other_renamed, byCat={};
          for(const id of part){ const c=r.categories[id]; if(categories.some(x=>x.id===c)&&(c!=="other"||real)) (byCat[c]=byCat[c]||[]).push(id); }
          for(const [category,list] of Object.entries(byCat)){
            // Two plain saves: some database versions refuse one save that says "none or Other".
            const save=()=>SB.from("items").update({category}).in("id",list).eq("org_id",userId);
            const tries=[await save().in("category",real?[""]:["other",""]).select("id"), await save().is("category",null).select("id")];
            const done=tries.flatMap(t=>(t.data||[]).map(x=>x.id));
            if(done.length){ moved.push(...done); onItemsPatched?.(done,{category}); }
            if(tries.some(t=>t.error)) problem=unsaved; else taken+=list.length-done.length;
          }
        }
        if(problem) break;
      }
    } catch(e) { problem=sorry; }
    setAutoCatRunning(false);
    if(moved.length||taken) refetch();
    if(problem) return alert((moved.length?itemsWord(moved.length)+" sorted. ":"")+problem);
    const stay=todo.length-moved.length;
    setSelected(new Set()); if(IS_BINTROVE) setSelectMode(false);
    say((moved.length?itemsWord(moved.length)+" sorted into categories.":"Nothing new to sort.")+(stay?" "+stay+" stayed as "+(stay===1?"it was":"they were")+".":"")+leftAlone);
  };

  const applyBulkEdit = async () => {
    if (!bulkField || !bulkValue || selected.size === 0) return;
    if (IS_BINTROVE && bulkField === "location") {
      const n = selected.size, bin = await putInBin([...selected], bulkValue);
      if (bin) { setSelected(new Set()); setBulkField(""); setBulkValue(""); setSelectMode(false); setSavedMsg({ text: itemsWord(n) + " now in " + bin.name + "." }); }
      return;
    }
    setBulkSaving(true);
    setBulkMsg("");
    const ids = [...selected];
    const colMap = {
      category:   "category",
      location:   "location",
      condition:  "condition",
      avail:      "avail",
      mkt:        "mkt",
    };
    const col = colMap[bulkField];
    if (!col) { setBulkSaving(false); return; }
    const { error } = await SB.from("items")
      .update({ [col]: bulkValue })
      .in("id", ids)
      .eq("org_id", userId);
    if (error) {
      setBulkMsg("❌ Update failed: " + error.message);
    } else {
      ids.forEach(id => onEdit({ ...rows.find(i=>i.id===id), [col]: bulkValue }));
      setRows(prev=>prev.map(r=>ids.includes(r.id)?{...r,[col]:bulkValue}:r));
      setBulkMsg("✅ Updated " + ids.length + " item" + (ids.length!==1?"s":""));
      setSelected(new Set());
      setBulkField("");
      setBulkValue("");
      setTimeout(()=>setBulkMsg(""), 3000);
    }
    setBulkSaving(false);
  };
  const PAGE=48;
  const mktCls=m=>m==="For Rent"?"mb-rent":m==="For Sale"?"mb-sale":m==="Rent or Sale"?"mb-both":m==="For Loan"?"mb-loan":"mb-none";
  // Tag chips + add-form suggestions come from the server (every tag in this org, not just the
  // items currently on screen), so filtering by tag works even when the catalog is huge.
  const allTags=srvTags;

  // ── Build the item query with the active search/filters/sort, then page it in the database. ──
  // Strip characters that are special in the PostgREST filter grammar (its delimiters and the
  // ILIKE wildcards) so a search like 3.5" heel or a comma cannot break the query.
  const qstr=(dsearch||"").replace(/[,()*%:."'\\]/g," ").replace(/\s+/g," ").trim();
  const buildQuery=(withCount)=>{
    let q=SB.from("items").select("*", withCount?{count:"exact"}:undefined)
      .eq("org_id",userId)
      .or("review_status.is.null,review_status.eq.approved");
    if(multiV && deptF!=="all") q=q.eq("vertical",deptF);  // department filter (default = active department; "all" = every department)
    if(qstr) q=q.ilike("search_text",`*${qstr.toLowerCase()}*`); // one index over every field (name, notes, size, tags, custom fields, …)
    if(catF!=="all") q=q.eq("category",catF);
    if(condF!=="all") q=q.eq("condition",condF);
    if(availF!=="all") q=q.eq("avail",availF);
    if(mktF!=="all") q=q.eq("mkt",mktF);
    if(tagF.size) q=q.contains("tags",[...tagF]);
    if(locFilter!=="all") q=q.eq("location_id",locFilter);
    if(noBinF) q=q.is("location_id",null);
    if(sortBy==="name") q=q.order("name",{ascending:true});
    else if(sortBy==="location") q=q.order("location",{ascending:true,nullsFirst:false}).order("item_number",{ascending:true,nullsFirst:false});
    else if(sortBy==="number") q=q.order("item_number",{ascending:true,nullsFirst:false}).order("display_id",{ascending:true});
    else if(sortBy==="department") q=q.order("vertical",{ascending:true,nullsFirst:false}).order("added",{ascending:false});
    else q=q.order("added",{ascending:false});
    return q.order("id"); // settles ties (imports share one time), so Load more never repeats or skips an item
  };
  useEffect(()=>{
    if(!userId) return;
    let alive=true; setLoadingRows(true); setFetchErr("");
    (async()=>{
      const {data,count,error}=await buildQuery(true).range(0,PAGE-1);
      if(!alive) return;
      if(error){ setFetchErr(error.message||String(error)); setRows([]); setTotal(0); }
      else { setRows(data||[]); setTotal(count||0); }
      setLoadingRows(false);
    })();
    return ()=>{alive=false;};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[userId,dsearch,catF,condF,availF,mktF,tagF,locFilter,noBinF,sortBy,reloadKey,deptF,vVertical,multiV]);
  const loadMore=async()=>{
    if(loadingMore) return; setLoadingMore(true);
    const {data,error}=await buildQuery(false).range(rows.length,rows.length+PAGE-1);
    if(!error&&data) setRows(prev=>[...prev,...data]);
    setLoadingMore(false);
  };
  const hasMore=rows.length<total;
  const anyFilter=!!qstr||catF!=="all"||condF!=="all"||availF!=="all"||mktF!=="all"||tagF.size>0||locFilter!=="all"||noBinF;
  const refetch=()=>setReloadKey(k=>k+1);
  const unfiled=IS_BINTROVE?items.filter(i=>!i.location_id).length:0; // things you can't find by bin
  useEffect(()=>{ if(noBinF&&!unfiled) setNoBinF(false); },[noBinF,unfiled]);
  const openD=item=>{setActive(item);setModal("d")};
  const openE=item=>{setActive(item);setModal("e")};
  const del=async(id)=>{ await onDelete(id); setRows(prev=>prev.filter(r=>r.id!==id)); setTotal(t=>Math.max(0,t-1)); };
  const handleSave=async form=>{
    if(active&&modal==="e"){
      const saved=await onEdit({...active,...form,id:active.id});
      if(!saved) return; // save failed: the error was shown; keep the form and what was typed
      setRows(prev=>prev.map(r=>r.id===active.id?{...r,...form,id:active.id}:r));
    } else {
      const saved=await onAdd({...form,id:uid(),added:new Date().toISOString(),review_status: submitsForReview?"pending":"approved"});
      if(!saved) return; // save failed: the error was shown; keep the form and what was typed
      refetch();
      noteAdded(form,saved);
      if(submitsForReview){
        setPendingMsg("📨 Sent to your Program Director for approval. It will appear in the catalog once approved.");
        setTimeout(()=>setPendingMsg(""),7000);
        // Notify the director by email (fire and forget — never block the submitter).
        try{
          fetch("https://ldmmphwivnnboyhlxipl.supabase.co/functions/v1/pending-notify",{
            method:"POST", headers:{"Content-Type":"application/json"},
            body:JSON.stringify({ org_id: userId, item_name: form?.name || null }),
          }).catch(()=>{});
        }catch(e){}
      }
    }
    setModal(null);setActive(null);
  };
  // BinTrove only: save, then open a fresh form for the next item in the same bin.
  const handleSaveNext=async form=>{
    const saved=await onAdd({...form,id:uid(),added:new Date().toISOString(),review_status:"approved"});
    if(!saved) return; // save failed: the error was shown; keep the form and what was typed
    refetch();
    noteAdded(form,saved);
    setFillBin(form.location_id||null);
    setFillMsg("Added “"+(form.name||"item")+"”. Next item for this bin:");
    setFormKey(k=>k+1);
  };
  const maxItems = PLANS_DEF[plan]?.maxItems ?? 25;
  const nearLimit = plan==="free" && items.length >= 20 && items.length < 25;

  const [printingQR, setPrintingQR] = useState(false);

  const printQRFiltered = async () => {
    const toPrint = rows.length > 0 ? rows : items;
    if (!toPrint.length) { alert("No items to print."); return; }
    setPrintingQR(true);
    try {
      const srcs = await Promise.all(toPrint.map(i => QR.toDataURL(doorUrl(org) + "/#/item/" + i.id, 140)));
      const labels = toPrint.map((item, n) => {
        const cat = vCAT[item.category] || CAT[item.category] || CAT.other;
        const dispId = item.display_id || item.id.slice(0,8).toUpperCase();
        return "<div class=\"lbl\">"
          + "<div class=\"lbl-cat\" style=\"color:"+( cat.color||"#888")+"\">" + cat.icon + " " + cat.label + "</div>"
          + "<div class=\"lbl-name\">" + item.name + "</div>"
          + (item.location ? "<div class=\"lbl-loc\">📍 " + item.location + "</div>" : "")
          + "<div class=\"lbl-id\">" + dispId + "</div>"
          + "<div class=\"lbl-row\"><div><div class=\"lbl-brand\">"+APP_HOST+"</div></div>"
          + (srcs[n] ? "<img class=\"lbl-qr\" src=\"" + srcs[n] + "\" alt=\"QR\"/>" : "")
          + "</div></div>";
      }).join("");
      const styleBlock = `<style>
        *{margin:0;padding:0;box-sizing:border-box}
        body{font-family:Arial,sans-serif;background:#fff;padding:14px}
        .controls{display:flex;align-items:center;gap:12px;margin-bottom:14px;flex-wrap:wrap}
        .controls h2{font-size:14px;color:#333;flex:1}
        .btn{padding:6px 16px;border:none;border-radius:6px;font-weight:700;cursor:pointer;font-size:13px}
        .btn-p{background:#d4a843;color:#1a0800}
        .btn-c{background:#eee;color:#333;border:1px solid #ccc}
        .grid{display:flex;flex-wrap:wrap;gap:8px}
        .lbl{width:170px;height:170px;border:1.5px solid #222;border-radius:7px;padding:9px;display:flex;flex-direction:column;gap:2px;page-break-inside:avoid;background:#fff}
        .lbl-cat{font-size:8px;font-weight:700;text-transform:uppercase;letter-spacing:.6px;overflow:hidden;white-space:nowrap}
        .lbl-name{font-size:10px;font-weight:700;color:#111;line-height:1.25;flex:1;overflow:hidden;word-break:break-word}
        .lbl-loc{font-size:8.5px;color:#444;font-weight:600}
        .lbl-id{font-size:9px;font-weight:800;color:#c4761a;font-family:monospace;letter-spacing:.5px}
        .lbl-row{display:flex;align-items:flex-end;justify-content:space-between;margin-top:auto}
        .lbl-brand{font-size:7px;color:#bbb}
        .lbl-qr{width:62px;height:62px}
        @media print{.controls{display:none!important}.grid{gap:7px}.lbl{width:162px;height:162px}}
      </style>`;
      const controls = `<div class="controls"><h2>${toPrint.length} label${toPrint.length!==1?"s":""}</h2>
        <button class="btn btn-p" onclick="window.print()">Print</button>
        <button class="btn btn-c" onclick="window.close()">Close</button>
        <span style="font-size:11px;color:#888">Tip: set margins to None in print dialog</span></div>`;

      if (IS_NATIVE_APP) {
        // Render all labels to one image and open the OS share sheet (Print / Save / AirDrop).
        const labelData = toPrint.map((item, n) => ({
          name: item.name,
          id: item.display_id || item.id.slice(0,8).toUpperCase(),
          sub: (vCAT[item.category] || CAT[item.category] || CAT.other).label,
          loc: item.location,
          qr: srcs[n],
        }));
        await shareLabelsAsImage(labelData, "qr-labels.png");
      } else {
        const w = window.open("", "_blank", "width=950,height=720");
        if (!w) { alert("Pop-up blocked — please allow pop-ups for "+APP_HOST+" and try again."); setPrintingQR(false); return; }
        w.document.write(`<html><head><meta charset="utf-8"><title>QR Labels</title>${styleBlock}</head><body>${controls}<div class="grid">${labels}</div></body></html>`);
        w.document.close();
        setTimeout(() => { try { w.print(); } catch(e){} }, 500);
      }
    } finally { setPrintingQR(false); }
  };

  // ── Home-inventory PDF export (BinTrove) — the insurance / disaster-claim artifact. ──
  // Builds a clean, printable report (photos + est. values, grouped by location) and opens
  // the browser print dialog, so "Save as PDF" produces a document people actually keep.
  const [exportingPDF, setExportingPDF] = useState(false);
  const exportInventoryPDF = () => {
    const exp = (rows.length > 0 ? rows : items) || [];
    if (!exp.length) { alert("Nothing to export yet — add a few items first."); return; }
    setExportingPDF(true);
    try {
      const esc = (s) => String(s==null?"":s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;"}[c]));
      const money = (v) => { const n = parseFloat(v); return isFinite(n) && n>0 ? "$"+n.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2}) : "—"; };
      const photoOf = (it) => (Array.isArray(it.images)&&it.images[0]) || it.image || "";
      // Group by location so the report reads room-by-room.
      const groups = {};
      exp.forEach(it => { const k = (it.location && String(it.location).trim()) || "Unsorted"; (groups[k] = groups[k] || []).push(it); });
      const keys = Object.keys(groups).sort((a,b)=> a==="Unsorted"?1 : b==="Unsorted"?-1 : a.localeCompare(b));
      let totalVal = 0, totalQty = 0;
      const section = (k) => {
        const list = groups[k];
        const rowsHtml = list.map(it => {
          const cat = vCAT[it.category] || CAT[it.category] || CAT.other;
          const qty = parseInt(it.quantity,10) || 1; totalQty += qty;
          const val = parseFloat(it.purchase_cost); if (isFinite(val)&&val>0) totalVal += val*qty;
          const p = photoOf(it);
          return "<tr>"
            + "<td class='ph'>"+(p?"<img src='"+esc(p)+"'/>":"<div class='noph'>📦</div>")+"</td>"
            + "<td><div class='nm'>"+esc(it.name||"Untitled")+"</div>"+(it.notes?"<div class='nt'>"+esc(it.notes)+"</div>":"")+"</td>"
            + "<td>"+esc((cat&&cat.label)||"Item")+"</td>"
            + "<td class='c'>"+qty+"</td>"
            + "<td class='r'>"+money(it.purchase_cost)+"</td>"
            + "</tr>";
        }).join("");
        return "<h2>"+esc(k)+" <span>"+list.length+" item"+(list.length!==1?"s":"")+"</span></h2>"
          + "<table><thead><tr><th class='ph'></th><th>Item</th><th>Category</th><th class='c'>Qty</th><th class='r'>Est. value</th></tr></thead><tbody>"+rowsHtml+"</tbody></table>";
      };
      const body = keys.map(section).join("");
      const today = new Date().toLocaleDateString(undefined,{year:"numeric",month:"long",day:"numeric"});
      const owner = esc(org?.director_name || org?.name || "");
      const css = "<style>"
        + "*{box-sizing:border-box}body{font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#163230;margin:0;padding:28px 30px}"
        + ".hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #0F6E6B;padding-bottom:12px;margin-bottom:6px}"
        + ".hd .ti{font-size:24px;font-weight:800;color:#0F6E6B}.hd .su{font-size:12.5px;color:#5d706d;margin-top:3px}"
        + ".hd .mt{text-align:right;font-size:12px;color:#5d706d;line-height:1.6}"
        + ".sum{display:flex;gap:26px;margin:14px 0 8px;font-size:13px;color:#163230}.sum b{color:#0F6E6B;font-size:16px}"
        + "h2{font-size:15px;margin:22px 0 6px;color:#0A5450;border-bottom:1px solid #e7e2d7;padding-bottom:4px}h2 span{font-weight:600;font-size:12px;color:#5d706d;margin-left:6px}"
        + "table{width:100%;border-collapse:collapse;font-size:12.5px}th{text-align:left;color:#5d706d;font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.4px;padding:5px 8px;border-bottom:1px solid #e7e2d7}"
        + "td{padding:6px 8px;border-bottom:1px solid #f0ece2;vertical-align:middle}td.ph,th.ph{width:46px}td.ph img{width:38px;height:38px;object-fit:cover;border-radius:6px;display:block}.noph{width:38px;height:38px;border:1px solid #e7e2d7;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:18px}"
        + ".nm{font-weight:700}.nt{font-size:11px;color:#5d706d;margin-top:1px}td.c,th.c{text-align:center}td.r,th.r{text-align:right;white-space:nowrap}"
        + ".ft{margin-top:26px;border-top:1px solid #e7e2d7;padding-top:10px;font-size:10.5px;color:#9aa8a5;line-height:1.6}"
        + "@media print{body{padding:0}.hd{padding-top:6px}}"
        + "</style>";
      const header = "<div class='hd'><div><div class='ti'>Home Inventory</div><div class='su'>"+(owner?owner+" · ":"")+"Generated by BinTrove</div></div>"
        + "<div class='mt'>"+today+"<br>"+exp.length+" items"+(keys.length>1?" · "+keys.length+" locations":"")+"</div></div>";
      const summary = "<div class='sum'><div><b>"+exp.length+"</b> items</div><div><b>"+totalQty+"</b> total pieces</div>"+(totalVal>0?"<div>Est. total value <b>$"+totalVal.toLocaleString(undefined,{maximumFractionDigits:0})+"</b></div>":"")+"</div>";
      const footer = "<div class='ft'>This inventory was generated from your BinTrove account on "+today+". Estimated values are the amounts you entered and are provided for your records (e.g. insurance or moving). Keep this document with your important papers.</div>";
      const w = window.open("", "_blank");
      if (!w) { alert("Pop-up blocked — please allow pop-ups for "+APP_HOST+" and try again."); setExportingPDF(false); return; }
      w.document.write("<html><head><meta charset='utf-8'><title>Home Inventory</title>"+css+"</head><body>"+header+summary+body+footer+"</body></html>");
      w.document.close();
      setTimeout(() => { try { w.print(); } catch(e){} }, 600);
    } finally { setExportingPDF(false); }
  };

  const atLimit   = plan==="free" && items.length >= 25;

  return(<>
    {enableLoans&&(
      <div className="vtog" style={{margin:"0 0 14px"}}>
        <button className={invView==="items"?"on":""} onClick={()=>setInvView("items")}>📦 Inventory</button>
        <button className={invView==="loans"?"on":""} onClick={()=>setInvView("loans")}>🔄 Borrowed & Lent</button>
        <button className={invView==="rentals"?"on":""} onClick={()=>setInvView("rentals")}>🧾 Rentals</button>
      </div>
    )}
    {enableLoans&&invView==="loans" ? (
      <div style={{padding:"8px 0 56px"}}><ExternalLoans userId={userId} org={org} items={items} onItemSync={onItemSync}/></div>
    ) : enableLoans&&invView==="rentals" ? (
      <div style={{padding:"8px 0 56px"}}><RentalsPage userId={userId} org={org} plan={plan} items={items} onItemSync={onItemSync}/></div>
    ) : (<>
    {upgradeReason&&<UpgradePrompt reason={upgradeReason} onClose={()=>setUpgradeReason(null)} userId={userId} userEmail={org?.email}/>}
    {locFilter!=="all"&&locFilterName&&(
      <div style={{display:"flex",alignItems:"center",gap:10,background:"rgba(232,184,93,.1)",border:"1px solid rgba(232,184,93,.3)",borderRadius:8,padding:"10px 14px",marginBottom:12}}>
        <span style={{fontSize:20}}>📦</span>
        <div style={{flex:1}}>
          <div style={{fontWeight:700,fontSize:14,color:"var(--goldink)"}}>{locFilterName.name}{locFilterName.code?` · ${locFilterName.code}`:""}</div>
          <div style={{fontSize:12,color:"var(--t2)",marginTop:1}}>{total} item{total!==1?"s":""} in this location</div>
          {locFilterName.description&&<div style={{fontSize:11,color:"var(--t3)",marginTop:1,fontStyle:"italic"}}>{locFilterName.description}</div>}
        </div>
        {IS_BINTROVE&&canAdd&&<button className="btn btn-g btn-sm" data-testid="bt-fill-bin" style={{whiteSpace:"nowrap"}}
          onClick={()=>{setFillBin(locFilter);setActive(null);setModal("a");}}>＋ Add items to this bin</button>}
        <button onClick={()=>{setLocFilter("all");setLocFilterName(null);}} style={{background:"none",border:"1px solid rgba(232,184,93,.3)",borderRadius:6,color:"var(--t2)",padding:"4px 10px",cursor:"pointer",fontSize:12,fontFamily:"inherit",whiteSpace:"nowrap"}}>Show All</button>
      </div>
    )}
    {headerNote}
    {/* BinTrove enforces its item/bin caps server-side (home_plan); the add flow routes to the
        Account page on the cap error. This school free-plan banner ("/25", Pro, Exchange) is
        hidden for home accounts. */}
    {!IS_BINTROVE && (nearLimit||atLimit)&&(
      <div style={{background:atLimit?"rgba(194,24,91,.12)":"rgba(212,168,67,.1)",border:"1px solid "+(atLimit?"rgba(194,24,91,.3)":"rgba(212,168,67,.25)"),borderRadius:8,padding:"10px 14px",marginBottom:12,display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:8}}>
        <span style={{fontSize:13,color:atLimit?"var(--red)":"var(--gold)",fontWeight:600}}>
          {atLimit?"⚠️ Item limit reached — upgrade to add more items.":"⚡ "+items.length+"/25 items used on free plan."}
        </span>
        <button className="btn btn-g" style={{padding:"5px 14px",fontSize:12}} onClick={()=>setUpgradeReason("Upgrade to Pro for unlimited inventory, full "+getExchangeName(org?.vertical)+" access, and more.")}>Upgrade →</button>
      </div>
    )}
    {/* Activation-milestone upgrade nudge — fires once a free user crosses 10 items (they've
        clearly activated) but before the near/at-limit banners take over. Dismissible for the
        session. This is the main free→paid prompt for BinTrove, which has no /25 banner. */}
    {plan==="free" && !(IS_BINTROVE&&org?._isMember) && items.length>=10 && !nearLimit && !atLimit && !nudgeDismissed && (
      <div style={{background:IS_BINTROVE?"rgba(15,110,107,.09)":"rgba(212,168,67,.1)",border:"1px solid "+(IS_BINTROVE?"rgba(15,110,107,.28)":"rgba(212,168,67,.25)"),borderRadius:10,padding:"12px 14px",marginBottom:12,display:"flex",alignItems:"center",justifyContent:"space-between",flexWrap:"wrap",gap:10}}>
        <span style={{fontSize:13.5,color:IS_BINTROVE?"#0F6E6B":"var(--gold)",fontWeight:600,lineHeight:1.45}}>
          {IS_BINTROVE
            ? "🎉 "+items.length+" things tracked! Upgrade for unlimited bins, more photos per item, and priority support."
            : "🎉 "+items.length+" items in! Upgrade to Pro for unlimited inventory, QR labels, the Funding Tracker, and Backstage Exchange."}
        </span>
        <div style={{display:"flex",alignItems:"center",gap:6,whiteSpace:"nowrap"}}>
          <button className={IS_BINTROVE?"btn":"btn btn-g"} style={IS_BINTROVE?{padding:"6px 15px",fontSize:12.5,background:"#0F6E6B",color:"#fff",border:"none",borderRadius:8,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}:{padding:"6px 15px",fontSize:12.5}} onClick={()=>{ if(IS_BINTROVE && onUpgrade){ onUpgrade(); } else { setUpgradeReason("Upgrade to Pro for unlimited inventory, full "+getExchangeName(org?.vertical)+" access, and more."); } }}>See plans →</button>
          <button onClick={dismissNudge} aria-label="Dismiss" style={{background:"none",border:"none",color:"var(--faint,#999)",fontSize:18,lineHeight:1,cursor:"pointer",padding:"2px 6px",fontFamily:"inherit"}}>×</button>
        </div>
      </div>
    )}
    <div style={{position:"relative"}}>
      <HeroImg vertical={vVertical!=="theatre"?vVertical:null} photoId={BG.inventory} w={1400} h={900} className="page-bg-img"/>
      <div style={{padding:"clamp(14px,4vw,32px) clamp(12px,4vw,36px) 0"}}>
        <div className={"hero-wrap"+(IS_BINTROVE&&(items.length>0||searching)?" bt-hero-small":"")} style={{height:240}}>
          <HeroImg vertical={vVertical!=="theatre"?vVertical:null} photoId={BG.inventory} w={1100} h={300} alt="" loading="lazy"/>
          <div className="hero-fade"/>
          <div className="hero-body">
            <div className="hero-eyebrow">📦 {IS_BINTROVE?"Your Home":"Your Collection"}</div>
            <h1 className="hero-title" style={{fontSize:46}}>{IS_BINTROVE?"My Bins":"Inventory"}</h1>
            <p className="hero-sub">{getTerm(vVertical,"inventorySub")}</p>
          </div>
          <div className="hero-bar"/>
        </div>
      </div>
      <div style={{padding:"clamp(16px,4vw,24px) clamp(12px,4vw,36px) 56px",position:"relative",zIndex:1}}>
        {scanMsg && (
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,marginBottom:12,padding:"10px 14px",borderRadius:8,background:"rgba(194,24,91,.1)",border:"1px solid rgba(194,24,91,.25)",color:"#c2185b",fontSize:13.5,fontWeight:600}}>
            <span>{scanMsg}</span>
            <button onClick={()=>setScanMsg("")} style={{background:"none",border:"none",color:"inherit",cursor:"pointer",fontSize:16,lineHeight:1,padding:"0 4px"}}>×</button>
          </div>
        )}
        {/* BinTrove: with only a few things to look at, show search, Items/Bins and Add. The rest is one tap away. */}
        <div ref={searchRef} style={{display:"flex",flexWrap:"wrap",gap:10,marginBottom:14,alignItems:"center",scrollMarginTop:10}}>
          <div className="srch">{Ic.search}<input aria-label="Search inventory" value={search} onChange={e=>setSrch(e.target.value)} placeholder="Search items, tags, location…"/></div>
          {!simple&&<button className="ico-btn" aria-label="Filters" style={showF?{borderColor:"var(--gold)",color:"var(--cog)"}:{}} onClick={()=>setShowF(!showF)}>{Ic.filter}</button>}
          <div className="vtog"><button className={view==="grid"?"on":""} onClick={()=>setView("grid")}>{simple?"Items":"Grid"}</button>{!simple&&<button className={view==="table"?"on":""} onClick={()=>setView("table")}>Table</button>}<button className={view==="locations"?"on":""} onClick={()=>setView("locations")}>📦 {IS_BINTROVE?"Bins":"Locations"}</button></div>
          {multiV&&view!=="locations"&&<select value={deptF} onChange={e=>setDeptF(e.target.value)} title="Filter by department" style={{padding:"6px 11px",borderRadius:7,border:"1.5px solid var(--border)",background:"transparent",fontSize:13,fontFamily:"inherit",color:"var(--muted)",cursor:"pointer"}}>
            <option value="all">All departments</option>
            {deptList.map(v=><option key={v} value={v}>{vIconOf(v)} {vLabelOf(v)}</option>)}
          </select>}
          {!simple&&view!=="locations"&&<select value={sortBy} onChange={e=>setSortBy(e.target.value)} title="Sort items" style={{padding:"6px 11px",borderRadius:7,border:"1.5px solid var(--border)",background:"transparent",fontSize:13,fontFamily:"inherit",color:"var(--muted)",cursor:"pointer"}}>
            <option value="newest">Sort: Newest</option>
            <option value="number">Sort: Item #</option>
            <option value="name">Sort: Name</option>
            <option value="location">Sort: Location</option>
            {multiV&&<option value="department">Sort: Department</option>}
          </select>}
          {canEdit&&(!simple||selectMode)&&<button
            onClick={()=>{ setSelectMode(m=>!m); setSelected(new Set()); setBulkField(""); setBulkValue(""); setBulkMsg(""); }}
            style={{padding:"6px 13px",borderRadius:7,border:"1.5px solid",fontSize:13,fontWeight:700,
              cursor:"pointer",fontFamily:"inherit",transition:"all .15s",
              borderColor: selectMode?"var(--gold)":"var(--border)",
              background:  selectMode?"rgba(212,168,67,.12)":"transparent",
              color:       selectMode?"var(--gold)":"var(--muted)"}}>
            {selectMode ? ("✓ Selecting "+(selected.size>0?"("+selected.size+")":"")) : "☐ Select"}
          </button>}
          <div style={{marginLeft:"auto",display:"flex",gap:7}}>
            {simple&&items.length>0&&<button data-testid="bt-more-tools" className="btn btn-o" style={{fontSize:12,padding:"6px 12px"}} onClick={()=>setMoreTools(true)}>More</button>}
            {!simple&&<button className="btn btn-o" style={{fontSize:12,padding:"6px 12px"}} disabled={printingQR}
              onClick={printQRFiltered} title="Print QR labels for visible items">
              {printingQR ? "Generating…" : ("🖨 Print QR" + (rows.length ? " ("+rows.length+")" : ""))}
            </button>}
            {IS_BINTROVE&&!simple&&<button className="btn btn-o" style={{fontSize:12,padding:"6px 12px"}} disabled={exportingPDF}
              onClick={exportInventoryPDF} title="Export a home-inventory PDF (for insurance, moving, or your records)">
              {exportingPDF ? "Preparing…" : "📄 Export PDF"}
            </button>}
            {canAdd&&<div style={{position:"relative"}}>
              <button className="btn btn-g" onClick={()=>setAddMenu(m=>!m)} title="Add items">
                <span style={{width:15,height:15,display:"flex"}}>{Ic.plus}</span>Add <span style={{fontSize:10,marginLeft:2}}>▾</span>
              </button>
              {addMenu&&<>
                <div onClick={()=>setAddMenu(false)} style={{position:"fixed",inset:0,zIndex:40}}/>
                <div style={{position:"absolute",right:0,top:"calc(100% + 6px)",zIndex:41,background:"var(--cream)",border:"1px solid var(--border)",borderRadius:"var(--rm)",boxShadow:"var(--sh2)",minWidth:236,overflow:"hidden"}}>
                  <button className="addmenu-item" onClick={()=>{setAddMenu(false);const max=PLANS_DEF[plan]?.maxItems??25;if(items.length>=max){setUpgradeReason(EM.planItemLimit.body);return;}setActive(null);setModal("a");}}>✚&nbsp;&nbsp;Add one item{submitsForReview?" (for approval)":""}</button>
                  {canAdd&&scanEnabled&&<button className="addmenu-item" onClick={()=>{setAddMenu(false);setShowBatch(true);}}>📷&nbsp;&nbsp;Scan several items</button>}
                  {canAdd&&scanEnabled&&<div style={{padding:"0 14px 10px",fontSize:11,color:"var(--muted)",lineHeight:1.45}}>{IS_BINTROVE?"Snap one photo of a shelf, drawer, or wall of books — it lists each item so you can add them all at once.":"Snap one photo of a shelf of props or a rack of costumes — it lists each item, which you review before saving."}</div>}
                  {!isStudentTier&&<button className="addmenu-item" onClick={()=>{setAddMenu(false);setShowBulk(true);}}>📸&nbsp;&nbsp;Bulk add from photos</button>}
                  {!isStudentTier&&<button className="addmenu-item" onClick={()=>{setAddMenu(false);setShowImport(true);}}>⬆&nbsp;&nbsp;Import from CSV</button>}
                </div>
              </>}
            </div>}
          </div>
        </div>

        {/* ── Bulk Edit Action Bar — shown when Select Mode is active ── */}
        {selectMode&&canEdit&&(
          <div style={{background:"linear-gradient(135deg,rgba(212,168,67,.1),rgba(212,168,67,.04))",
            border:"1px solid rgba(212,168,67,.35)",borderRadius:10,padding:"12px 16px",
            marginBottom:14,display:"flex",gap:10,flexWrap:"wrap",alignItems:"center",
            // BinTrove: stays in reach while you scroll down the list picking things
            ...(IS_BINTROVE?{position:"sticky",top:8,zIndex:30,background:"#fdf6e3",boxShadow:"0 4px 14px rgba(0,0,0,.14)"}:{})}}>
            {/* Selection controls */}
            <div style={{display:"flex",gap:6,alignItems:"center",flexShrink:0}}>
              <button onClick={selectAll}
                style={{padding:"5px 11px",borderRadius:6,border:"1px solid var(--border)",
                  background:"transparent",color:"var(--muted)",fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>
                Select All ({rows.length})
              </button>
              {selected.size>0&&<button onClick={clearSelect}
                style={{padding:"5px 11px",borderRadius:6,border:"1px solid var(--border)",
                  background:"transparent",color:"var(--muted)",fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>
                Clear
              </button>}
              {selected.size>0&&<span style={{fontSize:13,fontWeight:700,color:"var(--goldink)"}}>
                {selected.size} selected
              </span>}
            </div>

            {/* Auto-categorize — shown when items are selected */}
            {selected.size>0&&(
              <button onClick={autoCategorizeSel} disabled={autoCatRunning}
                title="Picks a category for selected items that don't have one yet, from their names and notes"
                style={{padding:"5px 13px",borderRadius:6,border:"1px solid rgba(212,168,67,.4)",
                  background:"rgba(212,168,67,.1)",color:"var(--goldink)",fontSize:12,fontWeight:700,
                  cursor:autoCatRunning?"not-allowed":"pointer",fontFamily:"inherit",
                  display:"flex",alignItems:"center",gap:5,flexShrink:0}}>
                {autoCatRunning ? "✨ Sorting…" : "✨ Auto-categorize"}
              </button>
            )}
            {autoCatMsg&&<span style={{fontSize:12,fontWeight:700,
              color:autoCatMsg.startsWith("✅")?"#4caf50":"var(--gold)"}}>{autoCatMsg}</span>}

            {/* Field + value pickers — only show when items are selected */}
            {selected.size>0&&(<>
              <div style={{display:"flex",gap:6,alignItems:"center",flex:1,flexWrap:"wrap"}}>
                <span style={{fontSize:12,fontWeight:700,color:"var(--muted)",whiteSpace:"nowrap"}}>
                  Change:
                </span>
                <select value={bulkField} onChange={e=>{setBulkField(e.target.value);setBulkValue("");}}
                  style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",
                    background:"var(--white)",color:"var(--text)",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>
                  <option value="">— pick a field —</option>
                  <option value="category">Category</option>
                  <option value="location">{IS_BINTROVE?"Bin":"Location"}</option>
                  <option value="condition">Condition</option>
                  <option value="avail">Availability</option>
                  {!IS_BINTROVE && <option value="mkt">Exchange Status</option>}
                </select>

                {bulkField==="category"&&(
                  <select value={bulkValue} onChange={e=>setBulkValue(e.target.value)}
                    style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",
                      background:"var(--white)",color:"var(--text)",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>
                    <option value="">— pick category —</option>
                    {vCATS.map(c=><option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
                  </select>
                )}
                {bulkField==="location"&&(
                  IS_BINTROVE ? <select data-testid="bt-bulk-bin" value={bulkValue} onChange={e=>setBulkValue(e.target.value)}
                    style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",background:"var(--white)",color:"var(--text)",fontSize:13,fontFamily:"inherit",maxWidth:200}}>
                    <option value="">{homeBins.length?"— pick a bin —":"No bins yet"}</option>
                    {homeBins.map(b=><option key={b.id} value={b.id}>📦 {b.name}{b.code?" ("+b.code+")":""}</option>)}
                  </select> :
                  <input value={bulkValue} onChange={e=>setBulkValue(e.target.value)}
                    placeholder="e.g. Storage Bin 4A"
                    style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",
                      background:"var(--white)",color:"var(--text)",fontSize:13,fontFamily:"inherit",
                      outline:"none",minWidth:160}}/>
                )}
                {bulkField==="condition"&&(
                  <select value={bulkValue} onChange={e=>setBulkValue(e.target.value)}
                    style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",
                      background:"var(--white)",color:"var(--text)",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>
                    <option value="">— pick condition —</option>
                    {vCONDS.map(c=><option key={c}>{c}</option>)}
                  </select>
                )}
                {bulkField==="avail"&&(
                  <select value={bulkValue} onChange={e=>setBulkValue(e.target.value)}
                    style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",
                      background:"var(--white)",color:"var(--text)",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>
                    <option value="">— pick availability —</option>
                    {vAVAIL.map(a=><option key={a}>{a}</option>)}
                  </select>
                )}
                {bulkField==="mkt"&&(
                  <select value={bulkValue} onChange={e=>setBulkValue(e.target.value)}
                    style={{padding:"6px 10px",borderRadius:7,border:"1px solid var(--border)",
                      background:"var(--white)",color:"var(--text)",fontSize:13,cursor:"pointer",fontFamily:"inherit"}}>
                    <option value="">— pick status —</option>
                    {vMKT.map(s=><option key={s}>{s}</option>)}
                  </select>
                )}

                {bulkField&&bulkValue&&(
                  <button onClick={applyBulkEdit} disabled={bulkSaving||busy}
                    style={{padding:"6px 16px",borderRadius:7,border:"none",fontFamily:"inherit",
                      fontSize:13,fontWeight:700,cursor:bulkSaving?"not-allowed":"pointer",
                      background:"var(--gold)",color:"#1a0f00"}}>
                    {bulkSaving?"Saving…":"Apply to "+selected.size+" item"+(selected.size!==1?"s":"")}
                  </button>
                )}
              </div>
            </>)}

            {IS_BINTROVE&&canDelete&&selected.size>0&&(
              <button data-testid="bt-delete-selected" onClick={()=>setConfirmMany([...selected])} disabled={busy||bulkSaving} className="btn btn-d btn-sm">
                <span style={{width:14,height:14,display:"flex"}}>{Ic.trash}</span>Delete {selected.size}
              </button>
            )}
            {bulkMsg&&<div style={{fontSize:13,fontWeight:700,
              color:bulkMsg.startsWith("✅")?"#4caf50":"#e53935",
              padding:"4px 10px",borderRadius:6,
              background:bulkMsg.startsWith("✅")?"rgba(76,175,80,.1)":"rgba(229,57,53,.08)"}}>
              {bulkMsg}
            </div>}
          </div>
        )}
        {showF&&(
          <div className="fbar fin">
            <div><label>Category</label><select value={catF} onChange={e=>setCatF(e.target.value)}><option value="all">All</option>{vCATS.map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></div>
            <div><label>Condition</label><select value={condF} onChange={e=>setCondF(e.target.value)}><option value="all">All</option>{vCONDS.map(c=><option key={c}>{c}</option>)}</select></div>
            <div><label>Availability</label><select value={availF} onChange={e=>setAvailF(e.target.value)}><option value="all">All</option>{vAVAIL.map(a=><option key={a}>{a}</option>)}</select></div>
            {!IS_BINTROVE && <div><label>Exchange Status</label><select value={mktF} onChange={e=>setMktF(e.target.value)}><option value="all">All</option>{vMKT.map(s=><option key={s}>{s}</option>)}</select></div>}
            <button className="btn btn-o btn-sm" onClick={()=>{setCatF("all");setCondF("all");setAvailF("all");setMktF("all")}}>Clear</button>
          </div>
        )}
        {allTags.length>0&&(
          <div style={{marginBottom:14}}>
            {/* Collapsed row: a Tags button + any currently-selected tags */}
            <div style={{display:"flex",flexWrap:"wrap",gap:6,alignItems:"center"}}>
              <button onClick={()=>setTagsOpen(o=>!o)}
                style={{display:"inline-flex",alignItems:"center",gap:6,padding:"5px 12px",borderRadius:20,cursor:"pointer",fontFamily:"inherit",fontSize:12.5,fontWeight:700,
                  border:"1px solid "+(tagF.size>0?"var(--gold)":"var(--border)"),
                  background:tagF.size>0?"rgba(212,168,67,.12)":"transparent",color:tagF.size>0?"var(--cog)":"var(--muted)"}}>
                🏷 Tags{tagF.size>0?` · ${tagF.size}`:""} <span style={{fontSize:10}}>{tagsOpen?"▲":"▼"}</span>
              </button>
              {!tagsOpen && [...tagF].map(t=>(
                <button key={t} onClick={()=>toggleTag(t)}
                  style={{padding:"3px 10px",borderRadius:12,border:"1px solid var(--gold)",cursor:"pointer",fontFamily:"inherit",fontSize:12,fontWeight:700,background:"rgba(212,168,67,.15)",color:"var(--cog)"}}>
                  #{t} ✕
                </button>
              ))}
              {tagF.size>0&&<button onClick={()=>setTagF(new Set())}
                style={{fontSize:12,color:"var(--muted)",background:"none",border:"none",cursor:"pointer",fontFamily:"inherit",textDecoration:"underline"}}>clear</button>}
            </div>
            {/* Expanded panel: all tags, scrollable so it never takes over the page */}
            {tagsOpen&&(
              <div style={{display:"flex",flexWrap:"wrap",gap:6,marginTop:8,maxHeight:170,overflowY:"auto",padding:"10px 12px",border:"1px solid var(--border)",borderRadius:12,background:"var(--parch)"}}>
                {allTags.map(t=>{
                  const on=tagF.has(t);
                  return <button key={t} onClick={()=>toggleTag(t)}
                    style={{padding:"3px 10px",borderRadius:12,border:"1px solid",cursor:"pointer",fontFamily:"inherit",fontSize:12,
                      fontWeight:on?700:500,borderColor:on?"var(--gold)":"var(--border)",
                      background:on?"rgba(212,168,67,.15)":"transparent",color:on?"var(--cog)":"var(--muted)"}}>
                    #{t}{on?" ✕":""}
                  </button>;
                })}
              </div>
            )}
          </div>
        )}
        {canAdd&&!gsHide&&invView==="items"&&view!=="locations"&&items.length<(IS_BINTROVE?1:5)&&!(IS_BINTROVE&&searching)&&(
          <div style={{border:"1px solid var(--border)",borderRadius:14,padding:"18px 20px",marginBottom:16,
            background:"linear-gradient(135deg,rgba(212,168,67,.10),rgba(212,168,67,.02))"}}>
            <div style={{display:"flex",alignItems:"flex-start",justifyContent:"space-between",gap:12,marginBottom:14}}>
              <div>
                <div style={{fontSize:16,fontWeight:800,color:"var(--text)",marginBottom:3}}>👋 Getting started</div>
                <div style={{fontSize:13,color:"var(--muted)"}}>Add your first 10 items to get going — here's the fastest way. This guide hides once you're set up.</div>
              </div>
              <button onClick={dismissGs} title="Hide this guide"
                style={{border:"none",background:"transparent",color:"var(--faint)",fontSize:20,lineHeight:1,
                  cursor:"pointer",padding:"0 2px",fontFamily:"inherit"}}>×</button>
            </div>
            <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(210px,1fr))",gap:12}}>
              <div style={{background:"var(--white)",border:"1px solid var(--border)",borderRadius:10,padding:"14px 14px 16px"}}>
                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                  <span style={{width:22,height:22,borderRadius:"50%",background:"var(--gold)",color:"#1a0f00",fontSize:12,fontWeight:900,display:"flex",alignItems:"center",justifyContent:"center"}}>1</span>
                  <span style={{fontSize:14,fontWeight:800,color:"var(--text)"}}>Add your items</span>
                </div>
                <div style={{fontSize:12.5,color:"var(--muted)",marginBottom:10,lineHeight:1.45}}>Aim for your first 10 — it only takes a few minutes. Fastest of all: point your camera at a whole shelf or rack and it lists everything it sees, so you can add them all at once.</div>
                <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                  {canAdd&&scanEnabled&&<button className="btn btn-g btn-sm" onClick={()=>setShowBatch(true)}>📷 Scan several at once</button>}
                  {!isStudentTier&&<button className="btn btn-o btn-sm" onClick={()=>setShowBulk(true)}>📸 Add from photos</button>}
                  <button className="btn btn-o btn-sm" onClick={()=>{setActive(null);setModal("a");}}>One at a time{submitsForReview?" (for approval)":""}</button>
                </div>
                <div style={{fontSize:12,color:"var(--muted)",marginTop:10,paddingTop:10,borderTop:"1px solid var(--border)",lineHeight:1.45}}>📱 On your phone? Adding is fastest there — snap items with your camera as you go. <a href="/app.html" target="_blank" rel="noreferrer" style={{color:"#8b6914",fontWeight:700,textDecoration:"none"}}>Open the mobile app →</a></div>
              </div>
              <div style={{background:"var(--white)",border:"1px solid var(--border)",borderRadius:10,padding:"14px 14px 16px"}}>
                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                  <span style={{width:22,height:22,borderRadius:"50%",background:"var(--gold)",color:"#1a0f00",fontSize:12,fontWeight:900,display:"flex",alignItems:"center",justifyContent:"center"}}>2</span>
                  <span style={{fontSize:14,fontWeight:800,color:"var(--text)"}}>Give each a home</span>
                </div>
                <div style={{fontSize:12.5,color:"var(--muted)",marginBottom:10,lineHeight:1.45}}>{IS_BINTROVE?'Set up your bins (e.g. "Christmas Decorations," "Garage Shelf A") so everything has a home and you can find it later.':'Set up storage locations (e.g. "Wig Cabinet," "Costume Closet A") so every item has a spot and you can find it later.'}</div>
                <div style={{display:"flex",flexWrap:"wrap",gap:8}}>
                  <button className="btn btn-o btn-sm" onClick={()=>setView("locations")}>📦 Set up locations</button>
                </div>
              </div>
              <div style={{background:"var(--white)",border:"1px solid var(--border)",borderRadius:10,padding:"14px 14px 16px"}}>
                <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:6}}>
                  <span style={{width:22,height:22,borderRadius:"50%",background:"var(--gold)",color:"#1a0f00",fontSize:12,fontWeight:900,display:"flex",alignItems:"center",justifyContent:"center"}}>3</span>
                  <span style={{fontSize:14,fontWeight:800,color:"var(--text)"}}>Label &amp; find</span>
                </div>
                <div style={{fontSize:12.5,color:"var(--muted)",lineHeight:1.45}}>Print QR labels for your bins{IS_BINTROVE?"":" and racks"} from the <b>{IS_BINTROVE?"Bin Labels":"Labels"}</b> tab — scan with any phone to see what's inside. {IS_BINTROVE?"No printer? Search finds things too.":"Then tag items by show as you pull them."}</div>
              </div>
            </div>
          </div>
        )}
        {pendingMsg&&<div style={{background:"rgba(26,127,55,.08)",border:"1px solid rgba(26,127,55,.3)",borderRadius:8,padding:"9px 13px",marginBottom:12,fontSize:13,color:"#1a7f37"}}>{pendingMsg}</div>}
        {canReview&&pendingItems.length>0&&(
          <div style={{border:"1px solid rgba(178,106,0,.35)",background:"rgba(178,106,0,.06)",borderRadius:12,padding:"14px 16px",marginBottom:16}}>
            <div style={{fontSize:14,fontWeight:800,color:"var(--text)",marginBottom:3}}>🕓 Pending approval ({pendingItems.length})</div>
            <div style={{fontSize:12.5,color:"var(--muted)",marginBottom:10,lineHeight:1.45}}>Items submitted by team members. Approve to add them to your inventory, or reject to discard. Review each photo before approving.</div>
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              {pendingItems.map(it=>(
                <div key={it.id} style={{display:"flex",gap:10,alignItems:"center",background:"var(--white,#fff)",border:"1px solid var(--border)",borderRadius:8,padding:8}}>
                  {((Array.isArray(it.images)&&it.images[0])||it.image)
                    ? <img src={(Array.isArray(it.images)&&it.images[0])||it.image} alt="" style={{width:48,height:48,objectFit:"cover",borderRadius:6,flexShrink:0}}/>
                    : <div style={{width:48,height:48,borderRadius:6,background:"rgba(0,0,0,.05)",flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center"}}>🗒</div>}
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:13,fontWeight:700,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{it.name||"(untitled)"}</div>
                    <div style={{fontSize:11.5,color:"var(--muted)"}}>{(vCAT[it.category]&&vCAT[it.category].label)||it.category||""}</div>
                  </div>
                  <button className="btn btn-g btn-sm" onClick={()=>approveItem(it)}>Approve</button>
                  <button className="btn btn-p btn-sm" onClick={()=>rejectItem(it)}>Reject</button>
                </div>
              ))}
            </div>
          </div>
        )}
        {savedMsg&&<div ref={savedRef} role="status" data-testid="bt-saved-msg" style={{display:"flex",flexWrap:"wrap",alignItems:"center",justifyContent:"space-between",gap:10,background:"#E6F4F1",border:"1px solid #1C9E8F",borderRadius:10,padding:"11px 14px",marginBottom:12,fontSize:14.5,fontWeight:700,color:"#0A5450",overflowWrap:"anywhere",scrollMarginTop:10}}>
          <span style={{flex:"1 1 180px"}}>✓ {savedMsg.text}</span>
          {savedMsg.noBin&&savedMsg.ids?.length>0&&homeBins.length>0&&(
            <select data-testid="bt-saved-bin" aria-label="Put in a bin" className="fs" disabled={busy} value="" style={{width:"auto",maxWidth:200}}
              onChange={async e=>{ const bin=await putInBin(savedMsg.ids,e.target.value); if(bin) setSavedMsg(m=>m&&({...m,text:`Saved ${m.what} in ${bin.name}.`,noBin:false})); }}>
              <option value="">Put in a bin…</option>
              {homeBins.map(b=><option key={b.id} value={b.id}>📦 {b.name}</option>)}
            </select>
          )}
          {savedMsg.noBin&&savedMsg.ids?.length>0&&binsKnown&&!homeBins.length&&!naming&&<button data-testid="bt-saved-newbin" className="btn btn-g btn-sm" disabled={busy} onClick={()=>setNaming(true)}>Put in a bin</button>}
          {naming&&<NameBin busy={busy} cta="Save in this bin" onName={async name=>{ const made=await makeBin(name); if(!made) return; const bin=await putInBin(savedMsg.ids,made); if(bin) setSavedMsg(m=>m&&({...m,text:`Saved ${m.what} in ${bin.name}.`,noBin:false})); else setNaming(false); }}/>}
          {savedMsg.ids?.length>0&&canDelete&&<button data-testid="bt-undo" className="btn btn-o btn-sm" disabled={busy} onClick={undoSaved}>Undo</button>}
          <button onClick={()=>setSavedMsg(null)} aria-label="Dismiss" style={{background:"none",border:"none",color:"inherit",cursor:"pointer",fontSize:18,lineHeight:1,padding:"0 4px"}}>×</button>
        </div>}
        <div style={{fontSize:13,fontWeight:700,color:"var(--faint)",marginBottom:12}}>{total.toLocaleString()} item{total!==1?"s":""}{fetchErr?" · couldn't load: "+fetchErr:""}
          {unfiled>0&&view!=="locations"&&locFilter==="all"&&<button data-testid="bt-unfiled" onClick={()=>{ setNoBinF(v=>!v); setSelectMode(!noBinF&&canEdit); setSelected(new Set()); if(!noBinF){ setBulkField("location"); setBulkValue(""); } }}
            style={{background:"none",border:"none",padding:"4px 0 4px 10px",color:"#0A5450",fontWeight:700,fontSize:13,textDecoration:"underline",cursor:"pointer",fontFamily:"inherit"}}>{noBinF?"Show everything":unfiled+" not in a bin. Fix"}</button>}
          {noBinF&&<div style={{fontWeight:600,marginTop:4}}>{homeBins.length||!binsKnown?"Tap the things that go together, then pick their bin above.":<>Name your first bin, then tap what goes in it.<NameBin busy={busy} cta="Add bin" onName={makeBin}/></>}</div>}</div>
        {view==="grid"&&(loadingRows
          ?<div className="empty"><div className="empty-ico">⏳</div><h3>Loading…</h3></div>
          :rows.length===0
          ?<div className="empty"><div className="empty-ico">{IS_BINTROVE?"📦":vCfg.icon}</div><h3>No Items Found</h3><p>{anyFilter?"Try adjusting search or filters.":(IS_BINTROVE?"Add your first item and you'll be able to search for it.":"Add your first item to build your catalog.")}</p>{!anyFilter&&canAdd&&<button className="btn btn-g" onClick={()=>{setActive(null);setModal("a")}}><span style={{width:15,height:15,display:"flex"}}>{Ic.plus}</span>Add First Item</button>}</div>
          :<div className="inv-grid">
              {rows.map(item=>{
                const cat=vCAT[item.category]||vCAT.other||CAT.other;
                return(
                  <div key={item.id} className="inv-card"
                    onClick={()=>selectMode ? toggleSelect(item.id) : openD(item)}
                    style={{position:"relative",...(selectMode?{cursor:"pointer",outline:selected.has(item.id)?"2px solid var(--gold)":"2px solid transparent",outlineOffset:2,background:selected.has(item.id)?"rgba(212,168,67,.06)":""}:{})}}>
                    {selectMode&&<div style={{position:"absolute",top:10,left:10,zIndex:10,width:24,height:24,borderRadius:6,border:"2px solid",borderColor:selected.has(item.id)?"var(--gold)":"rgba(255,255,255,.6)",background:selected.has(item.id)?"var(--gold)":"rgba(0,0,0,.35)",display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:900,color:"#1a0f00"}}>{selected.has(item.id)?"✓":""}</div>}
                    <div className="inv-img" onMouseEnter={()=>item.img&&!(IS_BINTROVE&&window.matchMedia("(hover: none)").matches)&&setHoverImg(item.img)} onMouseLeave={()=>setHoverImg(null)}>{item.img?<img src={item.img} alt={item.name} loading="lazy"/>:<CatCard catId={item.category} width="100%" height={220} vertical={vVertical}><div style={{padding:"0 14px 12px",color:"#fff"}}></div></CatCard>}</div>
                    <div className="inv-body">
                      {schoolName&&<div style={{fontSize:10,fontWeight:800,textTransform:"uppercase",letterSpacing:1.5,color:"#42a5f5",marginBottom:4,display:"flex",alignItems:"center",gap:4}}><span>🏫</span>{schoolName}</div>}
                      <div className="inv-cat" style={{color:cat.color}}>{cat.icon} {cat.label}</div>
                      <div className="inv-name">{item.name}</div>
                      {item.location&&<div style={{fontSize:12,color:"var(--muted)",marginBottom:4,display:"flex",alignItems:"center",gap:3}}>📍 {item.location}</div>}
                      <div className="inv-meta">{item.display_id&&<span className="chip" style={{fontFamily:"monospace",fontWeight:800,color:"var(--amber)",letterSpacing:.5}}>{item.display_id}</span>}<span className="chip">{item.condition}</span><span className="chip">×{item.qty}</span>{item.low_stock_threshold>0&&item.qty<=item.low_stock_threshold&&<span className="chip" style={{background:"rgba(230,74,25,.18)",color:"#ff7043",fontWeight:800}}>⚠ Low Stock</span>}{item.size!=="N/A"&&(item.size||!IS_BINTROVE)&&<span className="chip">{item.size}</span>}{item.custom&&Object.entries(item.custom).filter(([k,v])=>v!=null&&v!=="").map(([k,v])=><span className="chip" key={k} title={k}>{k}: {String(v)}</span>)}{!(IS_BINTROVE&&/^(In Stock|Stored)$/.test(item.avail||""))&&<span className="chip">{item.avail}</span>}</div>
                      {!IS_BINTROVE&&<div className="inv-foot"><span className={`mkt-badge ${mktCls(item.mkt)}`}>{item.mkt}</span>{item.mkt==="For Loan"?<span style={{fontSize:12,color:"#00838f",fontWeight:700}}>{item.loan_period||2}wk loan{item.deposit>0?" · "+fmt$(item.deposit)+" dep.":""}</span>:item.mkt!=="Not Listed"&&<span className="price">{item.rent>0?fmt$(item.rent)+"/wk":""}{item.rent>0&&item.sale>0?" · ":""}{item.sale>0?fmt$(item.sale):""}</span>}</div>}
                    </div>
                  </div>
                );
              })}
            </div>
        )}
        {hoverImg&&(
          <div style={{position:"fixed",inset:0,zIndex:3000,display:"flex",alignItems:"center",justifyContent:"center",pointerEvents:"none",padding:24}}>
            <img src={hoverImg} alt="" style={{maxWidth:"70vw",maxHeight:"80vh",objectFit:"contain",borderRadius:12,boxShadow:"0 14px 64px rgba(0,0,0,.6)",background:"#111",border:"1px solid rgba(255,255,255,.15)"}}/>
          </div>
        )}
        {view==="table"&&(
          <div className="tw">
            <table>
              <thead><tr>
                {selectMode&&<th style={{width:36}}></th>}
                <th style={{width:60}}>#</th><th></th><th>Item</th><th>Category</th><th>Cond.</th><th>Qty</th><th>{IS_BINTROVE?"Bin":"Location"}</th><th>Avail.</th>{!IS_BINTROVE&&<th>Market</th>}<th></th>
              </tr></thead>
              <tbody>
                {rows.map(item=>{
                  const cat=vCAT[item.category]||vCAT.other||CAT.other;
                  const isSel = selectMode && selected.has(item.id);
                  return(
                    <tr key={item.id} style={isSel?{background:"rgba(212,168,67,.06)"}:{}}
                      onClick={selectMode?()=>toggleSelect(item.id):undefined}
                      className={selectMode?"select-row":""}>
                      {selectMode&&<td style={{width:36,padding:"4px 8px",textAlign:"center"}}>
                        <div style={{width:20,height:20,borderRadius:5,border:"1.5px solid",
                          borderColor:isSel?"var(--gold)":"var(--border)",
                          background:isSel?"var(--gold)":"transparent",
                          display:"flex",alignItems:"center",justifyContent:"center",
                          fontSize:12,fontWeight:900,color:"#1a0f00",margin:"0 auto"}}>
                          {isSel?"✓":""}
                        </div>
                      </td>}
                      <td style={{padding:"4px 10px",fontFamily:"monospace",fontSize:12,fontWeight:800,color:"var(--amber)",whiteSpace:"nowrap"}}>{item.display_id||""}</td>
                      <td style={{width:40,padding:"4px 8px"}}>{item.img?<img src={item.img} alt="" style={{width:32,height:32,borderRadius:4,objectFit:"cover"}}/>:<CatThumb catId={item.category} size={32} vertical={vVertical}/>}</td>
                      <td style={{fontFamily:"'Lora',serif",fontWeight:600,fontSize:15,cursor:"pointer",color:"var(--ink)"}} onClick={selectMode?undefined:()=>openD(item)}>{item.name}</td>
                      <td style={{fontWeight:700,color:"var(--muted)"}}>{cat.icon} {cat.label}</td>
                      <td>{item.condition}</td><td style={{fontWeight:800}}>{item.qty}</td>
                      <td style={{color:"var(--muted)"}}>
                        {schoolName&&<div style={{fontSize:10,fontWeight:800,color:"#42a5f5",marginBottom:2}}>🏫 {schoolName}</div>}
                        {item.location||"—"}
                      </td>
                      <td>{item.avail}</td>
                      {!IS_BINTROVE&&<td><span className={"mkt-badge "+mktCls(item.mkt)}>{item.mkt}</span></td>}
                      <td><div style={{display:"flex",gap:4}}>
                        {!selectMode&&<button className="ico-btn" aria-label="Edit item" onClick={e=>{e.stopPropagation();openE(item)}}>{Ic.edit}</button>}
                        {!selectMode&&canDelete&&<button className="ico-btn" aria-label="Delete item" style={{color:"var(--red)"}} onClick={e=>{e.stopPropagation();setConfirmDel({id:item.id,name:item.name})}}>{Ic.trash}</button>}
                      </div></td>
                    </tr>
                  );
                })}
                {rows.length===0&&<tr><td colSpan={selectMode?10:9} style={{textAlign:"center",color:"var(--faint)",padding:40,fontFamily:"'Lora',serif",fontStyle:"italic"}}>{loadingRows?"Loading…":"No items found"}</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        {hasMore&&view!=="locations"&&(
          <div style={{textAlign:"center",margin:"22px 0 4px"}}>
            <button className="btn btn-o" disabled={loadingMore} onClick={loadMore}>
              {loadingMore?"Loading…":("Load more ("+(total-rows.length).toLocaleString()+" more)")}
            </button>
          </div>
        )}
        {!loadingRows&&rows.length>0&&view!=="locations"&&<div style={{textAlign:"center",fontSize:12,color:"var(--faint)",marginTop:10}}>Showing {rows.length.toLocaleString()} of {total.toLocaleString()}</div>}
      </div>
      {view==="locations"&&<LocationsPanel canPublish={!org?._isMember} startAdd={addBin} onAddStarted={()=>setAddBin(false)} onBinMade={IS_BINTROVE?binMade:null}
        userId={userId}
        items={items}
        vertical={vVertical}
        onEditItem={item=>{setActive(item);setModal("e");}}
        onDeleteItem={id=>setConfirmDel({id,name:"this item"})}
      />}
      {scanHold && <div role="status" style={{position:"fixed",top:14,left:14,right:14,zIndex:9300,maxWidth:460,margin:"0 auto",padding:"12px 16px",borderRadius:10,background:"#0A5450",color:"#fff",fontSize:14,fontWeight:600,textAlign:"center",boxShadow:"0 6px 24px rgba(0,0,0,.3)"}}>{scanHold}</div>}
      {modal==="a"&&(<Modal title="Add New Item" onClose={()=>setModal(null)}
         >
          {IS_BINTROVE&&fillMsg&&<div data-testid="bt-fill-msg" style={{background:"#E6F4F1",border:"1px solid #1C9E8F",borderRadius:8,padding:"8px 12px",fontSize:13,color:"#0A5450",marginBottom:10}}>{fillMsg}</div>}
          <ItemForm key={formKey} onSave={handleSave} onCancel={()=>setModal(null)} userId={userId} marketplaceEnabled={!!org?.marketplace_enabled} vertical={vVertical} plan={plan} suggestedTags={allTags} scanEnabled={scanEnabled} customFields={customFields}
            presetBinId={presetBinId} onSaveNext={IS_BINTROVE?handleSaveNext:null}/>
        </Modal>)}
      {modal==="e"&&active&&(<Modal title="Edit Item" onClose={()=>setModal(null)}
         >
          <ItemForm item={active} onSave={handleSave} onCancel={()=>setModal(null)} userId={userId} marketplaceEnabled={!!org?.marketplace_enabled} vertical={vVertical} plan={plan} suggestedTags={allTags} scanEnabled={scanEnabled} customFields={customFields}/>
        </Modal>)}
      {modal==="d"&&active&&<Modal title="Item Details" onClose={()=>{setModal(null);setActive(null)}}><ItemDetail item={active} userId={userId} schoolName={schoolName} onEdit={canEdit?()=>setModal("e"):null} onDelete={canDelete?(id=>setConfirmDel({id,name:(active?.name||"this item")})):null} canEdit={canEdit} canDelete={canDelete} confirmDelete={false}/></Modal>}
      {confirmDel&&<Modal title="Delete item?" onClose={()=>setConfirmDel(null)}>
        <div style={{padding:"4px 2px 2px"}}>
          <p style={{fontFamily:"'Lora',serif",fontSize:16,color:"var(--ink)",margin:"0 0 20px"}}>
            Delete <strong>{confirmDel.name||"this item"}</strong>? This can’t be undone.
          </p>
          <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
            <button className="btn btn-o" onClick={()=>setConfirmDel(null)}>Cancel</button>
            <button className="btn btn-d" onClick={doConfirmedDelete}><span style={{width:14,height:14,display:"flex"}}>{Ic.trash}</span>Delete</button>
          </div>
        </div>
      </Modal>}
      {confirmMany&&<Modal title={"Delete "+itemsWord(confirmMany.length)+"?"} onClose={()=>!busy&&setConfirmMany(null)}>
        <div data-testid="bt-confirm-many" style={{padding:"4px 2px 2px"}}>
          <p style={{fontSize:15,color:"var(--ink)",margin:"0 0 20px",lineHeight:1.5,overflowWrap:"anywhere"}}>
            {(()=>{ // picks stay picked when a search or filter hides them, so name everything, hidden ones first
              const shown=new Set(rows.map(r=>r.id)), name=id=>(items.find(i=>i.id===id)||rows.find(r=>r.id===id))?.name||"an item with no name";
              const hidden=confirmMany.filter(id=>!shown.has(id)), list=[...hidden,...confirmMany.filter(id=>shown.has(id))].map(name);
              return list.slice(0,5).join(", ")+(list.length>5?" and "+(list.length-5)+" more":"")+". "+(hidden.length?(hidden.length===list.length?(list.length===1?"It isn’t":"None of these are"):itemsWord(hidden.length)+(hidden.length===1?" isn’t":" aren’t"))+" in the list you’re looking at. ":"");
            })()}This can’t be undone.
          </p>
          <div style={{display:"flex",gap:10,justifyContent:"flex-end"}}>
            <button className="btn btn-o" disabled={busy} onClick={()=>setConfirmMany(null)}>Cancel</button>
            <button className="btn btn-d" disabled={busy} onClick={deleteSelected}>{busy?"Deleting…":"Delete "+confirmMany.length}</button>
          </div>
        </div>
      </Modal>}
      {showImport&&<CSVImport userId={userId} vertical={vVertical} onClose={()=>setShowImport(false)} onImport={async()=>{setShowImport(false);const{data,error}=await loadAll(()=>SB.from("items").select("*").eq("org_id",userId).order("added",{ascending:false}));if(data&&!error&&onImported)onImported(data);refetch();}}/>}
      {showBulk&&<BulkPhotoAdd userId={userId} vertical={vVertical} cats={vCATS} onClose={()=>setShowBulk(false)} onImport={(data)=>{if(onImported)onImported(data);refetch();}}/>}
      {showBatch&&<BatchScanModal presetBinId={IS_BINTROVE?(locFilter!=="all"?locFilter:null):null} userId={userId} cats={vCATS} vertical={vVertical} conds={getVertical(vVertical).conditions} onClose={()=>setShowBatch(false)} onAdd={onAdd} onDone={(saved)=>{setShowBatch(false);refetch();if(saved)showSaved(saved.count,saved.name,saved.bin,saved.ids,saved.mixed);}}/>}
      {firstPhoto&&<BatchScanModal first fresh={!items.length} email={org?.email} onType={typeInstead} onClose={()=>{leaveFirst();if(!items.length){noteStep(SB,userId,"looked_around");onLookAround?.();}}} userId={userId} cats={vCATS} vertical={vVertical} conds={vCONDS} onAdd={onAdd} onDone={(saved)=>{leaveFirst();refetch();showSaved(saved.count,saved.name,saved.bin,saved.ids,saved.mixed);}}/>}
      {binAsk&&<BinAsk orgId={userId} bin={binAsk} onNo={()=>{setQuiet("bin",userId);setBinAsk(null);}} onFile={file=>{setBinPhoto({bin:binAsk,file});setBinAsk(null);}}/>}
      {binPhoto&&<BatchScanModal startFile={binPhoto.file} presetBinId={binPhoto.bin.id} userId={userId} cats={vCATS} vertical={vVertical} conds={vCONDS} onClose={()=>setBinPhoto(null)} onAdd={onAdd} onDone={(saved)=>{setBinPhoto(null);refetch();showSaved(saved.count,saved.name,saved.bin,saved.ids,saved.mixed);}}/>}
    </div>
    </>)}
  </>
  );
}
// ── BinTrove AI Batch Scan ("Scan a box") ────────────────────────────────────
// One photo of an open box/shelf → scan-item (mode:batch) → a review list the user
// edits/keeps → bulk-add via onAdd. One photo counts as one scan. Confirm-before-save.
// Crop a sub-region out of an image URL into a JPEG File, using a normalized
// [x,y,w,h] box (0..1). A little padding is added so items aren't clipped. Returns
// null if the image can't be read (e.g. CORS-tainted) so callers fall back safely.
function cropToFile(srcUrl, box) {
  return new Promise((resolve) => {
    try {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onload = () => {
        try {
          const W = im.naturalWidth, H = im.naturalHeight;
          let [x, y, w, h] = box;
          const pad = 0.04;
          x = Math.max(0, x - pad); y = Math.max(0, y - pad);
          w = Math.min(1 - x, w + pad * 2); h = Math.min(1 - y, h + pad * 2);
          const sx = Math.round(x * W), sy = Math.round(y * H), sw = Math.round(w * W), sh = Math.round(h * H);
          if (sw < 8 || sh < 8) return resolve(null);
          const cv = document.createElement("canvas");
          cv.width = sw; cv.height = sh;
          cv.getContext("2d").drawImage(im, sx, sy, sw, sh, 0, 0, sw, sh);
          cv.toBlob((blob) => resolve(blob ? new File([blob], "crop.jpg", { type: "image/jpeg" }) : null), "image/jpeg", 0.85);
        } catch (e) { resolve(null); }
      };
      im.onerror = () => resolve(null);
      im.src = srcUrl;
    } catch (e) { resolve(null); }
  });
}

// BinTrove: name a new bin right where it's needed.
function NameBin({ busy, cta, onName }) {
  const [name, setName] = useState("");
  const go = () => { if (name.trim() && !busy) onName(name.trim()); };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, flex: "1 1 100%", marginTop: 6 }}>
      <input data-testid="bt-name-bin" aria-label="New bin name" className="fi" autoFocus style={{ flex: "1 1 160px" }} placeholder="Bin name, e.g. Garage Shelf A" value={name}
        onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === "Enter") go(); }} />
      <button data-testid="bt-name-bin-save" className="btn btn-g btn-sm" disabled={busy || !name.trim()} onClick={go}>{busy ? "Saving…" : cta}</button>
    </div>
  );
}

function BatchScanModal({ userId, cats = [], vertical = "theatre", conds, onClose, onAdd, onDone, presetBinId = null, first = false, fresh = false, email = null, onType = null, startFile = null }) {
  const [step, setStep] = useState("photo");   // photo | loading | review
  // BinTrove: every item found in the photo goes into one bin (usually the bin being photographed).
  const [bins, setBins] = useState([]);
  const [binId, setBinId] = useState("");
  const [binsLoaded, setBinsLoaded] = useState(false);
  useEffect(() => {
    if (!IS_BINTROVE || !userId) return;
    let live = true;
    SB.from("storage_locations").select("id,name,code,created_at").eq("org_id", userId).eq("vertical", vertical).order("name")
      .then(({ data }) => {
        if (!live || !data) return;
        // With nothing saved yet, the bin made last is the empty one they stopped at.
        const last = first && fresh && [...data].sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")))[0];
        setBins(data); setBinsLoaded(true); setBinId(last ? String(last.id) : pickDefaultBin(data, presetBinId, recallBin(userId)));
      });
    return () => { live = false; };
  }, [userId, vertical, presetBinId]);
  // New households have no bins yet, so a bin can be made right here.
  const [newBin, setNewBin] = useState(null);   // null = closed, otherwise the name being typed
  const [savingBin, setSavingBin] = useState(false);
  const createBin = async () => {
    const name = (newBin || "").trim();
    if (!name || savingBin) return null;
    setSavingBin(true);
    const { data, error } = await SB.from("storage_locations").insert({ org_id: userId, vertical, name }).select("id,name,code").single();
    setSavingBin(false);
    if (error || !data) { alert(capMessage(error?.message) || "Couldn't make that bin. Please try again."); return null; }
    setBins(p => [...p, data]); binsChanged(); setBinId(String(data.id)); setNewBin(null);
    return data;
  };
  const [img, setImg] = useState(null);
  const [rows, setRows] = useState([]);         // [{keep,name,category,condition,qty,est_value,notes,confidence}]
  const [err, setErr] = useState("");
  const [info, setInfo] = useState(null);       // {used,limit}
  const [adding, setAdding] = useState(false);
  const [partial, setPartial] = useState(false); // the photo held more than one scan could list
  const fileRef = React.useRef();
  const pickRef = React.useRef();

  const CONDS = (conds && conds.length) ? conds : ["New", "Good", "Used", "Fragile", "For Donation"];
  const TEAL = "#0F6E6B", TEAL_D = "#0A5450", LINE = "#e7e2d7", MUT = "#5d706d";
  const overlay = { position: "fixed", inset: 0, zIndex: 120, background: "rgba(10,30,28,.5)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "24px 12px", overflowY: "auto" };
  const sheet = { background: "#fff", borderRadius: 16, maxWidth: 640, width: "100%", boxShadow: "0 20px 60px rgba(0,0,0,.3)", overflow: "hidden" };
  const head = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid " + LINE };
  const body = { padding: 20 };

  const note = s => { if (IS_BINTROVE) noteStep(SB, userId, s); };
  const started = useRef(false);
  useEffect(() => { if (startFile && !started.current) { started.current = true; runScan(startFile); } }, []);
  useEffect(() => { if (step === "review") note("list_shown"); }, [step]);
  useEffect(() => { if (err && step === "photo") note("scan_failed"); }, [err, step]);
  // BinTrove: after a few seconds the wait offers a way out, and it gives up by itself. A later answer is ignored.
  const runNo = useRef(0), slowTimer = useRef(null), limitTimer = useRef(null);
  const [slow, setSlow] = useState(false);
  const clearTimers = () => { clearTimeout(slowTimer.current); clearTimeout(limitTimer.current); };
  const endRun = () => { runNo.current++; clearTimers(); };
  useEffect(() => () => { if (IS_BINTROVE) endRun(); }, []);
  const stopScan = () => { note("scan_stopped"); endRun(); setImg(null); setStep("photo"); };
  const runScan = async (file) => {
    if (!file) return;
    const mine = ++runNo.current, gone = () => IS_BINTROVE && runNo.current !== mine;
    setErr(""); setPartial(false); setStep("loading");
    if (IS_BINTROVE) {
      setSlow(false); clearTimers();
      slowTimer.current = setTimeout(() => setSlow(true), 2000);
      limitTimer.current = setTimeout(() => { if (gone()) return; endRun(); logScanFailure(userId, "no_answer", "batch"); setImg(null); setErr("That took too long. Check your connection and try again."); setStep("photo"); }, 75000);
    }
    try {
      const url = await uploadPhoto(file, userId);
      if (gone()) return;
      if (!url) { clearTimers(); logScanFailure(userId, "photo_not_uploaded", "batch"); setErr(photoProblemText(false)); setStep("photo"); return; }
      setImg(url);
      const { data: { session } } = await SB.auth.getSession();
      const res = await fetch(`${SUPABASE_URL}/functions/v1/scan-item`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + (session?.access_token || "") },
        body: JSON.stringify({ url, mode: "batch", vertical, ...(IS_BINTROVE ? { org_id: userId } : {}), categories: cats.map(c => ({ id: c.id, label: c.label })), conditions: CONDS }),
      });
      const d = await res.json().catch(() => ({}));
      if (gone()) return;
      clearTimers();
      if (!res.ok || d.error) { if (!d.error) logScanFailure(userId, "http_" + res.status, "batch"); setErr(d.message || "The scan didn't work — try a clearer photo or add items manually."); setStep("photo"); return; }
      const list = (d.suggestions || []).map((s, i) => ({ ...s, key: i, qty: s.quantity || 1, keep: true, img: url, cropping: !!s.box }));
      if (!list.length) { setErr("Couldn't make out any items. Try a closer photo."); setStep("photo"); return; }
      setRows(list); setInfo({ used: d.used, limit: d.limit }); setPartial(!!d.partial); setStep("review");
      // Auto-crop each item out of the shelf photo so its picture shows just that item
      // (best-effort — falls back to the full photo, and the user can replace it per item).
      list.forEach(async (s, idx) => {
        if (!s.box) return;
        let cropped = null;
        try { const file = await cropToFile(url, s.box); if (file) cropped = await uploadPhoto(file, userId); } catch (e) {}
        setRows(p => p.map(r => r.key === idx ? { ...r, img: cropped || r.img, cropping: false } : r));
      });
    } catch (e) { if (gone()) return; clearTimers(); logScanFailure(userId, "no_answer", "batch"); setErr("The scan didn't work — try again or add items manually."); setStep("photo"); }
  };

  // Things saved without a bin can't be found by bin later. Say so where it's decided, but never block it.
  const askBin = IS_BINTROVE && step === "review" && binsLoaded && !binId && !(newBin || "").trim();
  // A new household has nothing to pick from, so the box for naming a bin is already open.
  useEffect(() => { if (IS_BINTROVE && step === "review" && binsLoaded && !bins.length) setNewBin(n => n === null ? "" : n); }, [step, binsLoaded, bins.length]);
  const nameOnly = first && binsLoaded && !bins.length; // nothing to pick from: one box, and Save makes the bin
  const binPicker = IS_BINTROVE ? (
    <div data-testid={askBin ? "bt-ask-bin" : undefined} style={{ background: askBin ? "#FFF3D6" : "#F3FBF9", border: askBin ? "2px solid #D99A1C" : "1px solid #BFE3DC", borderRadius: 12, padding: "12px 14px", marginBottom: 14 }}>
      <label htmlFor={nameOnly ? "bt-first-bin" : "bt-batch-bin"} style={{ display: "block", fontSize: first ? 15 : 13, fontWeight: 700, color: TEAL_D, marginBottom: 6 }}>{askBin ? "Which bin are these in? " + (bins.length ? "Pick" : "Name") + " one so you can find them later." : nameOnly ? "Name the bin:" : "Put these in:"}</label>
      {askBin && <div data-testid="bt-ask-any-place" style={{ fontSize: 13, color: "#6b4e00", margin: "-2px 0 8px" }}>(It can also be a room, a shelf or a closet.)</div>}
      {!nameOnly && <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <select id="bt-batch-bin" data-testid="bt-batch-bin" className="fs" style={{ flex: "1 1 160px" }} value={binId} onChange={e => { setBinId(e.target.value); setNewBin(null); }}>
          <option value="">{bins.length || !binsLoaded ? "Not in a bin yet" : "No bins yet"}</option>
          {bins.map(b => <option key={b.id} value={b.id}>📦 {b.name}{b.code ? " (" + b.code + ")" : ""}</option>)}
        </select>
        {newBin === null && <button type="button" className="btn btn-o btn-sm" data-testid="bt-batch-newbin" onClick={() => setNewBin("")}>+ New bin</button>}
      </div>}
      {newBin !== null && (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
          <input id={nameOnly ? "bt-first-bin" : undefined} className="fi" aria-label="New bin name" autoFocus={step !== "review" || bins.length > 0} style={{ flex: "1 1 160px" }} placeholder={first ? "e.g. Garage shelf" : "Bin name, e.g. Tree"} value={newBin}
            onChange={e => setNewBin(e.target.value)} onKeyDown={e => { if (e.key === "Enter" && !nameOnly) createBin(); }} />
          {!nameOnly && <><button type="button" className="btn btn-g btn-sm" onClick={createBin} disabled={!newBin.trim() || savingBin}>{savingBin ? "Saving…" : "Add bin"}</button>
          <button type="button" className="btn btn-o btn-sm" onClick={() => setNewBin(null)}>Cancel</button></>}
        </div>
      )}
    </div>
  ) : null;

  const updRow = (i, k, v) => setRows(p => p.map((r, idx) => idx === i ? { ...r, [k]: v } : r));
  const keptCount = rows.filter(r => r.keep).length;

  // Replace one item's photo (snap or choose) — e.g. when the auto-crop isn't tight.
  const retakePhoto = async (key, file) => {
    if (!file) return;
    setRows(p => p.map(r => r.key === key ? { ...r, cropping: true } : r));
    let u = null; try { u = await uploadPhoto(file, userId); } catch (e) {}
    setRows(p => p.map(r => r.key === key ? { ...r, img: u || r.img, cropping: false } : r));
  };

  const doneRef = useRef({ count: 0, name: "", bin: "", ids: [] }); // saved so far, across retries
  const [details, setDetails] = useState(!first); // the first list is just names; the rest can wait
  const close = () => { if (adding) return; if (step === "review" && !doneRef.current.count) note("list_closed"); if (doneRef.current.count && onDone) onDone(doneRef.current); else onClose(); };
  const addKept = async () => {
    if (adding || !keptCount) return;
    setAdding(true); setErr("");
    const done = doneRef.current, saved = new Set();
    let failed = false;
    try {
      let bin = IS_BINTROVE ? (bins.find(b => String(b.id) === String(binId)) || null) : null;
      // A bin name typed but not saved yet still counts. If it can't be made, keep the list.
      if (IS_BINTROVE && (newBin || "").trim()) {
        bin = await createBin();
        if (!bin) { setAdding(false); return; }
      }
      if (IS_BINTROVE) rememberBin(userId, bin ? bin.id : "");
      if (done.count && done.bin !== (bin ? bin.name : "")) done.mixed = true; // a retry into another bin
      done.bin = bin ? bin.name : "";
      for (const r of rows) {
        if (!r.keep || !r.name.trim()) continue;
        const row = await onAdd({
          ...(bin ? { location_id: bin.id, location: bin.name || "" } : {}),
          id: uid(), name: r.name.trim(), category: r.category, condition: r.condition,
          qty: parseInt(r.qty, 10) || 1, notes: r.notes || "", img: (r.img || img), images: (r.img || img) ? [r.img || img] : [],
          purchase_cost: (r.est_value != null ? r.est_value : ""), avail: "In Stock", mkt: "Not Listed",
          added: new Date().toISOString(), review_status: "approved",
        }, { stay: true });
        if (!row) { failed = true; break; }   // plan limit or save error: already explained once
        done.count++; done.name = r.name.trim(); if (row.id) done.ids.push(row.id); saved.add(r.key);
      }
    } catch (e) { failed = true; }
    setAdding(false);
    // Keep what wasn't saved on screen. The saved ones leave the list, so trying again can't add them twice.
    if (failed) {
      setRows(p => p.filter(r => !saved.has(r.key)));
      setErr((saved.size ? "Saved " + saved.size + ". " : "") + "The things below aren't saved yet. " + (!first ? "Try again, or close to leave them out." : done.count ? "Try again, or leave the rest out." : "Please try again."));
      return;
    }
    if (onDone) onDone(done);
  };

  // The first screen sits outside the page, so the menu never shows through while the page fades in.
  const place = el => first ? createPortal(el, document.body) : el;
  return place(
    <div style={first ? { ...overlay, zIndex: 400, background: "#F6FAF9", padding: "20px 14px 40px" } : overlay} onClick={e => !first && e.target === e.currentTarget && close()}>
      <div style={first ? { ...sheet, maxWidth: 480, boxShadow: "0 4px 24px rgba(10,60,56,.1)" } : sheet}>
        {first ? <div style={{ textAlign: "center", padding: "18px 0 0", fontWeight: 800, fontSize: 18, color: TEAL }}>BinTrove</div> : <div style={head}>
          <div style={{ fontWeight: 800, fontSize: 17, color: TEAL_D }}>📷 Scan several items</div>
          <button onClick={close} style={{ background: "none", border: "none", fontSize: 22, color: MUT, cursor: "pointer", lineHeight: 1 }}>×</button>
        </div>}
        <div style={body}>
          {step === "photo" && first && <FirstPhotoStart orgId={userId} email={email} fresh={fresh} binName={fresh ? bins.find(b => String(b.id) === String(binId))?.name : null} err={err} onFile={runScan} onType={onType} onLeave={close} />}
          {step === "photo" && !first && (
            <div>
              <p style={{ fontSize: 14, color: MUT, lineHeight: 1.6, marginTop: 0 }}>{IS_BINTROVE
                ? "Pick a bin, then take one photo of what's going in it. Spread things out a little so each one shows. You check the list before anything is saved. One photo uses one scan."
                : "Take one photo of several things at once — a shelf, a drawer, a rack of costumes, a pile of props. It lists each item it sees and you pick what to add. One photo uses one scan."}</p>
              {binPicker}
              {err && <div style={{ background: "#fff4f4", border: "1px solid #e0a0a0", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "#8a2a2a", marginBottom: 12 }}>{err}</div>}
              {IS_BINTROVE ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-g" onClick={() => fileRef.current && fileRef.current.click()}>📸 Take a photo</button>
                  <button className="btn btn-o" data-testid="bt-batch-choose" onClick={() => pickRef.current && pickRef.current.click()}>🖼 Choose a photo</button>
                  {/* no "capture" here: with it, phones open the camera and skip the photo library */}
                  <input ref={pickRef} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files && e.target.files[0]; runScan(f); e.target.value = ""; }} />
                </div>
              ) : <button className="btn btn-g" onClick={() => fileRef.current && fileRef.current.click()}>📸 Take / choose photo</button>}
              <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={e => runScan(e.target.files && e.target.files[0])} />
            </div>
          )}
          {step === "loading" && (
            <div style={{ textAlign: "center", padding: "30px 0", color: MUT }}>
              {img && <img src={img} alt="" style={{ maxWidth: 220, borderRadius: 10, marginBottom: 14, display: "block", margin: "0 auto 14px" }} />}
              <div>{first ? "Looking at your photo. This takes a few seconds…" : "Identifying everything in the photo…"}</div>
              {IS_BINTROVE && slow && <button type="button" className="btn btn-o" data-testid="bt-scan-stop" style={{ marginTop: 18 }} onClick={stopScan}>Stop and go back</button>}
            </div>
          )}
          {step === "review" && (
            <div>
              <div style={{ display: "flex", gap: 12, marginBottom: 14, alignItems: "flex-start" }}>
                {img && <img src={img} alt="" style={{ width: 92, height: 92, objectFit: "cover", borderRadius: 10, flexShrink: 0 }} />}
                <div style={{ fontSize: 13, color: TEAL_D }}>
                  <b>Found {rows.length} item{rows.length !== 1 ? "s" : ""}.</b> {first ? "Uncheck anything you don't want. Tap a name to fix it." : "Uncheck anything you don't want, edit the rest, then add them. Values are estimates."}
                  {!first && info && info.limit != null && <div style={{ color: MUT, marginTop: 4 }}>{Math.max(0, info.limit - info.used)} scans left this period.</div>}
                </div>
              </div>
              {IS_BINTROVE && !partial && <div data-testid="bt-batch-missing" style={{ fontSize: 13, color: MUT, marginBottom: 12 }}>Anything missing? Add these, then take another photo.</div>}
              {partial && <div data-testid="bt-batch-partial" style={{ background: "#FFF8E8", border: "1px solid #E5C77A", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "#6b4e00", marginBottom: 12 }}>That's a full photo, so some things may be missing from this list. Add these, then take another photo of anything left out.</div>}
              {!first && binPicker}
              {err && <div role="alert" style={{ background: "#fff4f4", border: "1px solid #e0a0a0", borderRadius: 8, padding: "10px 12px", fontSize: 13, color: "#8a2a2a", marginBottom: 12 }}>{err}</div>}
              <div style={{ maxHeight: first ? undefined : 360, overflowY: "auto", border: "1px solid " + LINE, borderRadius: 10 }}>
                {rows.map((r, i) => (
                  <div key={r.key} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "10px 12px", borderBottom: i < rows.length - 1 ? "1px solid " + LINE : "none", opacity: r.keep ? 1 : .5 }}>
                    <input type="checkbox" checked={r.keep} onChange={e => updRow(i, "keep", e.target.checked)} aria-label={IS_BINTROVE ? "Keep " + r.name : undefined} style={first ? { width: 24, height: 24, flexShrink: 0, alignSelf: "center" } : { width: 18, height: 18, flexShrink: 0, marginTop: 4 }} />
                    <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 3 }}>
                      <div style={{ width: 54, height: 54, borderRadius: 8, overflow: "hidden", background: "#f3f0e8", display: "flex", alignItems: "center", justifyContent: "center", border: "1px solid " + LINE }}>
                        {r.cropping ? <span style={{ fontSize: 10, color: MUT }}>…</span>
                          : (r.img ? <img src={r.img} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <span style={{ fontSize: 18 }}>🖼</span>)}
                      </div>
                      {details && <label style={{ fontSize: 10, color: TEAL, cursor: "pointer", fontWeight: 700 }}>
                        Replace
                        <input type="file" accept="image/*" capture="environment" hidden onChange={e => { retakePhoto(r.key, e.target.files && e.target.files[0]); e.target.value = ""; }} />
                      </label>}
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6, ...(first && !details ? { alignSelf: "center" } : {}) }}>
                      <input className="fi" value={r.name} onChange={e => updRow(i, "name", e.target.value)} placeholder="Item name" style={{ fontWeight: 600 }} />
                      {details && <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <select className="fs" value={r.category} onChange={e => updRow(i, "category", e.target.value)} style={{ flex: "1 1 130px" }}>
                          {cats.map(c => <option key={c.id} value={c.id}>{c.icon} {c.label}</option>)}
                        </select>
                        <select className="fs" value={r.condition} onChange={e => updRow(i, "condition", e.target.value)} style={{ width: 110 }}>
                          {CONDS.map(c => <option key={c}>{c}</option>)}
                        </select>
                        <input className="fi" type="number" min="1" value={r.qty} onChange={e => updRow(i, "qty", e.target.value)} title="Quantity" style={{ width: 62 }} />
                        <input className="fi" type="number" min="0" value={r.est_value == null ? "" : r.est_value} onChange={e => updRow(i, "est_value", e.target.value === "" ? null : Number(e.target.value))} placeholder="$ value" style={{ width: 90 }} />
                      </div>}
                      {details && <input className="fi" value={r.notes || ""} onChange={e => updRow(i, "notes", e.target.value)} placeholder="Notes (color, size, material…)" style={{ fontSize: 13 }} />}
                    </div>
                  </div>
                ))}
              </div>
              {first ? <>
                {!details && <button type="button" onClick={() => setDetails(true)} style={{ background: "none", border: "none", padding: "11px 4px", color: TEAL_D, fontFamily: "inherit", fontSize: 13.5, fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}>Show categories, amounts and values</button>}
                <div style={{ marginTop: details ? 14 : 4 }}>{binPicker}</div>
                <button type="button" data-testid="bt-first-save" style={{ ...bigButton, opacity: adding || savingBin || !keptCount ? .6 : 1 }} onClick={addKept} disabled={adding || savingBin || !keptCount}>{adding ? "Saving…" : "Save " + keptCount + " item" + (keptCount !== 1 ? "s" : "") + (askBin ? " without a bin" : "")}</button>
                <div style={{ textAlign: "center" }}><button type="button" data-testid="bt-first-again" disabled={adding} onClick={() => { if (doneRef.current.count) { close(); return; } note("list_closed"); setErr(""); setRows([]); setImg(null); setStep("photo"); }} style={{ background: "none", border: "none", padding: "13px 8px", color: MUT, fontFamily: "inherit", fontSize: 14, fontWeight: 600, textDecoration: "underline", cursor: "pointer" }}>{doneRef.current.count ? "Leave the rest out" : "Start again with another photo"}</button></div>
              </> : <div style={{ display: "flex", gap: 10, marginTop: 16, justifyContent: "flex-end" }}>
                <button className="btn btn-o" onClick={close} disabled={adding}>Cancel</button>
                <button className="btn btn-g" onClick={addKept} disabled={adding || savingBin || !keptCount}>{adding ? "Adding…" : "Add " + keptCount + " item" + (keptCount !== 1 ? "s" : "") + (askBin ? " without a bin" : "")}</button>
              </div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

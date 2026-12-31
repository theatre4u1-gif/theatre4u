import React, { useState, useEffect, useSyncExternalStore } from "react";
import { someRowsMissing } from "./load-all.js";
import { Ic } from "./icons.jsx";
import { fbShare } from "./helpers.js";
import { getCatGfx } from "../lib/verticals.js";
import { VERTICAL_BG_GRAD, usp } from "../lib/backgrounds.js";
import { LOGO_ICON, APP_NAME, APP_EMAIL } from "./config.js";

// ── Logo Components — simple, reliable image mark ────────────────────────────
export const LogoMarkDark = ({size=44}) => (
  <div style={{width:size,height:size,borderRadius:Math.round(size*0.24),background:"linear-gradient(135deg,#f7f1e6,#ece0cf)",border:"1px solid rgba(232,184,93,.45)",boxShadow:"0 2px 6px rgba(0,0,0,.28)",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
    <img src={LOGO_ICON} alt={APP_NAME} width={Math.round(size*0.8)} height={Math.round(size*0.8)} style={{objectFit:"contain",display:"block"}}/>
  </div>
);
export const LogoMarkLight = ({size=40}) => (
  <img src={LOGO_ICON} alt={APP_NAME} width={size} height={size} style={{flexShrink:0,objectFit:"contain",display:"block"}}/>
);

// Shared UI primitives — extracted from App.jsx
// Shown once any list fails to load in full, and stays until the page is reloaded.
export function ItemsShortNotice(){
  if(!useSyncExternalStore(someRowsMissing.subscribe,someRowsMissing.get)) return null;
  return <div data-testid="items-short" role="alert" style={{background:"rgba(212,168,67,.14)",border:"1px solid rgba(212,168,67,.45)",borderRadius:10,margin:"16px 24px 0",padding:"12px 18px",display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>
    <div style={{flex:"1 1 240px",fontSize:13.5,lineHeight:1.5}}><strong>Some items didn't load.</strong> Nothing is lost, but totals, lists, reports and labels may be missing items until you reload.</div>
    <button className="btn btn-g btn-sm" onClick={()=>window.location.reload()}>Reload</button>
  </div>;
}
// Long lists hold every item but draw 200 at a time, so a program with thousands stays quick.
// `resetKey` is whatever the list is filtered by: a new search starts from the top again.
export function useShowMore(resetKey, step=200){
  const [st,setSt]=useState({key:resetKey,n:step});
  const n=st.key===resetKey?st.n:step;
  return [n,()=>setSt({key:resetKey,n:n+step})];
}
export function ShowMore({shown,total,onMore}){
  if(total<=shown) return null;
  return <div style={{padding:16,textAlign:"center"}}>
    <button type="button" className="btn btn-o" onClick={onMore}>Show more ({(total-shown).toLocaleString()} left)</button>
  </div>;
}
export function Pager({total,page,per,onPage}){
  const pages=Math.ceil(total/per);if(pages<=1)return null;
  const s=Math.max(1,page-2),e=Math.min(pages,page+2),nums=[];
  for(let i=s;i<=e;i++)nums.push(i);
  return(
    <div className="pgn">
      <button disabled={page<=1} onClick={()=>onPage(page-1)}>‹</button>
      {s>1&&<><button onClick={()=>onPage(1)}>1</button><span style={{color:"var(--faint)"}}>…</span></>}
      {nums.map(n=><button key={n} className={n===page?"on":""} onClick={()=>onPage(n)}>{n}</button>)}
      {e<pages&&<><span style={{color:"var(--faint)"}}>…</span><button onClick={()=>onPage(pages)}>{pages}</button></>}
      <button disabled={page>=pages} onClick={()=>onPage(page+1)}>›</button>
    </div>
  );
}

export function Modal({title,onClose,children,footer}){
  useEffect(()=>{const h=e=>e.key==="Escape"&&onClose();window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h)},[onClose]);
  return(
    <div className="overlay" onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div className="modal" onClick={e=>e.stopPropagation()}>
        <div className="modal-hd"><h2>{title}</h2><button className="ico-btn" aria-label="Close" onClick={onClose}>{Ic.x}</button></div>
        <div className="modal-bd">{children}</div>
        {footer&&<div className="modal-ft">{footer}</div>}
      </div>
    </div>
  );
}

export function FbShareBtn({ url, text, label="Share on Facebook", compact=false, style={} }) {
  const [shared, setShared] = useState(false);
  const handle = (e) => {
    e.stopPropagation();
    fbShare(url, text);
    setShared(true);
    setTimeout(() => setShared(false), 3000);
  };
  return (
    <button onClick={handle} title="Share on Facebook"
      style={{ display:"inline-flex", alignItems:"center", gap:5,
        padding: compact ? "3px 9px" : "5px 12px",
        borderRadius:6, border:"1px solid rgba(24,119,242,.35)",
        background: shared ? "rgba(24,119,242,.2)" : "rgba(24,119,242,.08)",
        color: shared ? "#fff" : "#4285f4",
        fontSize:12, fontWeight:700, cursor:"pointer",
        fontFamily:"inherit", flexShrink:0, transition:"all .15s", ...style }}>
      {shared ? "✓ Shared!" : (<>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor">
          <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
        </svg>
        {compact ? "Share" : label}
      </>)}
    </button>
  );
}

export function HeroImg({ vertical, photoId, w, h, alt="", className, loading="lazy" }){
  const grad = VERTICAL_BG_GRAD[vertical];
  if (grad) return <div aria-hidden="true" className={className} style={{width:"100%",height:"100%",background:grad}}/>;
  return <img src={usp(photoId,w,h)} alt={alt} className={className} loading={loading}/>;
}

export function CatCard({catId,label,icon,width=300,height=160,children,vertical="theatre"}){
  const g=getCatGfx(vertical,catId);
  return(
    <div style={{width,height,background:g.grad,borderRadius:8,position:"relative",overflow:"hidden",display:"flex",alignItems:"flex-end"}}>
      <div style={{position:"absolute",inset:0,display:"flex",alignItems:"center",justifyContent:"center",fontSize:Math.round(height*0.38),opacity:.25,userSelect:"none"}}>{g.icon}</div>
      <div style={{position:"relative",zIndex:1,width:"100%"}}>{children}</div>
    </div>
  );
}

export function CatThumb({catId,size=56,vertical="theatre"}){
  const g=getCatGfx(vertical,catId);
  return(
    <div style={{width:size,height:size,background:g.grad,borderRadius:6,display:"flex",alignItems:"center",justifyContent:"center",fontSize:Math.round(size*0.44),flexShrink:0}}>
      {g.icon}
    </div>
  );
}

export function LegalModal({title, onClose, children}){
  useEffect(()=>{const h=e=>e.key==="Escape"&&onClose();window.addEventListener("keydown",h);return()=>window.removeEventListener("keydown",h)},[onClose]);
  return(
    <div style={{position:"fixed",inset:0,background:"rgba(0,0,0,.85)",zIndex:9999,display:"flex",alignItems:"center",justifyContent:"center",padding:16}} onClick={e=>e.target===e.currentTarget&&onClose()}>
      <div style={{background:"var(--cream)",border:"1px solid var(--border)",borderRadius:14,width:"100%",maxWidth:680,maxHeight:"88vh",display:"flex",flexDirection:"column",boxShadow:"0 8px 48px rgba(0,0,0,.6)"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"16px 20px",borderBottom:"1px solid var(--border)",background:"var(--parch)"}}>
          <h2 style={{fontFamily:"'Playfair Display','Georgia',serif",fontSize:18,color:"var(--brand-burgundy)"}}>{title}</h2>
          <button onClick={onClose} style={{background:"none",border:"1px solid var(--border)",borderRadius:6,color:"var(--muted)",cursor:"pointer",padding:"4px 8px",fontSize:13}}>✕ Close</button>
        </div>
        <div style={{padding:"20px 24px",overflowY:"auto",flex:1,color:"var(--text)",fontSize:13.5,lineHeight:1.75}}>
          {children}
        </div>
      </div>
    </div>
  );
}

// App-wide error boundary (fallback screen on a render crash). Moved from App.jsx.
export class ErrorBoundary extends React.Component {
  constructor(p){super(p);this.state={err:null,info:null};}
  static getDerivedStateFromError(e){return{err:e};}
  componentDidCatch(e,info){console.error("App crashed:",e,info);}
  render(){
    if(this.state.err)return(
      <div style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",
        height:"100vh",gap:20,padding:40,textAlign:"center",background:"var(--bg,#0d0b11)",color:"var(--t1,#ede8df)"}}>
        <div style={{fontSize:52}}>🎭</div>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,color:"var(--gold,#d4a843)"}}>
          Something went wrong
        </div>
        <div style={{fontSize:13,color:"var(--t3,#9b93a8)",maxWidth:360,lineHeight:1.7}}>
          {this.state.err?.message||"An unexpected error occurred. This has been noted."}
        </div>
        <button onClick={()=>window.location.reload()}
          style={{background:"linear-gradient(135deg,#d4a843,#a37f2c)",border:"none",color:"#1a1200",
            padding:"10px 24px",borderRadius:8,fontWeight:700,fontSize:14,cursor:"pointer",fontFamily:"inherit"}}>
          Reload App
        </button>
        <a href={"mailto:"+APP_EMAIL} style={{fontSize:12,color:"var(--t3,#9b93a8)"}}>
          Contact support
        </a>
      </div>
    );
    return this.props.children;
  }
}

// signup-notify v11
// v11: fixed duplicate admin/welcome emails. The DB trigger and the client both call this on
// every director signup; the old "read notified, then send, then set notified" dedup was a
// check-then-act race (both callers saw notified=false and both sent). Dedup is now an atomic
// claim: only the caller that flips the row false->true (or inserts it already-claimed) sends;
// the other skips. On send failure the claim is released so the 5-minute sweep still retries.
// Sends admin alert + welcome email for directors
// Sends "You're in" team email for team members — no org created, no sequence
// v9: the team "You're in" email is now brand/door aware (Theatre4u vs ArtsTracker).
// v12 (proposed, 2026-12-03): caller authorization. Only the signup trigger / 5-minute sweep
//   (x-internal-secret from Vault) or a signed-in user acting on their own org/membership is
//   served; anonymous calls get 401. Team "You're in" emails go only to the signed-in member,
//   with org name/role/brand read from the database, and are sent once per member+org.
import{createClient}from'https://esm.sh/@supabase/supabase-js@2';
import{identifyCaller,mayNotifyForOrg,directorLookup,resolveTeamTarget}from'./handler.ts';

const CORS={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type'};
const NOTIFY_EMAIL='theatre4u1@gmail.com';
const SKIP_EMAILS=['hello@theatre4u.org','rzick@hbuhsd.edu','theatre4u1@gmail.com','rzickjr@gmail.com'];

// Brand by vertical/door: non-theatre programs = ArtsTracker; theatre follows signup_domain.
// Defaults to Theatre4u when nothing is passed, so older callers keep working.
type Brand={name:string;site:string;host:string;from:string;reply:string;emoji:string;exchange:string;teamWord:string};
// NOTE on from-addresses: bintrove.com is verified in Resend, so BinTrove sends from its own
// domain. artstracker.org is NOT yet verified in Resend, so ArtsTracker still sends via the
// verified theatre4u.org domain but with the "ArtsTracker" display name + artstracker.org reply-to.
// Once artstracker.org verifies, switch its from to hello@artstracker.org.
const BRANDS:Record<string,Brand>={
  theatre4u:  {name:'Theatre4u',  site:'https://theatre4u.org',  host:'theatre4u.org',  from:'Theatre4u <hello@theatre4u.org>',  reply:'hello@theatre4u.org',  emoji:'&#x1F3AD;',exchange:'Backstage Exchange',teamWord:'backstage team'},
  artstracker:{name:'ArtsTracker',site:'https://artstracker.org',host:'artstracker.org',from:'ArtsTracker <hello@theatre4u.org>',reply:'hello@artstracker.org',emoji:'&#x1F3A8;',exchange:'The Exchange',      teamWord:'team'},
  bintrove:   {name:'BinTrove',   site:'https://bintrove.com',   host:'bintrove.com',   from:'BinTrove <hello@bintrove.com>',    reply:'hello@bintrove.com',  emoji:'&#x1F4E6;',exchange:'The Exchange',      teamWord:'team'},
};
const brandFor=(d?:string,v?:string):Brand=>
  (v==='home') ? BRANDS.bintrove
  : ((v||'theatre')!=='theatre') ? BRANDS.artstracker
  : ((d||'').includes('artstracker') ? BRANDS.artstracker : BRANDS.theatre4u);

// Which brand door did this signup come through? (BinTrove = home; else arts by vertical/domain.)
function platformOf(org:any):string{
  if(org?.vertical==='home'||org?.org_type==='home'||org?.kind==='home') return 'BinTrove';
  if((org?.vertical&&org.vertical!=='theatre')) return 'ArtsTracker';
  if(String(org?.signup_domain||'').includes('artstracker')) return 'ArtsTracker';
  return 'Theatre4u';
}
const PLAT_EMOJI:Record<string,string>={BinTrove:'&#x1F4E6;',ArtsTracker:'&#x1F3A8;',Theatre4u:'&#x1F3AD;'};
// Admin-alert sender, branded per platform so Bob's "new signup" alert comes from the right brand.
// ArtsTracker uses the verified theatre4u.org domain until artstracker.org verifies in Resend.
const PLAT_FROM:Record<string,string>={
  BinTrove:'BinTrove Alerts <hello@bintrove.com>',
  ArtsTracker:'ArtsTracker Alerts <hello@theatre4u.org>',
  Theatre4u:'Theatre4u Alerts <hello@theatre4u.org>',
};
const adminFrom=(org:any):string=>PLAT_FROM[platformOf(org)]||PLAT_FROM.Theatre4u;

function adminHtml(org:any,stats:any,isTeamMember=false):string{
  const t=new Date(org.created_at||new Date()).toLocaleString('en-US',{timeZone:'America/Los_Angeles',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  const platform=platformOf(org);
  const pemoji=PLAT_EMOJI[platform]||'&#x1F3AD;';
  const orgType=org.org_type?String(org.org_type).replace(/^./,(c:string)=>c.toUpperCase()):'&mdash;';
  const badge=isTeamMember?'<span style="background:#42a5f522;color:#42a5f5;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:700">TEAM MEMBER</span>':'<span style="background:#d4a84322;color:#d4a843;padding:2px 8px;border-radius:4px;font-size:12px;font-weight:700">NEW SIGNUP</span>';
  return`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:#f5f0e8;font-family:Arial,sans-serif"><div style="max-width:540px;margin:0 auto;background:#fff"><div style="background:#1a1200;padding:18px 24px"><span style="font-family:Georgia,serif;font-size:20px;font-weight:700;color:#d4a843">${pemoji} ${platform} New Signup</span></div><div style="padding:22px 24px"><h2 style="font-family:Georgia,serif;font-size:19px;color:#1a1200;margin:0 0 8px">New signup ${badge}</h2><table cellpadding="6" cellspacing="0" style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:16px"><tr style="background:#f5f0e8"><td style="color:#666;width:90px;padding:7px 10px">Platform</td><td style="font-weight:700;padding:7px 10px">${pemoji} ${platform}</td></tr><tr><td style="color:#666;padding:7px 10px">Type</td><td style="padding:7px 10px">${orgType}</td></tr><tr style="background:#f5f0e8"><td style="color:#666;padding:7px 10px">Name</td><td style="font-weight:700;padding:7px 10px">${org.name||'&mdash;'}</td></tr><tr><td style="color:#666;padding:7px 10px">Email</td><td style="padding:7px 10px"><a href="mailto:${org.email}" style="color:#8b6914">${org.email}</a></td></tr><tr style="background:#f5f0e8"><td style="color:#666;padding:7px 10px">Signed up</td><td style="padding:7px 10px">${t} PT</td></tr></table><div style="background:#f5f0e8;border-radius:8px;padding:12px 14px;font-size:13px;color:#555;margin-bottom:16px">&#x1F3AB; ${stats.total_orgs} accounts &nbsp;&middot;&nbsp; &#x1F4E6; ${stats.total_items} items</div></div><div style="padding:10px 24px;border-top:1px solid #e8e0d0;text-align:center;font-size:11px;color:#aaa">Artstracker LLC</div></div></body></html>`;
}

function teamWelcomeHtml(orgName:string,role:string,B:Brand):string{
  const roleLabel=role==='stage_manager'?'Stage Manager':role==='co_director'?'Co-Director':role==='crew'?'Crew':role==='house'?'House':'Team Member';
  const roleDesc=role==='co_director'?'Full access, the same as the director. You can add, edit, and manage everything in the program.':role==='stage_manager'?`You can add and edit inventory items, access the Funding Tracker, ${B.exchange}, and Community Board.`:role==='crew'?'You can add and edit items and upload photos to the inventory.':'You can view and search the program\'s inventory.';
  return`<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:#f5f0e8;font-family:Arial,sans-serif"><div style="max-width:520px;margin:0 auto;background:#fff"><div style="background:#1a1200;padding:20px 28px;text-align:center"><span style="font-size:36px">${B.emoji}</span><div style="font-family:Georgia,serif;font-size:22px;font-weight:700;color:#d4a843;margin-top:6px">${B.name}</div></div><div style="padding:28px"><h2 style="font-family:Georgia,serif;color:#1a1200;font-size:22px;margin:0 0 10px">You’re in!</h2><p style="color:#444;font-size:15px;line-height:1.7;margin:0 0 18px">You’ve been added to <strong>${orgName}</strong>’s ${B.teamWord} as <strong>${roleLabel}</strong>.</p><div style="background:#f5f0e8;border-radius:8px;padding:14px;font-size:13px;color:#666;margin-bottom:22px;line-height:1.6"><strong>Your access:</strong> ${roleDesc}</div><div style="text-align:center;margin-bottom:24px"><a href="${B.site}" style="display:inline-block;background:#d4a843;color:#1a0f00;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:700;font-size:15px">Open ${B.name} →</a></div><p style="color:#888;font-size:13px;line-height:1.6">Sign in with the email and password you used to join. You’ll see ${orgName}’s inventory when you log in.</p></div><div style="padding:12px 24px;border-top:1px solid #e8e0d0;text-align:center;font-size:11px;color:#aaa">${B.name} · Artstracker LLC · <a href="mailto:${B.reply}" style="color:#aaa">${B.reply}</a></div></div></body></html>`;
}

Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS') return new Response(null,{status:200,headers:CORS});
  const KEY=Deno.env.get('RESEND_API_KEY');
  const SVC=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const BASE=Deno.env.get('SUPABASE_URL')!;
  const SB=createClient(BASE,SVC);

  try{
    const J=(b:unknown,status=200)=>new Response(JSON.stringify(b),{status,headers:{...CORS,'Content-Type':'application/json'}});
    const caller=await identifyCaller(req,{
      internalSecret:Deno.env.get('INTERNAL_HOOK_SECRET'),
      getUser:async(tok)=>{const{data,error}=await SB.auth.getUser(tok);return error||!data?.user?null:{id:data.user.id,email:data.user.email??null};},
    });
    if(!caller) return J({error:'unauthorized'},401);
    const body=await req.json().catch(()=>({}));
    const{is_team_member}=body;
    if(!KEY) return J({error:'email provider not configured'},500);

    // ── TEAM MEMBER PATH ────────────────────────────────────────────────
    // Team members don't create an org — just send them the "you're in" email
    if(is_team_member){
      const T=await resolveTeamTarget(caller,body,async(uid)=>{
        const{data:m}=await SB.from('org_members').select('org_id,role,vertical').eq('user_id',uid).order('joined_at',{ascending:false}).limit(1).maybeSingle();
        if(!m) return null;
        const{data:o}=await SB.from('orgs').select('name,signup_domain,vertical').eq('id',m.org_id).maybeSingle();
        return{org_id:m.org_id,role:m.role,org_name:o?.name??null,signup_domain:o?.signup_domain??null,vertical:o?.vertical??m.vertical??null};
      });
      if(!T.ok) return J({error:T.error},T.status);
      const toEmail=T.to;
      if(!toEmail||SKIP_EMAILS.includes(toEmail.toLowerCase())){
        return J({ok:true,skipped:'internal'});
      }
      // Send once per recipient (atomic: primary-key conflict on recipient means it was already sent).
      const{error:dupErr}=await SB.from('team_welcome_log').insert({recipient:toEmail.toLowerCase(),org_key:T.orgId||T.orgName||'unknown'});
      if(dupErr) return J({ok:true,skipped:'already welcomed'});
      const team_signup_domain=T.signup_domain, team_vertical=T.vertical;
      const B=brandFor(team_signup_domain,team_vertical);
      const orgName=T.orgName||(B===BRANDS.artstracker?'your program':'your theatre program');
      const role=T.role;

      // Send you're-in email to team member (door-aware brand)
      const teamRes=await fetch('https://api.resend.com/emails',{
        method:'POST',
        headers:{'Authorization':`Bearer ${KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify({
          from:B.from,
          reply_to:B.reply,
          to:[toEmail],
          subject:`You're in: ${orgName} on ${B.name}`,
          html:teamWelcomeHtml(orgName,role,B),
        }),
      });
      console.log('Team welcome email:',teamRes.status,'to',toEmail);

      // Admin alert (smaller, tagged as team member)
      await fetch('https://api.resend.com/emails',{
        method:'POST',
        headers:{'Authorization':`Bearer ${KEY}`,'Content-Type':'application/json'},
        body:JSON.stringify({
          from:adminFrom({vertical:team_vertical,signup_domain:team_signup_domain}),
          to:[NOTIFY_EMAIL],
          subject:`Team member joined: ${toEmail} → ${orgName}`,
          html:adminHtml({name:orgName,email:toEmail,created_at:new Date().toISOString()},{total_orgs:0,total_items:0},true),
        }),
      });

      return new Response(JSON.stringify({ok:true,team_member:true}),{headers:{...CORS,'Content-Type':'application/json'}});
    }

    // ── DIRECTOR PATH ─────────────────────────────────────────────────────
    const look=directorLookup(caller,body);
    if(!look) return J({error:'org_id required'},400);
    let org:any=null;
    if(look.org_id){const{data}=await SB.from('orgs').select('*').eq('id',look.org_id).maybeSingle();org=data;}
    if(!org&&look.org_email){const{data}=await SB.from('orgs').select('*').eq('email',look.org_email).maybeSingle();org=data;}
    if(!org) return J({error:'org not found'},404);
    if(!mayNotifyForOrg(caller,org)) return J({error:'forbidden'},403);

    // Atomic dedup claim — the DB trigger and the client both hit this on every signup.
    // 1) Try to flip an existing unnotified row false->true. A conditional UPDATE is atomic,
    //    so of two concurrent callers only one gets a row back.
    const SKIP_RESP=()=>new Response(JSON.stringify({ok:true,skipped:'already notified'}),{headers:{...CORS,'Content-Type':'application/json'}});
    const nowIso=new Date().toISOString();
    const{data:claimRow}=await SB.from('signup_notifications')
      .update({notified:true,notified_at:nowIso,org_name:org.name,org_email:org.email,plan:org.plan})
      .eq('org_id',org.id).eq('notified',false)
      .select('id').maybeSingle();
    if(!claimRow){
      // No unnotified row was claimed: either it's already notified, or no row exists yet.
      const{data:existing}=await SB.from('signup_notifications').select('id').eq('org_id',org.id).maybeSingle();
      if(existing) return SKIP_RESP();                   // already notified (or just claimed by the other caller)
      // No row yet — insert it already-claimed. org_id is unique, so a concurrent insert loses and we skip.
      const{error:insErr}=await SB.from('signup_notifications')
        .insert({org_id:org.id,org_name:org.name,org_email:org.email,plan:org.plan,notified:true,notified_at:nowIso});
      if(insErr) return SKIP_RESP();
    }
    // We own the claim from here on; only one caller reaches the sends below.

    // Count only real programs: exclude test/internal accounts and closed/deleted orgs, plus the
    // known duplicate Coppell student orgs (the id list is temporary — remove it after the dedup
    // cleanup). HBUHSD comped programs are intentionally included.
    const realOrgs=(q:any)=>q
      .not('account_status','in','(closed,deleted)')
      .not('email','ilike','%theatre4u1%')
      .not('email','ilike','rzickjr%')
      .not('email','ilike','%@theatre4u.or%')
      .neq('email','hello@theatre4u.org')
      .not('id','in','(5250f74c-2fea-41c4-a3f6-26fce7609ec9,79532e97-f7a4-43ce-81ee-e4416a427549,474ed94b-22d0-4921-ba46-0c6136ec1b50,2727d45f-ae9b-4140-95fd-744482e22f33)');
    const[{count:totalOrgs},{count:paidOrgs},{count:totalItems}]=await Promise.all([
      realOrgs(SB.from('orgs').select('*',{count:'exact',head:true})),
      realOrgs(SB.from('orgs').select('*',{count:'exact',head:true}).in('plan',['pro','district','district_m','district_l'])),
      SB.from('items').select('*',{count:'exact',head:true}),
    ]);
    const stats={total_orgs:totalOrgs||0,paid_orgs:paidOrgs||0,total_items:totalItems||0};

    // Admin notification. A malformed org.email used to be passed straight through as
    // reply_to, which Resend rejects with a 422 — the admin alert then failed, notified
    // stayed false, and the 5-minute sweep retried that row forever (one typo'd test
    // signup burned ~576 calls a day for weeks). Only set reply_to when the address is
    // plausibly valid, so the admin still gets told about the bad signup.
    const validEmail=(e?:string|null)=>!!e&&/^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$/.test(e);
    const replyOk=validEmail(org.email);
    const adminRes=await fetch('https://api.resend.com/emails',{
      method:'POST',
      headers:{'Authorization':`Bearer ${KEY}`,'Content-Type':'application/json'},
      body:JSON.stringify({from:adminFrom(org),...(replyOk?{reply_to:org.email}:{}),to:[NOTIFY_EMAIL],
        subject:`New ${platformOf(org)} signup: ${org.name||org.email}${replyOk?'':' (invalid email)'}`,html:adminHtml(org,stats,false)}),
    });
    console.log('Admin email:',adminRes.status);

    // Welcome sequence #1 for directors only — skipped for unmailable addresses
    if(replyOk&&!SKIP_EMAILS.includes(org.email?.toLowerCase())){
      const seqRes=await fetch(`${BASE}/functions/v1/send-sequence-email`,{
        method:'POST',
        headers:{'Authorization':`Bearer ${SVC}`,'Content-Type':'application/json'},
        body:JSON.stringify({org_id:org.id,email_num:1}),
      });
      const seqBody=await seqRes.json().catch(()=>({}));
      // A failed welcome is tracked as 'failed' in email_sequence and retried by the scheduler.
      if(!seqRes.ok) console.error('Welcome email #1 failed:',seqRes.status,JSON.stringify(seqBody));
      else console.log('Welcome email #1:',JSON.stringify(seqBody));
    }

    // Row is already claimed (notified=true) from the dedup step above. If the admin alert
    // failed, release the claim so the 5-minute sweep retries this signup later.
    if(!adminRes.ok){
      await SB.from('signup_notifications').update({notified:false}).eq('org_id',org.id);
    }

    return new Response(JSON.stringify({ok:true}),{headers:{...CORS,'Content-Type':'application/json'}});
  }catch(e){
    console.error(String(e));
    return new Response(JSON.stringify({error:String(e)}),{status:500,headers:{...CORS,'Content-Type':'application/json'}});
  }
});

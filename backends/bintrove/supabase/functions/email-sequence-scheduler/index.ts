// email-sequence-scheduler v5 (proposed, 2026-12-03). Logic and change notes: handler.ts.
// Deploy with verify_jwt=false: authentication is the mandatory x-internal-secret check in
// handler.ts (fails closed when INTERNAL_CRON_SECRET is unset or shorter than 32 characters).
import{createClient}from'https://esm.sh/@supabase/supabase-js@2';
import{handleSchedulerRequest,mailable,parsePolicy,parseMonthlyEnabled}from'./handler.ts';

const URL_=Deno.env.get('SUPABASE_URL')!;
const SVC=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const SEQ=`${URL_}/functions/v1/send-sequence-email`;
const ORG_COLS='id,name,email,created_at,email_opt_out,account_status,deleted_at';

const post=async(body:object)=>{
  const r=await fetch(SEQ,{method:'POST',headers:{'Authorization':`Bearer ${SVC}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
  const d=await r.json().catch(()=>({}));
  return{...d,status:r.status};
};

const POLICY=parsePolicy(Deno.env.get('SEQUENCE_CATCHUP_POLICY'));
if(POLICY.warning)console.error(POLICY.warning);

Deno.serve((req:Request)=>{
  const SB=createClient(URL_,SVC);
  return handleSchedulerRequest(req,{
    internalSecret:Deno.env.get('INTERNAL_CRON_SECRET'),
    policy:POLICY.policy,
    monthlyEnabled:parseMonthlyEnabled(Deno.env.get('MONTHLY_ENABLED')),
    log:(m)=>console.error(m),
    now:()=>new Date(),
    pause:(ms)=>new Promise(r=>setTimeout(r,ms)),
    async loadOrgs(since){
      const{data,error}=await SB.from('orgs').select(ORG_COLS).gte('created_at',since).is('deleted_at',null);
      if(error)throw error; return data||[];
    },
    async loadRows(ids){
      const{data,error}=await SB.from('email_sequence').select('org_id,email_num,status,attempts,sent_at').in('org_id',ids);
      if(error)throw error; return data||[];
    },
    async recordSkips(skips){
      const{error}=await SB.from('email_sequence').upsert(
        skips.map(s=>({org_id:s.org_id,email_num:s.email_num,status:'skipped_catchup',attempts:0})),
        {onConflict:'org_id,email_num',ignoreDuplicates:true});
      if(error)console.error('recordSkips',error.message);
    },
    send:(org_id,email_num)=>post({org_id,email_num}),
    // Monthly re-engagement pass: same selection rules as v4 (orgs >30d, none in last 28d, cap 40),
    // now reached only through the authenticated scheduler, and only when MONTHLY_ENABLED='true'
    // (off by default; Bob 2026-12-03). Not claim-protected: see README before enabling.
    async runMonthly(dryRun){
      const now=new Date();
      const MONTHLY_CAP=40;
      const monthCutoff=new Date(now.getTime()-30*86400000).toISOString();
      const recentCutoff=new Date(now.getTime()-28*86400000).toISOString();
      const{data:morgs,error}=await SB.from('orgs').select(ORG_COLS).lte('created_at',monthCutoff).is('deleted_at',null);
      if(error)return{error:'orgs_unavailable'};
      const{data:recent,error:e2}=await SB.from('email_monthly_log').select('org_id').gte('sent_at',recentCutoff);
      if(e2)return{error:'monthly_log_unavailable'}; // fail closed, as for onboarding
      const recentSet=new Set((recent||[]).map((r:any)=>r.org_id));
      const due=(morgs||[]).filter((o:any)=>mailable(o)&&!recentSet.has(o.id)).slice(0,MONTHLY_CAP);
      if(dryRun)return{would_send:due.length};
      const out:any[]=[];
      for(const o of due){
        const r=await post({org_id:o.id,monthly:true});
        out.push({org_id:o.id,outcome:r.ok?(r.tip_id||r.skipped||'sent'):(r.error||r.status)});
        await new Promise(res=>setTimeout(res,600));
      }
      return out;
    },
  });
});

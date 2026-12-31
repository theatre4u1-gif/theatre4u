-- Undo 20261231_llc_revenue.sql. Put the old reconcile-stripe, daily-pulse, weekly-finance and admin pages back first.
-- stripe_money is only a copy of what Stripe holds, so dropping it loses nothing.
begin;
CREATE OR REPLACE FUNCTION public.get_daily_pulse()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with active_orgs as (
  select o.*
  from orgs o
  where coalesce(o.account_status,'active') not in ('closed','deleted')
    and o.deleted_at is null
    and coalesce(o.email,'') not ilike '%test%'
    and coalesce(o.email,'') not ilike '%example%'
),
new_signups as (
  select o.name, o.email, o.plan, o.state, o.created_at,
         coalesce(u.total_items,0) as items,
         case
           when o.vertical='home' or o.org_type='home' or o.kind='home' then 'BinTrove'
           when o.vertical is not null and o.vertical <> 'theatre' then 'ArtsTracker'
           when coalesce(o.signup_domain,'') ilike '%artstracker%' then 'ArtsTracker'
           else 'Theatre4u'
         end as platform
  from active_orgs o
  left join org_platform_usage u on u.org_id = o.id
  where o.created_at > now() - interval '24 hours'
  order by o.created_at desc
),
act as (
  select o.id, o.name, o.email, o.founding_member, o.stripe_subscription_id, o.subscription_status,
         greatest(
           coalesce(o.last_seen, 'epoch'::timestamptz),
           coalesce(u.last_item_added, 'epoch'::timestamptz),
           coalesce(u.last_exchange_activity, 'epoch'::timestamptz),
           coalesce(u.member_since, 'epoch'::timestamptz)
         ) as last_active
  from active_orgs o
  left join org_platform_usage u on u.org_id = o.id
)
select jsonb_build_object(
  'generated_at', now(),
  'total_active_programs', (select count(*) from active_orgs),
  'active_subs', (select count(*) from active_orgs where stripe_subscription_id is not null and subscription_status = 'active'),
  'paying_count', (select count(*) from active_orgs where stripe_subscription_id is not null),
  'founding_count', (select count(*) from active_orgs where founding_member is true),
  'new_signups_count', (select count(*) from new_signups),
  'new_signups', coalesce((select jsonb_agg(jsonb_build_object(
      'name', name, 'email', email, 'plan', plan, 'state', state, 'created_at', created_at, 'items', items, 'platform', platform)) from new_signups), '[]'::jsonb),
  'new_signups_by_platform', coalesce((select jsonb_object_agg(platform, cnt) from (
      select platform, count(*) as cnt from new_signups group by platform) s), '{}'::jsonb),
  'revenue_month_cents', coalesce((select sum(revenue_cents - refunded_cents) from stripe_revenue_summary where date_trunc('month', month) = date_trunc('month', now())), 0),
  'payments_24h_count', (select count(*) from stripe_payments where coalesce(stripe_created_at, created_at) > now() - interval '24 hours' and amount_cents > 0 and coalesce(refunded, false) = false),
  'payments_24h_cents', coalesce((select sum(amount_cents) from stripe_payments where coalesce(stripe_created_at, created_at) > now() - interval '24 hours' and amount_cents > 0 and coalesce(refunded, false) = false), 0),
  'past_due', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'email', email)) from active_orgs where subscription_status = 'past_due'), '[]'::jsonb),
  'at_risk', coalesce((select jsonb_agg(jsonb_build_object(
      'name', name, 'email', email,
      'plan', case when stripe_subscription_id is not null then 'Paying' when founding_member then 'Founding' else 'other' end,
      'days', floor(extract(epoch from (now() - last_active)) / 86400)
    ) order by last_active asc)
    from act where (stripe_subscription_id is not null or founding_member is true) and last_active < now() - interval '14 days'), '[]'::jsonb)
);
$function$;

CREATE OR REPLACE FUNCTION public.get_finance_digest()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
with mstart as (select date_trunc('month', now()) as ms),
cur_exp as (
  select b.* from business_ledger b, mstart
  where b.type = 'expense' and date_trunc('month', b.entry_date) = mstart.ms
),
vendors(name, pat) as (
  values ('Supabase','%supabase%'), ('Vercel','%vercel%'), ('Resend','%resend%'), ('Canva','%canva%')
)
select jsonb_build_object(
  'generated_at', now(),
  'mtd_income_cents', coalesce((select sum(amount_cents) from business_ledger b, mstart where b.type='income' and date_trunc('month', b.entry_date)=mstart.ms),0),
  'mtd_expense_cents', coalesce((select sum(amount_cents) from cur_exp),0),
  'alltime_income_cents', coalesce((select sum(amount_cents) from business_ledger where type='income'),0),
  'alltime_expense_cents', coalesce((select sum(amount_cents) from business_ledger where type='expense'),0),
  'stripe_month_net_cents', coalesce((select sum(coalesce(revenue_cents,0)-coalesce(refunded_cents,0)) from stripe_revenue_summary s, mstart where date_trunc('month', s.month)=mstart.ms),0),
  'month_expenses', coalesce((select jsonb_agg(jsonb_build_object('date',entry_date,'category',category,'amount_cents',amount_cents,'note',note) order by entry_date) from cur_exp),'[]'::jsonb),
  'recurring_missing', coalesce((select jsonb_agg(v.name order by v.name) from vendors v
      where not exists (select 1 from cur_exp e where lower(coalesce(e.note,'')) || ' ' || lower(coalesce(e.category,'')) like v.pat)),'[]'::jsonb)
);
$function$;

-- This one books Stripe totals on top of the bank deposits again.
CREATE OR REPLACE FUNCTION public.import_stripe_income_to_ledger()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare inserted int;
begin
  with closed as (
    select date_trunc('month', month)::date as m,
           sum(coalesce(revenue_cents,0) - coalesce(refunded_cents,0)) as net
    from stripe_revenue_summary
    where date_trunc('month', month) >= date '2026-08-01'
      and date_trunc('month', month) <  date_trunc('month', now())
    group by 1
  ),
  to_add as (
    select c.m, c.net from closed c
    where c.net > 0
      and not exists (
        select 1 from business_ledger b
        where b.type = 'income' and b.source = 'stripe'
          and date_trunc('month', b.entry_date) = c.m
      )
  ),
  ins as (
    insert into business_ledger (entry_date, type, category, amount_cents, note, source, created_by)
    select m, 'income', 'Subscriptions', net, 'Stripe revenue (auto-imported, closed month)', 'stripe', null
    from to_add
    returning 1
  )
  select count(*) into inserted from ins;
  return inserted;
end $function$;

select cron.alter_job(jobid, schedule := '30 14 * * *') from cron.job where jobname = 'theatre4u-reconcile-stripe';
drop function public.get_llc_revenue();
drop view public.llc_revenue_by_month;
drop table public.stripe_money;
commit;

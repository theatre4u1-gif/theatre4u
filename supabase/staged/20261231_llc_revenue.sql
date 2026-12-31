-- Artstracker LLC revenue: one total, with Theatre4u, ArtsTracker and BinTrove as separate lines.
-- SCHOOLS project only (ldmmphwivnnboyhlxipl), which already holds the company's books. STAGED: not applied.
-- Adds one table, one view and one function; replaces three functions. Changes no existing row.
-- Release order: this file, then reconcile-stripe (run it once to fill the table), then daily-pulse and
-- weekly-finance, then the admin pages. Undo: rollback/20261231_llc_revenue_rollback.sql
begin;

-- One row per Stripe money movement. The key is Stripe's own id, so nothing can be counted twice.
-- No customer name or email: BinTrove's customers stay in BinTrove's own database.
create table public.stripe_money (
  id           text primary key,          -- Stripe balance transaction
  kind         text not null,             -- Stripe's reporting category: charge, refund, dispute, fee...
  brand        text not null,             -- Theatre4u, ArtsTracker, BinTrove, Unsorted, or Shared / LLC for Stripe's own fees
  org_id       uuid,                      -- school programs only
  currency     text not null default 'usd',
  amount_cents integer not null,
  fee_cents    integer not null default 0,
  net_cents    integer not null,
  happened_at  timestamptz not null,
  payout_id    text,                      -- the bank deposit it went out in
  payout_date  date,
  synced_at    timestamptz not null default now()
);
create index stripe_money_happened_idx on public.stripe_money (happened_at);
create index stripe_money_payout_idx on public.stripe_money (payout_id);
alter table public.stripe_money enable row level security; -- no policies: only the server reads it directly
revoke all on public.stripe_money from anon, authenticated;
grant all on public.stripe_money to service_role;

-- Revenue is what customers paid, less refunds and disputes, before card fees. Months are Pacific time.
create view public.llc_revenue_by_month with (security_invoker = on) as
select to_char(happened_at at time zone 'America/Los_Angeles', 'YYYY-MM') as month,
       brand,
       coalesce(sum(amount_cents) filter (where kind = 'charge'), 0)::bigint as sales_cents,
       coalesce(sum(amount_cents) filter (where kind in ('charge','refund','refund_failure','charge_failure','dispute','dispute_reversal','partial_capture_reversal')), 0)::bigint as revenue_cents,
       (coalesce(sum(fee_cents), 0) - coalesce(sum(amount_cents) filter (where kind = 'fee'), 0))::bigint as fee_cents,
       count(*) filter (where kind = 'charge') as payments
from public.stripe_money
group by 1, 2;
revoke all on public.llc_revenue_by_month from anon, authenticated;
grant select on public.llc_revenue_by_month to service_role;

-- What the admin pages show. Platform admins only.
create function public.get_llc_revenue()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not public.is_platform_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'updated_at', (select max(synced_at) from stripe_money),
    'months', coalesce((select jsonb_agg(to_jsonb(m) order by m.month, m.brand) from llc_revenue_by_month m), '[]'::jsonb),
    'payouts', coalesce((select jsonb_agg(jsonb_build_object('date', p.payout_date, 'total_cents', p.total, 'brands', p.brands)) from (
        select payout_id, payout_date, sum(net)::bigint as total, jsonb_object_agg(brand, net) as brands
        from (select payout_id, payout_date, brand, sum(net_cents)::bigint as net from stripe_money
              where payout_id is not null group by 1, 2, 3) x
        group by 1, 2) p), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('at', r.happened_at, 'brand', r.brand, 'kind', r.kind, 'amount_cents', r.amount_cents, 'org_name', r.name) order by r.happened_at desc) from (
        select s.happened_at, s.brand, s.kind, s.amount_cents, o.name
        from stripe_money s left join orgs o on o.id = s.org_id
        where s.kind not in ('fee', 'payout') order by s.happened_at desc limit 100) r), '[]'::jsonb)
  );
end $function$;
revoke all on function public.get_llc_revenue() from public, anon;
grant execute on function public.get_llc_revenue() to authenticated, service_role;

-- The daily pulse said $0.00 every month without a refund (taking "no refunds" away from revenue gave nothing).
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
  'revenue_month_cents', coalesce((select sum(revenue_cents) from llc_revenue_by_month where month = to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM')), 0),
  'revenue_month_by_brand', coalesce((select jsonb_object_agg(brand, revenue_cents) from llc_revenue_by_month where month = to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM') and brand <> 'Shared / LLC'), '{}'::jsonb),
  'payments_24h_count', (select count(*) from stripe_money where kind = 'charge' and happened_at > now() - interval '24 hours'),
  'payments_24h_cents', coalesce((select sum(amount_cents) from stripe_money where kind = 'charge' and happened_at > now() - interval '24 hours'), 0),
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
  'stripe_month_net_cents', coalesce((select sum(revenue_cents) from llc_revenue_by_month where month = to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM')), 0),
  'stripe_month_by_brand', coalesce((select jsonb_object_agg(brand, revenue_cents) from llc_revenue_by_month where month = to_char(now() at time zone 'America/Los_Angeles', 'YYYY-MM') and brand <> 'Shared / LLC'), '{}'::jsonb),
  'month_expenses', coalesce((select jsonb_agg(jsonb_build_object('date',entry_date,'category',category,'amount_cents',amount_cents,'note',note) order by entry_date) from cur_exp),'[]'::jsonb),
  'recurring_missing', coalesce((select jsonb_agg(v.name order by v.name) from vendors v
      where not exists (select 1 from cur_exp e where lower(coalesce(e.note,'')) || ' ' || lower(coalesce(e.category,'')) like v.pat)),'[]'::jsonb)
);
$function$;

-- Income is booked from the Chase deposits. Booking Stripe's monthly total as well counted it twice.
create or replace function public.import_stripe_income_to_ledger()
 returns integer
 language sql
 set search_path to 'public'
as $function$ select 0 $function$;

-- Run the revenue check before the daily pulse (13:00 UTC), so the pulse has yesterday's payments.
select cron.alter_job(jobid, schedule := '45 12 * * *') from cron.job where jobname = 'theatre4u-reconcile-stripe';

commit;

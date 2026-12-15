-- STAGED — NOT APPLIED. Needs Bob's explicit yes before it runs on production.
-- Project: Theatre4u / ArtsTracker schools backend (ldmmphwivnnboyhlxipl). Not BinTrove.
--
-- What it does, in plain words:
--   Adds a small log the website widget's "Request this item" form uses to stop
--   spam floods: at most 5 requests per visitor per hour, 40 per program per day.
--   Each row is only: which program, which item, a one-way scrambled visitor IP,
--   and the time. No names, emails, phone numbers or messages are stored; those
--   go straight to the program in the email.
--   Nobody can read or write it from the app or the website (row security on,
--   no policies, no grants); only the public-listings edge function (service role).
-- Rollback: rollback/20261215130000_widget_inquiries_rollback.sql

begin;

create table if not exists public.widget_inquiries (
  id         bigint generated always as identity primary key,
  org_id     uuid not null references public.orgs(id) on delete cascade,
  item_id    text not null,
  ip_hash    text not null,
  created_at timestamptz not null default now()
);
create index if not exists widget_inquiries_ip_time  on public.widget_inquiries (ip_hash, created_at desc);
create index if not exists widget_inquiries_org_time on public.widget_inquiries (org_id, created_at desc);

alter table public.widget_inquiries enable row level security;
revoke all on public.widget_inquiries from anon, authenticated;

comment on table public.widget_inquiries is
  'Rate-limit log for the website widget request form (public-listings edge function). No personal data.';

commit;

-- BinTrove: "Remind me this weekend". One email, once per home, only for someone who taps the button.
-- BinTrove project ONLY (mdwuholylehviwezmadf). This file sends nothing. The email goes out only once the
-- weekend-reminder function is deployed and 20261230_weekend_reminder_job.sql has been run.
-- The button stays hidden on the website until this table exists, so run this LAST, after the function and the job.
-- Undo: rollback/20261230_weekend_reminders_rollback.sql
begin;

do $$ begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'This database has accounts that are not homes. Wrong project?';
  end if;
end $$;

create table if not exists public.weekend_reminders (
  org_id     uuid primary key references public.orgs(id) on delete cascade,
  send_on    date not null,
  status     text not null default 'waiting' check (status in ('waiting', 'claimed', 'sent', 'failed', 'skipped', 'expired')),
  attempts   int  not null default 0,
  claimed_at timestamptz,
  sent_at    timestamptz,
  resend_id  text,
  last_error text,
  created_at timestamptz not null default now()
);
alter table public.weekend_reminders enable row level security;
revoke all on public.weekend_reminders from public, anon, authenticated;
grant select (org_id, send_on, status) on public.weekend_reminders to authenticated;
grant select, insert, update on public.weekend_reminders to service_role;
drop policy if exists weekend_reminders_read on public.weekend_reminders;
create policy weekend_reminders_read on public.weekend_reminders for select to authenticated
  using (org_id in (select id from public.orgs where id = auth.uid() or owner_id = auth.uid()));

-- Which morning, in California: this Saturday; on a Saturday, tomorrow; on a Sunday, next Saturday.
create or replace function public.weekend_reminder_day(p_now timestamptz) returns date
language sql stable set search_path = '' as $$
  select d + case extract(isodow from d)::int when 6 then 1 when 7 then 6 else 6 - extract(isodow from d)::int end
  from (select (p_now at time zone 'America/Los_Angeles')::date as d) t
$$;
revoke all on function public.weekend_reminder_day(timestamptz) from public, anon, authenticated;

create or replace function public.remind_me_this_weekend(p_org_id uuid) returns date
language plpgsql security definer set search_path = '' as $$
declare o record; d date;
begin
  select id, email, email_opt_out, account_status into o from public.orgs
   where id = p_org_id and (id = auth.uid() or owner_id = auth.uid());
  if o.id is null or coalesce(o.account_status, 'active') <> 'active' or coalesce(trim(o.email), '') = '' then raise exception 'BINTROVE_NO_REMINDER'; end if;
  if coalesce(o.email_opt_out, false) then raise exception 'BINTROVE_OPTED_OUT'; end if;
  insert into public.weekend_reminders(org_id, send_on) values (o.id, public.weekend_reminder_day(now())) on conflict (org_id) do nothing;
  select send_on into d from public.weekend_reminders where org_id = o.id;
  return d;
end $$;
revoke all on function public.remind_me_this_weekend(uuid) from public, anon;
grant execute on function public.remind_me_this_weekend(uuid) to authenticated;

-- A sent reminder is also written to email_sequence as number 0. The follow-up scheduler already waits two
-- days after anything sent there, so nobody gets the reminder and a follow-up on the same morning.
alter table public.email_sequence drop constraint if exists email_sequence_email_num_check;
alter table public.email_sequence add constraint email_sequence_email_num_check check (email_num between 0 and 6);

commit;

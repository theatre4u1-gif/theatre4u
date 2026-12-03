-- BinTrove (project mdwuholylehviwezmadf) ONLY. Do not apply to the schools backend.
-- Step 1 of the email repair: additive tracking tables + atomic claim function.
-- Safe with the currently deployed v11 code (it inserts status='sent' rows, which this allows).

create table if not exists public.email_sequence (
  id          bigint generated always as identity primary key,
  org_id      uuid not null references public.orgs(id) on delete cascade,
  email_num   int  not null check (email_num between 1 and 6),
  status      text not null check (status in ('claimed','sent','failed','skipped_catchup')),
  attempts    int  not null default 0,
  resend_id   text,
  last_error  text,
  claimed_at  timestamptz,
  sent_at     timestamptz,
  created_at  timestamptz not null default now(),
  unique (org_id, email_num)
);
comment on table public.email_sequence is
  'One row per org per onboarding email. claimed = send in progress or outcome unknown (never auto-resent); '
  'sent = provider accepted; failed = provider rejected (retryable); skipped_catchup = missed stage intentionally not sent.';

-- Server-only: RLS on with no policies; the edge functions use the service role.
alter table public.email_sequence enable row level security;
revoke all on public.email_sequence from anon, authenticated;

-- Atomic claim. Returns claimed=true for exactly one caller per (org, email):
--   * first claim inserts the row as 'claimed';
--   * a 'failed' row with attempts < p_max_attempts is re-claimed (attempts + 1);
--   * any other existing row ('claimed','sent','skipped_catchup', or exhausted 'failed') is not.
create or replace function public.claim_email_sequence(p_org_id uuid, p_email_num int, p_max_attempts int default 3)
returns table (claimed boolean, status text, attempts int)
language plpgsql
security definer
set search_path = public
as $$
declare v_attempts int;
begin
  insert into public.email_sequence as s (org_id, email_num, status, attempts, claimed_at)
  values (p_org_id, p_email_num, 'claimed', 1, now())
  on conflict (org_id, email_num) do update
    set status = 'claimed', attempts = s.attempts + 1, claimed_at = now(), last_error = null
    where s.status = 'failed' and s.attempts < p_max_attempts
  returning s.attempts into v_attempts;
  if found then
    return query select true, 'claimed'::text, v_attempts;
  else
    return query select false, s.status, s.attempts from public.email_sequence s
      where s.org_id = p_org_id and s.email_num = p_email_num;
  end if;
end $$;
revoke all on function public.claim_email_sequence(uuid, int, int) from public, anon, authenticated;
grant execute on function public.claim_email_sequence(uuid, int, int) to service_role;

-- One "You're in" email per recipient address (BinTrove has 0 team members today; this guards
-- the path). Keyed on the lower-cased recipient only, so internal and signed-in callers share one
-- key (Quality F3). org_key is informational.
create table if not exists public.team_welcome_log (
  recipient text primary key,
  org_key   text,
  sent_at   timestamptz not null default now()
);
alter table public.team_welcome_log enable row level security;
revoke all on public.team_welcome_log from anon, authenticated;

-- Rollback (only before any rows matter; drops tracking history):
--   drop function if exists public.claim_email_sequence(uuid, int, int);
--   drop table if exists public.team_welcome_log;
--   drop table if exists public.email_sequence;

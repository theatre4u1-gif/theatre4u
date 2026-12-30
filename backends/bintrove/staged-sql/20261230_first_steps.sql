-- BinTrove: which simple step a new home reached ("camera_opened"). BinTrove project ONLY (mdwuholylehviwezmadf).
-- One row per home and step. It has no room for anything else: no photo, no item name, no bin name.
-- Run it BEFORE the website release, so no step is missed. It changes nothing on its own.
-- Undo: rollback/20261230_first_steps_rollback.sql
begin;

do $$ begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'This database has accounts that are not homes. Wrong project?';
  end if;
end $$;

create table if not exists public.first_steps (
  org_id     uuid not null references public.orgs(id) on delete cascade,
  step       text not null check (step in ('first_screen_shown', 'camera_opened', 'library_opened', 'practice_opened', 'photo_chosen', 'scan_failed', 'scan_stopped',
    'list_shown', 'list_closed', 'items_saved', 'type_instead', 'form_closed', 'looked_around', 'bin_made', 'bin_ask_shown', 'bin_ask_no', 'reminder_asked')),
  created_at timestamptz not null default now(),
  primary key (org_id, step)
);
alter table public.first_steps enable row level security;
revoke all on public.first_steps from public, anon, authenticated;
grant insert (org_id, step) on public.first_steps to authenticated;

-- Owners add steps for their own home. Nobody can read, change or remove them from the app.
drop policy if exists first_steps_add on public.first_steps;
create policy first_steps_add on public.first_steps for insert to authenticated
  with check (org_id in (select id from public.orgs where id = auth.uid() or owner_id = auth.uid()));

commit;

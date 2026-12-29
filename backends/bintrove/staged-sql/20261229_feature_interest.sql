-- BinTrove: who would use a feature we haven't built yet. BinTrove project ONLY (mdwuholylehviwezmadf).
-- One row per home, feature and answer, so counting rows counts homes, not taps.
-- Safe to run before or after the website release: the card stays hidden until this table exists.
-- Undo: rollback/20261229_feature_interest_rollback.sql (also hides the card at once)
begin;

do $$ begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'This database has accounts that are not homes. Wrong project?';
  end if;
end $$;

create table if not exists public.feature_interest (
  org_id     uuid not null references public.orgs(id) on delete cascade,
  feature    text not null check (feature in ('garage_sale_bin')),
  answer     text not null check (answer in ('seen', 'want', 'no')),
  created_at timestamptz not null default now(),
  primary key (org_id, feature, answer)
);
-- One yes or no per home: with two devices, the first answer stands.
create unique index if not exists feature_interest_one_answer on public.feature_interest(org_id, feature) where answer in ('want', 'no');
alter table public.feature_interest enable row level security;
revoke all on public.feature_interest from public, anon, authenticated;
grant select on public.feature_interest to authenticated;
grant insert (org_id, feature, answer) on public.feature_interest to authenticated;

-- Owners only, for their own home. Nobody can change or remove an answer from the app.
drop policy if exists feature_interest_read on public.feature_interest;
create policy feature_interest_read on public.feature_interest for select to authenticated
  using (org_id in (select id from public.orgs where id = auth.uid() or owner_id = auth.uid()));
drop policy if exists feature_interest_add on public.feature_interest;
create policy feature_interest_add on public.feature_interest for insert to authenticated
  with check (org_id in (select id from public.orgs where id = auth.uid() or owner_id = auth.uid()));

commit;

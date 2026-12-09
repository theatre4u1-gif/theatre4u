-- BinTrove bin-link backfill — STAGED, NOT APPLIED. Needs Bob's explicit yes.
-- Target: BinTrove Supabase project ONLY (mdwuholylehviwezmadf). Never the schools project.
-- Not in a supabase/migrations folder on purpose, so no `db push` can pick it up.
--
-- What it does (home orgs only):
--   1. Backs up every value it will change into public._bt_bin_link_backup_20261209.
--   2. Tags bins and items with vertical = 'home' where it is missing/wrong (older phone builds
--      saved bins with no vertical, so the website didn't list them, and items as 'theatre').
--   3. Links items to a bin (items.location_id) when their old free-text location matches
--      exactly ONE of the household's bins by name or label code. Ambiguous/no match: untouched.
--   4. Makes 'home' the column default for items.vertical and storage_locations.vertical.
-- Rollback: rollback/20261209_bin_link_backfill_rollback.sql
begin;

do $$
begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'Refusing to run: this database has non-home orgs (is this the schools project?)';
  end if;
end $$;

create table if not exists public._bt_bin_link_backup_20261209 (
  tbl text not null,
  row_id uuid not null,
  old_location_id uuid,
  new_location_id uuid,
  old_vertical text,
  primary key (tbl, row_id)
);
alter table public._bt_bin_link_backup_20261209 enable row level security; -- no policies: service role only

-- 2a. bins
insert into public._bt_bin_link_backup_20261209 (tbl, row_id, old_location_id, old_vertical)
select 'storage_locations', s.id, null, s.vertical
from public.storage_locations s join public.orgs o on o.id = s.org_id and o.kind = 'home'
where s.vertical is distinct from 'home'
on conflict do nothing;
update public.storage_locations s set vertical = 'home'
from public.orgs o where o.id = s.org_id and o.kind = 'home' and s.vertical is distinct from 'home';

-- 3 (computed before 2b so the backup holds both old values for an item)
create temporary table _bt_matches on commit drop as
select i.id as item_id, min(b.id::text)::uuid as bin_id
from public.items i
join public.orgs o on o.id = i.org_id and o.kind = 'home'
join public.storage_locations b
  on b.org_id = i.org_id
 and (lower(regexp_replace(btrim(b.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(i.location), '\s+', ' ', 'g'))
      or (b.code is not null and lower(btrim(b.code)) = lower(btrim(i.location))))
where i.location_id is null and coalesce(btrim(i.location), '') <> ''
group by i.id
having count(b.id) = 1;

insert into public._bt_bin_link_backup_20261209 (tbl, row_id, old_location_id, new_location_id, old_vertical)
select 'items', i.id, i.location_id, coalesce(m.bin_id, i.location_id), i.vertical
from public.items i join public.orgs o on o.id = i.org_id and o.kind = 'home'
left join _bt_matches m on m.item_id = i.id
where i.vertical is distinct from 'home' or i.id in (select item_id from _bt_matches)
on conflict do nothing;

-- 2b. items vertical
update public.items i set vertical = 'home'
from public.orgs o where o.id = i.org_id and o.kind = 'home' and i.vertical is distinct from 'home';

-- 3. link by unique name/code match
update public.items i set location_id = m.bin_id
from _bt_matches m where m.item_id = i.id and i.location_id is null;

-- 4. defaults
alter table public.items alter column vertical set default 'home';
alter table public.storage_locations alter column vertical set default 'home';

commit;

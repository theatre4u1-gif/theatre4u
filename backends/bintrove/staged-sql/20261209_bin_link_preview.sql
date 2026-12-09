-- BinTrove bin-link backfill — READ-ONLY PREVIEW. Run on the BinTrove project only
-- (mdwuholylehviwezmadf). Changes nothing; shows what 20261209_bin_link_backfill.sql would do.
with home as (select id from public.orgs where kind = 'home'),
matches as (
  select i.id as item_id, i.org_id, min(b.id::text)::uuid as bin_id, count(b.id) as n
  from public.items i
  join home h on h.id = i.org_id
  join public.storage_locations b
    on b.org_id = i.org_id
   and (lower(regexp_replace(btrim(b.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(i.location), '\s+', ' ', 'g'))
        or (b.code is not null and lower(btrim(b.code)) = lower(btrim(i.location))))
  where i.location_id is null and coalesce(btrim(i.location), '') <> ''
  group by i.id, i.org_id
)
select
  (select count(*) from public.orgs where kind is distinct from 'home')                       as non_home_orgs_must_be_0,
  (select count(*) from public.storage_locations s join home h on h.id = s.org_id
     where s.vertical is distinct from 'home')                                                as bins_to_tag_home,
  (select count(*) from public.items i join home h on h.id = i.org_id
     where i.vertical is distinct from 'home')                                                as items_to_tag_home,
  (select count(*) from matches where n = 1)                                                  as items_to_link_to_a_bin,
  (select count(*) from matches where n > 1)                                                  as ambiguous_left_alone,
  (select count(*) from public.items i join home h on h.id = i.org_id
     where i.location_id is null and coalesce(btrim(i.location), '') <> '')                   as items_with_text_location_unlinked;

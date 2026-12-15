-- Restores the two item read rules exactly as they were on Dec 15 2026.
begin;

drop policy if exists items_public_listed on public.items;
create policy items_public_listed on public.items
  for select to anon
  using (
    (mkt <> all (array['Not Listed'::text, 'Private'::text]))
    and org_id in (
      select orgs.id from public.orgs
      where coalesce(orgs.profile_public, false) = true
         or coalesce(orgs.marketplace_enabled, false) = true
    )
  );

drop policy if exists items_select on public.items;
create policy items_select on public.items
  for select to public
  using (
    is_org_owner(org_id)
    or is_platform_admin()
    or is_district_admin_of_org(org_id)
    or is_district_facilitator_of_org(org_id)
    or is_org_member_for_vertical(org_id, vertical)
    or (
      (mkt <> all (array['Not Listed'::text, 'Private'::text]))
      and org_id in (select orgs.id from public.orgs where orgs.marketplace_enabled = true)
    )
  );

commit;

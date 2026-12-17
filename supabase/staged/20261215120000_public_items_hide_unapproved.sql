-- STAGED — NOT APPLIED. Needs Bob's explicit yes before it runs on production.
-- Project: Theatre4u / ArtsTracker schools backend (ldmmphwivnnboyhlxipl). Not BinTrove.
--
-- What it does, in plain words:
--   Items a student added that are still waiting for a teacher's approval
--   (review_status = 'pending') must never be visible to anyone outside the
--   program, even if the item is marked for rent/sale/loan. Today the two
--   "outside viewer" rules on items do not check approval:
--     * items_public_listed  — logged-out visitors (public profile, website widget)
--     * items_select         — its last branch lets any signed-in user of another
--                              program see listed items of marketplace programs
--   This adds "and review_status = 'approved'" to those outside-viewer branches
--   only. Owners, team members, district admins/facilitators and platform admins
--   keep seeing their own pending items exactly as before.
--
-- Impact on Dec 15 2026 data: every item is 'approved' (0 pending), so nothing
-- visible changes today; this closes the gap before it can expose anything.
-- Rollback: rollback/20261215120000_public_items_hide_unapproved_rollback.sql

begin;

drop policy if exists items_public_listed on public.items;
create policy items_public_listed on public.items
  for select to anon
  using (
    (mkt <> all (array['Not Listed'::text, 'Private'::text]))
    and review_status = 'approved'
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
      and review_status = 'approved'
      and org_id in (select orgs.id from public.orgs where orgs.marketplace_enabled = true)
    )
  );

commit;

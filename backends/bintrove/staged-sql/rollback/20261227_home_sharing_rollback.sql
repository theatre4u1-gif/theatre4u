-- Undo 20261227_home_sharing.sql on the BinTrove project. Everyone a home was shared with loses access;
-- owners keep everything, including what other people added. The list of people (org_members) is kept,
-- so running the original file again brings their access back. Open invites are lost.
begin;
drop policy if exists items_shared_home on public.items;
drop policy if exists storage_locations_shared_home on public.storage_locations;
drop policy if exists org_categories_shared_home on public.org_categories;
drop policy if exists ai_scan_log_shared_home on public.ai_scan_log;
drop policy if exists item_photos_shared_home_upload on storage.objects;
drop policy if exists item_photos_shared_home_delete on storage.objects;
drop policy if exists room_photos_shared_home_upload on storage.objects;
drop policy if exists room_photos_shared_home_delete on storage.objects;
drop trigger if exists home_rows_stay_put on public.items;
drop trigger if exists home_rows_stay_put on public.storage_locations;
drop trigger if exists home_rows_stay_put on public.org_categories;
drop function if exists public.home_rows_stay_put(), public.my_shared_homes(), public.get_home_sharing(uuid),
  public.remove_home_member(uuid, uuid), public.accept_home_invite(text), public.home_invite_info(text),
  public.cancel_home_invite(uuid), public.create_home_invite(uuid, text), public.my_shared_home_ids(),
  public.shared_homes_for(uuid), public.home_share_limit(text);
drop table if exists public.home_invites;
-- org_members_write is deliberately not restored: nothing used it, and it let an owner attach any
-- account to their home. Without it nobody can write that table from the app.
commit;

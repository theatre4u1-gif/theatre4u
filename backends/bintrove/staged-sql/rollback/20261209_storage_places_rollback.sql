-- BinTrove ONLY. Undo 20261209_storage_places.sql.
-- Keeps a copy of every "what's inside what" link in a private backup table first
-- (RLS on, no policies = not readable through the app API), then removes the columns.
-- Rooms, racks, bins and items themselves are NOT deleted.
begin;

do $$
begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'BinTrove-only rollback: found non-home orgs, aborting';
  end if;
end $$;

create table if not exists public._bt_places_backup_20261209 (
  id uuid, org_id uuid, parent_id uuid, parent_slot text, saved_at timestamptz);
alter table public._bt_places_backup_20261209 enable row level security;
revoke all on public._bt_places_backup_20261209 from anon, authenticated;

do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema='public' and table_name='storage_locations' and column_name='parent_id') then
    execute 'insert into public._bt_places_backup_20261209(id, org_id, parent_id, parent_slot, saved_at)
             select id, org_id, parent_id, parent_slot, now() from public.storage_locations
             where parent_id is not null or parent_slot is not null';
  end if;
end $$;

drop trigger if exists trg_bintrove_place_guard on public.storage_locations;
drop trigger if exists trg_bintrove_home_caps_bins_type on public.storage_locations;
drop function if exists public.bintrove_place_guard();

-- Restore the original cap function (every storage location counts as a bin).
create or replace function public.bintrove_enforce_home_caps()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
DECLARE v_kind text; v_plan text; v_cap int; v_count int;
BEGIN
  SELECT kind, home_plan INTO v_kind, v_plan FROM public.orgs WHERE id = NEW.org_id;
  IF v_kind IS DISTINCT FROM 'home' THEN RETURN NEW; END IF;
  v_plan := COALESCE(v_plan,'free');
  IF TG_TABLE_NAME = 'items' THEN
    v_cap := CASE v_plan WHEN 'free' THEN 30 WHEN 'starter' THEN 100 WHEN 'home' THEN 300 ELSE NULL END;
  ELSE
    v_cap := CASE v_plan WHEN 'free' THEN 3 WHEN 'starter' THEN 10 WHEN 'home' THEN 30 ELSE NULL END;
  END IF;
  IF v_cap IS NULL THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME = 'items' THEN
    SELECT count(*) INTO v_count FROM public.items WHERE org_id = NEW.org_id;
  ELSE
    SELECT count(*) INTO v_count FROM public.storage_locations WHERE org_id = NEW.org_id;
  END IF;
  IF v_count >= v_cap THEN
    RAISE EXCEPTION 'BINTROVE_CAP:%:%', (CASE WHEN TG_TABLE_NAME='items' THEN 'items' ELSE 'bins' END), v_plan
      USING HINT = 'BinTrove plan limit reached — upgrade to add more.';
  END IF;
  RETURN NEW;
END $function$;

drop index if exists public.storage_locations_parent_id_idx;
alter table public.storage_locations drop column if exists parent_slot, drop column if exists parent_id;

notify pgrst, 'reload schema';
commit;

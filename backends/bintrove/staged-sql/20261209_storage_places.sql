-- BinTrove ONLY (project mdwuholylehviwezmadf). STAGED — NOT APPLIED. Needs Bob's yes.
-- Storage places: rooms ("Garage") hold racks and bins; racks hold bins (optionally in a slot).
--   * storage_locations.parent_id   → the room/rack this location sits in (same household)
--   * storage_locations.parent_slot → rack slot such as "B-3" (only when the parent is a rack)
--   * Only bins count toward the plan's bin limit; rooms and racks are unlimited
--     (Bob's decision, 2026-12-09).
-- Items are unchanged: they still attach to one location via items.location_id.
-- Safe to re-run. Rollback: rollback/20261209_storage_places_rollback.sql
begin;

-- Refuse to run anywhere but the BinTrove (consumer) backend.
do $$
begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'storage places migration is BinTrove-only: found non-home orgs, aborting';
  end if;
end $$;

alter table public.storage_locations
  add column if not exists parent_id uuid references public.storage_locations(id) on delete set null,
  add column if not exists parent_slot text;
create index if not exists storage_locations_parent_id_idx on public.storage_locations(parent_id);

-- Where a location may sit. Raised errors start with BINTROVE_PLACE: so the app can explain them.
create or replace function public.bintrove_place_guard()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_kind text := case when NEW.location_type in ('room','rack') then NEW.location_type else 'bin' end;
  p record; v_cur uuid; v_depth int := 0;
begin
  -- A room/rack that already holds things can't be turned into something that can't hold them.
  if TG_OP = 'UPDATE' and NEW.location_type is distinct from OLD.location_type then
    if exists (select 1 from public.storage_locations c where c.parent_id = NEW.id) then
      if v_kind = 'bin' or (v_kind = 'rack' and exists (
           select 1 from public.storage_locations c where c.parent_id = NEW.id and c.location_type = 'rack')) then
        raise exception 'BINTROVE_PLACE:has_contents';
      end if;
    end if;
  end if;

  if NEW.parent_id is null then NEW.parent_slot := null; return NEW; end if;
  if NEW.parent_id = NEW.id then raise exception 'BINTROVE_PLACE:self'; end if;

  select id, org_id, location_type, rack_rows, rack_cols into p
    from public.storage_locations where id = NEW.parent_id;
  if not found or p.org_id is distinct from NEW.org_id then
    raise exception 'BINTROVE_PLACE:parent';           -- missing or another household's
  end if;
  if v_kind = 'room' then raise exception 'BINTROVE_PLACE:room_top_level'; end if;
  if v_kind = 'rack' and p.location_type is distinct from 'room' then raise exception 'BINTROVE_PLACE:rack_in_room'; end if;
  if v_kind = 'bin' and p.location_type not in ('room','rack') then raise exception 'BINTROVE_PLACE:bin_container'; end if;
  if p.location_type is distinct from 'rack' then NEW.parent_slot := null;
  elsif NEW.parent_slot is not null then NEW.parent_slot := left(btrim(NEW.parent_slot), 24);
    if NEW.parent_slot = '' then NEW.parent_slot := null; end if;
  end if;

  -- No loops (A inside B inside A).
  v_cur := NEW.parent_id;
  while v_cur is not null and v_depth < 10 loop
    if v_cur = NEW.id then raise exception 'BINTROVE_PLACE:cycle'; end if;
    select parent_id into v_cur from public.storage_locations where id = v_cur;
    v_depth := v_depth + 1;
  end loop;
  return NEW;
end $$;
revoke all on function public.bintrove_place_guard() from public, anon, authenticated;

drop trigger if exists trg_bintrove_place_guard on public.storage_locations;
create trigger trg_bintrove_place_guard
  before insert or update of parent_id, parent_slot, location_type, org_id on public.storage_locations
  for each row execute function public.bintrove_place_guard();

-- Plan caps: unchanged for items; for storage_locations only BINS count (rooms/racks free).
create or replace function public.bintrove_enforce_home_caps()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $function$
DECLARE v_kind text; v_plan text; v_cap int; v_count int;
BEGIN
  SELECT kind, home_plan INTO v_kind, v_plan FROM public.orgs WHERE id = NEW.org_id;
  IF v_kind IS DISTINCT FROM 'home' THEN RETURN NEW; END IF;
  -- Nested on purpose: this function also runs for items rows, which have no location_type,
  -- and PL/pgSQL does not reliably short-circuit AND.
  IF TG_TABLE_NAME = 'storage_locations' THEN
    IF NEW.location_type IN ('room','rack') THEN RETURN NEW; END IF;
  END IF;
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
    SELECT count(*) INTO v_count FROM public.storage_locations
      WHERE org_id = NEW.org_id AND id IS DISTINCT FROM NEW.id
        AND COALESCE(location_type,'named') NOT IN ('room','rack');
  END IF;
  IF v_count >= v_cap THEN
    RAISE EXCEPTION 'BINTROVE_CAP:%:%', (CASE WHEN TG_TABLE_NAME='items' THEN 'items' ELSE 'bins' END), v_plan
      USING HINT = 'BinTrove plan limit reached — upgrade to add more.';
  END IF;
  RETURN NEW;
END $function$;

-- Turning a room/rack into a bin later must also respect the bin limit.
drop trigger if exists trg_bintrove_home_caps_bins_type on public.storage_locations;
create trigger trg_bintrove_home_caps_bins_type
  before update of location_type on public.storage_locations
  for each row
  when (OLD.location_type in ('room','rack') and NEW.location_type is distinct from OLD.location_type
        and coalesce(NEW.location_type,'named') not in ('room','rack'))
  execute function public.bintrove_enforce_home_caps();

notify pgrst, 'reload schema';
commit;

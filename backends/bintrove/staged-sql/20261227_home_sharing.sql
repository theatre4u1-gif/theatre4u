-- BinTrove household sharing. BinTrove project ONLY (mdwuholylehviwezmadf), never the schools project.
-- Adds invites, joining, leaving and the plan limits behind "Share with 2" (Home) and "Share with
-- up to 5" (Home Plus, Move). Existing owner rules are left exactly as they are, except that owners
-- can no longer write org_members rows directly (nothing uses that; it would skip the plan limit and
-- let anyone attach a stranger's account to their home).
-- Safe to run before the website is released: until someone accepts an invite, nothing changes.
-- Undo: rollback/20261227_home_sharing_rollback.sql
begin;

do $$ begin
  if exists (select 1 from public.orgs where kind is distinct from 'home') then
    raise exception 'This database has accounts that are not homes. Wrong project?';
  end if;
end $$;

-- ── Invites ────────────────────────────────────────────────────────────────
-- Only a fingerprint of the link's secret is stored, so nobody reading this table can use an invite.
create table if not exists public.home_invites (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references public.orgs(id) on delete cascade,
  token_hash  text not null unique,
  label       text not null default '',
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz,
  accepted_by uuid references auth.users(id) on delete set null
);
create index if not exists home_invites_org_idx on public.home_invites(org_id);
alter table public.home_invites enable row level security;       -- no policies: functions below only
revoke all on public.home_invites from public, anon, authenticated;

-- ── Who can use which home ─────────────────────────────────────────────────
-- People a plan can be shared with, not counting the owner. Keep in sync with shareWith in plans.js.
create or replace function public.home_share_limit(p_plan text) returns int
language sql immutable set search_path = '' as $$
  select case p_plan when 'home' then 2 when 'home_plus' then 5 when 'move' then 5 else 0 end
$$;

-- Homes shared WITH this person that they can use right now. If a plan ends or shrinks, the people who
-- joined first keep access up to the new limit; the rest are paused, not removed, and come back when
-- the plan does.
create or replace function public.shared_homes_for(p_user uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select me.org_id
  from public.org_members me
  join public.orgs o on o.id = me.org_id
  where me.user_id = p_user
    and o.kind = 'home' and coalesce(o.owner_id, o.id) <> p_user
    and o.deleted_at is null and coalesce(o.account_status, 'active') = 'active' and not coalesce(o.account_locked, false)
    and (select count(*) from public.org_members x
          where x.org_id = me.org_id and x.user_id is not null
            and (x.joined_at, x.id) <= (me.joined_at, me.id)) <= public.home_share_limit(o.home_plan)
$$;

create or replace function public.my_shared_home_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select public.shared_homes_for(auth.uid())
$$;

-- joined_at decides who keeps access, so it can never be empty.
update public.org_members set joined_at = coalesce(joined_at, created_at, now()) where joined_at is null;
alter table public.org_members alter column joined_at set not null;

-- ── Access rules for people a home is shared with ──────────────────────────
drop policy if exists items_shared_home on public.items;
create policy items_shared_home on public.items for all to authenticated
  using (org_id in (select public.my_shared_home_ids())) with check (org_id in (select public.my_shared_home_ids()));
drop policy if exists storage_locations_shared_home on public.storage_locations;
create policy storage_locations_shared_home on public.storage_locations for all to authenticated
  using (org_id in (select public.my_shared_home_ids())) with check (org_id in (select public.my_shared_home_ids()));
drop policy if exists org_categories_shared_home on public.org_categories;
create policy org_categories_shared_home on public.org_categories for all to authenticated
  using (org_id in (select public.my_shared_home_ids())) with check (org_id in (select public.my_shared_home_ids()));
drop policy if exists ai_scan_log_shared_home on public.ai_scan_log;
create policy ai_scan_log_shared_home on public.ai_scan_log for select to authenticated
  using (org_id in (select public.my_shared_home_ids()));
-- Joining, removing and leaving go through the functions below, which check the plan limit.
drop policy if exists org_members_write on public.org_members;

-- Photos are filed under the home's id.
drop policy if exists item_photos_shared_home_upload on storage.objects;
create policy item_photos_shared_home_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'item-photos' and (storage.foldername(name))[1] in (select h::text from public.my_shared_home_ids() h));
drop policy if exists item_photos_shared_home_delete on storage.objects;
create policy item_photos_shared_home_delete on storage.objects for delete to authenticated
  using (bucket_id = 'item-photos' and (storage.foldername(name))[1] in (select h::text from public.my_shared_home_ids() h));
drop policy if exists room_photos_shared_home_upload on storage.objects;
create policy room_photos_shared_home_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'room-photos' and (storage.foldername(name))[1] in (select h::text from public.my_shared_home_ids() h));
drop policy if exists room_photos_shared_home_delete on storage.objects;
create policy room_photos_shared_home_delete on storage.objects for delete to authenticated
  using (bucket_id = 'room-photos' and (storage.foldername(name))[1] in (select h::text from public.my_shared_home_ids() h));

-- With access to two homes, someone could otherwise move rows from one into the other (which also
-- skips the plan limits), or publish another household's bin with a public link.
create or replace function public.home_rows_stay_put() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user not in ('anon', 'authenticated') then return new; end if;
  if tg_op = 'UPDATE' then
    if new.org_id is distinct from old.org_id then
      raise exception 'Things can''t be moved to another home.' using errcode = '42501';
    end if;
  end if;
  if tg_table_name = 'storage_locations' then
    if new.share_token is distinct from (case when tg_op = 'UPDATE' then old.share_token end)
       and new.org_id in (select public.my_shared_home_ids()) then
      raise exception 'Only the owner of this home can make a public link.' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists home_rows_stay_put on public.items;
create trigger home_rows_stay_put before update on public.items for each row execute function public.home_rows_stay_put();
drop trigger if exists home_rows_stay_put on public.storage_locations;
create trigger home_rows_stay_put before insert or update on public.storage_locations for each row execute function public.home_rows_stay_put();
drop trigger if exists home_rows_stay_put on public.org_categories;
create trigger home_rows_stay_put before update on public.org_categories for each row execute function public.home_rows_stay_put();

-- ── What the app calls ─────────────────────────────────────────────────────
-- Owner: make a one-time link good for 7 days. The secret is returned once and never stored.
create or replace function public.create_home_invite(p_org uuid, p_label text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare o public.orgs; v_used int; v_token text; v_id uuid; v_exp timestamptz;
begin
  select * into o from public.orgs where id = p_org and coalesce(owner_id, id) = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_owner'); end if;
  if public.home_share_limit(o.home_plan) = 0 then return jsonb_build_object('ok', false, 'error', 'plan'); end if;
  select (select count(*) from public.org_members where org_id = p_org and user_id is not null)
       + (select count(*) from public.home_invites where org_id = p_org and accepted_at is null and expires_at > now())
    into v_used;
  if v_used >= public.home_share_limit(o.home_plan) then return jsonb_build_object('ok', false, 'error', 'full'); end if;
  v_token := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into public.home_invites(org_id, token_hash, label)
    values (p_org, encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), left(btrim(coalesce(p_label, '')), 60))
    returning id, expires_at into v_id, v_exp;
  return jsonb_build_object('ok', true, 'id', v_id, 'token', v_token, 'expires_at', v_exp);
end $$;

create or replace function public.cancel_home_invite(p_invite uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.home_invites i using public.orgs o
   where i.id = p_invite and i.accepted_at is null and o.id = i.org_id and coalesce(o.owner_id, o.id) = auth.uid();
  return found;
end $$;

-- Anyone holding the link: whose home is this? Says nothing without the exact secret.
create or replace function public.home_invite_info(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select case
      when i.accepted_at is not null then jsonb_build_object('ok', false, 'error', 'used')
      when i.expires_at <= now()     then jsonb_build_object('ok', false, 'error', 'expired')
      else jsonb_build_object('ok', true, 'home', coalesce(nullif(btrim(o.name), ''), 'My Home'), 'owner', nullif(btrim(o.director_name), '')) end
    from public.home_invites i join public.orgs o on o.id = i.org_id
    where i.token_hash = encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex')
  ), jsonb_build_object('ok', false, 'error', 'not_found'))
$$;

create or replace function public.accept_home_invite(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare i public.home_invites; o public.orgs; v_org uuid; v_email text; v_hash text;
begin
  if auth.uid() is null then return jsonb_build_object('ok', false, 'error', 'signed_out'); end if;
  v_hash := encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
  select org_id into v_org from public.home_invites where token_hash = v_hash;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  -- One join at a time per home, so two people can't take the last place together. The home is locked
  -- first here and in create_home_invite, so the two can't deadlock.
  select * into o from public.orgs where id = v_org for update;
  select * into i from public.home_invites where token_hash = v_hash for update;
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if coalesce(o.owner_id, o.id) = auth.uid() then return jsonb_build_object('ok', false, 'error', 'own_home'); end if;
  if exists (select 1 from public.org_members where org_id = v_org and user_id = auth.uid()) then
    return jsonb_build_object('ok', true, 'org_id', v_org, 'already', true);
  end if;
  if i.accepted_at is not null then return jsonb_build_object('ok', false, 'error', 'used'); end if;
  if i.expires_at <= now() then return jsonb_build_object('ok', false, 'error', 'expired'); end if;
  if o.deleted_at is not null or coalesce(o.account_status, 'active') <> 'active' or coalesce(o.account_locked, false) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if (select count(*) from public.org_members where org_id = v_org and user_id is not null) >= public.home_share_limit(o.home_plan) then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  select email into v_email from auth.users where id = auth.uid();
  insert into public.org_members(org_id, user_id, email, role, invited_by, vertical, joined_at)
    values (v_org, auth.uid(), coalesce(v_email, auth.uid()::text), 'crew', coalesce(o.owner_id, o.id), null, clock_timestamp());
  update public.home_invites set accepted_at = now(), accepted_by = auth.uid() where id = i.id;
  return jsonb_build_object('ok', true, 'org_id', v_org);
end $$;

-- The owner removes someone, or a person leaves.
create or replace function public.remove_home_member(p_org uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is distinct from auth.uid()
     and not exists (select 1 from public.orgs where id = p_org and coalesce(owner_id, id) = auth.uid()) then
    return false;
  end if;
  delete from public.org_members where org_id = p_org and user_id = p_user;
  return found;
end $$;

-- Owner's list for the Account page.
create or replace function public.get_home_sharing(p_org uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'limit', public.home_share_limit(o.home_plan),
    'members', coalesce((select jsonb_agg(jsonb_build_object('user_id', m.user_id, 'email', m.email,
        'name', (select nullif(btrim(h.director_name), '') from public.orgs h where h.id = m.user_id),
        'joined_at', m.joined_at, 'active', o.id in (select public.shared_homes_for(m.user_id))) order by m.joined_at, m.id)
      from public.org_members m where m.org_id = o.id and m.user_id is not null), '[]'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'label', i.label, 'expires_at', i.expires_at) order by i.created_at)
      from public.home_invites i where i.org_id = o.id and i.accepted_at is null and i.expires_at > now()), '[]'::jsonb))
  from public.orgs o where o.id = p_org and coalesce(o.owner_id, o.id) = auth.uid()
$$;

-- Homes shared with me. A narrow list on purpose: the owner's email, billing and notes stay private.
create or replace function public.my_shared_homes() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(
    case when o.id in (select public.my_shared_home_ids()) then
      jsonb_build_object('active', true, 'id', o.id, 'name', coalesce(nullif(btrim(o.name), ''), 'My Home'),
        'owner_name', nullif(btrim(o.director_name), ''), 'kind', o.kind, 'org_type', o.org_type, 'plan', 'free',
        'home_plan', o.home_plan, 'plan_expires_at', o.plan_expires_at, 'vertical', o.vertical,
        'verticals_enabled', o.verticals_enabled, 'label_prefix', o.label_prefix, 'scan_enabled', o.scan_enabled,
        'item_fields', o.item_fields, 'category_labels', o.category_labels, 'vertical_labels', o.vertical_labels,
        'created_at', o.created_at)
    else jsonb_build_object('active', false, 'id', o.id, 'name', coalesce(nullif(btrim(o.name), ''), 'My Home'),
        'owner_name', nullif(btrim(o.director_name), '')) end
    order by m.joined_at, m.id), '[]'::jsonb)
  from public.org_members m join public.orgs o on o.id = m.org_id
  where m.user_id = auth.uid() and o.kind = 'home' and coalesce(o.owner_id, o.id) <> auth.uid()
$$;

-- New functions are open to everyone by default here, so close them all and open only what's needed.
revoke all on function public.home_share_limit(text), public.shared_homes_for(uuid), public.my_shared_home_ids(),
  public.home_rows_stay_put(), public.create_home_invite(uuid, text), public.cancel_home_invite(uuid),
  public.home_invite_info(text), public.accept_home_invite(text), public.remove_home_member(uuid, uuid),
  public.get_home_sharing(uuid), public.my_shared_homes() from public, anon, authenticated;
grant execute on function public.shared_homes_for(uuid) to service_role;  -- photo scans check access with this
grant execute on function public.home_invite_info(text) to anon, authenticated;
grant execute on function public.my_shared_home_ids(), public.create_home_invite(uuid, text), public.cancel_home_invite(uuid),
  public.accept_home_invite(text), public.remove_home_member(uuid, uuid), public.get_home_sharing(uuid),
  public.my_shared_homes() to authenticated;

commit;

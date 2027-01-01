-- Pre-printed labels: linking one to an item says "Label Assigned!" but saves nothing, because programs
-- can only read label_pool. This lets them link and unlink through two checked functions instead.
-- SCHOOLS project only (ldmmphwivnnboyhlxipl). STAGED: not applied. Changes no row and no access rule.
-- claim_label_to_item already exists, unused, and anyone, signed in or not, can call it with no check on
-- who they are. This replaces it, so the hole closes even before the website uses it.
-- Release order: this file, then the public-item function, then the website. Each is safe on its own.
-- Undo: rollback/20261231_link_labels_rollback.sql
begin;

-- Who may link labels to this program's items in this department: the live "items_update" rule, minus the
-- two student roles, which the app doesn't let edit items. If items_update changes, change this too.
create function public.can_link_labels(p_org_id uuid, p_vertical text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_org_owner(p_org_id) or public.is_platform_admin()
      or public.is_district_admin_of_org(p_org_id) or public.is_district_facilitator_of_org(p_org_id)
      or exists (select 1 from public.org_members m
                 where m.org_id = p_org_id and m.user_id = auth.uid()
                   and m.role not in ('crew', 'house')
                   and (m.vertical is null or m.vertical = p_vertical));
$$;

create or replace function public.claim_label_to_item(p_code text, p_org_id uuid, p_item_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_code  text := upper(trim(p_code));
  v_label public.label_pool%rowtype;
  v_dept  text;
begin
  if auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'signed_out', 'error', 'Sign in to link this label.');
  end if;
  -- The item and the caller come first, so nobody learns anything about a program they can't edit.
  select i.vertical into v_dept from public.items i where i.id = p_item_id and i.org_id = p_org_id;
  if not found or public.can_link_labels(p_org_id, v_dept) is not true then
    return jsonb_build_object('ok', false, 'reason', 'not_allowed', 'error', 'You can''t link labels to that item.');
  end if;
  -- Locked, so two people can't link the same label at once. The sticker may show the older code.
  select * into v_label from public.label_pool l
   where (l.code = v_code or l.legacy_code = v_code) and l.org_id = p_org_id
   order by (l.code = v_code) desc limit 1 for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_your_label',
      'error', 'That code isn''t one of your program''s labels. Check the code printed on the label.');
  end if;
  if v_label.item_id is not null and v_label.item_id <> p_item_id
     and exists (select 1 from public.items i where i.id = v_label.item_id and i.org_id = p_org_id) then
    return jsonb_build_object('ok', false, 'reason', 'already_linked',
      'error', 'That label is already linked to another item. Unlink it first.');
  end if;
  if v_label.item_id is distinct from p_item_id or v_label.status is distinct from 'claimed' then
    update public.label_pool set status = 'claimed', item_id = p_item_id, claimed_at = now() where code = v_label.code;
  end if;
  return jsonb_build_object('ok', true, 'code', v_label.code, 'item_id', p_item_id);
end;
$$;

create function public.unlink_item_labels(p_org_id uuid, p_item_id text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_dept text; v_count int;
begin
  select i.vertical into v_dept from public.items i where i.id = p_item_id and i.org_id = p_org_id;
  if not found or public.can_link_labels(p_org_id, v_dept) is not true then
    return jsonb_build_object('ok', false, 'reason', 'not_allowed', 'error', 'You can''t unlink labels from that item.');
  end if;
  update public.label_pool set status = 'assigned', item_id = null, claimed_at = null
   where org_id = p_org_id and item_id = p_item_id;
  get diagnostics v_count = row_count;
  return jsonb_build_object('ok', true, 'unlinked', v_count);
end;
$$;

revoke all on function public.can_link_labels(uuid, text) from public, anon, authenticated;
revoke all on function public.claim_label_to_item(text, uuid, text) from public, anon;
revoke all on function public.unlink_item_labels(uuid, text) from public, anon;
grant execute on function public.claim_label_to_item(text, uuid, text) to authenticated;
grant execute on function public.unlink_item_labels(uuid, text) to authenticated;

commit;

-- Undo for 20261231_link_labels.sql. Put the website back first (revert the merge), or linking a label
-- shows "We couldn't confirm that this was saved". Links people already made are kept.
-- claim_label_to_item gets its old body back but stays closed to visitors and sign-ins: nothing used it,
-- and it does not check who is calling.
begin;
drop function if exists public.unlink_item_labels(uuid, text);
create or replace function public.claim_label_to_item(p_code text, p_org_id uuid, p_item_id text)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $function$
DECLARE
  v_label label_pool%ROWTYPE;
BEGIN
  SELECT * INTO v_label FROM label_pool WHERE code = p_code;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Label not found');
  END IF;

  IF v_label.org_id IS NULL OR v_label.org_id != p_org_id THEN
    RETURN jsonb_build_object('ok', false, 'error', 'This label belongs to a different program');
  END IF;

  IF v_label.status = 'claimed' AND v_label.item_id IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Label already claimed', 'item_id', v_label.item_id);
  END IF;

  UPDATE label_pool
  SET status     = 'claimed',
      item_id    = p_item_id,
      claimed_at = NOW()
  WHERE code = p_code;

  -- Also update the item's display_id to the label code for easy reference
  UPDATE items SET display_id = p_code WHERE id = p_item_id AND org_id = p_org_id;

  RETURN jsonb_build_object('ok', true, 'code', p_code, 'item_id', p_item_id);
END;
$function$;
revoke all on function public.claim_label_to_item(text, uuid, text) from public, anon, authenticated;
drop function if exists public.can_link_labels(uuid, text);
commit;

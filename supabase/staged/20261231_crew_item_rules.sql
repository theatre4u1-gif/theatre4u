-- Crew and house members: enforce in the database what the website already tells directors.
-- Today the items rules let every member change any item, so a crew member can approve a student's item,
-- edit or delete the catalog, and skip approval. The phone app even shows them Edit and Delete.
-- SCHOOLS project only (ldmmphwivnnboyhlxipl). STAGED: not applied. Changes no row and no access rule.
-- Crew and house keep: adding items as the program's "Student & Team Uploads" setting allows (direct,
-- review, off), and In Stock <-> Checked Out, which checking a rental or loan out and in needs.
-- Everyone else, and the server's own functions, work as before.
-- Release order: the phone app, then this file straight after. Undo in reverse, starting with
-- rollback/20261231_crew_item_rules_rollback.sql
begin;

-- The program's upload setting if the caller is only crew or house there; null for everyone else.
create function public.student_uploads_mode_for_me(p_org_id uuid)
returns text language sql stable security definer set search_path = '' as $$
  select coalesce(o.student_uploads_mode, 'direct')
    from public.org_members m join public.orgs o on o.id = m.org_id
   where m.org_id = p_org_id and m.user_id = auth.uid() and m.role in ('crew', 'house')
     and not (public.is_org_owner(p_org_id) or public.is_platform_admin()
              or public.is_district_admin_of_org(p_org_id) or public.is_district_facilitator_of_org(p_org_id));
$$;
revoke all on function public.student_uploads_mode_for_me(uuid) from public, anon;
grant execute on function public.student_uploads_mode_for_me(uuid) to authenticated;

create function public.items_student_rules()
returns trigger language plpgsql set search_path = '' as $$
declare v_mode text;
begin
  -- Only requests from a signed-in person. Server functions and clean-up after deleting a storage
  -- location or a program run as another role.
  if current_user <> 'authenticated' then return coalesce(new, old); end if;

  if tg_op = 'INSERT' then
    v_mode := public.student_uploads_mode_for_me(new.org_id);
    if v_mode = 'off' then raise exception 'Only staff can add items in this program.' using errcode = '42501'; end if;
    if v_mode = 'review' then new.review_status := 'pending'; end if;
    return new;
  end if;

  -- Both programs, so an item can't be moved into one where this person is crew.
  if public.student_uploads_mode_for_me(old.org_id) is null
     and (tg_op = 'DELETE' or new.org_id is not distinct from old.org_id or public.student_uploads_mode_for_me(new.org_id) is null) then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and old.review_status = 'approved'
     and (old.avail, new.avail) in (('In Stock', 'Checked Out'), ('Checked Out', 'In Stock'), (old.avail, old.avail))
     and to_jsonb(new) - 'avail' - 'search_text' = to_jsonb(old) - 'avail' - 'search_text' then
    return new;
  end if;
  raise exception 'Only staff can change or delete items in this program.' using errcode = '42501';
end;
$$;
revoke all on function public.items_student_rules() from public, anon, authenticated;

create trigger items_student_rules before insert or update or delete on public.items
  for each row execute function public.items_student_rules();

commit;

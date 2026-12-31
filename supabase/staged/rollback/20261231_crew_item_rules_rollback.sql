-- Undo for 20261231_crew_item_rules.sql. Items are untouched; any still waiting for approval stay waiting.
-- Crew and house can again change, approve and delete items by direct request.
begin;
drop trigger if exists items_student_rules on public.items;
drop function if exists public.items_student_rules();
drop function if exists public.student_uploads_mode_for_me(uuid);
commit;

-- Undo 20261227_move_pass.sql. BinTrove database only.
-- If any account is on a Move pass this stops with an error and changes nothing, so a paid pass
-- can't be cut short by accident. Settle those accounts first. Put the offer away before running it.
begin;
alter table public.orgs drop constraint orgs_home_plan_check;
alter table public.orgs add constraint orgs_home_plan_check
  check (home_plan is null or home_plan in ('free','starter','home','home_plus'));
select cron.unschedule('bintrove-move-expiry');
commit;

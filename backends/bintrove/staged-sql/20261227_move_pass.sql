-- STAGED, NOT RUN. BinTrove database only (mdwuholylehviwezmadf). Run in the SQL editor.
-- 1. Lets an account hold the Move pass. The live rule allows only free, starter, home and home_plus.
-- 2. Every hour, returns finished passes to Free. Items, bins and photos are not touched.
-- Changes no existing account. Yearly, comped and free homes are never matched by the job.
-- Undo: rollback/20261227_move_pass_rollback.sql
begin;
alter table public.orgs drop constraint orgs_home_plan_check;
alter table public.orgs add constraint orgs_home_plan_check
  check (home_plan is null or home_plan in ('free','starter','home','home_plus','move'));

select cron.schedule('bintrove-move-expiry', '7 * * * *', $job$
  update public.orgs set home_plan = 'free', plan_expires_at = null
  where home_plan = 'move' and plan_expires_at <= now()
$job$);
commit;

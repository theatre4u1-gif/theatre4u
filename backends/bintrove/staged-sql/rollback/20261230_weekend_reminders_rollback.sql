-- Undoes 20261230_weekend_reminders.sql. The button hides itself at once. Anyone still waiting for a reminder
-- won't get one, so look first: select send_on, count(*) from public.weekend_reminders where status = 'waiting' group by 1;
-- Run rollback/20261230_weekend_reminder_job_rollback.sql before this.
begin;
drop function if exists public.remind_me_this_weekend(uuid);
drop table if exists public.weekend_reminders;
drop function if exists public.weekend_reminder_day(timestamptz);
delete from public.email_sequence where email_num = 0; -- only the reminder's own notes
alter table public.email_sequence drop constraint if exists email_sequence_email_num_check;
alter table public.email_sequence add constraint email_sequence_email_num_check check (email_num between 1 and 6);
commit;

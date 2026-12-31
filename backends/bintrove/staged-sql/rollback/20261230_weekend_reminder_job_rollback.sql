-- Undoes 20261230_weekend_reminder_job.sql. No more reminders go out.
select cron.unschedule('bintrove-weekend-reminder');

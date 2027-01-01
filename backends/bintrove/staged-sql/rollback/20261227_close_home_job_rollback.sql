-- Stops the daily removal. Closed accounts then stay on hold until the job is scheduled again.
select cron.unschedule('bintrove-remove-closed-homes');

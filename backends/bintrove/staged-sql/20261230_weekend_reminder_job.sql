-- STAGED, NOT RUN. BinTrove database only (mdwuholylehviwezmadf). Run after the weekend-reminder function is
-- deployed there (verify_jwt false). Saturday and Sunday, three tries from 16:00 UTC (8 AM in California,
-- 9 AM in summer), before the daily follow-ups at 17:00. Running this file sends nothing by itself.
-- Undo: rollback/20261230_weekend_reminder_job_rollback.sql
select cron.schedule('bintrove-weekend-reminder', '*/20 16 * * 0,6', $job$
  select net.http_post(
    url := 'https://mdwuholylehviwezmadf.supabase.co/functions/v1/weekend-reminder',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-internal-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'internal_cron_secret' limit 1), '')),
    body := '{}'::jsonb,
    timeout_milliseconds := 60000
  );
$job$);

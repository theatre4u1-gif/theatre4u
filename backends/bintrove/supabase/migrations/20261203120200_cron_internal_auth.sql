-- BinTrove (project mdwuholylehviwezmadf) ONLY.
-- Step 3 — APPLY ONLY AFTER BOB APPROVES ENABLING FOLLOW-UPS and a dry run has been reviewed.
-- Replaces the daily job's command so it authenticates with x-internal-secret from Vault
-- (secret name 'internal_cron_secret'; same value as edge secret INTERNAL_CRON_SECRET).
-- Same name and schedule (17:00 UTC daily) as the existing job 'bintrove-email-sequence'.
select cron.schedule(
  'bintrove-email-sequence',
  '0 17 * * *',
  $cmd$ select net.http_post(
       url := 'https://mdwuholylehviwezmadf.supabase.co/functions/v1/email-sequence-scheduler',
       headers := jsonb_build_object('Content-Type','application/json',
         'x-internal-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'internal_cron_secret' limit 1), '')),
       body := '{}'::jsonb,
       timeout_milliseconds := 60000
     ); $cmd$
);

-- Pause without losing the job:   select cron.alter_job(job_id := (select jobid from cron.job where jobname='bintrove-email-sequence'), active := false);
-- Restore the original command:   see rollback/20261203120200_restore_original_cron.sql

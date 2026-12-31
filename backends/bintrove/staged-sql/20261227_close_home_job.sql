-- STAGED, NOT RUN. BinTrove database only (mdwuholylehviwezmadf). Run in the SQL editor,
-- after the close-home function is deployed there (verify_jwt false).
-- Once a day, asks close-home to permanently remove accounts whose 29-day hold is over.
-- Only accounts their owner closed are matched. Nothing is closed or removed by running this file.
-- Undo: rollback/20261227_close_home_job_rollback.sql
select cron.schedule('bintrove-remove-closed-homes', '20 10 * * *', $job$
  select net.http_post(
    url := 'https://mdwuholylehviwezmadf.supabase.co/functions/v1/close-home',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-internal-secret', coalesce((select decrypted_secret from vault.decrypted_secrets where name = 'internal_cron_secret' limit 1), '')),
    body := '{"action":"purge"}'::jsonb,
    timeout_milliseconds := 60000
  );
$job$);

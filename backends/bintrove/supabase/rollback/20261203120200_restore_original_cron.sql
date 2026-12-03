-- ROLLBACK for 20261203120200: the job command as deployed on 2026-12-03 (no auth header;
-- it is rejected with 401, which is the pre-repair state). Prefer pausing (active := false) instead.
select cron.schedule(
  'bintrove-email-sequence',
  '0 17 * * *',
  $cmd$ select net.http_post(
       url := 'https://mdwuholylehviwezmadf.supabase.co/functions/v1/email-sequence-scheduler',
       headers := '{"Content-Type": "application/json"}'::jsonb,
       body := '{}'::jsonb
     ); $cmd$
);

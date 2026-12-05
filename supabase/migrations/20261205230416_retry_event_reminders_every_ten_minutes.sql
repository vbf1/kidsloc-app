-- Retry reminder delivery throughout each one-hour notification slot.
-- The delivery ledger's unique rental/date/slot key prevents duplicate sends.
select cron.unschedule(jobid)
from cron.job
where jobname = 'kidsloc-event-reminders-hourly';

select cron.schedule(
  'kidsloc-event-reminders-hourly',
  '*/10 * * * *',
  $job$
    select net.http_post(
      url := 'https://wfwohnssvftegnhwdzmt.supabase.co/functions/v1/send-employee-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-brinque-webhook-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'brinque_push_webhook_secret')
      ),
      body := '{"action":"event_reminders"}'::jsonb
    );
  $job$
);

begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select has_table('public', 'delivery_runs', 'Premium logistics routes table exists');
select has_table('public', 'quote_followups', 'Premium quote follow-ups table exists');
select has_table('public', 'maintenance_attachments', 'Premium maintenance evidence table exists');
select has_table('public', 'customer_message_schedules', 'Premium scheduled messages table exists');
select has_column('public', 'customer_message_schedules', 'reminder_notified_at', 'Scheduled messages track push reminder delivery');
select has_column('public', 'customer_message_schedules', 'reminder_attempted_at', 'Scheduled messages track completed reminder attempts');
select has_column('public', 'quote_followups', 'reminder_attempted_at', 'Quote follow-ups track completed reminder attempts');
select has_table('public', 'company_team_tasks', 'Premium team task assignments table exists');
select has_table('public', 'company_team_task_events', 'Premium team task audit history table exists');

select ok(
  (select count(*) = 7
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('delivery_runs', 'delivery_run_stops', 'quote_followups', 'maintenance_attachments', 'customer_message_schedules', 'company_team_tasks', 'company_team_task_events')
     and c.relrowsecurity),
  'All new company-scoped Premium data tables enforce RLS'
);

select ok(
  exists (select 1 from storage.buckets where id = 'maintenance-evidence' and public = false),
  'Maintenance evidence storage bucket is private'
);

select ok(
  exists (select 1 from cron.job where jobname = 'kidsloc-customer-message-reminders-every-ten-minutes'),
  'Scheduled message reminders are registered with pg_cron'
);

select ok(
  to_regprocedure('public.move_delivery_run_stop(uuid,text)') is not null,
  'Route stop reordering uses a transactional server-side function'
);

select ok(
  exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'quote_followups' and policyname = 'quote_followups_premium_insert')
  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'customer_message_schedules' and policyname = 'customer_message_schedules_premium_insert')
  and exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'maintenance_attachments' and policyname = 'maintenance_attachments_premium_insert'),
  'New Premium write policies exist for CRM, messaging, and maintenance evidence'
);

select * from finish();
rollback;

begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select ok(
  exists (select 1 from information_schema.tables where table_schema='public' and table_name='company_notifications'),
  'company notifications table exists'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.company_notifications'::regclass),
  'company notifications enforce row level security'
);
select ok(
  has_table_privilege('authenticated','public.company_notifications','SELECT')
  and not has_table_privilege('anon','public.company_notifications','SELECT'),
  'only authenticated members can read notifications'
);
select ok(
  has_column_privilege('authenticated','public.company_notifications','read_at','UPDATE')
  and not has_column_privilege('authenticated','public.company_notifications','title','UPDATE')
  and not has_table_privilege('anon','public.company_notifications','UPDATE'),
  'members can only update the read marker'
);
select ok(
  not has_table_privilege('authenticated','public.company_notifications','INSERT')
  and not has_table_privilege('authenticated','public.company_notifications','DELETE'),
  'clients cannot forge or delete notification history'
);
select ok(
  exists (select 1 from pg_constraint where conrelid='public.company_notifications'::regclass and conname='company_notifications_dedupe'),
  'notification delivery is idempotent per recipient and event key'
);
select ok(
  exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_notifications'),
  'notifications are available to realtime subscribers'
);

select * from finish();
rollback;

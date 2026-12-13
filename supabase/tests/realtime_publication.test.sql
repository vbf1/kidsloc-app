begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_members'), 'company membership changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='customers'), 'customer changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='products'), 'product changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='rentals'), 'rental changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='rental_quotes'), 'quote changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='rental_contracts'), 'contract changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='financial_transactions'), 'financial transaction changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='payments'), 'payment changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='leads'), 'LeadFesta lead changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='team_messages'), 'team conversation changes are published');
select ok((select relreplident = 'f' from pg_class where oid = 'public.rentals'::regclass), 'rental deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.team_messages'::regclass), 'message deletes retain company data for realtime authorization');


select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='rental_preparation_items'), 'preparation item changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_preparation_templates'), 'preparation template changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='company_team_tasks'), 'team task changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='delivery_runs'), 'delivery run changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='delivery_run_stops'), 'delivery stop changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='maintenance_attachments'), 'maintenance attachment changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='customer_message_templates'), 'customer message template changes are published');
select ok(exists(select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='customer_message_logs'), 'customer message log changes are published');

select ok((select relreplident = 'f' from pg_class where oid = 'public.rental_preparation_items'::regclass), 'preparation item deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.company_preparation_templates'::regclass), 'preparation template deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.company_team_tasks'::regclass), 'team task deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.delivery_runs'::regclass), 'delivery run deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.delivery_run_stops'::regclass), 'delivery stop deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.maintenance_attachments'::regclass), 'maintenance attachment deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.customer_message_templates'::regclass), 'message template deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.customer_message_logs'::regclass), 'message log deletes retain company data for realtime authorization');
select ok((select relreplident = 'f' from pg_class where oid = 'public.company_notifications'::regclass), 'notification deletes retain company data for realtime authorization');

select * from finish();
rollback;

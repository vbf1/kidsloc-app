-- Premium subscription access is resolved by trusted server state, never client-supplied flags.
begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

select ok(
  exists (select 1 from information_schema.tables where table_schema='public' and table_name='company_subscriptions'),
  'company subscription table exists'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.company_subscriptions'::regclass),
  'company subscriptions has row level security enabled'
);
select ok(
  not has_table_privilege('anon','public.company_subscriptions','SELECT')
  and not has_table_privilege('authenticated','public.company_subscriptions','SELECT'),
  'public and authenticated clients cannot read subscription state directly'
);
select ok(
  not has_table_privilege('anon','public.company_subscriptions','INSERT')
  and not has_table_privilege('authenticated','public.company_subscriptions','INSERT')
  and not has_table_privilege('anon','public.company_subscriptions','UPDATE')
  and not has_table_privilege('authenticated','public.company_subscriptions','UPDATE'),
  'clients cannot create or modify subscription state'
);
select ok(
  has_table_privilege('service_role','public.company_subscriptions','SELECT')
  and has_table_privilege('service_role','public.company_subscriptions','INSERT')
  and has_table_privilege('service_role','public.company_subscriptions','UPDATE'),
  'trusted server role can manage subscriptions'
);
select ok(
  exists (select 1 from pg_indexes where schemaname='public' and indexname='company_subscriptions_provider_subscription_uidx'),
  'provider subscription identifiers are unique when present'
);
select ok(
  exists (select 1 from pg_indexes where schemaname='public' and indexname='company_subscriptions_provider_customer_uidx'),
  'provider customer identifiers are unique when present'
);
select ok(
  exists (
    select 1 from pg_trigger
    where tgrelid='public.company_subscriptions'::regclass
      and tgname='company_subscriptions_updated_at'
      and not tgisinternal
  ),
  'subscription updated_at is maintained automatically'
);
select ok(
  exists (select 1 from pg_indexes where schemaname='public' and indexname='company_subscriptions_status_period_idx'),
  'subscription status and period are indexed'
);
select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='company_subscriptions'
      and column_name='cancel_at_period_end' and is_nullable='NO'
  ),
  'cancellation-at-period-end state is explicit'
);
select ok(
  exists (
    select 1 from information_schema.columns
    where table_schema='public' and table_name='company_subscriptions'
      and column_name='grace_period_ends_at'
  )
  and exists (
    select 1 from pg_constraint
    where conrelid='public.company_subscriptions'::regclass
      and conname='company_subscriptions_premium_requires_provider'
  ),
  'Premium access has a bounded grace period and requires trusted billing provenance'
);
select ok(
  to_regprocedure('public.get_company_subscription_status(uuid)') is not null,
  'scoped subscription status RPC exists'
);
select ok(
  not has_function_privilege('anon','public.get_company_subscription_status(uuid)','EXECUTE')
  and has_function_privilege('authenticated','public.get_company_subscription_status(uuid)','EXECUTE'),
  'only authenticated users can call the subscription status RPC'
);
select ok(
  (select prosecdef from pg_proc where oid='public.get_company_subscription_status(uuid)'::regprocedure)
  and (select proconfig @> array['search_path=""'] from pg_proc where oid='public.get_company_subscription_status(uuid)'::regprocedure),
  'subscription status RPC is security definer with an empty search path'
);
select ok(
  pg_get_function_result('public.get_company_subscription_status(uuid)'::regprocedure) like '%premium_access boolean%',
  'subscription status RPC returns server-computed Premium entitlement'
);

select ok(
  exists (select 1 from information_schema.tables where table_schema='public' and table_name='company_subscription_events'),
  'billing webhook event ledger exists'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.company_subscription_events'::regclass),
  'billing webhook event ledger has row level security enabled'
);
select ok(
  not has_table_privilege('anon','public.company_subscription_events','SELECT')
  and not has_table_privilege('authenticated','public.company_subscription_events','SELECT')
  and has_table_privilege('service_role','public.company_subscription_events','INSERT'),
  'only trusted server role can read or write webhook event ledger'
);
select ok(
  exists (select 1 from pg_indexes where schemaname='public' and indexname='company_subscription_events_company_created_idx')
  and exists (
    select 1 from pg_constraint
    where conrelid='public.company_subscription_events'::regclass
      and contype='u'
      and conkey = array[
        (select attnum from pg_attribute where attrelid='public.company_subscription_events'::regclass and attname='billing_provider'),
        (select attnum from pg_attribute where attrelid='public.company_subscription_events'::regclass and attname='provider_event_id')
      ]::smallint[]
  ),
  'webhook event ledger supports company lookup and provider-event idempotency'
);

select * from finish();
rollback;

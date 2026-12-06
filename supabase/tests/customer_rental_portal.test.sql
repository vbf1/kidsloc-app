begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

select ok(
  exists (select 1 from information_schema.tables where table_schema='public' and table_name='rental_customer_portal_tokens'),
  'customer portal token table exists'
);
select ok(
  (select relrowsecurity from pg_class where oid='public.rental_customer_portal_tokens'::regclass),
  'customer portal token table has row level security enabled'
);
select ok(
  not has_table_privilege('anon','public.rental_customer_portal_tokens','SELECT')
  and not has_table_privilege('authenticated','public.rental_customer_portal_tokens','SELECT'),
  'anonymous and authenticated clients cannot read raw portal token records'
);
select ok(
  not has_table_privilege('anon','public.rental_customer_portal_tokens','INSERT')
  and not has_table_privilege('authenticated','public.rental_customer_portal_tokens','INSERT')
  and not has_table_privilege('anon','public.rental_customer_portal_tokens','UPDATE')
  and not has_table_privilege('authenticated','public.rental_customer_portal_tokens','UPDATE'),
  'clients cannot create or revoke portal token records directly'
);
select ok(
  has_table_privilege('service_role','public.rental_customer_portal_tokens','SELECT')
  and has_table_privilege('service_role','public.rental_customer_portal_tokens','INSERT')
  and has_table_privilege('service_role','public.rental_customer_portal_tokens','UPDATE'),
  'only the trusted Edge Function service role can manage portal token records'
);
select ok(
  exists (select 1 from pg_indexes where schemaname='public' and indexname='rental_customer_portal_tokens_lookup_idx')
  and exists (select 1 from pg_indexes where schemaname='public' and indexname='rental_customer_portal_tokens_one_active_per_rental'),
  'portal tokens have hash lookup and one-active-link-per-rental indexes'
);

select * from finish();
rollback;

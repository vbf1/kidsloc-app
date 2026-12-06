begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'rental_customer_portal_tokens'
      and indexname = 'rental_customer_portal_tokens_company_id_idx'
  ),
  'company foreign key has a supporting index'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public'
      and tablename = 'rental_customer_portal_tokens'
      and indexname = 'rental_customer_portal_tokens_created_by_idx'
  ),
  'created_by foreign key has a supporting index'
);

select * from finish();
rollback;

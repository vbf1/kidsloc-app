begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values ('d9500000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'premium-logistics@example.test', '', now(), now());
insert into public.companies (id, name, created_by)
values
  ('d9600000-0000-4000-8000-000000000001', 'Empresa QA Premium logística', 'd9500000-0000-4000-8000-000000000001'),
  ('d9600000-0000-4000-8000-000000000002', 'Empresa QA Gratuita logística', 'd9500000-0000-4000-8000-000000000001');
insert into public.company_members (company_id, user_id, role)
values
  ('d9600000-0000-4000-8000-000000000001', 'd9500000-0000-4000-8000-000000000001', 'admin'),
  ('d9600000-0000-4000-8000-000000000002', 'd9500000-0000-4000-8000-000000000001', 'admin');
insert into public.company_subscriptions (
  company_id, plan, status, current_period_start, current_period_end,
  activation_method, activated_by, activated_at
) values (
  'd9600000-0000-4000-8000-000000000001', 'premium', 'active',
  now() - interval '1 day', now() + interval '30 days',
  'manual_pix', 'd9500000-0000-4000-8000-000000000001', now()
);
insert into public.customers (id, company_id, name)
values ('d9700000-0000-4000-8000-000000000001', 'd9600000-0000-4000-8000-000000000001', 'Cliente QA rota');
insert into public.products (id, company_id, name, item_type, inventory_mode, total_quantity, daily_price, active)
values ('d9800000-0000-4000-8000-000000000001', 'd9600000-0000-4000-8000-000000000001', 'Brinquedo QA rota', 'toy', 'quantity', 2, 50, true);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd9500000-0000-4000-8000-000000000001', true);
select set_config('test.logistics_run_id', 'd9900000-0000-4000-8000-000000000001', true);

select lives_ok(
  $q$ insert into public.delivery_runs(id, company_id, service_date, title, created_by)
     values (
       current_setting('test.logistics_run_id')::uuid,
       'd9600000-0000-4000-8000-000000000001',
       current_date + 2, 'Rota QA', auth.uid()
     ) $q$,
  'Premium company can create a delivery route'
);

select set_config(
  'test.logistics_rental_id',
  public.create_rental_with_items(
    'd9600000-0000-4000-8000-000000000001',
    'd9700000-0000-4000-8000-000000000001',
    current_date + 2, current_date + 2, 'pending', 'customer_pickup',
    50, jsonb_build_array(jsonb_build_object(
      'product_id', 'd9800000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', 50
    )), 'Rua QA, 100', array[]::uuid[], time '09:00', time '12:00'
  )::text,
  true
);

select lives_ok(
  $q$ insert into public.delivery_run_stops(
       id, company_id, delivery_run_id, rental_id, stop_type, position, address_snapshot, customer_name_snapshot
     ) values (
       'd9910000-0000-4000-8000-000000000001',
       'd9600000-0000-4000-8000-000000000001',
       current_setting('test.logistics_run_id')::uuid,
       current_setting('test.logistics_rental_id')::uuid,
       'delivery', 1, 'Rua QA, 100', 'Cliente QA rota'
     ) $q$,
  'Premium company can add a company-scoped route stop'
);

select lives_ok(
  $q$ insert into public.delivery_run_stops(
       id, company_id, delivery_run_id, rental_id, stop_type, position, address_snapshot, customer_name_snapshot
     ) values (
       'd9920000-0000-4000-8000-000000000001',
       'd9600000-0000-4000-8000-000000000001',
       current_setting('test.logistics_run_id')::uuid,
       current_setting('test.logistics_rental_id')::uuid,
       'pickup', 2, 'Rua QA, 100', 'Cliente QA rota'
     ) $q$,
  'Premium company can add a second route stop'
);

select lives_ok(
  $q$ select public.move_delivery_run_stop(
       'd9920000-0000-4000-8000-000000000001', 'up'
     ) $q$,
  'Premium company can reorder route stops transactionally'
);

select is(
  (select position from public.delivery_run_stops where id = 'd9920000-0000-4000-8000-000000000001'),
  1,
  'Moved stop receives the previous position'
);

select is(
  (select position from public.delivery_run_stops where id = 'd9910000-0000-4000-8000-000000000001'),
  2,
  'Previous stop moves down without a duplicate position'
);

select throws_ok(
  $q$ insert into public.delivery_runs(company_id, service_date, title, created_by)
     values ('d9600000-0000-4000-8000-000000000002', current_date + 2, 'Rota gratuita', auth.uid()) $q$,
  '42501',
  null,
  'Free company cannot create Premium delivery routes'
);

reset role;
select * from finish();
rollback;

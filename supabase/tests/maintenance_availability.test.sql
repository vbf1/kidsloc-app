begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values ('d9100000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'maintenance-guard@example.test', '', now(), now());

insert into public.companies (id, name, created_by)
values ('d9200000-0000-4000-8000-000000000001', 'Empresa QA manutenção', 'd9100000-0000-4000-8000-000000000001');

insert into public.company_members (company_id, user_id, role)
values ('d9200000-0000-4000-8000-000000000001', 'd9100000-0000-4000-8000-000000000001', 'admin');

insert into public.customers (id, company_id, name)
values ('d9300000-0000-4000-8000-000000000001', 'd9200000-0000-4000-8000-000000000001', 'Cliente QA manutenção');

insert into public.products (id, company_id, name, item_type, inventory_mode, total_quantity, daily_price, active)
values ('d9400000-0000-4000-8000-000000000001', 'd9200000-0000-4000-8000-000000000001', 'Brinquedo em manutenção QA', 'toy', 'quantity', 2, 50, true);

insert into public.products (id, company_id, name, item_type, inventory_mode, total_quantity, daily_price, active)
values ('d9400000-0000-4000-8000-000000000002', 'd9200000-0000-4000-8000-000000000001', 'Brinquedo substituto QA', 'toy', 'quantity', 2, 50, true);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd9100000-0000-4000-8000-000000000001', true);

select lives_ok(
  $q$ insert into public.maintenance_records(company_id, product_id, status, description, started_at)
     values ('d9200000-0000-4000-8000-000000000001', 'd9400000-0000-4000-8000-000000000001', 'open', 'Reparo QA', current_date + 7) $q$,
  'maintenance can be opened when no active rental overlaps'
);

select throws_ok(
  $q$ select public.create_rental_with_items(
    'd9200000-0000-4000-8000-000000000001',
    'd9300000-0000-4000-8000-000000000001',
    current_date + 8, current_date + 9, 'pending', 'customer_pickup',
    50, jsonb_build_array(jsonb_build_object(
      'product_id', 'd9400000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', 50
    )), null, array[]::uuid[], time '09:00', time '18:00'
  ) $q$,
  'P0001',
  'Equipamento em manutenção no período selecionado e não pode ser reservado.',
  'rental overlapping an open maintenance window is rejected'
);

select lives_ok(
  $q$ select public.create_rental_with_items(
    'd9200000-0000-4000-8000-000000000001',
    'd9300000-0000-4000-8000-000000000001',
    current_date + 2, current_date + 3, 'pending', 'customer_pickup',
    50, jsonb_build_array(jsonb_build_object(
      'product_id', 'd9400000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', 50
    )), null, array[]::uuid[], time '09:00', time '18:00'
  ) $q$,
  'rental outside the maintenance window remains allowed'
);

select throws_ok(
  $q$ insert into public.maintenance_records(company_id, product_id, status, description, started_at)
     values ('d9200000-0000-4000-8000-000000000001', 'd9400000-0000-4000-8000-000000000001', 'open', 'Reparo conflitante QA', current_date + 2) $q$,
  'P0001',
  'Não é possível iniciar a manutenção: existe locação ativa deste equipamento no período.',
  'maintenance overlapping an existing active rental is rejected'
);

select lives_ok(
  $q$ select public.create_rental_with_items(
    'd9200000-0000-4000-8000-000000000001',
    'd9300000-0000-4000-8000-000000000001',
    current_date + 4, current_date + 5, 'pending', 'customer_pickup',
    50, jsonb_build_array(jsonb_build_object(
      'product_id', 'd9400000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', 50
    )), null, array[]::uuid[], time '09:00', time '18:00'
  ) $q$,
  'rental can be created outside the maintenance window before a later date edit'
);

select throws_ok(
  $q$ update public.rentals
       set start_date = current_date + 8, end_date = current_date + 9
     where company_id = 'd9200000-0000-4000-8000-000000000001'
       and customer_id = 'd9300000-0000-4000-8000-000000000001'
       and start_date = current_date + 4 $q$,
  'P0001',
  'Equipamento em manutenção no período selecionado e não pode ser reservado.',
  'editing an existing rental into a maintenance window is rejected'
);

select set_config(
  'test.replace_rental_id',
  public.create_rental_with_items(
    'd9200000-0000-4000-8000-000000000001',
    'd9300000-0000-4000-8000-000000000001',
    current_date + 5, current_date + 6, 'pending', 'customer_pickup', 50,
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd9400000-0000-4000-8000-000000000001', 'quantity', 1, 'unit_price', 50
    )), null, array[]::uuid[], time '09:00', time '18:00'
  )::text,
  true
);

select lives_ok(
  $q$ select public.update_rental_with_items(
    'd9200000-0000-4000-8000-000000000001',
    current_setting('test.replace_rental_id')::uuid,
    'd9300000-0000-4000-8000-000000000001',
    current_date + 8, current_date + 9, 'pending', 'customer_pickup', 50,
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd9400000-0000-4000-8000-000000000002', 'quantity', 1, 'unit_price', 50
    )), null, array[]::uuid[], time '09:00', time '18:00'
  ) $q$,
  'rental can replace an item under maintenance with another available item'
);

reset role;
select * from finish();
rollback;

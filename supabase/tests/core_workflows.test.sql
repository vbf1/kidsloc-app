begin;
create extension if not exists pgtap with schema extensions;
select plan(57);

insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values
  ('d1000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'core-admin@example.test', '', now(), now()),
  ('d1000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'core-staff@example.test', '', now(), now());

insert into public.companies (id, name, created_by)
values ('d2000000-0000-4000-8000-000000000001', 'Empresa QA fluxos principais', 'd1000000-0000-4000-8000-000000000001');

insert into public.company_members (company_id, user_id, role)
values
  ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000001', 'admin'),
  ('d2000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002', 'staff');

insert into public.customers (id, company_id, name, phone)
values ('d3000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'Cliente QA', '31999990000');

insert into public.products (id, company_id, name, item_type, inventory_mode, total_quantity, daily_price, active)
values ('d4000000-0000-4000-8000-000000000001', 'd2000000-0000-4000-8000-000000000001', 'Brinquedo QA', 'toy', 'quantity', 2, 50, true);

set local role authenticated;
select set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-000000000001', true);

select set_config(
  'test.quote_id',
  public.create_rental_quote_with_items(
    'd2000000-0000-4000-8000-000000000001',
    'd3000000-0000-4000-8000-000000000001',
    current_date + 7,
    current_date + 10,
    time '09:00',
    time '18:00',
    'delivery',
    'Rua QA, 100',
    10,
    5,
    'Teste automatizado do orçamento',
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd4000000-0000-4000-8000-000000000001',
      'quantity', 2,
      'unit_price', 50
    ))
  )::text,
  true
);

select ok(current_setting('test.quote_id', true) is not null, 'admin can create a quote with items');
select is(
  (select subtotal from public.rental_quotes where id = current_setting('test.quote_id')::uuid),
  100::numeric,
  'quote subtotal is calculated from its items'
);
select is(
  (select total_amount from public.rental_quotes where id = current_setting('test.quote_id')::uuid),
  105::numeric,
  'quote total includes delivery fee and discount'
);
select is(
  (select count(*)::integer from public.rental_quote_items where quote_id = current_setting('test.quote_id')::uuid),
  1,
  'quote item is stored with company scope'
);

update public.rental_quotes
set status = 'accepted'
where id = current_setting('test.quote_id')::uuid;

select set_config(
  'test.rental_id',
  public.convert_rental_quote_to_rental(current_setting('test.quote_id')::uuid)::text,
  true
);

select ok(current_setting('test.rental_id', true) is not null, 'accepted quote converts into a rental');
select is(
  (select status from public.rentals where id = current_setting('test.rental_id')::uuid),
  'pending',
  'converted rental starts in pending status'
);
select lives_ok(
  $q$ select public.set_rental_deposit_amount(
       'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid, 25
     ) $q$,
  'company admin can record a rental deposit'
);
select is(
  (select deposit_amount from public.rentals where id = current_setting('test.rental_id')::uuid),
  25::numeric,
  'rental deposit amount is persisted'
);
select is(
  (public.get_rental_payment_summary(
    'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid
  ) ->> 'deposit_remaining')::numeric,
  25::numeric,
  'payment summary exposes the pending deposit'
);
select is(
  (public.get_rental_payment_summary(
    'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid
  ) ->> 'balance_remaining')::numeric,
  105::numeric,
  'payment summary exposes the full remaining balance'
);
select throws_ok(
  $q$ select public.set_rental_deposit_amount(
       'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid, 106
     ) $q$,
  'P0001',
  'O sinal não pode ser maior que o valor total da locação.',
  'rental deposit cannot exceed the rental total'
);
select is(
  (select count(*)::integer from public.rental_items where rental_id = current_setting('test.rental_id')::uuid),
  1,
  'converted rental contains its reserved item'
);
select is(
  (select count(*)::integer from public.financial_transactions
   where rental_id = current_setting('test.rental_id')::uuid and transaction_type = 'income'),
  1,
  'rental creation automatically creates one financial income entry'
);
select is(
  (select amount from public.financial_transactions
   where rental_id = current_setting('test.rental_id')::uuid and transaction_type = 'income'),
  105::numeric,
  'automatic financial income matches the rental total'
);

select set_config(
  'test.transaction_id',
  (select id::text from public.financial_transactions
   where rental_id = current_setting('test.rental_id')::uuid and transaction_type = 'income'),
  true
);

select lives_ok(
  $q$ select public.register_rental_payment_stage(
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       'deposit', 'Pix', current_date
     ) $q$,
  'company admin can register the configured deposit with one action'
);
select is(
  (select sum(amount) from public.payments where transaction_id = current_setting('test.transaction_id')::uuid),
  25::numeric,
  'one-tap deposit records the configured deposit amount'
);

select lives_ok(
  $q$ select public.register_financial_payment(
       current_setting('test.transaction_id')::uuid, 40, 'Pix', current_date, 'Primeira parcela'
     ) $q$,
  'company admin can register a partial payment'
);
select is(
  (select status from public.financial_transactions where id = current_setting('test.transaction_id')::uuid),
  'pending',
  'partial payment keeps the transaction pending'
);
select lives_ok(
  $q$ select public.register_rental_payment_stage(
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       'balance', 'Pix', current_date
     ) $q$,
  'company admin can quit the entire remaining balance with one action'
);
select is(
  (select status from public.financial_transactions where id = current_setting('test.transaction_id')::uuid),
  'paid',
  'transaction becomes paid when all installments are received'
);
select is(
  (select count(*)::integer from public.payments where transaction_id = current_setting('test.transaction_id')::uuid),
  3,
  'each installment is preserved as a separate payment record'
);
select is(
  (select sum(amount) from public.payments where transaction_id = current_setting('test.transaction_id')::uuid),
  105::numeric,
  'one-tap balance action completes the rental total'
);
select throws_ok(
  $q$ select public.register_rental_payment_stage(
       'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid, 'deposit'
     ) $q$,
  'P0001',
  'O sinal desta locação já foi registrado.',
  'deposit action cannot register the same deposit twice'
);
select is(
  (public.get_rental_payment_summary(
    'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid
  ) ->> 'paid_total')::numeric,
  105::numeric,
  'payment summary reflects all registered payments'
);

select throws_ok(
  $q$ insert into public.payments(
       company_id, rental_id, transaction_id, amount, payment_method, paid_at, created_by
     ) values (
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       current_setting('test.transaction_id')::uuid,
       1, 'Pix', current_date, 'd1000000-0000-4000-8000-000000000001'
     ) $q$,
  'P0001',
  'O recebimento ultrapassa o saldo pendente.',
  'direct payment insert cannot over-collect a fully paid transaction'
);

select throws_ok(
  $q$ insert into public.payments(
       company_id, rental_id, amount, payment_method, paid_at, created_by
     ) values (
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       1, 'Pix', current_date, 'd1000000-0000-4000-8000-000000000001'
     ) $q$,
  'P0001',
  'Todo recebimento deve estar vinculado a um lançamento financeiro.',
  'direct payment insert cannot create an unlinked receipt'
);

select throws_ok(
  $q$ select public.create_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       'd3000000-0000-4000-8000-000000000001',
       current_date + 10,
       current_date + 10,
       'pending',
       'delivery',
       50,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1,
         'unit_price', 50
       )),
       'Rua QA, 100',
       array[]::uuid[],
       time '10:00',
       time '11:00'
     ) $q$,
  'P0001',
  'Estoque insuficiente para o brinquedo: Brinquedo QA.',
  'overlapping rental cannot exceed available quantity'
);

-- Reservations sequentially inside a larger requested window must be counted
-- by peak simultaneous occupancy, not by summing every intersecting rental.
select lives_ok(
  $q$ select public.create_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       'd3000000-0000-4000-8000-000000000001',
       current_date + 40, current_date + 40, 'pending', 'delivery', 50,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1, 'unit_price', 50
       )),
       'Rua QA, 100', array[]::uuid[], time '09:00', time '10:00'
     ) $q$,
  'first sequential rental reserves stock'
);
select lives_ok(
  $q$ select public.create_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       'd3000000-0000-4000-8000-000000000001',
       current_date + 40, current_date + 40, 'pending', 'delivery', 50,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1, 'unit_price', 50
       )),
       'Rua QA, 100', array[]::uuid[], time '11:00', time '12:00'
     ) $q$,
  'second non-overlapping rental can use the same stock later'
);
select lives_ok(
  $q$ select public.create_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       'd3000000-0000-4000-8000-000000000001',
       current_date + 40, current_date + 40, 'pending', 'delivery', 50,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1, 'unit_price', 50
       )),
       'Rua QA, 100', array[]::uuid[], time '09:00', time '12:00'
     ) $q$,
  'long rental is accepted when peak concurrent quantity remains within stock'
);
select throws_ok(
  $q$ select public.create_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       'd3000000-0000-4000-8000-000000000001',
       current_date + 40, current_date + 40, 'pending', 'delivery', 100,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 2, 'unit_price', 50
       )),
       'Rua QA, 100', array[]::uuid[], time '10:00', time '11:00'
     ) $q$,
  'P0001',
  'Estoque insuficiente para o brinquedo: Brinquedo QA.',
  'truly overlapping rental is rejected when peak concurrent stock is exceeded'
);

-- Direct Data API writes must not bypass the stock guard.
select set_config('test.direct_rental_id', gen_random_uuid()::text, true);
insert into public.rentals(
  id, company_id, customer_id, start_date, end_date, start_time, end_time,
  status, delivery_method, total_amount, created_by
) values (
  current_setting('test.direct_rental_id')::uuid,
  'd2000000-0000-4000-8000-000000000001',
  'd3000000-0000-4000-8000-000000000001',
  current_date + 40, current_date + 40, time '10:00', time '11:00',
  'pending', 'delivery', 100, 'd1000000-0000-4000-8000-000000000001'
);
select throws_ok(
  $q$ insert into public.rental_items(company_id, rental_id, product_id, quantity, unit_price, subtotal)
     values (
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.direct_rental_id')::uuid,
       'd4000000-0000-4000-8000-000000000001',
       2, 50, 100
     ) $q$,
  'P0001',
  'Estoque insuficiente para o brinquedo: Brinquedo QA.',
  'direct rental item insert cannot bypass stock availability'
);

select set_config(
  'test.direct_update_rental_id',
  public.create_rental_with_items(
    'd2000000-0000-4000-8000-000000000001',
    'd3000000-0000-4000-8000-000000000001',
    current_date + 25, current_date + 26, 'pending', 'delivery', 100,
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd4000000-0000-4000-8000-000000000001',
      'quantity', 2, 'unit_price', 50
    )),
    'Rua QA, 100', array[]::uuid[], time '09:00', time '18:00'
  )::text,
  true
);
select throws_ok(
  $q$ update public.rentals
       set start_date = current_date + 40, end_date = current_date + 40,
           start_time = time '10:00', end_time = time '11:00'
     where id = current_setting('test.direct_update_rental_id')::uuid $q$,
  'P0001',
  'Estoque insuficiente para o brinquedo: Brinquedo QA.',
  'direct rental date update cannot exceed peak available stock'
);

-- Atomic rental + deposit writes: a deposit validation failure must roll back
-- the rental creation or edit performed earlier in the same RPC transaction.
select throws_ok(
  $q$ select public.create_rental_with_items_and_deposit(
       'd2000000-0000-4000-8000-000000000001',
       'd3000000-0000-4000-8000-000000000001',
       current_date + 60, current_date + 60, 'pending', 'customer_pickup', 100,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1, 'unit_price', 100
       )),
       null, array[]::uuid[], time '09:00', time '10:00', 101
     ) $q$,
  'P0001',
  'O sinal não pode ser maior que o valor total da locação.',
  'invalid deposit rejects the entire rental creation'
);
select is(
  (select count(*)::integer from public.rentals
   where company_id = 'd2000000-0000-4000-8000-000000000001'
     and customer_id = 'd3000000-0000-4000-8000-000000000001'
     and start_date = current_date + 60),
  0,
  'failed atomic creation leaves no partial rental'
);
select set_config(
  'test.atomic_rental_id',
  public.create_rental_with_items_and_deposit(
    'd2000000-0000-4000-8000-000000000001',
    'd3000000-0000-4000-8000-000000000001',
    current_date + 60, current_date + 60, 'pending', 'customer_pickup', 100,
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd4000000-0000-4000-8000-000000000001',
      'quantity', 1, 'unit_price', 100
    )),
    null, array[]::uuid[], time '09:00', time '10:00', 25
  )::text,
  true
);
select is(
  (select deposit_amount from public.rentals
   where id = current_setting('test.atomic_rental_id')::uuid),
  25::numeric,
  'atomic creation persists rental and deposit together'
);
select throws_ok(
  $q$ select public.update_rental_with_items_and_deposit(
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.atomic_rental_id')::uuid,
       'd3000000-0000-4000-8000-000000000001',
       current_date + 60, current_date + 60, 'pending', 'customer_pickup', 120,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1, 'unit_price', 120
       )),
       null, array[]::uuid[], time '09:00', time '10:00', 121
     ) $q$,
  'P0001',
  'O sinal não pode ser maior que o valor total da locação.',
  'invalid deposit rejects the entire rental update'
);
select is(
  (select total_amount from public.rentals
   where id = current_setting('test.atomic_rental_id')::uuid),
  100::numeric,
  'failed atomic update rolls back the changed rental total'
);
select is(
  (select deposit_amount from public.rentals
   where id = current_setting('test.atomic_rental_id')::uuid),
  25::numeric,
  'failed atomic update preserves the previous deposit'
);

select set_config(
  'test.status_rental_id',
  public.create_rental_with_items(
    'd2000000-0000-4000-8000-000000000001',
    'd3000000-0000-4000-8000-000000000001',
    current_date + 20,
    current_date + 21,
    'pending',
    'delivery',
    50,
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd4000000-0000-4000-8000-000000000001',
      'quantity', 1,
      'unit_price', 50
    )),
    'Rua QA, 100',
    array[]::uuid[],
    time '09:00',
    time '18:00'
  )::text,
  true
);

select lives_ok(
  $q$ select public.update_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.status_rental_id')::uuid,
       'd3000000-0000-4000-8000-000000000001',
       current_date + 20,
       current_date + 21,
       'cancelled',
       'delivery',
       50,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1,
         'unit_price', 50
       )),
       'Rua QA, 100',
       array[]::uuid[],
       time '09:00',
       time '18:00'
     ) $q$,
  'editing a rental to cancelled status succeeds'
);
select ok(
  exists (
    select 1 from public.rental_events
    where rental_id = current_setting('test.status_rental_id')::uuid
      and event_type = 'status_changed'
  ),
  'rental status change is recorded as a dedicated event'
);
select is(
  (select description from public.rental_events
   where rental_id = current_setting('test.status_rental_id')::uuid
     and event_type = 'status_changed'
   limit 1),
  'Status da locação alterado de "pending" para "cancelled".',
  'status event records both previous and new status'
);

-- Rental totals cannot be reduced below amounts already received.
select throws_ok(
  $q$ select public.update_rental_with_items_and_deposit(
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       'd3000000-0000-4000-8000-000000000001',
       current_date + 10, current_date + 10, 'pending', 'delivery', 100,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 2, 'unit_price', 50
       )),
       'Rua QA, 100', array[]::uuid[], time '09:00', time '18:00', 25
     ) $q$,
  'P0001',
  'O novo valor da locação não pode ser menor que o total já recebido (R$ 105.00). Estorne ou ajuste os recebimentos antes de reduzir o valor.',
  'rental total cannot be reduced below recorded payments'
);
select is(
  (select total_amount from public.rentals where id = current_setting('test.rental_id')::uuid),
  105::numeric,
  'rejected reduction preserves the original rental total'
);
select is(
  (select amount from public.financial_transactions where id = current_setting('test.transaction_id')::uuid),
  105::numeric,
  'rejected reduction preserves the matching financial amount'
);

-- Legacy transactions marked paid without payment rows must also be protected.
select set_config(
  'test.legacy_paid_rental_id',
  public.create_rental_with_items(
    'd2000000-0000-4000-8000-000000000001',
    'd3000000-0000-4000-8000-000000000001',
    current_date + 61, current_date + 61, 'pending', 'customer_pickup', 60,
    jsonb_build_array(jsonb_build_object(
      'product_id', 'd4000000-0000-4000-8000-000000000001',
      'quantity', 1, 'unit_price', 60
    )),
    null, array[]::uuid[], time '09:00', time '10:00'
  )::text,
  true
);
update public.financial_transactions
set status = 'paid'
where rental_id = current_setting('test.legacy_paid_rental_id')::uuid
  and category = 'locacao';
select is(
  (select count(*)::integer from public.payments p
   join public.financial_transactions f on f.id = p.transaction_id
   where f.rental_id = current_setting('test.legacy_paid_rental_id')::uuid),
  0,
  'legacy paid transaction has no individual payment history'
);
select throws_ok(
  $q$ select public.update_rental_with_items(
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.legacy_paid_rental_id')::uuid,
       'd3000000-0000-4000-8000-000000000001',
       current_date + 61, current_date + 61, 'pending', 'customer_pickup', 50,
       jsonb_build_array(jsonb_build_object(
         'product_id', 'd4000000-0000-4000-8000-000000000001',
         'quantity', 1, 'unit_price', 50
       )),
       null, array[]::uuid[], time '09:00', time '10:00'
     ) $q$,
  'P0001',
  'O novo valor da locação não pode ser menor que o total já recebido (R$ 60.00). Estorne ou ajuste os recebimentos antes de reduzir o valor.',
  'legacy fully-paid rental without payment rows cannot be reduced'
);
select is(
  (select total_amount from public.rentals
   where id = current_setting('test.legacy_paid_rental_id')::uuid),
  60::numeric,
  'legacy paid rental total remains unchanged after rejected reduction'
);

select set_config('request.jwt.claim.sub', 'd1000000-0000-4000-8000-000000000002', true);
select throws_ok(
  $q$ select public.register_rental_payment_stage(
       'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid, 'balance'
     ) $q$,
  'P0001',
  'Somente proprietários e administradores podem registrar recebimentos.',
  'staff cannot register one-tap rental payments'
);
select throws_ok(
  $q$ select public.set_rental_deposit_amount(
       'd2000000-0000-4000-8000-000000000001', current_setting('test.rental_id')::uuid, 30
     ) $q$,
  'P0001',
  'Você não tem permissão para editar esta locação.',
  'staff without rental assignment cannot edit the deposit'
);
select throws_ok(
  $q$ select public.register_financial_payment(
       current_setting('test.transaction_id')::uuid, 1, 'Pix', current_date, null
     ) $q$,
  'P0001',
  'Lançamento financeiro não encontrado ou sem acesso.',
  'staff cannot register financial payments'
);

reset role;
select set_config(
  'test.contract_token',
  'kidsloc-public-contract-test-token-2026-unique',
  true
);
insert into public.rental_contracts (
  company_id, rental_id, status, signature_method, contract_snapshot,
  token_hash, token_expires_at, sent_at, created_by
)
values (
  'd2000000-0000-4000-8000-000000000001',
  current_setting('test.rental_id')::uuid,
  'sent',
  'in_app',
  jsonb_build_object('test', true, 'company', 'Empresa QA fluxos principais'),
  encode(extensions.digest(convert_to(current_setting('test.contract_token'), 'UTF8'), 'sha256'), 'hex'),
  now() + interval '1 day',
  now(),
  'd1000000-0000-4000-8000-000000000001'
);

set local role anon;
select ok(
  not has_function_privilege('anon', 'public.get_public_rental_contract(text)', 'EXECUTE'),
  'anonymous contract reads are routed through the rate-limited Edge Function'
);
select throws_ok(
  $q$ select public.sign_public_rental_contract(
    current_setting('test.contract_token'),
    'Cliente QA',
    '12345678900',
    '31999990000',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="M 12.0 10.0 L 30.0 40.0" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'Declaro que li e concordo com os termos deste contrato de locação. Reconheço esta assinatura eletrônica como manifestação da minha vontade e autorizo o registro dos meus dados, assinatura, data e hora para comprovação do aceite.',
    'KidsLoc automated test'
  ) $q$,
  '42501',
  null,
  'anonymous users cannot execute the legacy SQL signing function'
);

reset role;
set local role service_role;
select is(
  public.sign_public_rental_contract(
    current_setting('test.contract_token'),
    'Cliente QA',
    '12345678900',
    '31999990000',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="M 12.0 10.0 L 30.0 40.0" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'Declaro que li e concordo com os termos deste contrato de locação. Reconheço esta assinatura eletrônica como manifestação da minha vontade e autorizo o registro dos meus dados, assinatura, data e hora para comprovação do aceite.',
    'KidsLoc automated test'
  ),
  true,
  'server-side role can sign only with the exact consent and in-app method'
);

reset role;
select is(
  (select status from public.rental_contracts
   where token_hash = encode(extensions.digest(convert_to(current_setting('test.contract_token'), 'UTF8'), 'sha256'), 'hex')),
  'signed',
  'signed contract status is persisted'
);
select ok(
  (select signed_at is not null and signer_name = 'Cliente QA'
          and signer_document = '12345678900'
          and signature_svg like '<svg%'
          and consent_text = 'Declaro que li e concordo com os termos deste contrato de locação. Reconheço esta assinatura eletrônica como manifestação da minha vontade e autorizo o registro dos meus dados, assinatura, data e hora para comprovação do aceite.'
   from public.rental_contracts
   where token_hash = encode(extensions.digest(convert_to(current_setting('test.contract_token'), 'UTF8'), 'sha256'), 'hex')),
  'contract stores signer identity, consent, timestamp and signature evidence'
);

set local role service_role;
select is(
  public.sign_public_rental_contract(
    current_setting('test.contract_token'),
    'Cliente QA',
    '12345678900',
    '31999990000',
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="M 12.0 10.0 L 30.0 40.0" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    'Declaro que li e concordo com os termos deste contrato de locação. Reconheço esta assinatura eletrônica como manifestação da minha vontade e autorizo o registro dos meus dados, assinatura, data e hora para comprovação do aceite.',
    'KidsLoc automated test'
  ),
  false,
  'a signed contract cannot be signed again with the same token'
);
reset role;

select * from finish();
rollback;

-- Keep the stock concurrency regression checks visible to CI.

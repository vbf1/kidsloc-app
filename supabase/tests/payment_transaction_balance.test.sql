begin;
create extension if not exists pgtap with schema extensions;
select plan(2);

select throws_ok(
  $$ insert into public.payments(
       company_id, rental_id, transaction_id, amount, payment_method, paid_at, created_by
     ) values (
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       current_setting('test.transaction_id')::uuid,
       1, 'Pix', current_date, 'd1000000-0000-4000-8000-000000000001'
     ) $$,
  'P0001',
  'O recebimento ultrapassa o saldo pendente.',
  'direct payment insert cannot over-collect a fully paid transaction'
);

select throws_ok(
  $$ insert into public.payments(
       company_id, rental_id, amount, payment_method, paid_at, created_by
     ) values (
       'd2000000-0000-4000-8000-000000000001',
       current_setting('test.rental_id')::uuid,
       1, 'Pix', current_date, 'd1000000-0000-4000-8000-000000000001'
     ) $$,
  'P0001',
  'Todo recebimento deve estar vinculado a um lançamento financeiro.',
  'direct payment insert cannot create an unlinked receipt'
);

select * from finish();
rollback;

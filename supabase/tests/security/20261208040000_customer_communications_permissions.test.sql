begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

insert into auth.users (id, aud, role, email, encrypted_password, created_at, updated_at)
values
 ('b1000000-0000-4000-8000-000000000001','authenticated','authenticated','comm-admin@example.test','',now(),now()),
 ('b1000000-0000-4000-8000-000000000002','authenticated','authenticated','comm-read@example.test','',now(),now()),
 ('b1000000-0000-4000-8000-000000000003','authenticated','authenticated','comm-none@example.test','',now(),now());

insert into public.companies (id,name,created_by)
values ('b2000000-0000-4000-8000-000000000001','Empresa QA comunicação','b1000000-0000-4000-8000-000000000001');

insert into public.company_members (company_id,user_id,role)
values
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000001','admin'),
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000002','staff'),
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000003','staff');

insert into public.company_member_permissions(company_id,user_id,permissions)
values
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000002',
  '{"customers":{"view":true,"create":false,"update":false,"delete":false}}'::jsonb),
 ('b2000000-0000-4000-8000-000000000001','b1000000-0000-4000-8000-000000000003','{}'::jsonb);

insert into public.customer_message_templates(company_id,title,category,body,created_by)
values ('b2000000-0000-4000-8000-000000000001','Modelo privado','general','Texto interno','b1000000-0000-4000-8000-000000000001');

insert into public.customer_message_logs(company_id,recipient_name,recipient_phone,message_body,status,created_by)
values ('b2000000-0000-4000-8000-000000000001','Cliente QA','31999990000','Mensagem confidencial','prepared','b1000000-0000-4000-8000-000000000001');

set local role authenticated;
select set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-000000000002',true);

select is((select count(*)::integer from public.customer_message_logs),1,
 'staff with Customers view permission can read message history');
select is((select count(*)::integer from public.customer_message_templates),1,
 'staff with Customers view permission can read message templates');

select throws_ok(
 $$ insert into public.customer_message_logs(company_id,recipient_name,recipient_phone,message_body,created_by)
    values ('b2000000-0000-4000-8000-000000000001','Outro','31999990001','Tentativa','b1000000-0000-4000-8000-000000000002') $$,
 '42501',
 'new row violates row-level security policy "customer_message_logs_module_insert" for table "customer_message_logs"',
 'staff without Customers create permission cannot insert message history'
);

update public.customer_message_logs set status='sent' where company_id='b2000000-0000-4000-8000-000000000001';
select is((select status from public.customer_message_logs limit 1),'prepared',
 'staff without Customers update permission cannot change message history');

update public.customer_message_templates set body='Texto alterado' where company_id='b2000000-0000-4000-8000-000000000001';
select is((select body from public.customer_message_templates limit 1),'Texto interno',
 'staff without Customers update permission cannot alter templates');

select set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-000000000003',true);
select is((select count(*)::integer from public.customer_message_logs),0,
 'staff without Customers view permission cannot read message history');
select is((select count(*)::integer from public.customer_message_templates),0,
 'staff without Customers view permission cannot read templates');

select set_config('request.jwt.claim.sub','b1000000-0000-4000-8000-000000000001',true);
select is((select count(*)::integer from public.customer_message_logs),1,
 'company admin retains access to message history');
select is((select count(*)::integer from public.customer_message_templates),1,
 'company admin retains access to templates');

reset role;
select ok(exists(select 1 from pg_policies where schemaname='public' and tablename='customer_message_logs' and policyname='customer_message_logs_module_select' and permissive='RESTRICTIVE'),
 'message history SELECT permission is enforced as a restrictive policy');
select ok(exists(select 1 from pg_policies where schemaname='public' and tablename='customer_message_templates' and policyname='customer_message_templates_module_select' and permissive='RESTRICTIVE'),
 'template SELECT permission is enforced as a restrictive policy');

select * from finish();
rollback;

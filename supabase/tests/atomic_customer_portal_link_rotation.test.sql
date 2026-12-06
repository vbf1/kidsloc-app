begin;
create extension if not exists pgtap with schema extensions;
select plan(4);

select ok(
  to_regprocedure('public.rotate_rental_customer_portal_token(uuid,uuid,text,timestamp with time zone,uuid)') is not null,
  'atomic customer portal token rotation function exists'
);
select ok(
  not has_function_privilege('anon','public.rotate_rental_customer_portal_token(uuid,uuid,text,timestamp with time zone,uuid)','EXECUTE')
  and not has_function_privilege('authenticated','public.rotate_rental_customer_portal_token(uuid,uuid,text,timestamp with time zone,uuid)','EXECUTE')
  and has_function_privilege('service_role','public.rotate_rental_customer_portal_token(uuid,uuid,text,timestamp with time zone,uuid)','EXECUTE'),
  'only service role can rotate customer portal tokens'
);
select ok(
  (select prosecdef from pg_proc where oid='public.rotate_rental_customer_portal_token(uuid,uuid,text,timestamp with time zone,uuid)'::regprocedure),
  'token rotation runs with controlled definer privileges'
);
select ok(
  (select proconfig @> array['search_path=""'] from pg_proc where oid='public.rotate_rental_customer_portal_token(uuid,uuid,text,timestamp with time zone,uuid)'::regprocedure),
  'token rotation uses an empty search path'
);

select * from finish();
rollback;

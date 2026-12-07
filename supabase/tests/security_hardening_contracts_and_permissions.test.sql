begin;
create extension if not exists pgtap with schema extensions;
select plan(7);

select ok(
  not has_function_privilege('anon', 'public.sign_public_rental_contract(text,text,text,text,text,text,text)', 'EXECUTE'),
  'anonymous role cannot execute the legacy signing RPC'
);
select ok(
  not has_function_privilege('authenticated', 'public.sign_public_rental_contract(text,text,text,text,text,text,text)', 'EXECUTE'),
  'authenticated role cannot execute the legacy signing RPC'
);
select ok(
  has_function_privilege('service_role', 'public.sign_public_rental_contract(text,text,text,text,text,text,text)', 'EXECUTE'),
  'only the server-side service role can execute the legacy signing RPC'
);
select ok(
  position('signature_method = ''in_app''' in pg_get_functiondef('public.sign_public_rental_contract(text,text,text,text,text,text,text)'::regprocedure)) > 0,
  'SQL signing function enforces in-app signature mode'
);
select ok(
  position('p_consent_text is distinct from v_required_consent' in pg_get_functiondef('public.sign_public_rental_contract(text,text,text,text,text,text,text)'::regprocedure)) > 0,
  'SQL signing function enforces exact consent text'
);
select ok(
  position('if not found then return false; end if;' in pg_get_functiondef('public.has_company_module_permission(uuid,text,text)'::regprocedure)) > 0,
  'missing staff permission rows fail closed'
);
select is(
  (select count(*)::integer from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and policyname in ('product_images_storage_insert','product_images_storage_select','product_images_storage_update','product_images_storage_delete')
     and (coalesce(qual, '') || coalesce(with_check, '')) ilike '%has_company_module_permission%'),
  4,
  'all product image policies enforce granular inventory permissions'
);

select * from finish();
rollback;

-- Regression checks for the contract-signing and staff-permission hardening migration.
begin;

do $$
declare
  v_sign_oid regprocedure := 'public.sign_public_rental_contract(text,text,text,text,text,text,text)'::regprocedure;
  v_sign_def text;
  v_perm_def text;
  v_policy_count integer;
begin
  if has_function_privilege('anon', v_sign_oid, 'execute')
     or has_function_privilege('authenticated', v_sign_oid, 'execute') then
    raise exception 'Public roles must not execute the legacy contract-signing RPC';
  end if;

  select pg_get_functiondef(v_sign_oid) into v_sign_def;
  if position('signature_method = ''in_app''' in v_sign_def) = 0 then
    raise exception 'SQL signing function must enforce in_app signature method';
  end if;
  if position('p_consent_text is distinct from v_required_consent' in v_sign_def) = 0 then
    raise exception 'SQL signing function must enforce exact consent text';
  end if;

  select pg_get_functiondef('public.has_company_module_permission(uuid,text,text)'::regprocedure)
    into v_perm_def;
  if position('if not found then return false; end if;' in v_perm_def) = 0 then
    raise exception 'Missing staff permission rows must fail closed';
  end if;

  select count(*) into v_policy_count
  from pg_policies
  where schemaname = 'storage'
    and tablename = 'objects'
    and policyname in (
      'product_images_storage_insert',
      'product_images_storage_select',
      'product_images_storage_update',
      'product_images_storage_delete'
    )
    and coalesce(qual, '') || coalesce(with_check, '') ilike '%has_company_module_permission%';
  if v_policy_count <> 4 then
    raise exception 'All four product image policies must enforce module permissions';
  end if;
end;
$$;

rollback;

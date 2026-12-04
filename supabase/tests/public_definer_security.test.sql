begin;
create extension if not exists pgtap with schema extensions;
select plan(35);
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.get_public_rental_contract(text)'::regprocedure), 'public contract lookup uses an empty search_path');
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.sign_public_rental_contract(text,text,text,text,text,text,text)'::regprocedure), 'public contract signing uses an empty search_path');
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.sync_rental_financial_income()'::regprocedure), 'rental financial trigger uses an empty search_path');
select ok(not has_function_privilege('anon', 'public.sync_rental_financial_income()', 'EXECUTE') and not has_function_privilege('authenticated', 'public.sync_rental_financial_income()', 'EXECUTE'), 'trigger function cannot be called directly through the API');
select ok(has_function_privilege('anon', 'public.get_public_rental_contract(text)', 'EXECUTE') and has_function_privilege('anon', 'public.sign_public_rental_contract(text,text,text,text,text,text,text)', 'EXECUTE'), 'public contract links retain anonymous lookup and signing access');
select ok((select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.sign_company_rental_contract(uuid,text,text,text,text,text)'::regprocedure), 'company contract signing uses guarded definer security and an empty search_path');
select ok(not has_function_privilege('anon', 'public.sign_company_rental_contract(uuid,text,text,text,text,text)', 'EXECUTE'), 'anonymous users cannot sign as the company');
select ok(has_function_privilege('authenticated', 'public.sign_company_rental_contract(uuid,text,text,text,text,text)', 'EXECUTE'), 'authenticated company users can call the owner signature RPC');

select ok((select position('status <> ''signed''' in qual)>0 and position('owner_signed_at IS NULL' in qual)>0 from pg_policies where schemaname='public' and tablename='rental_contracts' and policyname='rental_contracts_update_unfinalized_assigned'), 'direct contract updates exclude signed and owner-signed contracts');
select ok((select position('status <> ''signed''' in with_check)>0 and position('owner_signed_at IS NULL' in with_check)>0 from pg_policies where schemaname='public' and tablename='rental_contracts' and policyname='rental_contracts_update_unfinalized_assigned'), 'direct contract updates cannot finalize signature evidence');
select ok((select position('status <> ''signed''' in qual)>0 and position('owner_signed_at IS NULL' in qual)>0 from pg_policies where schemaname='public' and tablename='rental_contracts' and policyname='rental_contracts_delete_unfinalized_assigned'), 'signed and owner-signed contracts cannot be deleted directly');
select ok((select position('status <> ''signed''' in with_check)>0 and position('owner_signed_at IS NULL' in with_check)>0 from pg_policies where schemaname='storage' and tablename='objects' and policyname='rental_contracts_storage_insert'), 'direct uploads cannot replace finalized contract evidence');
select ok((select position('status <> ''signed''' in qual)>0 and position('owner_signed_at IS NULL' in qual)>0 from pg_policies where schemaname='storage' and tablename='objects' and policyname='rental_contracts_storage_update'), 'direct updates cannot overwrite signed contract PDFs');
select ok((select position('status <> ''signed''' in with_check)>0 and position('owner_signed_at IS NULL' in with_check)>0 from pg_policies where schemaname='storage' and tablename='objects' and policyname='rental_contracts_storage_update'), 'direct updates cannot move files into finalized contract paths');
select ok((select position('status <> ''signed''' in qual)>0 and position('owner_signed_at IS NULL' in qual)>0 from pg_policies where schemaname='storage' and tablename='objects' and policyname='rental_contracts_storage_delete'), 'signed contract PDFs cannot be deleted directly');
select ok((select public is false from storage.buckets where id='rental-contracts'), 'rental contract storage bucket remains private');


select ok(public.is_valid_contract_signature_svg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="M 12.0 10.0 L 30.0 40.0" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'), 'valid signature strokes are accepted');
select ok(not public.is_valid_contract_signature_svg('<svg><script>alert(1)</script></svg>'), 'script-bearing or malformed SVG signatures are rejected');
select ok(not public.is_valid_contract_signature_svg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="M 12 10 L 601 40" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'), 'signature coordinates outside the drawing area are rejected');
select ok(not public.is_valid_contract_signature_svg('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="M 12 10" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>'), 'signature strokes with fewer than two points are rejected');
select ok((select position('is_valid_contract_signature_svg' in pg_get_functiondef('public.sign_public_rental_contract(text,text,text,text,text,text,text)'::regprocedure))>0), 'public contract signing invokes strict signature validation');
select ok((select position('is_valid_contract_signature_svg' in pg_get_functiondef('public.sign_company_rental_contract(uuid,text,text,text,text,text)'::regprocedure))>0), 'company contract signing invokes strict signature validation');


select ok((select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.send_public_rental_contract_link(uuid,text)'::regprocedure), 'contract link generation uses guarded definer security');
select ok((select prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.update_rental_contract_snapshot(uuid,jsonb,boolean)'::regprocedure), 'contract snapshot updates use guarded definer security');
select ok(has_function_privilege('authenticated','public.send_public_rental_contract_link(uuid,text)','EXECUTE') and not has_function_privilege('anon','public.send_public_rental_contract_link(uuid,text)','EXECUTE'), 'only authenticated users can generate contract links');
select ok(has_function_privilege('authenticated','public.update_rental_contract_snapshot(uuid,jsonb,boolean)','EXECUTE') and not has_function_privilege('anon','public.update_rental_contract_snapshot(uuid,jsonb,boolean)','EXECUTE'), 'only authenticated users can update contract snapshots');
select ok(not has_table_privilege('authenticated','public.rental_contracts','UPDATE'), 'authenticated users cannot directly update contract records');
select ok(not has_function_privilege('anon','public.sign_company_rental_contract(uuid,text,text,text,text,text)','EXECUTE'), 'anonymous users cannot call the company signature RPC');

select ok((select position('token_expires_at>now()' in pg_get_functiondef('public.get_public_rental_contract(text)'::regprocedure))>0 and position('status in (''sent'',''viewed'')' in pg_get_functiondef('public.get_public_rental_contract(text)'::regprocedure))>0), 'unsigned public contract links expire before signing');
select ok((select position('and status=''signed''' in pg_get_functiondef('public.get_public_rental_contract(text)'::regprocedure))>0), 'executed contracts remain accessible through their original customer link');

select ok((select position('has_company_role' in qual)>0 and position('owner' in qual)>0 and position('admin' in qual)>0 from pg_policies where schemaname='public' and tablename='financial_transactions' and policyname='financial_transactions_select_owner_admin') and not exists(select 1 from pg_policies where schemaname='public' and tablename='financial_transactions' and policyname='financial_transactions_select_company_members'), 'financial ledger reads are restricted to company owners and admins');

select ok(exists(select 1 from pg_policies where schemaname='public' and tablename='products' and policyname='products_delete_owner_admin' and permissive='PERMISSIVE') and exists(select 1 from pg_policies where schemaname='public' and tablename='products' and policyname='product_delete_owner_admin_only' and permissive='RESTRICTIVE'), 'product deletion combines the owner/admin grant with platform-owner-aware restriction');
select ok(not exists(select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='profile_select_self') and exists(select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='profiles_select_company_members'), 'profile visibility uses the single policy that already includes self access');
select ok(not exists(select 1 from pg_policies where schemaname='public' and tablename='rental_responsibles' and policyname='rental_responsibles_select_creator_or_assigned') and exists(select 1 from pg_policies where schemaname='public' and tablename='rental_responsibles' and policyname='rental_responsibles_scope_select'), 'rental responsible visibility retains the broader scoped policy');
select ok(exists(select 1 from pg_policies where schemaname='public' and tablename='rentals' and policyname='rentals_select_creator_or_assigned' and permissive='PERMISSIVE') and exists(select 1 from pg_policies where schemaname='public' and tablename='rentals' and policyname='rentals_scope_select' and permissive='RESTRICTIVE'), 'rental visibility combines creator/assignee grant with scoped restriction');

select * from finish();
rollback;

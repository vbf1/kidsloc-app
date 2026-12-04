begin;
create extension if not exists pgtap with schema extensions;
select plan(16);
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.get_public_rental_contract(text)'::regprocedure), 'public contract lookup uses an empty search_path');
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.sign_public_rental_contract(text,text,text,text,text,text,text)'::regprocedure), 'public contract signing uses an empty search_path');
select ok((select 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.sync_rental_financial_income()'::regprocedure), 'rental financial trigger uses an empty search_path');
select ok(not has_function_privilege('anon', 'public.sync_rental_financial_income()', 'EXECUTE') and not has_function_privilege('authenticated', 'public.sync_rental_financial_income()', 'EXECUTE'), 'trigger function cannot be called directly through the API');
select ok(has_function_privilege('anon', 'public.get_public_rental_contract(text)', 'EXECUTE') and has_function_privilege('anon', 'public.sign_public_rental_contract(text,text,text,text,text,text,text)', 'EXECUTE'), 'public contract links retain anonymous lookup and signing access');
select ok((select not prosecdef and 'search_path=""' = any(proconfig) from pg_proc where oid = 'public.sign_company_rental_contract(uuid,text,text,text,text,text)'::regprocedure), 'company contract signing uses invoker security and an empty search_path');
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

select * from finish();
rollback;

-- Hardening: public rental contract signing and least-privilege staff defaults.
-- This migration is intentionally staged in a feature branch; do not apply to production
-- until the paired Edge Function and web client changes have passed CI and review.

create or replace function public.get_public_rental_contract(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_contract public.rental_contracts%rowtype;
begin
  if p_token is null or length(p_token) < 40 or length(p_token) > 200 then
    return null;
  end if;

  update public.rental_contracts
  set viewed_at = coalesce(viewed_at, now()),
      status = case when status = 'sent' then 'viewed' else status end
  where token_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    and token_expires_at > now()
    and status in ('sent', 'viewed')
  returning * into v_contract;

  if not found then
    select * into v_contract
    from public.rental_contracts
    where token_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
      and status = 'signed';
    if not found then return null; end if;
  end if;

  return jsonb_build_object(
    'id', v_contract.id,
    'contract_number', v_contract.contract_number,
    'status', v_contract.status,
    'signature_method', v_contract.signature_method,
    'snapshot', v_contract.contract_snapshot,
    'signed_at', v_contract.signed_at,
    'signer_name', v_contract.signer_name,
    'signer_document', v_contract.signer_document,
    'signer_phone', v_contract.signer_phone,
    'signature_svg', v_contract.signature_svg,
    'consent_text', v_contract.consent_text,
    'owner_signed_at', v_contract.owner_signed_at,
    'owner_signer_name', v_contract.owner_signer_name,
    'owner_signer_document', v_contract.owner_signer_document,
    'owner_signature_svg', v_contract.owner_signature_svg,
    'owner_consent_text', v_contract.owner_consent_text
  );
end;
$function$;

create or replace function public.sign_public_rental_contract(
  p_token text,
  p_signer_name text,
  p_signer_document text,
  p_signer_phone text,
  p_signature_svg text,
  p_consent_text text,
  p_user_agent text default null
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_id uuid;
  v_required_consent constant text :=
    'Declaro que li e concordo com os termos deste contrato de locação. Reconheço esta assinatura eletrônica como manifestação da minha vontade e autorizo o registro dos meus dados, assinatura, data e hora para comprovação do aceite.';
begin
  if p_token is null or length(p_token) < 40 or length(p_token) > 200 then
    return false;
  end if;

  if nullif(trim(p_signer_name), '') is null
     or length(trim(p_signer_name)) < 3
     or nullif(trim(p_signer_document), '') is null
     or nullif(trim(p_signature_svg), '') is null
     or p_consent_text is distinct from v_required_consent then
    raise exception 'Preencha os dados, assine e confirme o consentimento apresentado.';
  end if;

  if length(p_signer_name) > 180
     or length(p_signer_document) > 40
     or length(coalesce(p_signer_phone, '')) > 40
     or length(p_signature_svg) > 12000
     or length(p_consent_text) > 500 then
    raise exception 'Dados de assinatura excedem o limite permitido.';
  end if;

  if not public.is_valid_contract_signature_svg(p_signature_svg) then
    raise exception 'Assinatura inválida.';
  end if;

  update public.rental_contracts
  set status = 'signed',
      signed_at = now(),
      signer_name = trim(p_signer_name),
      signer_document = trim(p_signer_document),
      signer_phone = nullif(trim(p_signer_phone), ''),
      signature_svg = p_signature_svg,
      consent_text = p_consent_text,
      signer_user_agent = left(coalesce(p_user_agent, ''), 500)
  where token_hash = encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex')
    and token_expires_at > now()
    and signature_method = 'in_app'
    and status in ('sent', 'viewed')
  returning id into v_id;

  return v_id is not null;
end;
$function$;

-- The web client now signs through rental-contract-public, which enforces the
-- method, token expiry, status, exact consent and atomic single-use transition.
-- Retain the SQL function only as defense-in-depth for privileged server use.
revoke all on function public.sign_public_rental_contract(text, text, text, text, text, text, text)
  from public, anon, authenticated;

-- Fail closed for staff whose permission record is absent.
create or replace function public.has_company_module_permission(
  p_company_id uuid,
  p_module text,
  p_action text
)
returns boolean
language plpgsql
stable
security definer
set search_path to ''
as $function$
declare
  v_role text;
  v_permissions jsonb;
begin
  if p_module is null or p_action is null
     or p_module not in ('customers', 'inventory', 'rentals', 'quotes', 'finance', 'maintenance')
     or p_action not in ('view', 'create', 'update', 'delete') then
    return false;
  end if;
  if auth.uid() is null or p_company_id is null then return false; end if;
  if private.is_platform_owner() then return true; end if;

  select cm.role into v_role
  from public.company_members cm
  where cm.company_id = p_company_id and cm.user_id = auth.uid();
  if not found then return false; end if;
  if v_role in ('owner', 'admin') then return true; end if;

  select cmp.permissions into v_permissions
  from public.company_member_permissions cmp
  where cmp.company_id = p_company_id and cmp.user_id = auth.uid();
  if not found then return false; end if;

  return coalesce((v_permissions -> p_module ->> p_action)::boolean, false);
end;
$function$;

-- Backfill explicit least-privilege records for any pre-existing staff.
insert into public.company_member_permissions (company_id, user_id, permissions)
select cm.company_id, cm.user_id, '{}'::jsonb
from public.company_members cm
where cm.role = 'staff'
on conflict (company_id, user_id) do nothing;

-- Product images follow the same inventory permission model as product records.
drop policy if exists product_images_storage_insert on storage.objects;
drop policy if exists product_images_storage_select on storage.objects;
drop policy if exists product_images_storage_update on storage.objects;
drop policy if exists product_images_storage_delete on storage.objects;

create policy product_images_storage_insert on storage.objects
for insert to authenticated
with check (
  bucket_id = 'product-images'
  and exists (
    select 1 from public.products p
    where p.id = (storage.foldername(objects.name))[2]::uuid
      and p.company_id = (storage.foldername(objects.name))[1]::uuid
      and public.has_company_module_permission(p.company_id, 'inventory', 'create')
  )
);

create policy product_images_storage_select on storage.objects
for select to authenticated
using (
  bucket_id = 'product-images'
  and exists (
    select 1 from public.products p
    where p.id = (storage.foldername(objects.name))[2]::uuid
      and p.company_id = (storage.foldername(objects.name))[1]::uuid
      and public.has_company_module_permission(p.company_id, 'inventory', 'view')
  )
);

create policy product_images_storage_update on storage.objects
for update to authenticated
using (
  bucket_id = 'product-images'
  and exists (
    select 1 from public.products p
    where p.id = (storage.foldername(objects.name))[2]::uuid
      and p.company_id = (storage.foldername(objects.name))[1]::uuid
      and public.has_company_module_permission(p.company_id, 'inventory', 'update')
  )
)
with check (
  bucket_id = 'product-images'
  and exists (
    select 1 from public.products p
    where p.id = (storage.foldername(objects.name))[2]::uuid
      and p.company_id = (storage.foldername(objects.name))[1]::uuid
      and public.has_company_module_permission(p.company_id, 'inventory', 'update')
  )
);

create policy product_images_storage_delete on storage.objects
for delete to authenticated
using (
  bucket_id = 'product-images'
  and exists (
    select 1 from public.products p
    where p.id = (storage.foldername(objects.name))[2]::uuid
      and p.company_id = (storage.foldername(objects.name))[1]::uuid
      and public.has_company_module_permission(p.company_id, 'inventory', 'delete')
  )
);

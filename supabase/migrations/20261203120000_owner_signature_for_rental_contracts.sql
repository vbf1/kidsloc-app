alter table public.rental_contracts
  add column if not exists owner_signed_at timestamptz,
  add column if not exists owner_signer_name text,
  add column if not exists owner_signer_document text,
  add column if not exists owner_signature_svg text,
  add column if not exists owner_consent_text text,
  add column if not exists owner_signer_user_agent text,
  add column if not exists owner_signer_user_id uuid references auth.users(id) on delete set null;

create or replace function public.sign_company_rental_contract(
  p_contract_id uuid,
  p_signer_name text,
  p_signer_document text,
  p_signature_svg text,
  p_consent_text text,
  p_user_agent text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null then
    raise exception 'É necessário entrar na conta da empresa para assinar.';
  end if;

  if nullif(trim(p_signer_name), '') is null
     or nullif(trim(p_signer_document), '') is null
     or nullif(trim(p_signature_svg), '') is null
     or nullif(trim(p_consent_text), '') is null then
    raise exception 'Preencha os dados, desenhe a assinatura e confirme o consentimento.';
  end if;

  if length(p_signer_name) > 180
     or length(p_signer_document) > 40
     or length(p_signature_svg) > 12000
     or length(p_consent_text) > 1200 then
    raise exception 'Os dados da assinatura excedem o limite permitido.';
  end if;

  if p_signature_svg not like '<svg%' then
    raise exception 'Assinatura inválida.';
  end if;

  select c.company_id
    into v_company_id
  from public.rental_contracts c
  where c.id = p_contract_id
    and c.status <> 'cancelled'
    and c.owner_signed_at is null;

  if v_company_id is null then
    return false;
  end if;

  if not public.has_company_role(v_company_id, array['owner','admin']) then
    raise exception 'Somente o proprietário ou administrador da empresa pode assinar como locadora.';
  end if;

  update public.rental_contracts
  set owner_signed_at = now(),
      owner_signer_name = trim(p_signer_name),
      owner_signer_document = trim(p_signer_document),
      owner_signature_svg = p_signature_svg,
      owner_consent_text = trim(p_consent_text),
      owner_signer_user_agent = left(coalesce(p_user_agent, ''), 500),
      owner_signer_user_id = auth.uid(),
      updated_at = now()
  where id = p_contract_id
    and company_id = v_company_id
    and status <> 'cancelled'
    and owner_signed_at is null;

  return found;
end;
$$;

revoke all on function public.sign_company_rental_contract(uuid,text,text,text,text,text) from public, anon;
grant execute on function public.sign_company_rental_contract(uuid,text,text,text,text,text) to authenticated;


-- Include the locadora's evidence in the token-holder receipt after the customer signs.
create or replace function public.get_public_rental_contract(p_token text)
returns jsonb
language plpgsql
security definer
set search_path=public
as $$
declare
  v_contract public.rental_contracts%rowtype;
begin
  if p_token is null or length(p_token)<40 or length(p_token)>200 then
    return null;
  end if;

  update public.rental_contracts
  set viewed_at=coalesce(viewed_at,now()),
      status=case when status='sent' then 'viewed' else status end
  where token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
    and token_expires_at>now()
    and status in ('sent','viewed')
  returning * into v_contract;

  if not found then
    select * into v_contract
    from public.rental_contracts
    where token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
      and status='signed';
    if not found then return null; end if;
  end if;

  return jsonb_build_object(
    'id',v_contract.id,
    'contract_number',v_contract.contract_number,
    'status',v_contract.status,
    'snapshot',v_contract.contract_snapshot,
    'signed_at',v_contract.signed_at,
    'signer_name',v_contract.signer_name,
    'signer_document',v_contract.signer_document,
    'signer_phone',v_contract.signer_phone,
    'signature_svg',v_contract.signature_svg,
    'consent_text',v_contract.consent_text,
    'owner_signed_at',v_contract.owner_signed_at,
    'owner_signer_name',v_contract.owner_signer_name,
    'owner_signer_document',v_contract.owner_signer_document,
    'owner_signature_svg',v_contract.owner_signature_svg,
    'owner_consent_text',v_contract.owner_consent_text
  );
end;
$$;

revoke all on function public.get_public_rental_contract(text) from public;
grant execute on function public.get_public_rental_contract(text) to anon, authenticated;

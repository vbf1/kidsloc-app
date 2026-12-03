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

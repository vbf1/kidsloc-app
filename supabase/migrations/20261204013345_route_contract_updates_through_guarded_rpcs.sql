create or replace function public.sign_company_rental_contract(
  p_contract_id uuid,p_signer_name text,p_signer_document text,
  p_signature_svg text,p_consent_text text,p_user_agent text default null
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare v_company_id uuid;
begin
  if auth.uid() is null then raise exception 'É necessário entrar na conta da empresa para assinar.'; end if;
  if nullif(trim(p_signer_name),'') is null or nullif(trim(p_signer_document),'') is null
     or nullif(trim(p_signature_svg),'') is null or nullif(trim(p_consent_text),'') is null then
    raise exception 'Preencha os dados, desenhe a assinatura e confirme o consentimento.';
  end if;
  if length(p_signer_name)>180 or length(p_signer_document)>40
     or length(p_signature_svg)>12000 or length(p_consent_text)>1200 then
    raise exception 'Os dados da assinatura excedem o limite permitido.';
  end if;
  if not public.is_valid_contract_signature_svg(p_signature_svg) then raise exception 'Assinatura inválida.'; end if;
  select c.company_id into v_company_id
  from public.rental_contracts c
  where c.id=p_contract_id and c.status<>'cancelled' and c.owner_signed_at is null;
  if v_company_id is null then return false; end if;
  if not public.has_company_role(v_company_id,array['owner','admin']) then
    raise exception 'Somente o proprietário ou administrador da empresa pode assinar como locadora.';
  end if;
  update public.rental_contracts
  set owner_signed_at=now(),owner_signer_name=trim(p_signer_name),
      owner_signer_document=trim(p_signer_document),owner_signature_svg=p_signature_svg,
      owner_consent_text=trim(p_consent_text),owner_signer_user_agent=left(coalesce(p_user_agent,''),500),
      owner_signer_user_id=auth.uid(),updated_at=now()
  where id=p_contract_id and company_id=v_company_id
    and status<>'cancelled' and owner_signed_at is null;
  return found;
end;
$function$;

create or replace function public.update_rental_contract_snapshot(
  p_contract_id uuid,p_snapshot jsonb,p_invalidate_link boolean default false
)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_contract public.rental_contracts%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot)<>'object' or octet_length(p_snapshot::text)>100000 then
    raise exception 'Documento do contrato inválido ou muito grande.';
  end if;
  select * into v_contract from public.rental_contracts where id=p_contract_id for update;
  if not found or v_contract.status='signed' or v_contract.owner_signed_at is not null then
    raise exception 'Este contrato já possui assinatura e não pode ser alterado.';
  end if;
  if not (
    public.has_company_role(v_contract.company_id,array['owner','admin'])
    or (v_contract.rental_id is not null and public.can_manage_rental(v_contract.company_id,v_contract.rental_id))
  ) then raise exception 'Você não tem permissão para editar este contrato.'; end if;
  update public.rental_contracts
  set contract_snapshot=p_snapshot,
      status=case when p_invalidate_link then 'draft' else status end,
      token_hash=case when p_invalidate_link then null else token_hash end,
      token_expires_at=case when p_invalidate_link then null else token_expires_at end,
      sent_at=case when p_invalidate_link then null else sent_at end,
      viewed_at=case when p_invalidate_link then null else viewed_at end,
      updated_at=now()
  where id=p_contract_id and company_id=v_contract.company_id;
  return true;
end;
$function$;

create or replace function public.send_public_rental_contract_link(p_contract_id uuid,p_token text)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_contract public.rental_contracts%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if p_token is null or length(p_token)<>64 or p_token !~ '^[0-9a-f]{64}$' then
    raise exception 'Token de assinatura inválido.';
  end if;
  select * into v_contract from public.rental_contracts where id=p_contract_id for update;
  if not found or v_contract.status in ('signed','cancelled') then return false; end if;
  if not (
    public.has_company_role(v_contract.company_id,array['owner','admin'])
    or (v_contract.rental_id is not null and public.can_manage_rental(v_contract.company_id,v_contract.rental_id))
  ) then raise exception 'Você não tem permissão para enviar este contrato.'; end if;
  update public.rental_contracts
  set token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex'),
      token_expires_at=now()+interval '7 days',status='sent',
      sent_at=now(),viewed_at=null,updated_at=now()
  where id=p_contract_id and company_id=v_contract.company_id;
  return found;
end;
$function$;

revoke all on function public.sign_company_rental_contract(uuid,text,text,text,text,text) from public,anon;
revoke all on function public.update_rental_contract_snapshot(uuid,jsonb,boolean) from public,anon,authenticated;
revoke all on function public.send_public_rental_contract_link(uuid,text) from public,anon,authenticated;
grant execute on function public.sign_company_rental_contract(uuid,text,text,text,text,text) to authenticated;
grant execute on function public.update_rental_contract_snapshot(uuid,jsonb,boolean) to authenticated;
grant execute on function public.send_public_rental_contract_link(uuid,text) to authenticated;

revoke update on public.rental_contracts from authenticated;

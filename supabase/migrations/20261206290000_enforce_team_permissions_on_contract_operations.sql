create or replace function public.send_public_rental_contract_link(p_contract_id uuid,p_token text)
returns boolean language plpgsql security definer set search_path to ''
as $function$
declare v_contract public.rental_contracts%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  if p_token is null or length(p_token)<>64 or p_token !~ '^[0-9a-f]{64}$' then raise exception 'Token de assinatura inválido.'; end if;
  select * into v_contract from public.rental_contracts where id=p_contract_id for update;
  if not found or v_contract.status in ('signed','cancelled') then return false; end if;
  if not (public.has_company_role(v_contract.company_id,array['owner','admin'])
      or (v_contract.rental_id is not null
          and public.can_manage_rental(v_contract.company_id,v_contract.rental_id)
          and public.has_company_module_permission(v_contract.company_id,'rentals','update'))) then
    raise exception 'Você não tem permissão para enviar este contrato.';
  end if;
  update public.rental_contracts
  set token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex'),
      token_expires_at=now()+interval '7 days',status='sent',sent_at=now(),
      viewed_at=null,updated_at=now()
  where id=p_contract_id and company_id=v_contract.company_id;
  return found;
end;
$function$;

create or replace function public.update_rental_contract_snapshot(p_contract_id uuid,p_snapshot jsonb,p_invalidate_link boolean default false)
returns boolean language plpgsql security definer set search_path to ''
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
  if not (public.has_company_role(v_contract.company_id,array['owner','admin'])
      or (v_contract.rental_id is not null
          and public.can_manage_rental(v_contract.company_id,v_contract.rental_id)
          and public.has_company_module_permission(v_contract.company_id,'rentals','update'))) then
    raise exception 'Você não tem permissão para editar este contrato.';
  end if;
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
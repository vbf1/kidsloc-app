create or replace function public.get_public_rental_contract(p_token text)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_contract public.rental_contracts%rowtype;
begin
  if p_token is null or length(p_token)<40 or length(p_token)>200 then
    return null;
  end if;

  -- Unsigned signing links expire. Once signed, the same bearer link remains
  -- a durable copy of the executed agreement for the customer.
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
$function$;

revoke all on function public.get_public_rental_contract(text) from public, anon, authenticated;
grant execute on function public.get_public_rental_contract(text) to anon, authenticated;

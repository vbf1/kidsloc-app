-- Enforce granular permission and validate the initial quote document snapshot.
create or replace function public.save_rental_quote_snapshot(p_quote_id uuid, p_snapshot jsonb)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_quote public.rental_quotes%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sessão inválida.';
  end if;

  if p_snapshot is null
     or jsonb_typeof(p_snapshot) <> 'object'
     or octet_length(p_snapshot::text) > 100000 then
    raise exception 'Documento do orçamento inválido ou muito grande.';
  end if;

  select * into v_quote
  from public.rental_quotes
  where id = p_quote_id
  for update;

  if not found or not public.is_company_member(v_quote.company_id) then
    raise exception 'Orçamento não encontrado ou sem acesso.';
  end if;

  -- This RPC stores the initial document immediately after quote creation.
  -- The creator needs quotes.create; administrators retain their normal access.
  if v_quote.created_by <> auth.uid()
     and not public.has_company_role(v_quote.company_id, array['owner','admin']) then
    raise exception 'Você não tem permissão para finalizar este documento.';
  end if;

  if not public.has_company_module_permission(v_quote.company_id, 'quotes', 'create') then
    raise exception 'Você não tem permissão para criar documentos de orçamento.';
  end if;

  if v_quote.status <> 'draft' then
    raise exception 'Somente rascunhos podem receber o documento inicial.';
  end if;

  update public.rental_quotes
  set quote_snapshot = p_snapshot
  where id = p_quote_id
    and company_id = v_quote.company_id;

  return true;
end;
$function$;

revoke all on function public.save_rental_quote_snapshot(uuid,jsonb) from public, anon;
grant execute on function public.save_rental_quote_snapshot(uuid,jsonb) to authenticated;

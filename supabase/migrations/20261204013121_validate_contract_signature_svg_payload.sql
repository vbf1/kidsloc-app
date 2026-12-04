create or replace function public.is_valid_contract_signature_svg(p_svg text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_prefix constant text := '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 180"><path d="';
  v_suffix constant text := '" fill="none" stroke="#111827" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  v_path text;
  v_remainder text;
  v_match text[];
  v_x numeric;
  v_y numeric;
  v_count integer := 0;
begin
  if p_svg is null or length(p_svg)>12000 then return false; end if;
  if left(p_svg,length(v_prefix))<>v_prefix or right(p_svg,length(v_suffix))<>v_suffix then return false; end if;
  v_path := substring(p_svg from length(v_prefix)+1 for length(p_svg)-length(v_prefix)-length(v_suffix));
  if v_path is null or v_path='' or v_path ~ '[^ML0-9.[:space:]-]' then return false; end if;
  v_remainder := regexp_replace(v_path,'[ML][[:space:]]*[0-9]+(\.[0-9]+)?[[:space:]]+[0-9]+(\.[0-9]+)?','','g');
  if btrim(v_remainder)<>'' then return false; end if;
  for v_match in select regexp_matches(v_path,'[ML][[:space:]]*([0-9]+(\.[0-9]+)?)[[:space:]]+([0-9]+(\.[0-9]+)?)','g')
  loop
    v_count := v_count+1;
    v_x := v_match[1]::numeric;
    v_y := v_match[3]::numeric;
    if v_x<0 or v_x>600 or v_y<0 or v_y>180 or v_count>2500 then return false; end if;
  end loop;
  return v_count>=2;
end;
$function$;

revoke all on function public.is_valid_contract_signature_svg(text) from public, anon, authenticated;

do $block$
declare
  v_oid oid;
  v_definition text;
  v_old text := $old$if p_signature_svg not like '<svg%' then$old$;
  v_new text := $new$if not public.is_valid_contract_signature_svg(p_signature_svg) then$new$;
begin
  select p.oid into v_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='sign_public_rental_contract'
    and pg_get_function_identity_arguments(p.oid)='p_token text, p_signer_name text, p_signer_document text, p_signer_phone text, p_signature_svg text, p_consent_text text, p_user_agent text';
  v_definition := pg_get_functiondef(v_oid);
  if position(v_old in v_definition)=0 then raise exception 'Não foi possível localizar validação da assinatura pública.'; end if;
  execute replace(v_definition,v_old,v_new);

  select p.oid into v_oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and p.proname='sign_company_rental_contract'
    and pg_get_function_identity_arguments(p.oid)='p_contract_id uuid, p_signer_name text, p_signer_document text, p_signature_svg text, p_consent_text text, p_user_agent text';
  v_definition := pg_get_functiondef(v_oid);
  if position(v_old in v_definition)=0 then raise exception 'Não foi possível localizar validação da assinatura da empresa.'; end if;
  execute replace(v_definition,v_old,v_new);
end;
$block$;

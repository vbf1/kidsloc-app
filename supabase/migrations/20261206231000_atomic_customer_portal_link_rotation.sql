-- Rotate customer portal links atomically so a failed insert never strands a rental without a valid link.
create or replace function public.rotate_rental_customer_portal_token(
  p_company_id uuid,
  p_rental_id uuid,
  p_token_hash text,
  p_expires_at timestamptz,
  p_created_by uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_company_id is null or p_rental_id is null or p_created_by is null then
    raise exception 'Empresa, locação e administrador são obrigatórios.' using errcode = '22023';
  end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Hash do link inválido.' using errcode = '22023';
  end if;
  if p_expires_at is null or p_expires_at <= now()
     or p_expires_at > now() + interval '181 days' then
    raise exception 'Prazo de validade do link inválido.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.company_members cm
    where cm.company_id = p_company_id
      and cm.user_id = p_created_by
      and cm.role = 'admin'
  ) then
    raise exception 'Somente administrador da empresa pode gerar o link.' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.rentals r
    where r.id = p_rental_id and r.company_id = p_company_id
  ) then
    raise exception 'Locação não encontrada para esta empresa.' using errcode = 'P0002';
  end if;

  update public.rental_customer_portal_tokens
  set revoked_at = now()
  where company_id = p_company_id
    and rental_id = p_rental_id
    and revoked_at is null;

  insert into public.rental_customer_portal_tokens
    (company_id, rental_id, token_hash, expires_at, created_by)
  values
    (p_company_id, p_rental_id, p_token_hash, p_expires_at, p_created_by);
end;
$function$;
revoke all on function public.rotate_rental_customer_portal_token(uuid, uuid, text, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.rotate_rental_customer_portal_token(uuid, uuid, text, timestamptz, uuid) to service_role;

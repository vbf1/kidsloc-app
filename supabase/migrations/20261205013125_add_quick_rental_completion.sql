-- Allow an authorized rental creator, assigned staff member, or company admin
-- to mark a rental as completed without opening the edit form.
create or replace function public.complete_rental(
  p_company_id uuid,
  p_rental_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_user_id uuid := auth.uid();
  v_status text;
begin
  if v_user_id is null then
    raise exception 'Usuário não autenticado.';
  end if;
  if not public.is_company_member(p_company_id) then
    raise exception 'Acesso negado à empresa.';
  end if;
  if not public.can_manage_rental(p_company_id, p_rental_id) then
    raise exception 'Você não tem permissão para concluir esta locação.';
  end if;

  select r.status into v_status
  from public.rentals r
  where r.id = p_rental_id and r.company_id = p_company_id
  for update;

  if not found then
    raise exception 'Locação não encontrada nesta empresa.';
  end if;
  if v_status = 'cancelled' then
    raise exception 'Uma locação cancelada não pode ser concluída.';
  end if;
  if v_status = 'completed' then
    raise exception 'Esta locação já está concluída.';
  end if;

  update public.rentals
  set status = 'completed'
  where id = p_rental_id and company_id = p_company_id;

  insert into public.rental_events(company_id, rental_id, event_type, description, created_by)
  values (
    p_company_id,
    p_rental_id,
    'status_changed',
    'Locação marcada como concluída.',
    v_user_id
  );
end;
$function$;

revoke all on function public.complete_rental(uuid, uuid) from public, anon;
grant execute on function public.complete_rental(uuid, uuid) to authenticated;

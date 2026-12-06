-- Premium granular team permissions, company-scoped and enforced by restrictive RLS.
create table if not exists public.company_member_permissions (
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  permissions jsonb not null default '{}'::jsonb check (jsonb_typeof(permissions) = 'object'),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (company_id, user_id),
  constraint company_member_permissions_user_membership_fk
    foreign key (company_id, user_id) references public.company_members(company_id, user_id) on delete cascade
);
alter table public.company_member_permissions enable row level security;
revoke all on public.company_member_permissions from public, anon, authenticated;
grant all on public.company_member_permissions to service_role;

create table if not exists public.company_member_permission_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id),
  previous_permissions jsonb,
  new_permissions jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.company_member_permission_audit enable row level security;
revoke all on public.company_member_permission_audit from public, anon, authenticated;
grant all on public.company_member_permission_audit to service_role;

create or replace function public.has_company_module_permission(
  p_company_id uuid, p_module text, p_action text
) returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_role text;
  v_permissions jsonb;
begin
  if auth.uid() is null or p_company_id is null then return false; end if;
  if private.is_platform_owner() then return true; end if;
  select cm.role into v_role
  from public.company_members cm
  where cm.company_id = p_company_id and cm.user_id = auth.uid();
  if not found then return false; end if;
  if v_role in ('owner','admin') then return true; end if;
  select cmp.permissions into v_permissions
  from public.company_member_permissions cmp
  where cmp.company_id = p_company_id and cmp.user_id = auth.uid();
  -- Preserve current staff access until an administrator configures this member.
  if not found then return p_module <> 'finance'; end if;
  if p_module not in ('customers','inventory','rentals','quotes','finance','maintenance')
     or p_action not in ('view','create','update','delete') then return false; end if;
  return coalesce((v_permissions -> p_module ->> p_action)::boolean, false);
end;
$$;
revoke all on function public.has_company_module_permission(uuid,text,text) from public, anon;
grant execute on function public.has_company_module_permission(uuid,text,text) to authenticated;

create or replace function public.admin_list_company_member_permissions(p_company_id uuid)
returns table(user_id uuid, permissions jsonb, updated_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
declare v_actor uuid := auth.uid();
begin
  if v_actor is null or not public.has_company_role(p_company_id, array['owner','admin']::text[]) then
    raise exception 'Acesso restrito aos administradores da empresa.' using errcode='42501';
  end if;
  if not exists (
    select 1 from public.company_subscriptions s
    where s.company_id=p_company_id and s.plan='premium' and s.status='active'
      and s.current_period_end > now()
  ) then
    raise exception 'A gestão avançada da equipe exige Premium ativo.' using errcode='42501';
  end if;
  return query
    select cm.user_id, cmp.permissions, cmp.updated_at
    from public.company_members cm
    left join public.company_member_permissions cmp
      on cmp.company_id=cm.company_id and cmp.user_id=cm.user_id
    where cm.company_id=p_company_id and cm.role='staff'
    order by cm.created_at, cm.user_id;
end;
$$;
revoke all on function public.admin_list_company_member_permissions(uuid) from public, anon;
grant execute on function public.admin_list_company_member_permissions(uuid) to authenticated;

create or replace function public.admin_set_company_member_permissions(
  p_company_id uuid, p_user_id uuid, p_permissions jsonb
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_previous jsonb;
  v_module text;
  v_action text;
begin
  if v_actor is null or not public.has_company_role(p_company_id, array['owner','admin']::text[]) then
    raise exception 'Acesso restrito aos administradores da empresa.' using errcode='42501';
  end if;
  if not exists (
    select 1 from public.company_subscriptions s
    where s.company_id=p_company_id and s.plan='premium' and s.status='active'
      and s.current_period_end > now()
  ) then
    raise exception 'A gestão avançada da equipe exige Premium ativo.' using errcode='42501';
  end if;
  if not exists (select 1 from public.company_members cm
    where cm.company_id=p_company_id and cm.user_id=p_user_id and cm.role='staff') then
    raise exception 'Funcionário não encontrado nesta empresa.' using errcode='P0002';
  end if;
  if p_permissions is null or jsonb_typeof(p_permissions) <> 'object'
    or exists (select 1 from jsonb_object_keys(p_permissions) as keys(key)
      where key not in ('customers','inventory','rentals','quotes','finance','maintenance')) then
    raise exception 'Configuração de permissões inválida.' using errcode='22023';
  end if;
  for v_module in select jsonb_object_keys(p_permissions) loop
    if jsonb_typeof(p_permissions -> v_module) <> 'object'
      or exists (select 1 from jsonb_object_keys(p_permissions -> v_module) as keys(key)
        where key not in ('view','create','update','delete')) then
      raise exception 'Ações de permissão inválidas.' using errcode='22023';
    end if;
    for v_action in select jsonb_object_keys(p_permissions -> v_module) loop
      if jsonb_typeof(p_permissions -> v_module -> v_action) <> 'boolean' then
        raise exception 'Cada permissão deve ser verdadeira ou falsa.' using errcode='22023';
      end if;
    end loop;
  end loop;

  select cmp.permissions into v_previous from public.company_member_permissions cmp
  where cmp.company_id=p_company_id and cmp.user_id=p_user_id for update;
  insert into public.company_member_permissions(company_id,user_id,permissions,updated_by,updated_at)
  values(p_company_id,p_user_id,p_permissions,v_actor,now())
  on conflict(company_id,user_id) do update set
    permissions=excluded.permissions,updated_by=excluded.updated_by,updated_at=now();

  insert into public.company_member_permission_audit(
    company_id,user_id,actor_user_id,previous_permissions,new_permissions
  ) values(p_company_id,p_user_id,v_actor,v_previous,p_permissions);
end;
$$;
revoke all on function public.admin_set_company_member_permissions(uuid,uuid,jsonb) from public, anon;
grant execute on function public.admin_set_company_member_permissions(uuid,uuid,jsonb) to authenticated;

-- Restrictive policies layer on top of existing company and assignment rules.
do $$
declare
  r record;
  v_policy text;
begin
  for r in
    select * from (values
      ('customers','customers'),
      ('products','inventory'),('product_units','inventory'),('stock_movements','inventory'),
      ('maintenance_records','maintenance'),
      ('rentals','rentals'),('rental_items','rentals'),('rental_item_units','rentals'),
      ('rental_events','rentals'),('rental_responsibles','rentals'),
      ('rental_contracts','rentals'),('rental_event_reminder_settings','rentals'),
      ('rental_quotes','quotes'),('rental_quote_items','quotes'),('documents','quotes'),
      ('payments','finance'),('financial_transactions','finance')
    ) as x(table_name,module_name)
  loop
    foreach v_policy in array array[
      'team_perm_'||r.module_name||'_select',
      'team_perm_'||r.module_name||'_insert',
      'team_perm_'||r.module_name||'_update',
      'team_perm_'||r.module_name||'_delete'
    ] loop
      execute format('drop policy if exists %I on public.%I',v_policy,r.table_name);
    end loop;
    execute format(
      'create policy %I on public.%I as restrictive for select to authenticated using (public.has_company_module_permission(company_id,%L,%L))',
      'team_perm_'||r.module_name||'_select',r.table_name,r.module_name,'view');
    execute format(
      'create policy %I on public.%I as restrictive for insert to authenticated with check (public.has_company_module_permission(company_id,%L,%L))',
      'team_perm_'||r.module_name||'_insert',r.table_name,r.module_name,'create');
    execute format(
      'create policy %I on public.%I as restrictive for update to authenticated using (public.has_company_module_permission(company_id,%L,%L)) with check (public.has_company_module_permission(company_id,%L,%L))',
      'team_perm_'||r.module_name||'_update',r.table_name,r.module_name,'update',r.module_name,'update');
    execute format(
      'create policy %I on public.%I as restrictive for delete to authenticated using (public.has_company_module_permission(company_id,%L,%L))',
      'team_perm_'||r.module_name||'_delete',r.table_name,r.module_name,'delete');
  end loop;
end $$;

-- Explicitly granted finance visibility can be delegated to staff.
-- Financial writes remain restricted to existing administrator-only policies.
drop policy if exists team_perm_finance_explicit_read on public.financial_transactions;
create policy team_perm_finance_explicit_read
on public.financial_transactions as permissive for select to authenticated
using (public.has_company_module_permission(company_id,'finance','view'));

drop policy if exists team_perm_payments_explicit_read on public.payments;
create policy team_perm_payments_explicit_read
on public.payments as permissive for select to authenticated
using (public.has_company_module_permission(company_id,'finance','view'));


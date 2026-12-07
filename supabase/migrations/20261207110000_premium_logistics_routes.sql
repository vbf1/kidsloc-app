-- Premium logistics: company-scoped delivery/pickup runs and ordered stops.
create table if not exists public.delivery_runs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  service_date date not null,
  title text not null check (length(btrim(title)) between 1 and 120),
  status text not null default 'planned'
    check (status in ('planned', 'in_progress', 'completed', 'cancelled')),
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_runs_company_id_id_key unique (company_id, id)
);

create table if not exists public.delivery_run_stops (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  delivery_run_id uuid not null,
  rental_id uuid not null,
  stop_type text not null check (stop_type in ('delivery', 'pickup')),
  position integer not null check (position > 0),
  status text not null default 'pending'
    check (status in ('pending', 'in_progress', 'completed', 'skipped')),
  scheduled_time time,
  address_snapshot text not null default '',
  customer_name_snapshot text not null default '',
  customer_phone_snapshot text,
  notes text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint delivery_run_stops_company_run_fk
    foreign key (company_id, delivery_run_id)
    references public.delivery_runs(company_id, id) on delete cascade,
  constraint delivery_run_stops_company_rental_fk
    foreign key (company_id, rental_id)
    references public.rentals(company_id, id) on delete cascade,
  constraint delivery_run_stops_company_position_key
    unique (company_id, delivery_run_id, position)
);

create index if not exists delivery_runs_company_date_idx
  on public.delivery_runs(company_id, service_date desc, status);
create index if not exists delivery_run_stops_company_run_position_idx
  on public.delivery_run_stops(company_id, delivery_run_id, position);
create index if not exists delivery_run_stops_company_rental_idx
  on public.delivery_run_stops(company_id, rental_id);

create or replace function public.touch_delivery_run_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.touch_delivery_run_updated_at() from public, anon, authenticated;

drop trigger if exists delivery_runs_touch_updated_at on public.delivery_runs;
create trigger delivery_runs_touch_updated_at
before update on public.delivery_runs
for each row execute function public.touch_delivery_run_updated_at();

drop trigger if exists delivery_run_stops_touch_updated_at on public.delivery_run_stops;
create trigger delivery_run_stops_touch_updated_at
before update on public.delivery_run_stops
for each row execute function public.touch_delivery_run_updated_at();

alter table public.delivery_runs enable row level security;
alter table public.delivery_run_stops enable row level security;
revoke all on public.delivery_runs, public.delivery_run_stops from public, anon;
grant select, insert, update, delete on public.delivery_runs, public.delivery_run_stops to authenticated;

drop policy if exists delivery_runs_premium_select on public.delivery_runs;
create policy delivery_runs_premium_select on public.delivery_runs
for select to authenticated
using (
  has_company_module_permission(company_id, 'rentals', 'view')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_runs_premium_insert on public.delivery_runs;
create policy delivery_runs_premium_insert on public.delivery_runs
for insert to authenticated
with check (
  has_company_module_permission(company_id, 'rentals', 'create')
  and created_by = (select auth.uid())
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_runs_premium_update on public.delivery_runs;
create policy delivery_runs_premium_update on public.delivery_runs
for update to authenticated
using (
  has_company_module_permission(company_id, 'rentals', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
)
with check (
  has_company_module_permission(company_id, 'rentals', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_runs_premium_delete on public.delivery_runs;
create policy delivery_runs_premium_delete on public.delivery_runs
for delete to authenticated
using (
  has_company_module_permission(company_id, 'rentals', 'delete')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_run_stops_premium_select on public.delivery_run_stops;
create policy delivery_run_stops_premium_select on public.delivery_run_stops
for select to authenticated
using (
  has_company_module_permission(company_id, 'rentals', 'view')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_run_stops_premium_insert on public.delivery_run_stops;
create policy delivery_run_stops_premium_insert on public.delivery_run_stops
for insert to authenticated
with check (
  has_company_module_permission(company_id, 'rentals', 'create')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_run_stops_premium_update on public.delivery_run_stops;
create policy delivery_run_stops_premium_update on public.delivery_run_stops
for update to authenticated
using (
  has_company_module_permission(company_id, 'rentals', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
)
with check (
  has_company_module_permission(company_id, 'rentals', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists delivery_run_stops_premium_delete on public.delivery_run_stops;
create policy delivery_run_stops_premium_delete on public.delivery_run_stops
for delete to authenticated
using (
  has_company_module_permission(company_id, 'rentals', 'delete')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

create or replace function public.move_delivery_run_stop(
  p_stop_id uuid,
  p_direction text
) returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_company_id uuid;
  v_run_id uuid;
  v_position integer;
  v_adjacent_id uuid;
  v_adjacent_position integer;
  v_temp_position integer;
begin
  if auth.uid() is null or p_direction is null or p_direction not in ('up', 'down') then
    raise exception 'Movimento inválido ou sessão ausente.';
  end if;

  select s.company_id, s.delivery_run_id
    into v_company_id, v_run_id
  from public.delivery_run_stops s
  where s.id = p_stop_id;
  if not found then
    raise exception 'Parada não encontrada.';
  end if;

  if not public.has_company_module_permission(v_company_id, 'rentals', 'update') then
    raise exception 'Você não tem permissão para reorganizar esta rota.';
  end if;
  if not exists (
    select 1 from public.get_company_subscription_status(v_company_id) status
    where status.premium_access = true
  ) then
    raise exception 'Este recurso exige o Plano Premium.';
  end if;

  -- Serialize reordering operations for this route and then re-read locked rows.
  perform 1 from public.delivery_runs r
  where r.id = v_run_id and r.company_id = v_company_id
  for update;
  if not found then
    raise exception 'Rota não encontrada.';
  end if;

  select s.position into v_position
  from public.delivery_run_stops s
  where s.id = p_stop_id and s.company_id = v_company_id
  for update;
  if not found then
    raise exception 'Parada não encontrada.';
  end if;

  if p_direction = 'up' then
    select s.id, s.position into v_adjacent_id, v_adjacent_position
    from public.delivery_run_stops s
    where s.company_id = v_company_id
      and s.delivery_run_id = v_run_id
      and s.position < v_position
    order by s.position desc
    limit 1
    for update;
  else
    select s.id, s.position into v_adjacent_id, v_adjacent_position
    from public.delivery_run_stops s
    where s.company_id = v_company_id
      and s.delivery_run_id = v_run_id
      and s.position > v_position
    order by s.position
    limit 1
    for update;
  end if;

  if v_adjacent_id is null then
    return;
  end if;

  select coalesce(max(s.position), 0) + 1 into v_temp_position
  from public.delivery_run_stops s
  where s.company_id = v_company_id and s.delivery_run_id = v_run_id;

  update public.delivery_run_stops
    set position = v_temp_position
  where id = p_stop_id and company_id = v_company_id;

  update public.delivery_run_stops
    set position = v_position
  where id = v_adjacent_id and company_id = v_company_id;

  update public.delivery_run_stops
    set position = v_adjacent_position
  where id = p_stop_id and company_id = v_company_id;
end;
$function$;
revoke all on function public.move_delivery_run_stop(uuid, text) from public, anon;
grant execute on function public.move_delivery_run_stop(uuid, text) to authenticated;

comment on table public.delivery_runs is
  'Premium route planning groups for deliveries and pickups, scoped to a company.';
comment on table public.delivery_run_stops is
  'Ordered delivery and pickup stops with customer/address snapshots and operational status.';

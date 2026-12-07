-- Premium team task assignment with member-scoped visibility and auditable status changes.
create table if not exists public.company_team_tasks (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 160),
  description text,
  assigned_to uuid references auth.users(id) on delete set null,
  assigned_name_snapshot text,
  assigned_email_snapshot text,
  due_at timestamptz,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status text not null default 'pending' check (status in ('pending', 'in_progress', 'completed', 'cancelled')),
  related_rental_id uuid,
  created_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_team_tasks_company_rental_fk
    foreign key (company_id, related_rental_id)
    references public.rentals(company_id, id) on delete set null (related_rental_id)
);

create index if not exists company_team_tasks_company_status_due_idx
  on public.company_team_tasks(company_id, status, due_at);
create index if not exists company_team_tasks_company_assignee_idx
  on public.company_team_tasks(company_id, assigned_to, status, due_at);

create table if not exists public.company_team_task_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  task_id uuid not null references public.company_team_tasks(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('created', 'status_changed', 'updated')),
  previous_status text,
  new_status text,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists company_team_task_events_task_created_idx
  on public.company_team_task_events(company_id, task_id, created_at desc);

create or replace function public.touch_company_team_task_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.status = 'completed' and old.status is distinct from 'completed' then
    new.completed_at := now();
  elsif new.status <> 'completed' then
    new.completed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.touch_company_team_task_updated_at() from public, anon, authenticated;
drop trigger if exists company_team_tasks_touch_updated_at on public.company_team_tasks;
create trigger company_team_tasks_touch_updated_at
before update on public.company_team_tasks
for each row execute function public.touch_company_team_task_updated_at();

create or replace function public.log_company_team_task_event()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.company_team_task_events(company_id, task_id, actor_user_id, event_type, previous_status, new_status)
  values (
    new.company_id, new.id, auth.uid(),
    case when tg_op = 'INSERT' then 'created' when old.status is distinct from new.status then 'status_changed' else 'updated' end,
    case when tg_op = 'INSERT' then null else old.status end,
    new.status
  );
  return new;
end;
$$;
revoke all on function public.log_company_team_task_event() from public, anon, authenticated;
drop trigger if exists company_team_tasks_audit on public.company_team_tasks;
create trigger company_team_tasks_audit
after insert or update on public.company_team_tasks
for each row execute function public.log_company_team_task_event();

alter table public.company_team_tasks enable row level security;
alter table public.company_team_task_events enable row level security;
revoke all on public.company_team_tasks, public.company_team_task_events from public, anon;
grant select, insert, update, delete on public.company_team_tasks to authenticated;
grant select on public.company_team_task_events to authenticated;

drop policy if exists company_team_tasks_premium_select on public.company_team_tasks;
create policy company_team_tasks_premium_select on public.company_team_tasks
for select to authenticated
using (
  is_company_member(company_id)
  and (has_company_role(company_id, array['owner','admin']) or assigned_to = (select auth.uid()))
  and exists (select 1 from public.get_company_subscription_status(company_id) s where s.premium_access = true)
);

drop policy if exists company_team_tasks_admin_insert on public.company_team_tasks;
create policy company_team_tasks_admin_insert on public.company_team_tasks
for insert to authenticated
with check (
  has_company_role(company_id, array['owner','admin'])
  and created_by = (select auth.uid())
  and (assigned_to is null or exists (
    select 1 from public.company_members cm where cm.company_id = company_team_tasks.company_id and cm.user_id = company_team_tasks.assigned_to
  ))
  and exists (select 1 from public.get_company_subscription_status(company_id) s where s.premium_access = true)
);

drop policy if exists company_team_tasks_admin_update on public.company_team_tasks;
create policy company_team_tasks_admin_update on public.company_team_tasks
for update to authenticated
using (
  has_company_role(company_id, array['owner','admin'])
  and exists (select 1 from public.get_company_subscription_status(company_id) s where s.premium_access = true)
)
with check (
  has_company_role(company_id, array['owner','admin'])
  and (assigned_to is null or exists (
    select 1 from public.company_members cm where cm.company_id = company_team_tasks.company_id and cm.user_id = company_team_tasks.assigned_to
  ))
  and exists (select 1 from public.get_company_subscription_status(company_id) s where s.premium_access = true)
);

drop policy if exists company_team_tasks_admin_delete on public.company_team_tasks;
create policy company_team_tasks_admin_delete on public.company_team_tasks
for delete to authenticated
using (
  has_company_role(company_id, array['owner','admin'])
  and exists (select 1 from public.get_company_subscription_status(company_id) s where s.premium_access = true)
);

drop policy if exists company_team_task_events_select on public.company_team_task_events;
create policy company_team_task_events_select on public.company_team_task_events
for select to authenticated
using (
  is_company_member(company_id)
  and exists (
    select 1 from public.company_team_tasks t
    where t.id = company_team_task_events.task_id
      and t.company_id = company_team_task_events.company_id
      and (has_company_role(t.company_id, array['owner','admin']) or t.assigned_to = (select auth.uid()))
  )
  and exists (select 1 from public.get_company_subscription_status(company_id) s where s.premium_access = true)
);

create or replace function public.update_assigned_company_team_task_status(
  p_task_id uuid,
  p_status text
) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_company_id uuid;
begin
  if auth.uid() is null or p_status not in ('pending', 'in_progress', 'completed', 'cancelled') then
    raise exception 'Status inválido ou sessão ausente.';
  end if;
  select t.company_id into v_company_id
  from public.company_team_tasks t
  where t.id = p_task_id and t.assigned_to = auth.uid();
  if not found or not public.is_company_member(v_company_id) then
    raise exception 'Tarefa não encontrada ou não atribuída a este usuário.';
  end if;
  if not exists (select 1 from public.get_company_subscription_status(v_company_id) s where s.premium_access = true) then
    raise exception 'Este recurso exige o Plano Premium.';
  end if;
  update public.company_team_tasks
     set status = p_status
   where id = p_task_id and company_id = v_company_id and assigned_to = auth.uid();
end;
$$;
revoke all on function public.update_assigned_company_team_task_status(uuid, text) from public, anon;
grant execute on function public.update_assigned_company_team_task_status(uuid, text) to authenticated;

comment on table public.company_team_tasks is
  'Premium company task assignments with staff-scoped visibility and audit events.';

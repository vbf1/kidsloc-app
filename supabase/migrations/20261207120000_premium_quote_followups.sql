-- Premium CRM follow-ups for quotes that have not yet converted.
create table if not exists public.quote_followups (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  quote_id uuid not null,
  follow_up_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'completed', 'cancelled')),
  note text,
  created_by uuid references auth.users(id) on delete set null,
  completed_at timestamptz,
  reminder_notified_at timestamptz,
  reminder_attempted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint quote_followups_company_quote_fk
    foreign key (company_id, quote_id)
    references public.rental_quotes(company_id, id) on delete cascade
);

create index if not exists quote_followups_company_due_idx
  on public.quote_followups(company_id, status, follow_up_at);
create index if not exists quote_followups_company_quote_idx
  on public.quote_followups(company_id, quote_id, created_at desc);
create index if not exists quote_followups_due_reminder_idx
  on public.quote_followups(follow_up_at)
  where status = 'pending' and reminder_attempted_at is null;

create or replace function public.touch_quote_followup_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.touch_quote_followup_updated_at() from public, anon, authenticated;
drop trigger if exists quote_followups_touch_updated_at on public.quote_followups;
create trigger quote_followups_touch_updated_at
before update on public.quote_followups
for each row execute function public.touch_quote_followup_updated_at();

alter table public.quote_followups enable row level security;
revoke all on public.quote_followups from public, anon;
grant select, insert, update, delete on public.quote_followups to authenticated;

drop policy if exists quote_followups_premium_select on public.quote_followups;
create policy quote_followups_premium_select on public.quote_followups
for select to authenticated
using (
  has_company_module_permission(company_id, 'quotes', 'view')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists quote_followups_premium_insert on public.quote_followups;
create policy quote_followups_premium_insert on public.quote_followups
for insert to authenticated
with check (
  has_company_module_permission(company_id, 'quotes', 'create')
  and created_by = (select auth.uid())
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists quote_followups_premium_update on public.quote_followups;
create policy quote_followups_premium_update on public.quote_followups
for update to authenticated
using (
  has_company_module_permission(company_id, 'quotes', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
)
with check (
  has_company_module_permission(company_id, 'quotes', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists quote_followups_premium_delete on public.quote_followups;
create policy quote_followups_premium_delete on public.quote_followups
for delete to authenticated
using (
  has_company_module_permission(company_id, 'quotes', 'delete')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

comment on table public.quote_followups is
  'Premium scheduled sales follow-ups linked to quotes and scoped to a company.';

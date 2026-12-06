-- Customer communication: editable templates and manual WhatsApp message history.
-- No WhatsApp API, provider, scheduled delivery, or automatic customer messaging.

create table if not exists public.customer_message_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  title text not null check (char_length(trim(title)) between 2 and 100),
  category text not null default 'general' check (category in ('confirmation','reminder','payment','event','thanks','review','general')),
  body text not null check (char_length(trim(body)) between 1 and 5000),
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id)
);

create index if not exists customer_message_templates_company_idx
  on public.customer_message_templates(company_id, is_active, created_at desc);

alter table public.customer_message_templates enable row level security;
grant select, insert, update, delete on public.customer_message_templates to authenticated;

drop policy if exists "Members read customer message templates" on public.customer_message_templates;
create policy "Members read customer message templates"
on public.customer_message_templates for select to authenticated
using (public.is_company_member(company_id));

drop policy if exists "Authorized members manage customer message templates" on public.customer_message_templates;
create policy "Authorized members manage customer message templates"
on public.customer_message_templates for all to authenticated
using (
  public.has_company_module_permission(company_id, 'customers', 'update')
  or exists (select 1 from public.company_members cm where cm.company_id = customer_message_templates.company_id and cm.user_id = (select auth.uid()) and cm.role in ('owner','admin'))
)
with check (
  public.has_company_module_permission(company_id, 'customers', 'update')
  or exists (select 1 from public.company_members cm where cm.company_id = customer_message_templates.company_id and cm.user_id = (select auth.uid()) and cm.role in ('owner','admin'))
);

create table if not exists public.customer_message_logs (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  customer_id uuid,
  rental_id uuid,
  template_id uuid,
  recipient_name text not null,
  recipient_phone text not null,
  message_body text not null check (char_length(trim(message_body)) between 1 and 5000),
  status text not null default 'prepared' check (status in ('prepared','sent')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  constraint customer_message_logs_company_customer_fkey
    foreign key (company_id, customer_id) references public.customers(company_id, id) on delete set null,
  constraint customer_message_logs_company_rental_fkey
    foreign key (company_id, rental_id) references public.rentals(company_id, id) on delete set null,
  constraint customer_message_logs_company_template_fkey
    foreign key (company_id, template_id) references public.customer_message_templates(company_id, id) on delete set null
);

create index if not exists customer_message_logs_company_created_idx
  on public.customer_message_logs(company_id, created_at desc);
create index if not exists customer_message_logs_rental_idx
  on public.customer_message_logs(company_id, rental_id, created_at desc);

alter table public.customer_message_logs enable row level security;
grant select, insert, update on public.customer_message_logs to authenticated;

drop policy if exists "Members read customer message logs" on public.customer_message_logs;
create policy "Members read customer message logs"
on public.customer_message_logs for select to authenticated
using (public.is_company_member(company_id));

drop policy if exists "Members create customer message logs" on public.customer_message_logs;
create policy "Members create customer message logs"
on public.customer_message_logs for insert to authenticated
with check (
  public.is_company_member(company_id)
  and (customer_id is null or exists (select 1 from public.customers c where c.id = customer_id and c.company_id = customer_message_logs.company_id))
  and (rental_id is null or public.can_manage_rental(company_id, rental_id))
  and (template_id is null or exists (select 1 from public.customer_message_templates t where t.id = template_id and t.company_id = customer_message_logs.company_id))
);

drop policy if exists "Members update own customer message logs" on public.customer_message_logs;
create policy "Members update own customer message logs"
on public.customer_message_logs for update to authenticated
using (public.is_company_member(company_id) and (created_by = (select auth.uid()) or exists (select 1 from public.company_members cm where cm.company_id = customer_message_logs.company_id and cm.user_id = (select auth.uid()) and cm.role in ('owner','admin'))))
with check (
  public.is_company_member(company_id)
  and status in ('prepared','sent')
  and (created_by = (select auth.uid()) or exists (select 1 from public.company_members cm where cm.company_id = customer_message_logs.company_id and cm.user_id = (select auth.uid()) and cm.role in ('owner','admin')))
);

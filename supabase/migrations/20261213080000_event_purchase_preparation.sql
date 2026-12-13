-- Event preparation and purchase checklist with reusable company templates.
create table if not exists public.company_preparation_templates (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  item_name text not null check (char_length(item_name) between 1 and 120),
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit text not null default 'unidade' check (char_length(unit) between 1 and 30),
  days_before integer not null default 3 check (days_before between 1 and 30),
  notifications_per_day integer not null default 1 check (notifications_per_day between 1 and 4),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_preparation_templates_company_id_key unique (company_id, id)
);
create index if not exists company_preparation_templates_company_idx
  on public.company_preparation_templates(company_id, active, item_name);
alter table public.company_preparation_templates enable row level security;
grant select, insert, update, delete on public.company_preparation_templates to authenticated;
create policy "Admins manage preparation templates"
on public.company_preparation_templates for all to authenticated
using (exists (
  select 1 from public.company_members cm
  where cm.company_id = company_preparation_templates.company_id
    and cm.user_id = (select auth.uid()) and cm.role = 'admin'
))
with check (exists (
  select 1 from public.company_members cm
  where cm.company_id = company_preparation_templates.company_id
    and cm.user_id = (select auth.uid()) and cm.role = 'admin'
));

create table if not exists public.rental_preparation_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  rental_id uuid not null references public.rentals(id) on delete cascade,
  template_id uuid references public.company_preparation_templates(id) on delete set null,
  item_name text not null check (char_length(item_name) between 1 and 120),
  quantity numeric(10,2) not null default 1 check (quantity > 0),
  unit text not null default 'unidade' check (char_length(unit) between 1 and 30),
  status text not null default 'pending' check (status in ('pending','ready')),
  days_before integer not null default 3 check (days_before between 1 and 30),
  notifications_per_day integer not null default 1 check (notifications_per_day between 1 and 4),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint rental_preparation_items_rental_company_fk
    foreign key (company_id, rental_id) references public.rentals(company_id, id) on delete cascade,
  constraint rental_preparation_items_template_company_fk
    foreign key (company_id, template_id) references public.company_preparation_templates(company_id, id) on delete set null (template_id)
);
create index if not exists rental_preparation_items_rental_idx
  on public.rental_preparation_items(company_id, rental_id, status);
create index if not exists rental_preparation_items_reminder_idx
  on public.rental_preparation_items(status, days_before);
alter table public.rental_preparation_items enable row level security;
grant select, insert, update, delete on public.rental_preparation_items to authenticated;
create policy "Admins manage rental preparation items"
on public.rental_preparation_items for all to authenticated
using (exists (
  select 1 from public.company_members cm
  where cm.company_id = rental_preparation_items.company_id
    and cm.user_id = (select auth.uid()) and cm.role = 'admin'
))
with check (
  exists (
    select 1 from public.company_members cm
    where cm.company_id = rental_preparation_items.company_id
      and cm.user_id = (select auth.uid()) and cm.role = 'admin'
  )
  and exists (
    select 1 from public.rentals r
    where r.id = rental_preparation_items.rental_id
      and r.company_id = rental_preparation_items.company_id
  )
);

create table if not exists public.rental_preparation_reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  rental_id uuid not null references public.rentals(id) on delete cascade,
  item_id uuid not null references public.rental_preparation_items(id) on delete cascade,
  reminder_date date not null,
  slot_index smallint not null check (slot_index between 1 and 4),
  status text not null default 'processing' check (status in ('processing','sent')),
  device_count integer not null default 0,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (item_id, reminder_date, slot_index)
);
create index if not exists rental_preparation_deliveries_date_idx
  on public.rental_preparation_reminder_deliveries(reminder_date);
alter table public.rental_preparation_reminder_deliveries enable row level security;
revoke all on public.rental_preparation_reminder_deliveries from anon, authenticated;
grant all on public.rental_preparation_reminder_deliveries to service_role;

-- The existing ten-minute push scheduler also processes preparation reminders.
select cron.unschedule(jobid) from cron.job where jobname = 'kidsloc-event-preparation-reminders';
select cron.schedule(
  'kidsloc-event-preparation-reminders',
  '*/10 * * * *',
  $job$
    select net.http_post(
      url := 'https://wfwohnssvftegnhwdzmt.supabase.co/functions/v1/send-employee-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-brinque-webhook-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'brinque_push_webhook_secret')
      ),
      body := '{"action":"preparation_reminders"}'::jsonb
    );
  $job$
);

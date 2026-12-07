-- Premium scheduled customer-message queue. The app prepares WhatsApp messages;
-- actual sending remains user-confirmed until an official provider is configured.
create table if not exists public.customer_message_schedules (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null,
  rental_id uuid not null,
  recipient_name text not null check (length(btrim(recipient_name)) between 1 and 160),
  recipient_phone text not null check (length(regexp_replace(recipient_phone, '[^0-9]', '', 'g')) between 8 and 20),
  message_body text not null check (length(btrim(message_body)) between 1 and 4000),
  scheduled_at timestamptz not null,
  status text not null default 'pending'
    check (status in ('pending', 'opened', 'sent', 'cancelled')),
  created_by uuid references auth.users(id) on delete set null,
  opened_at timestamptz,
  sent_at timestamptz,
  reminder_notified_at timestamptz,
  reminder_attempted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint customer_message_schedules_company_rental_fk
    foreign key (company_id, rental_id)
    references public.rentals(company_id, id) on delete cascade
);

create index if not exists customer_message_schedules_company_due_idx
  on public.customer_message_schedules(company_id, status, scheduled_at);
create index if not exists customer_message_schedules_company_rental_idx
  on public.customer_message_schedules(company_id, rental_id, created_at desc);
create index if not exists customer_message_schedules_due_reminder_idx
  on public.customer_message_schedules(scheduled_at)
  where status = 'pending' and reminder_attempted_at is null;

create or replace function public.touch_customer_message_schedule_updated_at()
returns trigger language plpgsql set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.touch_customer_message_schedule_updated_at() from public, anon, authenticated;
drop trigger if exists customer_message_schedules_touch_updated_at on public.customer_message_schedules;
create trigger customer_message_schedules_touch_updated_at
before update on public.customer_message_schedules
for each row execute function public.touch_customer_message_schedule_updated_at();

alter table public.customer_message_schedules enable row level security;
revoke all on public.customer_message_schedules from public, anon;
grant select, insert, update, delete on public.customer_message_schedules to authenticated;

drop policy if exists customer_message_schedules_premium_select on public.customer_message_schedules;
create policy customer_message_schedules_premium_select on public.customer_message_schedules
for select to authenticated
using (
  has_company_module_permission(company_id, 'customers', 'view')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists customer_message_schedules_premium_insert on public.customer_message_schedules;
create policy customer_message_schedules_premium_insert on public.customer_message_schedules
for insert to authenticated
with check (
  has_company_module_permission(company_id, 'customers', 'create')
  and created_by = (select auth.uid())
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists customer_message_schedules_premium_update on public.customer_message_schedules;
create policy customer_message_schedules_premium_update on public.customer_message_schedules
for update to authenticated
using (
  has_company_module_permission(company_id, 'customers', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
)
with check (
  has_company_module_permission(company_id, 'customers', 'update')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

drop policy if exists customer_message_schedules_premium_delete on public.customer_message_schedules;
create policy customer_message_schedules_premium_delete on public.customer_message_schedules
for delete to authenticated
using (
  has_company_module_permission(company_id, 'customers', 'delete')
  and exists (
    select 1 from public.get_company_subscription_status(company_id) s
    where s.premium_access = true
  )
);

comment on table public.customer_message_schedules is
  'Premium company-scoped queue of customer WhatsApp reminders; sending is user-confirmed.';

-- Reuse the existing Vault-authenticated push worker to notify the employee
-- who scheduled a due follow-up. WhatsApp sending remains user-confirmed.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

select cron.unschedule(jobid)
from cron.job
where jobname = 'kidsloc-customer-message-reminders-every-ten-minutes';

select cron.schedule(
  'kidsloc-customer-message-reminders-every-ten-minutes',
  '*/10 * * * *',
  $job$
    select net.http_post(
      url := 'https://wfwohnssvftegnhwdzmt.supabase.co/functions/v1/send-employee-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-brinque-webhook-secret',
        (select decrypted_secret from vault.decrypted_secrets where name = 'brinque_push_webhook_secret')
      ),
      body := '{"action":"customer_message_reminders"}'::jsonb
    );
  $job$
);

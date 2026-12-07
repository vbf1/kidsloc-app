create table if not exists public.company_notifications (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  rental_id uuid references public.rentals(id) on delete set null,
  contract_id uuid references public.rental_contracts(id) on delete set null,
  event_type text not null check (event_type in ('contract_viewed', 'contract_signed', 'customer_portal_accessed')),
  title text not null check (char_length(title) between 1 and 140),
  body text not null check (char_length(body) between 1 and 500),
  dedupe_key text not null check (char_length(dedupe_key) between 1 and 180),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  constraint company_notifications_dedupe unique (company_id, user_id, dedupe_key)
);

create index if not exists company_notifications_inbox_idx
  on public.company_notifications(company_id, user_id, created_at desc);

alter table public.company_notifications enable row level security;
revoke all on public.company_notifications from public, anon, authenticated;
grant select on public.company_notifications to authenticated;
grant update (read_at) on public.company_notifications to authenticated;

drop policy if exists "Members read their company notifications" on public.company_notifications;
create policy "Members read their company notifications"
on public.company_notifications for select to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.company_members cm
    where cm.company_id = company_notifications.company_id
      and cm.user_id = (select auth.uid())
  )
);

drop policy if exists "Members mark their company notifications as read" on public.company_notifications;
create policy "Members mark their company notifications as read"
on public.company_notifications for update to authenticated
using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.company_members cm
    where cm.company_id = company_notifications.company_id
      and cm.user_id = (select auth.uid())
  )
)
with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.company_members cm
    where cm.company_id = company_notifications.company_id
      and cm.user_id = (select auth.uid())
  )
);

alter table public.company_notifications replica identity full;
alter publication supabase_realtime add table public.company_notifications;

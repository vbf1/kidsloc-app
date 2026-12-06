-- Company-level subscription state for KidsLoc Premium.
-- Billing provider webhooks/admin operations write through trusted service-role code only.
create table if not exists public.company_subscriptions (
  company_id uuid primary key references public.companies(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'premium')),
  status text not null default 'active'
    check (status in ('pending', 'trialing', 'active', 'past_due', 'cancelled', 'expired')),
  billing_provider text,
  provider_customer_id text,
  provider_subscription_id text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_subscriptions_premium_requires_provider_or_trial
    check (
      plan = 'free'
      or status <> 'active'
      or billing_provider is not null
      or current_period_end is not null
    )
);

create unique index if not exists company_subscriptions_provider_subscription_uidx
  on public.company_subscriptions(billing_provider, provider_subscription_id)
  where provider_subscription_id is not null;

create index if not exists company_subscriptions_status_period_idx
  on public.company_subscriptions(status, current_period_end);

alter table public.company_subscriptions enable row level security;
revoke all on public.company_subscriptions from public, anon, authenticated;
grant all on public.company_subscriptions to service_role;

comment on table public.company_subscriptions is
  'Company-level KidsLoc plan and subscription state. Managed only by trusted billing/admin server code.';


-- Safe read API: a signed-in member can see only their own company's plan.
-- Subscription rows remain inaccessible through direct table grants.
create or replace function public.get_company_subscription_status(p_company_id uuid)
returns table (
  plan text,
  status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean
)
language sql
stable
security definer
set search_path = ''
as $function$
  select
    coalesce(s.plan, 'free'),
    coalesce(s.status, 'active'),
    s.current_period_start,
    s.current_period_end,
    coalesce(s.cancel_at_period_end, false)
  from public.company_members cm
  left join public.company_subscriptions s on s.company_id = cm.company_id
  where cm.company_id = p_company_id
    and cm.user_id = (select auth.uid())
  limit 1;
$function$;
revoke all on function public.get_company_subscription_status(uuid) from public, anon;
grant execute on function public.get_company_subscription_status(uuid) to authenticated;

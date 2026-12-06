-- Company-level subscription state for KidsLoc Premium.
-- Billing state is written only by trusted server-side billing code.
create table if not exists public.company_subscriptions (
  company_id uuid primary key references public.companies(id) on delete cascade,
  plan text not null default 'free' check (plan in ('free', 'premium')),
  status text not null default 'active'
    check (status in ('pending', 'trialing', 'active', 'past_due', 'cancelled', 'expired')),
  billing_provider text,
  provider_customer_id text,
  provider_subscription_id text,
  provider_price_id text,
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  amount_minor bigint check (amount_minor is null or amount_minor >= 0),
  billing_interval text check (billing_interval is null or billing_interval in ('monthly', 'yearly')),
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_period_ends_at timestamptz,
  cancel_at_period_end boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_subscriptions_premium_requires_provider check (
    plan = 'free' or status not in ('active', 'trialing')
    or (billing_provider is not null and current_period_end is not null)
  ),
  constraint company_subscriptions_provider_ids_require_provider check (
    (provider_customer_id is null and provider_subscription_id is null and provider_price_id is null)
    or billing_provider is not null
  ),
  constraint company_subscriptions_amount_currency_pair check (
    (amount_minor is null and currency is null) or (amount_minor is not null and currency is not null)
  )
);

create unique index if not exists company_subscriptions_provider_subscription_uidx
  on public.company_subscriptions(billing_provider, provider_subscription_id)
  where provider_subscription_id is not null;
create unique index if not exists company_subscriptions_provider_customer_uidx
  on public.company_subscriptions(billing_provider, provider_customer_id)
  where provider_customer_id is not null;
create index if not exists company_subscriptions_status_period_idx
  on public.company_subscriptions(status, current_period_end);

alter table public.company_subscriptions enable row level security;
revoke all on public.company_subscriptions from public, anon, authenticated;
grant all on public.company_subscriptions to service_role;
comment on table public.company_subscriptions is
  'Company-level KidsLoc plan and subscription state. Managed only by trusted billing server code.';
create trigger company_subscriptions_updated_at
before update on public.company_subscriptions
for each row execute function public.set_updated_at();

-- Idempotent webhook ledger: store event identity and payload digest, never raw card data.
create table if not exists public.company_subscription_events (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete set null,
  billing_provider text not null,
  provider_event_id text not null,
  event_type text not null,
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (billing_provider, provider_event_id)
);
create index if not exists company_subscription_events_company_created_idx
  on public.company_subscription_events(company_id, created_at desc);
alter table public.company_subscription_events enable row level security;
revoke all on public.company_subscription_events from public, anon, authenticated;
grant all on public.company_subscription_events to service_role;
comment on table public.company_subscription_events is
  'Idempotent billing webhook ledger. Stores event identifiers and SHA-256 digest only.';

-- Signed-in company members can read their own plan, but cannot edit subscription state.
create or replace function public.get_company_subscription_status(p_company_id uuid)
returns table (
  plan text,
  status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_period_ends_at timestamptz,
  cancel_at_period_end boolean,
  premium_access boolean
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
    s.grace_period_ends_at,
    coalesce(s.cancel_at_period_end, false),
    coalesce(
      s.plan = 'premium' and (
        (s.status in ('active', 'trialing') and s.current_period_end > now())
        or (s.status = 'past_due' and s.grace_period_ends_at > now())
      ),
      false
    )
  from public.company_members cm
  left join public.company_subscriptions s on s.company_id = cm.company_id
  where cm.company_id = p_company_id
    and cm.user_id = (select auth.uid())
  limit 1;
$function$;
revoke all on function public.get_company_subscription_status(uuid) from public, anon;
grant execute on function public.get_company_subscription_status(uuid) to authenticated;
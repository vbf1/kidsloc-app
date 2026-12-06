-- Customer portal links are opaque, revocable and scoped to one rental.
-- The table is intentionally inaccessible through the public Data API; only the
-- service-role Edge Function can create, rotate or resolve tokens.
create table if not exists public.rental_customer_portal_tokens (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  rental_id uuid not null references public.rentals(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists rental_customer_portal_tokens_lookup_idx
  on public.rental_customer_portal_tokens(token_hash, expires_at)
  where revoked_at is null;

create unique index if not exists rental_customer_portal_tokens_one_active_per_rental
  on public.rental_customer_portal_tokens(rental_id)
  where revoked_at is null;

alter table public.rental_customer_portal_tokens enable row level security;
revoke all on public.rental_customer_portal_tokens from public, anon, authenticated;
grant all on public.rental_customer_portal_tokens to service_role;

comment on table public.rental_customer_portal_tokens is
  'Hashed, expiring, revocable customer portal tokens. Access only through rental-customer-portal Edge Function.';

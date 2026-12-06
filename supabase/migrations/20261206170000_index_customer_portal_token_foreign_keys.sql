-- Index the remaining foreign-key columns used for tenant cleanup and audit attribution.
-- The lookup and one-active-token indexes already cover token resolution and active rental uniqueness.
create index if not exists rental_customer_portal_tokens_company_id_idx
  on public.rental_customer_portal_tokens(company_id);

create index if not exists rental_customer_portal_tokens_created_by_idx
  on public.rental_customer_portal_tokens(created_by);

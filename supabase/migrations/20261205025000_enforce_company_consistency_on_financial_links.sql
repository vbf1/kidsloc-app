-- Prevent direct financial writes from linking records across companies.
-- Legacy payment rows may keep rental_id without transaction_id, so both links
-- are validated independently and a linked transaction's rental is checked
-- when both references are present.

drop policy if exists payments_insert_owner_admin on public.payments;
create policy payments_insert_owner_admin
on public.payments
for insert to authenticated
with check (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    transaction_id is null
    or exists (
      select 1 from public.financial_transactions f
      where f.id = payments.transaction_id
        and f.company_id = payments.company_id
    )
  )
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = payments.rental_id
        and r.company_id = payments.company_id
    )
  )
  and (
    transaction_id is null
    or rental_id is null
    or exists (
      select 1 from public.financial_transactions f
      where f.id = payments.transaction_id
        and f.company_id = payments.company_id
        and (f.rental_id is null or f.rental_id = payments.rental_id)
    )
  )
);

drop policy if exists payments_update_owner_admin on public.payments;
create policy payments_update_owner_admin
on public.payments
for update to authenticated
using (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    transaction_id is null
    or exists (
      select 1 from public.financial_transactions f
      where f.id = payments.transaction_id
        and f.company_id = payments.company_id
    )
  )
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = payments.rental_id
        and r.company_id = payments.company_id
    )
  )
)
with check (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    transaction_id is null
    or exists (
      select 1 from public.financial_transactions f
      where f.id = payments.transaction_id
        and f.company_id = payments.company_id
    )
  )
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = payments.rental_id
        and r.company_id = payments.company_id
    )
  )
  and (
    transaction_id is null
    or rental_id is null
    or exists (
      select 1 from public.financial_transactions f
      where f.id = payments.transaction_id
        and f.company_id = payments.company_id
        and (f.rental_id is null or f.rental_id = payments.rental_id)
    )
  )
);

drop policy if exists financial_transactions_insert_owner_admin on public.financial_transactions;
create policy financial_transactions_insert_owner_admin
on public.financial_transactions
for insert to authenticated
with check (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = financial_transactions.rental_id
        and r.company_id = financial_transactions.company_id
    )
  )
);

drop policy if exists financial_transactions_update_owner_admin on public.financial_transactions;
create policy financial_transactions_update_owner_admin
on public.financial_transactions
for update to authenticated
using (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = financial_transactions.rental_id
        and r.company_id = financial_transactions.company_id
    )
  )
)
with check (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = financial_transactions.rental_id
        and r.company_id = financial_transactions.company_id
    )
  )
);

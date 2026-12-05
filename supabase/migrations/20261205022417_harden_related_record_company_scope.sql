-- Enforce tenant-consistent links on documents, quotes, quote items,
-- and assigned rental team members when clients write directly through PostgREST.

drop policy if exists documents_insert_company_members on public.documents;
create policy documents_insert_company_members
on public.documents
for insert to authenticated
with check (
  public.is_company_member(company_id)
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = documents.rental_id
        and r.company_id = documents.company_id
    )
  )
);

drop policy if exists documents_update_company_members on public.documents;
create policy documents_update_company_members
on public.documents
for update to authenticated
using (
  public.is_company_member(company_id)
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = documents.rental_id
        and r.company_id = documents.company_id
    )
  )
)
with check (
  public.is_company_member(company_id)
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = documents.rental_id
        and r.company_id = documents.company_id
    )
  )
);

drop policy if exists documents_select_company_members on public.documents;
create policy documents_select_company_members
on public.documents
for select to authenticated
using (
  public.is_company_member(company_id)
  and (
    rental_id is null
    or exists (
      select 1 from public.rentals r
      where r.id = documents.rental_id
        and r.company_id = documents.company_id
    )
  )
);

drop policy if exists rental_quotes_select_company_members on public.rental_quotes;
create policy rental_quotes_select_company_members
on public.rental_quotes
for select to authenticated
using (
  public.is_company_member(company_id)
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = rental_quotes.customer_id
        and c.company_id = rental_quotes.company_id
    )
  )
);

drop policy if exists rental_quotes_update_owner_admin on public.rental_quotes;
create policy rental_quotes_update_owner_admin
on public.rental_quotes
for update to authenticated
using (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = rental_quotes.customer_id
        and c.company_id = rental_quotes.company_id
    )
  )
)
with check (
  public.has_company_role(company_id, array['owner','admin'])
  and (
    customer_id is null
    or exists (
      select 1 from public.customers c
      where c.id = rental_quotes.customer_id
        and c.company_id = rental_quotes.company_id
    )
  )
);

drop policy if exists rental_quote_items_select_company_members on public.rental_quote_items;
create policy rental_quote_items_select_company_members
on public.rental_quote_items
for select to authenticated
using (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.rental_quotes q
    where q.id = rental_quote_items.quote_id
      and q.company_id = rental_quote_items.company_id
  )
  and exists (
    select 1 from public.products p
    where p.id = rental_quote_items.product_id
      and p.company_id = rental_quote_items.company_id
  )
);

drop policy if exists rental_quote_items_insert_owner_admin on public.rental_quote_items;
create policy rental_quote_items_insert_owner_admin
on public.rental_quote_items
for insert to authenticated
with check (
  public.has_company_role(company_id, array['owner','admin'])
  and exists (
    select 1 from public.rental_quotes q
    where q.id = rental_quote_items.quote_id
      and q.company_id = rental_quote_items.company_id
  )
  and exists (
    select 1 from public.products p
    where p.id = rental_quote_items.product_id
      and p.company_id = rental_quote_items.company_id
  )
);

drop policy if exists rental_quote_items_delete_owner_admin on public.rental_quote_items;
create policy rental_quote_items_delete_owner_admin
on public.rental_quote_items
for delete to authenticated
using (
  public.has_company_role(company_id, array['owner','admin'])
  and exists (
    select 1 from public.rental_quotes q
    where q.id = rental_quote_items.quote_id
      and q.company_id = rental_quote_items.company_id
  )
);

drop policy if exists rental_responsibles_insert_creator_or_assigned on public.rental_responsibles;
create policy rental_responsibles_insert_creator_or_assigned
on public.rental_responsibles
for insert to authenticated
with check (
  assigned_by = (select auth.uid())
  and (
    user_id is null
    or exists (
      select 1 from public.company_members cm
      where cm.company_id = rental_responsibles.company_id
        and cm.user_id = rental_responsibles.user_id
    )
  )
  and exists (
    select 1
    from public.rentals r
    where r.id = rental_responsibles.rental_id
      and r.company_id = rental_responsibles.company_id
      and public.is_company_member(r.company_id)
      and (
        r.created_by = (select auth.uid())
        or public.can_manage_rental(r.company_id, r.id)
      )
  )
);

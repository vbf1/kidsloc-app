drop policy if exists rental_contracts_update_assigned_rentals on public.rental_contracts;
create policy rental_contracts_update_unfinalized_assigned
on public.rental_contracts
for update to authenticated
using (
  status <> 'signed'
  and owner_signed_at is null
  and (
    public.has_company_role(company_id,array['owner','admin'])
    or (rental_id is not null and public.can_manage_rental(company_id,rental_id))
  )
)
with check (
  status <> 'signed'
  and owner_signed_at is null
  and (
    public.has_company_role(company_id,array['owner','admin'])
    or (rental_id is not null and public.can_manage_rental(company_id,rental_id))
  )
);

drop policy if exists rental_contracts_delete_assigned_rentals on public.rental_contracts;
create policy rental_contracts_delete_unfinalized_assigned
on public.rental_contracts
for delete to authenticated
using (
  status <> 'signed'
  and owner_signed_at is null
  and (
    public.has_company_role(company_id,array['owner','admin'])
    or (rental_id is not null and public.can_manage_rental(company_id,rental_id))
  )
);

drop policy if exists rental_contracts_storage_insert on storage.objects;
create policy rental_contracts_storage_insert
on storage.objects for insert to authenticated
with check (
  bucket_id='rental-contracts'
  and exists (
    select 1 from public.rental_contracts c
    where c.company_id=(storage.foldername(name))[1]::uuid
      and c.id=(storage.foldername(name))[2]::uuid
      and c.status <> 'signed' and c.owner_signed_at is null
      and public.has_company_role(c.company_id,array['owner','admin'])
  )
);

drop policy if exists rental_contracts_storage_update on storage.objects;
create policy rental_contracts_storage_update
on storage.objects for update to authenticated
using (
  bucket_id='rental-contracts'
  and exists (
    select 1 from public.rental_contracts c
    where c.company_id=(storage.foldername(name))[1]::uuid
      and c.id=(storage.foldername(name))[2]::uuid
      and c.status <> 'signed' and c.owner_signed_at is null
      and public.has_company_role(c.company_id,array['owner','admin'])
  )
)
with check (
  bucket_id='rental-contracts'
  and exists (
    select 1 from public.rental_contracts c
    where c.company_id=(storage.foldername(name))[1]::uuid
      and c.id=(storage.foldername(name))[2]::uuid
      and c.status <> 'signed' and c.owner_signed_at is null
      and public.has_company_role(c.company_id,array['owner','admin'])
  )
);

drop policy if exists rental_contracts_storage_delete on storage.objects;
create policy rental_contracts_storage_delete
on storage.objects for delete to authenticated
using (
  bucket_id='rental-contracts'
  and exists (
    select 1 from public.rental_contracts c
    where c.company_id=(storage.foldername(name))[1]::uuid
      and c.id=(storage.foldername(name))[2]::uuid
      and c.status <> 'signed' and c.owner_signed_at is null
      and public.has_company_role(c.company_id,array['owner','admin'])
  )
);

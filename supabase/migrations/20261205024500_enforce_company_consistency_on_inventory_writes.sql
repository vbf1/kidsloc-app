-- Keep every inventory and rental child row inside the same company and
-- tied to the correct parent product. This closes cross-tenant references
-- through direct table writes while retaining the existing role boundaries.

drop policy if exists product_units_insert_company_members on public.product_units;
create policy product_units_insert_company_members
on public.product_units
for insert to authenticated
with check (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = product_units.product_id
      and p.company_id = product_units.company_id
  )
);

drop policy if exists product_units_update_company_members on public.product_units;
create policy product_units_update_company_members
on public.product_units
for update to authenticated
using (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = product_units.product_id
      and p.company_id = product_units.company_id
  )
)
with check (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = product_units.product_id
      and p.company_id = product_units.company_id
  )
);

drop policy if exists maintenance_records_insert_company_members on public.maintenance_records;
create policy maintenance_records_insert_company_members
on public.maintenance_records
for insert to authenticated
with check (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = maintenance_records.product_id
      and p.company_id = maintenance_records.company_id
  )
  and (
    product_unit_id is null
    or exists (
      select 1 from public.product_units pu
      where pu.id = maintenance_records.product_unit_id
        and pu.product_id = maintenance_records.product_id
        and pu.company_id = maintenance_records.company_id
    )
  )
);

drop policy if exists maintenance_records_update_company_members on public.maintenance_records;
create policy maintenance_records_update_company_members
on public.maintenance_records
for update to authenticated
using (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = maintenance_records.product_id
      and p.company_id = maintenance_records.company_id
  )
)
with check (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = maintenance_records.product_id
      and p.company_id = maintenance_records.company_id
  )
  and (
    product_unit_id is null
    or exists (
      select 1 from public.product_units pu
      where pu.id = maintenance_records.product_unit_id
        and pu.product_id = maintenance_records.product_id
        and pu.company_id = maintenance_records.company_id
    )
  )
);

drop policy if exists stock_movements_insert_company_members on public.stock_movements;
create policy stock_movements_insert_company_members
on public.stock_movements
for insert to authenticated
with check (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = stock_movements.product_id
      and p.company_id = stock_movements.company_id
  )
);

drop policy if exists stock_movements_update_company_members on public.stock_movements;
create policy stock_movements_update_company_members
on public.stock_movements
for update to authenticated
using (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = stock_movements.product_id
      and p.company_id = stock_movements.company_id
  )
)
with check (
  public.is_company_member(company_id)
  and exists (
    select 1 from public.products p
    where p.id = stock_movements.product_id
      and p.company_id = stock_movements.company_id
  )
);

drop policy if exists rental_items_insert_creator_or_assigned on public.rental_items;
create policy rental_items_insert_creator_or_assigned
on public.rental_items
for insert to authenticated
with check (
  exists (
    select 1
    from public.rentals r
    join public.products p
      on p.id = rental_items.product_id
     and p.company_id = rental_items.company_id
     and p.active = true
    where r.id = rental_items.rental_id
      and r.company_id = rental_items.company_id
      and public.is_company_member(r.company_id)
      and (
        r.created_by = (select auth.uid())
        or public.can_manage_rental(r.company_id, r.id)
      )
  )
);

drop policy if exists rental_item_units_insert_creator_or_assigned on public.rental_item_units;
create policy rental_item_units_insert_creator_or_assigned
on public.rental_item_units
for insert to authenticated
with check (
  exists (
    select 1
    from public.rental_items ri
    join public.rentals r
      on r.id = ri.rental_id
     and r.company_id = ri.company_id
    join public.product_units pu
      on pu.id = rental_item_units.product_unit_id
     and pu.company_id = ri.company_id
     and pu.product_id = ri.product_id
    where ri.id = rental_item_units.rental_item_id
      and ri.company_id = rental_item_units.company_id
      and public.is_company_member(r.company_id)
      and (
        r.created_by = (select auth.uid())
        or public.can_manage_rental(r.company_id, r.id)
      )
  )
);

drop policy if exists rental_item_units_select_creator_or_assigned on public.rental_item_units;
create policy rental_item_units_select_creator_or_assigned
on public.rental_item_units
for select to authenticated
using (
  exists (
    select 1
    from public.rental_items ri
    join public.rentals r
      on r.id = ri.rental_id
     and r.company_id = ri.company_id
    join public.product_units pu
      on pu.id = rental_item_units.product_unit_id
     and pu.company_id = ri.company_id
     and pu.product_id = ri.product_id
    where ri.id = rental_item_units.rental_item_id
      and ri.company_id = rental_item_units.company_id
      and public.is_company_member(r.company_id)
      and (
        r.created_by = (select auth.uid())
        or public.can_manage_rental(r.company_id, r.id)
      )
  )
);

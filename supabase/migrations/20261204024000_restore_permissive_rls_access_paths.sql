-- Restore the permissive access paths required alongside restrictive RLS policies.
-- rentals_scope_select and product_delete_owner_admin_only are RESTRICTIVE:
-- they narrow access but cannot grant access on their own.
create policy rentals_select_creator_or_assigned
on public.rentals
as permissive
for select
to authenticated
using (
  public.is_company_member(company_id)
  and (
    created_by = (select auth.uid())
    or public.can_manage_rental(company_id, id)
  )
);

create policy products_delete_owner_admin
on public.products
as permissive
for delete
to authenticated
using (
  public.has_company_role(company_id, array['owner', 'admin']::text[])
);

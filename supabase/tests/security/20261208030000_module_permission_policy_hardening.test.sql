begin;
select plan(2);

select ok(
  not exists (
    select 1
    from pg_policies
    where schemaname = 'public'
      and policyname = any (array[
        'customers_insert_company_members','customers_select_company_members','customers_update_company_members',
        'products_insert_company_members','products_select_company_members','products_update_company_members',
        'rentals_insert_company_creator','rentals_scope_select','rentals_select_creator_or_assigned','rentals_update_creator_assigned_admin',
        'rental_items_insert_creator_or_assigned','rental_items_select_creator_or_assigned','rental_items_delete_creator_assigned_admin',
        'rental_responsibles_insert_creator_or_assigned','rental_responsibles_scope_select','rental_responsibles_delete_creator_assigned_admin',
        'rental_events_insert_creator_or_assigned','rental_events_select_creator_or_assigned',
        'documents_insert_company_members','documents_select_company_members','documents_update_company_members',
        'maintenance_records_insert_company_members','maintenance_records_select_company_members','maintenance_records_update_company_members',
        'product_units_insert_company_members','product_units_select_company_members','product_units_update_company_members',
        'stock_movements_insert_company_members','stock_movements_select_company_members','stock_movements_update_company_members',
        'rental_contracts_delete_unfinalized_assigned','rental_contracts_insert_assigned_rentals','rental_contracts_select_assigned_rentals','rental_contracts_update_unfinalized_assigned',
        'Users delete reminders for manageable rentals','Users insert reminders for manageable rentals',
        'Users read reminders for manageable rentals','Users update reminders for manageable rentals',
        'rental_item_units_insert_creator_or_assigned','rental_item_units_select_creator_or_assigned',
        'rental_quote_items_select_company_members','rental_quotes_select_company_members',
        'payments_select_authorized_rental'
      ])
  ),
  'legacy permissive policies that bypass module permissions are removed'
);

select ok(
  exists (select 1 from pg_policies where schemaname='public' and policyname='team_perm_customers_select')
  and exists (select 1 from pg_policies where schemaname='public' and policyname='team_perm_inventory_insert')
  and exists (select 1 from pg_policies where schemaname='public' and policyname='team_perm_rentals_update')
  and exists (select 1 from pg_policies where schemaname='public' and policyname='team_perm_quotes_select')
  and exists (select 1 from pg_policies where schemaname='public' and policyname='team_perm_finance_select')
  and exists (select 1 from pg_policies where schemaname='public' and policyname='team_perm_maintenance_select'),
  'module permission policies remain in place for all supported modules'
);

select * from finish();
rollback;

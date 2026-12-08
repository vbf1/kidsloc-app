-- Enforce staff module permissions consistently at the RLS layer.
-- PostgreSQL permissive policies are OR-combined. Older broad membership/assignment
-- policies were therefore bypassing the newer team_perm_* policies.
-- Keep owner/admin-specific policies; has_company_module_permission grants them access.
drop policy if exists customers_insert_company_members on public.customers;
drop policy if exists customers_select_company_members on public.customers;
drop policy if exists customers_update_company_members on public.customers;

drop policy if exists products_insert_company_members on public.products;
drop policy if exists products_select_company_members on public.products;
drop policy if exists products_update_company_members on public.products;

drop policy if exists rentals_insert_company_creator on public.rentals;
drop policy if exists rentals_scope_select on public.rentals;
drop policy if exists rentals_select_creator_or_assigned on public.rentals;
drop policy if exists rentals_update_creator_assigned_admin on public.rentals;

drop policy if exists rental_items_insert_creator_or_assigned on public.rental_items;
drop policy if exists rental_items_select_creator_or_assigned on public.rental_items;
drop policy if exists rental_items_delete_creator_assigned_admin on public.rental_items;

drop policy if exists rental_responsibles_insert_creator_or_assigned on public.rental_responsibles;
drop policy if exists rental_responsibles_scope_select on public.rental_responsibles;
drop policy if exists rental_responsibles_delete_creator_assigned_admin on public.rental_responsibles;

drop policy if exists rental_events_insert_creator_or_assigned on public.rental_events;
drop policy if exists rental_events_select_creator_or_assigned on public.rental_events;

drop policy if exists documents_insert_company_members on public.documents;
drop policy if exists documents_select_company_members on public.documents;
drop policy if exists documents_update_company_members on public.documents;

drop policy if exists maintenance_records_insert_company_members on public.maintenance_records;
drop policy if exists maintenance_records_select_company_members on public.maintenance_records;
drop policy if exists maintenance_records_update_company_members on public.maintenance_records;

drop policy if exists product_units_insert_company_members on public.product_units;
drop policy if exists product_units_select_company_members on public.product_units;
drop policy if exists product_units_update_company_members on public.product_units;

drop policy if exists stock_movements_insert_company_members on public.stock_movements;
drop policy if exists stock_movements_select_company_members on public.stock_movements;
drop policy if exists stock_movements_update_company_members on public.stock_movements;

drop policy if exists rental_contracts_delete_unfinalized_assigned on public.rental_contracts;
drop policy if exists rental_contracts_insert_assigned_rentals on public.rental_contracts;
drop policy if exists rental_contracts_select_assigned_rentals on public.rental_contracts;
drop policy if exists rental_contracts_update_unfinalized_assigned on public.rental_contracts;

drop policy if exists "Users delete reminders for manageable rentals" on public.rental_event_reminder_settings;
drop policy if exists "Users insert reminders for manageable rentals" on public.rental_event_reminder_settings;
drop policy if exists "Users read reminders for manageable rentals" on public.rental_event_reminder_settings;
drop policy if exists "Users update reminders for manageable rentals" on public.rental_event_reminder_settings;

drop policy if exists rental_item_units_insert_creator_or_assigned on public.rental_item_units;
drop policy if exists rental_item_units_select_creator_or_assigned on public.rental_item_units;

drop policy if exists rental_quote_items_select_company_members on public.rental_quote_items;
drop policy if exists rental_quotes_select_company_members on public.rental_quotes;

drop policy if exists payments_select_authorized_rental on public.payments;

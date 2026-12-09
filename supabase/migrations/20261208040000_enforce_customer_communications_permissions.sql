-- Restrict customer communication history and templates by the Customers module.
-- The base policies only scoped rows to a company member; they did not enforce
-- the explicit module permissions introduced for staff accounts.
drop policy if exists customer_message_logs_module_select on public.customer_message_logs;
create policy customer_message_logs_module_select
on public.customer_message_logs as restrictive
for select to authenticated
using (public.has_company_module_permission(company_id, 'customers', 'view'));

drop policy if exists customer_message_logs_module_insert on public.customer_message_logs;
create policy customer_message_logs_module_insert
on public.customer_message_logs as restrictive
for insert to authenticated
with check (public.has_company_module_permission(company_id, 'customers', 'create'));

drop policy if exists customer_message_logs_module_update on public.customer_message_logs;
create policy customer_message_logs_module_update
on public.customer_message_logs as restrictive
for update to authenticated
using (public.has_company_module_permission(company_id, 'customers', 'update'))
with check (public.has_company_module_permission(company_id, 'customers', 'update'));

drop policy if exists customer_message_templates_module_select on public.customer_message_templates;
create policy customer_message_templates_module_select
on public.customer_message_templates as restrictive
for select to authenticated
using (public.has_company_module_permission(company_id, 'customers', 'view'));

-- Template management is intentionally tied to the module's update permission,
-- matching the existing "Authorized members manage customer message templates" grant.
drop policy if exists customer_message_templates_module_insert on public.customer_message_templates;
create policy customer_message_templates_module_insert
on public.customer_message_templates as restrictive
for insert to authenticated
with check (public.has_company_module_permission(company_id, 'customers', 'update'));

drop policy if exists customer_message_templates_module_update on public.customer_message_templates;
create policy customer_message_templates_module_update
on public.customer_message_templates as restrictive
for update to authenticated
using (public.has_company_module_permission(company_id, 'customers', 'update'))
with check (public.has_company_module_permission(company_id, 'customers', 'update'));

drop policy if exists customer_message_templates_module_delete on public.customer_message_templates;
create policy customer_message_templates_module_delete
on public.customer_message_templates as restrictive
for delete to authenticated
using (public.has_company_module_permission(company_id, 'customers', 'update'));

drop policy if exists financial_transactions_select_company_members on public.financial_transactions;

create policy financial_transactions_select_owner_admin
on public.financial_transactions
for select
to authenticated
using (has_company_role(company_id, array['owner','admin']));

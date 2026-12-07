-- Remove exact duplicate finance SELECT policies.
-- The remaining team_perm_finance_select policies enforce the same
-- has_company_module_permission(company_id, 'finance', 'view') predicate.
-- This does not broaden or narrow access; it removes duplicate OR branches.

DROP POLICY IF EXISTS team_perm_finance_explicit_read
  ON public.financial_transactions;

DROP POLICY IF EXISTS team_perm_payments_explicit_read
  ON public.payments;

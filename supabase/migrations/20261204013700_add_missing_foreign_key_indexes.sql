-- Add indexes for the two foreign-key columns that lacked supporting indexes.
-- These are additive and preserve all existing records and constraints.

create index if not exists payments_reversed_by_idx
  on public.payments (reversed_by);

create index if not exists rental_contracts_owner_signer_user_id_idx
  on public.rental_contracts (owner_signer_user_id);

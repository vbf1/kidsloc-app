-- Permite cadastrar clientes pessoa jurídica sem sobrescrever os CPFs já existentes.
alter table public.customers
  add column if not exists cnpj text;

create index if not exists customers_company_cnpj_idx
  on public.customers (company_id, cnpj)
  where cnpj is not null;

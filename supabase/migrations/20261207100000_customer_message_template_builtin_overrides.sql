-- Persist company-specific edits to the built-in customer message templates.
alter table public.customer_message_templates
  add column if not exists builtin_key text;

create unique index if not exists customer_message_templates_company_builtin_key_uidx
  on public.customer_message_templates(company_id, builtin_key)
  where builtin_key is not null;

-- Add covering indexes for foreign keys identified by the Supabase performance advisor.
-- These indexes improve joins and parent-row update/delete checks without changing access rules.

create index if not exists idx_company_member_permission_audit_actor_user_id
  on public.company_member_permission_audit (actor_user_id);
create index if not exists idx_company_member_permission_audit_company_id
  on public.company_member_permission_audit (company_id);
create index if not exists idx_company_member_permission_audit_user_id
  on public.company_member_permission_audit (user_id);

create index if not exists idx_company_member_permissions_updated_by
  on public.company_member_permissions (updated_by);
create index if not exists idx_company_member_permissions_user_id
  on public.company_member_permissions (user_id);

create index if not exists idx_company_notifications_contract_id
  on public.company_notifications (contract_id);
create index if not exists idx_company_notifications_rental_id
  on public.company_notifications (rental_id);
create index if not exists idx_company_notifications_user_id
  on public.company_notifications (user_id);

create index if not exists idx_company_subscription_audit_actor_user_id
  on public.company_subscription_audit (actor_user_id);
create index if not exists idx_company_subscriptions_activated_by
  on public.company_subscriptions (activated_by);

create index if not exists idx_company_team_task_events_actor_user_id
  on public.company_team_task_events (actor_user_id);
create index if not exists idx_company_team_task_events_task_id
  on public.company_team_task_events (task_id);

create index if not exists idx_company_team_tasks_assigned_to
  on public.company_team_tasks (assigned_to);
create index if not exists idx_company_team_tasks_company_related_rental
  on public.company_team_tasks (company_id, related_rental_id);
create index if not exists idx_company_team_tasks_created_by
  on public.company_team_tasks (created_by);

create index if not exists idx_customer_message_logs_created_by
  on public.customer_message_logs (created_by);
create index if not exists idx_customer_message_logs_customer_id
  on public.customer_message_logs (customer_id);
create index if not exists idx_customer_message_logs_rental_id
  on public.customer_message_logs (rental_id);
create index if not exists idx_customer_message_logs_template_id
  on public.customer_message_logs (template_id);

create index if not exists idx_customer_message_schedules_created_by
  on public.customer_message_schedules (created_by);
create index if not exists idx_customer_message_templates_created_by
  on public.customer_message_templates (created_by);
create index if not exists idx_delivery_runs_created_by
  on public.delivery_runs (created_by);
create index if not exists idx_maintenance_attachments_created_by
  on public.maintenance_attachments (created_by);
create index if not exists idx_quote_followups_created_by
  on public.quote_followups (created_by);

create index if not exists idx_rental_customer_portal_tokens_company_id
  on public.rental_customer_portal_tokens (company_id);
create index if not exists idx_rental_customer_portal_tokens_created_by
  on public.rental_customer_portal_tokens (created_by);

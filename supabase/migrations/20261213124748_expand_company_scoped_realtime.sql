alter table public.rental_preparation_items replica identity full;
alter table public.company_preparation_templates replica identity full;
alter table public.company_team_tasks replica identity full;
alter table public.delivery_runs replica identity full;
alter table public.delivery_run_stops replica identity full;
alter table public.maintenance_attachments replica identity full;
alter table public.customer_message_templates replica identity full;
alter table public.customer_message_logs replica identity full;
alter table public.company_notifications replica identity full;

alter publication supabase_realtime add table
  public.rental_preparation_items,
  public.company_preparation_templates,
  public.company_team_tasks,
  public.delivery_runs,
  public.delivery_run_stops,
  public.maintenance_attachments,
  public.customer_message_templates,
  public.customer_message_logs;

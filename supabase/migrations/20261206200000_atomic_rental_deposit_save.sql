-- Save rental details and its deposit as one database transaction.
-- The wrappers call the existing validated RPCs inside the same PostgreSQL transaction.
create or replace function public.create_rental_with_items_and_deposit(
  p_company_id uuid,
  p_customer_id uuid,
  p_start_date date,
  p_end_date date,
  p_status text,
  p_delivery_method text,
  p_total_amount numeric,
  p_items jsonb,
  p_delivery_address text,
  p_responsible_user_ids uuid[],
  p_start_time time without time zone,
  p_end_time time without time zone,
  p_deposit_amount numeric
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_rental_id uuid;
begin
  v_rental_id := public.create_rental_with_items(
    p_company_id, p_customer_id, p_start_date, p_end_date, p_status,
    p_delivery_method, p_total_amount, p_items, p_delivery_address,
    p_responsible_user_ids, p_start_time, p_end_time
  );
  perform public.set_rental_deposit_amount(p_company_id, v_rental_id, p_deposit_amount);
  return v_rental_id;
end;
$function$;

create or replace function public.update_rental_with_items_and_deposit(
  p_company_id uuid,
  p_rental_id uuid,
  p_customer_id uuid,
  p_start_date date,
  p_end_date date,
  p_status text,
  p_delivery_method text,
  p_total_amount numeric,
  p_items jsonb,
  p_delivery_address text,
  p_responsible_user_ids uuid[],
  p_start_time time without time zone,
  p_end_time time without time zone,
  p_deposit_amount numeric
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  perform public.update_rental_with_items(
    p_company_id, p_rental_id, p_customer_id, p_start_date, p_end_date,
    p_status, p_delivery_method, p_total_amount, p_items, p_delivery_address,
    p_responsible_user_ids, p_start_time, p_end_time
  );
  perform public.set_rental_deposit_amount(p_company_id, p_rental_id, p_deposit_amount);
end;
$function$;

revoke all on function public.create_rental_with_items_and_deposit(uuid,uuid,date,date,text,text,numeric,jsonb,text,uuid[],time without time zone,time without time zone,numeric) from public, anon;
grant execute on function public.create_rental_with_items_and_deposit(uuid,uuid,date,date,text,text,numeric,jsonb,text,uuid[],time without time zone,time without time zone,numeric) to authenticated;

revoke all on function public.update_rental_with_items_and_deposit(uuid,uuid,uuid,date,date,text,text,numeric,jsonb,text,uuid[],time without time zone,time without time zone,numeric) from public, anon;
grant execute on function public.update_rental_with_items_and_deposit(uuid,uuid,uuid,date,date,text,text,numeric,jsonb,text,uuid[],time without time zone,time without time zone,numeric) to authenticated;

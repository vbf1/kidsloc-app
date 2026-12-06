-- Enforce maintenance windows at the database boundary so web, mobile,
-- and direct authenticated RPC calls share the same availability rule.
create or replace function public.enforce_rental_maintenance_window()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_company_id uuid;
  v_product_id uuid;
  v_start_date date;
  v_end_date date;
  v_status text;
begin
  if tg_table_name = 'maintenance_records' then
    v_company_id := new.company_id;
    v_product_id := new.product_id;

    -- Serialize maintenance registration with rental creation for this product.
    perform 1
      from public.products p
     where p.id = v_product_id
       and p.company_id = v_company_id
     for update;

    if not found then
      raise exception 'Equipamento não encontrado nesta empresa.';
    end if;

    if new.status in ('open', 'in_progress') then
      if exists (
        select 1
          from public.rental_items ri
          join public.rentals r
            on r.id = ri.rental_id
           and r.company_id = ri.company_id
         where ri.company_id = v_company_id
           and ri.product_id = v_product_id
           and r.status in ('pending', 'confirmed', 'ongoing')
           and r.start_date <= coalesce(new.completed_at, 'infinity'::date)
           and r.end_date >= new.started_at
      ) then
        raise exception 'Não é possível iniciar a manutenção: existe locação ativa deste equipamento no período.';
      end if;
    end if;
    return new;
  end if;

  if tg_table_name = 'rentals' then
    if new.status in ('pending', 'confirmed', 'ongoing') then
      -- Keep the same product lock order used by rental-item and maintenance writes.
      perform p.id
        from public.products p
        join public.rental_items ri
          on ri.product_id = p.id
         and ri.company_id = p.company_id
       where ri.rental_id = new.id
         and ri.company_id = new.company_id
       order by p.id
       for update of p;

      if exists (
        select 1
          from public.rental_items ri
          join public.maintenance_records m
            on m.company_id = ri.company_id
           and m.product_id = ri.product_id
         where ri.rental_id = new.id
           and ri.company_id = new.company_id
           and m.status in ('open', 'in_progress')
           and m.started_at <= new.end_date
           and coalesce(m.completed_at, 'infinity'::date) >= new.start_date
      ) then
        raise exception 'Equipamento em manutenção no período selecionado e não pode ser reservado.';
      end if;
    end if;
    return new;
  end if;

  if tg_table_name = 'rental_items' then
    select r.company_id, r.start_date, r.end_date, r.status
      into v_company_id, v_start_date, v_end_date, v_status
      from public.rentals r
     where r.id = new.rental_id
       and r.company_id = new.company_id
     for share;

    if not found or v_status not in ('pending', 'confirmed', 'ongoing') then
      return new;
    end if;

    -- Same product-row lock used by maintenance registration.
    perform 1
      from public.products p
     where p.id = new.product_id
       and p.company_id = v_company_id
     for update;

    if exists (
      select 1
        from public.maintenance_records m
       where m.company_id = v_company_id
         and m.product_id = new.product_id
         and m.status in ('open', 'in_progress')
         and m.started_at <= v_end_date
         and coalesce(m.completed_at, 'infinity'::date) >= v_start_date
    ) then
      raise exception 'Equipamento em manutenção no período selecionado e não pode ser reservado.';
    end if;
    return new;
  end if;

  return new;
end;
$function$;

revoke all on function public.enforce_rental_maintenance_window() from public, anon, authenticated;

drop trigger if exists enforce_maintenance_window_before_rental_item on public.rental_items;
create trigger enforce_maintenance_window_before_rental_item
before insert or update of product_id, rental_id, company_id
on public.rental_items
for each row execute function public.enforce_rental_maintenance_window();

drop trigger if exists prevent_maintenance_during_active_rental on public.maintenance_records;
create trigger prevent_maintenance_during_active_rental
before insert or update of product_id, company_id, status, started_at, completed_at
on public.maintenance_records
for each row execute function public.enforce_rental_maintenance_window();

drop trigger if exists enforce_maintenance_window_before_rental_update on public.rentals;
create trigger enforce_maintenance_window_before_rental_update
before update of start_date, end_date, status
on public.rentals
for each row execute function public.enforce_rental_maintenance_window();

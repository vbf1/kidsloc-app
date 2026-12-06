create or replace function public.max_reserved_quantity(
  p_product_id uuid, p_start_at timestamp without time zone,
  p_end_at timestamp without time zone, p_exclude_rental_id uuid default null
)
returns integer language sql stable security invoker set search_path = ''
as $function$
  with overlapping as (
    select greatest(r.start_date + coalesce(r.start_time, time '00:00'), p_start_at) as starts_at,
           least(r.end_date + coalesce(r.end_time, time '24:00'), p_end_at) as ends_at,
           ri.quantity
    from public.rental_items ri join public.rentals r on r.id = ri.rental_id
    where ri.product_id = p_product_id and r.id is distinct from p_exclude_rental_id
      and r.status in ('pending', 'confirmed', 'ongoing')
      and (r.start_date + coalesce(r.start_time, time '00:00')) < p_end_at
      and (r.end_date + coalesce(r.end_time, time '24:00')) > p_start_at
  ),
  events as (
    select starts_at as event_at, quantity as delta from overlapping
    union all select ends_at as event_at, -quantity as delta from overlapping
  ),
  grouped_events as (select event_at, sum(delta) as delta from events group by event_at),
  occupancy as (
    select sum(delta) over (order by event_at rows between unbounded preceding and current row) as used
    from grouped_events
  )
  select coalesce(max(used), 0)::integer from occupancy;
$function$;
revoke all on function public.max_reserved_quantity(uuid,timestamp without time zone,timestamp without time zone,uuid) from public, anon;
grant execute on function public.max_reserved_quantity(uuid,timestamp without time zone,timestamp without time zone,uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.create_rental_with_items(p_company_id uuid, p_customer_id uuid, p_start_date date, p_end_date date, p_status text, p_delivery_method text, p_total_amount numeric, p_items jsonb, p_delivery_address text, p_responsible_user_ids uuid[], p_start_time time without time zone, p_end_time time without time zone)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_rental_id uuid;
  v_item jsonb;
  v_product public.products%rowtype;
  v_item_id uuid;
  v_quantity integer;
  v_used integer;
  v_unit_ids uuid[];
  v_unit_id uuid;
  v_unit_price numeric;
  v_item_count integer;
  v_distinct_products integer;
begin
  if v_user_id is null then raise exception 'Usuário não autenticado.'; end if;
  if not public.is_company_member(p_company_id) then raise exception 'Acesso negado à empresa.'; end if;
  if p_customer_id is null or not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.company_id = p_company_id
  ) then raise exception 'Cliente não encontrado nesta empresa.'; end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Período da locação inválido.';
  end if;
  if p_start_time is null or p_end_time is null
     or (p_start_date = p_end_date and p_end_time <= p_start_time) then
    raise exception 'Horário da locação inválido.';
  end if;
  if p_status not in ('pending','confirmed','ongoing') then
    raise exception 'Status inválido para uma nova locação.';
  end if;
  if p_delivery_method not in ('delivery','customer_pickup') then
    raise exception 'Modalidade de entrega inválida.';
  end if;
  if p_total_amount is null or p_total_amount < 0 then
    raise exception 'Valor total da locação inválido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A locação precisa ter pelo menos um brinquedo.';
  end if;

  select count(*), count(distinct (e.value->>'product_id')::uuid)
    into v_item_count, v_distinct_products
  from jsonb_array_elements(p_items) as e(value);
  if v_item_count <> v_distinct_products then
    raise exception 'Não selecione o mesmo brinquedo mais de uma vez.';
  end if;

  insert into public.rentals(
    company_id, customer_id, start_date, end_date, start_time, end_time,
    status, delivery_method, delivery_address, total_amount, created_by
  ) values (
    p_company_id, p_customer_id, p_start_date, p_end_date, p_start_time, p_end_time,
    p_status, p_delivery_method,
    case when p_delivery_method = 'delivery' then nullif(btrim(p_delivery_address), '') else null end,
    p_total_amount, v_user_id
  ) returning id into v_rental_id;

  for v_item in
    select e.value from jsonb_array_elements(p_items) as e(value)
    order by (e.value->>'product_id')::uuid
  loop
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity is null or v_quantity < 1 then raise exception 'Quantidade inválida.'; end if;

    select p.* into v_product
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.company_id = p_company_id and p.active = true
    for update;
    if not found then raise exception 'Brinquedo não encontrado ou inativo.'; end if;

    v_unit_price := coalesce((v_item->>'unit_price')::numeric, v_product.daily_price);
    if v_unit_price is null or v_unit_price < 0 then raise exception 'Preço unitário inválido.'; end if;

    -- Services never consume stock; physical items use a simple quantity count.
    if v_product.item_type <> 'service' then
      select public.max_reserved_quantity(v_product.id, p_start_date + p_start_time, p_end_date + p_end_time, null) into v_used;
      if v_used + v_quantity > v_product.total_quantity then
        raise exception 'Estoque insuficiente para o brinquedo: %.', v_product.name;
      end if;
    end if;

    insert into public.rental_items(
      company_id, rental_id, product_id, quantity, unit_price, subtotal
    ) values (
      p_company_id, v_rental_id, v_product.id, v_quantity, v_unit_price, v_quantity * v_unit_price
    ) returning id into v_item_id;

  end loop;

  perform public.save_rental_responsibles(p_company_id, v_rental_id, p_responsible_user_ids);
  insert into public.rental_events(company_id, rental_id, event_type, description, created_by)
  values (p_company_id, v_rental_id, 'created',
    'Locação criada pela nova operação transacional, com estoque e responsáveis validados.', v_user_id);

  return v_rental_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.update_rental_with_items(p_company_id uuid, p_rental_id uuid, p_customer_id uuid, p_start_date date, p_end_date date, p_status text, p_delivery_method text, p_total_amount numeric, p_items jsonb, p_delivery_address text, p_responsible_user_ids uuid[], p_start_time time without time zone, p_end_time time without time zone)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_rental public.rentals%rowtype;
  v_item jsonb;
  v_product public.products%rowtype;
  v_item_id uuid;
  v_quantity integer;
  v_used integer;
  v_unit_ids uuid[];
  v_unit_id uuid;
  v_unit_price numeric;
  v_item_count integer;
  v_distinct_products integer;
begin
  if v_user_id is null then raise exception 'Usuário não autenticado.'; end if;
  if not public.is_company_member(p_company_id) then raise exception 'Acesso negado à empresa.'; end if;

  select r.* into v_rental
  from public.rentals r
  where r.id = p_rental_id and r.company_id = p_company_id
  for update;
  if not found then raise exception 'Locação não encontrada nesta empresa.'; end if;
  if not public.can_manage_rental(p_company_id, p_rental_id) then
    raise exception 'Você não tem permissão para editar esta locação.';
  end if;

  if p_customer_id is null or not exists (
    select 1 from public.customers c
    where c.id = p_customer_id and c.company_id = p_company_id
  ) then raise exception 'Cliente não encontrado nesta empresa.'; end if;
  if p_start_date is null or p_end_date is null or p_end_date < p_start_date then
    raise exception 'Período da locação inválido.';
  end if;
  if p_start_time is null or p_end_time is null
     or (p_start_date = p_end_date and p_end_time <= p_start_time) then
    raise exception 'Horário da locação inválido.';
  end if;
  if p_status not in ('pending','confirmed','ongoing','completed','cancelled') then
    raise exception 'Status de locação inválido.';
  end if;
  if p_delivery_method not in ('delivery','customer_pickup') then
    raise exception 'Modalidade de entrega inválida.';
  end if;
  if p_total_amount is null or p_total_amount < 0 then
    raise exception 'Valor total da locação inválido.';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'A locação precisa ter pelo menos um brinquedo.';
  end if;

  select count(*), count(distinct (e.value->>'product_id')::uuid)
    into v_item_count, v_distinct_products
  from jsonb_array_elements(p_items) as e(value);
  if v_item_count <> v_distinct_products then
    raise exception 'Não selecione o mesmo brinquedo mais de uma vez.';
  end if;

  -- Remove the old item set before changing the rental window. The maintenance
  -- trigger on rentals checks the currently attached items; the replacement
  -- items are validated individually by the rental_items trigger below.
  delete from public.rental_items
  where rental_id = p_rental_id and company_id = p_company_id;

  update public.rentals set
    customer_id = p_customer_id,
    start_date = p_start_date,
    end_date = p_end_date,
    start_time = p_start_time,
    end_time = p_end_time,
    status = p_status,
    delivery_method = p_delivery_method,
    delivery_address = case when p_delivery_method = 'delivery' then nullif(btrim(p_delivery_address), '') else null end,
    total_amount = p_total_amount
  where id = p_rental_id and company_id = p_company_id;

  for v_item in
    select e.value from jsonb_array_elements(p_items) as e(value)
    order by (e.value->>'product_id')::uuid
  loop
    v_quantity := (v_item->>'quantity')::integer;
    if v_quantity is null or v_quantity < 1 then raise exception 'Quantidade inválida.'; end if;

    select p.* into v_product
    from public.products p
    where p.id = (v_item->>'product_id')::uuid
      and p.company_id = p_company_id and p.active = true
    for update;
    if not found then raise exception 'Brinquedo não encontrado ou inativo.'; end if;

    v_unit_price := coalesce((v_item->>'unit_price')::numeric, v_product.daily_price);
    if v_unit_price is null or v_unit_price < 0 then raise exception 'Preço unitário inválido.'; end if;

    if v_product.item_type <> 'service' and p_status in ('pending','confirmed','ongoing') then
      select public.max_reserved_quantity(v_product.id, p_start_date + p_start_time, p_end_date + p_end_time, p_rental_id) into v_used;
      if v_used + v_quantity > v_product.total_quantity then
        raise exception 'Estoque insuficiente para o brinquedo: %.', v_product.name;
      end if;
    elsif v_product.item_type <> 'service' and v_quantity > v_product.total_quantity then
      raise exception 'A quantidade informada excede o total cadastrado para: %.', v_product.name;
    end if;

    insert into public.rental_items(
      company_id, rental_id, product_id, quantity, unit_price, subtotal
    ) values (
      p_company_id, p_rental_id, v_product.id, v_quantity, v_unit_price, v_quantity * v_unit_price
    ) returning id into v_item_id;
  end loop;

  perform public.save_rental_responsibles(p_company_id, p_rental_id, p_responsible_user_ids);

  if v_rental.status is distinct from p_status then
    insert into public.rental_events(company_id, rental_id, event_type, description, created_by)
    values (
      p_company_id,
      p_rental_id,
      'status_changed',
      format('Status da locação alterado de "%s" para "%s".', v_rental.status, p_status),
      v_user_id
    );
  else
    insert into public.rental_events(company_id, rental_id, event_type, description, created_by)
    values (
      p_company_id,
      p_rental_id,
      'updated',
      'Locação editada pela nova operação transacional, com estoque e responsáveis validados.',
      v_user_id
    );
  end if;
end;
$function$;

-- Regression coverage for sequential peak occupancy and direct Data API writes lives in core_workflows.test.sql.


-- Enforce stock availability for direct Data API writes as well as validated RPCs.
-- The product row lock serializes overlapping inserts/updates for the same item.
create or replace function public.enforce_rental_item_stock_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_rental public.rentals%rowtype;
  v_product public.products%rowtype;
  v_used integer := 0;
  v_same_rental integer := 0;
  v_excluded_rental uuid;
begin
  select r.* into v_rental
  from public.rentals r
  where r.id = new.rental_id and r.company_id = new.company_id
  for share;

  if not found then
    raise exception 'Locação não encontrada nesta empresa.';
  end if;

  if v_rental.status not in ('pending', 'confirmed', 'ongoing') then
    return new;
  end if;

  select p.* into v_product
  from public.products p
  where p.id = new.product_id and p.company_id = new.company_id
  for update;

  if not found then
    raise exception 'Brinquedo não encontrado nesta empresa.';
  end if;

  if v_product.item_type = 'service' then
    return new;
  end if;

  if tg_op = 'UPDATE' then
    v_excluded_rental := old.rental_id;
    if old.rental_id = new.rental_id then
      select coalesce(sum(ri.quantity), 0)::integer into v_same_rental
      from public.rental_items ri
      where ri.rental_id = new.rental_id
        and ri.company_id = new.company_id
        and ri.product_id = new.product_id
        and ri.id <> old.id;
    end if;
  end if;

  v_used := public.max_reserved_quantity(
    v_product.id,
    v_rental.start_date + coalesce(v_rental.start_time, time '00:00'),
    v_rental.end_date + coalesce(v_rental.end_time, time '24:00'),
    v_excluded_rental
  );

  if v_used + v_same_rental + new.quantity > v_product.total_quantity then
    raise exception 'Estoque insuficiente para o brinquedo: %.', v_product.name;
  end if;

  return new;
end;
$function$;

create or replace function public.enforce_rental_stock_limit_before_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item record;
  v_product public.products%rowtype;
  v_used integer;
begin
  if new.status not in ('pending', 'confirmed', 'ongoing') then
    return new;
  end if;

  for v_item in
    select ri.product_id, sum(ri.quantity)::integer as quantity
    from public.rental_items ri
    where ri.rental_id = new.id and ri.company_id = new.company_id
    group by ri.product_id
    order by ri.product_id
  loop
    select p.* into v_product
    from public.products p
    where p.id = v_item.product_id and p.company_id = new.company_id
    for update;

    if not found then
      raise exception 'Brinquedo não encontrado nesta empresa.';
    end if;

    if v_product.item_type = 'service' then
      continue;
    end if;

    v_used := public.max_reserved_quantity(
      v_product.id,
      new.start_date + coalesce(new.start_time, time '00:00'),
      new.end_date + coalesce(new.end_time, time '24:00'),
      new.id
    );

    if v_used + v_item.quantity > v_product.total_quantity then
      raise exception 'Estoque insuficiente para o brinquedo: %.', v_product.name;
    end if;
  end loop;

  return new;
end;
$function$;

revoke all on function public.enforce_rental_item_stock_limit() from public, anon, authenticated;
revoke all on function public.enforce_rental_stock_limit_before_update() from public, anon, authenticated;

drop trigger if exists enforce_rental_item_stock_limit on public.rental_items;
create trigger enforce_rental_item_stock_limit
before insert or update of rental_id, company_id, product_id, quantity
on public.rental_items
for each row execute function public.enforce_rental_item_stock_limit();

drop trigger if exists enforce_rental_stock_limit_before_update on public.rentals;
create trigger enforce_rental_stock_limit_before_update
before update of start_date, end_date, start_time, end_time, status
on public.rentals
for each row execute function public.enforce_rental_stock_limit_before_update();

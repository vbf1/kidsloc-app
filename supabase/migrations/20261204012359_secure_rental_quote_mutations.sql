create or replace function public.create_rental_quote_with_items(
  p_company_id uuid, p_customer_id uuid, p_valid_until date, p_event_date date,
  p_start_time time, p_end_time time, p_delivery_method text, p_delivery_address text,
  p_delivery_fee numeric, p_discount numeric, p_notes text, p_items jsonb
)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_quote_id uuid;
  v_subtotal numeric(12,2) := 0;
  v_total numeric(12,2);
  v_item jsonb;
  v_product public.products%rowtype;
  v_quantity integer;
  v_price numeric(12,2);
begin
  if auth.uid() is null or not public.is_company_member(p_company_id) then
    raise exception 'Você não tem acesso a esta empresa.';
  end if;
  if p_customer_id is not null and not exists (
    select 1 from public.customers c where c.id=p_customer_id and c.company_id=p_company_id
  ) then raise exception 'Cliente não encontrado nesta empresa.'; end if;
  if p_delivery_method not in ('delivery','customer_pickup')
     or coalesce(p_delivery_fee,0)<0 or coalesce(p_discount,0)<0 then
    raise exception 'Dados de entrega ou valores inválidos.';
  end if;
  if p_valid_until is not null and p_valid_until < current_date then
    raise exception 'A validade do orçamento não pode estar no passado.';
  end if;
  if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then
    raise exception 'Adicione pelo menos um item ao orçamento.';
  end if;
  for v_item in select value from jsonb_array_elements(p_items) loop
    if coalesce(v_item->>'product_id','') = '' then raise exception 'Produto inválido.'; end if;
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and company_id=p_company_id and active=true;
    if not found then raise exception 'Produto não encontrado ou inativo.'; end if;
    v_quantity := (v_item->>'quantity')::integer;
    v_price := (v_item->>'unit_price')::numeric;
    if v_quantity is null or v_quantity<1 or v_price is null or v_price<0 then
      raise exception 'Quantidade ou preço inválido.';
    end if;
    v_subtotal := v_subtotal + (v_quantity*v_price);
  end loop;
  v_total := greatest(0,v_subtotal+coalesce(p_delivery_fee,0)-coalesce(p_discount,0));
  insert into public.rental_quotes (
    company_id,customer_id,valid_until,event_date,start_time,end_time,
    delivery_method,delivery_address,delivery_fee,discount,subtotal,total_amount,notes,created_by
  ) values (
    p_company_id,p_customer_id,p_valid_until,p_event_date,p_start_time,p_end_time,
    p_delivery_method,nullif(trim(p_delivery_address),''),coalesce(p_delivery_fee,0),
    coalesce(p_discount,0),v_subtotal,v_total,nullif(trim(p_notes),''),auth.uid()
  ) returning id into v_quote_id;
  for v_item in select value from jsonb_array_elements(p_items) loop
    select * into v_product from public.products
      where id=(v_item->>'product_id')::uuid and company_id=p_company_id and active=true;
    v_quantity := (v_item->>'quantity')::integer;
    v_price := (v_item->>'unit_price')::numeric;
    insert into public.rental_quote_items(company_id,quote_id,product_id,description,quantity,unit_price,subtotal)
    values(p_company_id,v_quote_id,v_product.id,v_product.name,v_quantity,v_price,v_quantity*v_price);
  end loop;
  return v_quote_id;
end;
$function$;

create or replace function public.save_rental_quote_snapshot(p_quote_id uuid,p_snapshot jsonb)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_quote public.rental_quotes%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  select * into v_quote from public.rental_quotes where id=p_quote_id for update;
  if not found or not public.is_company_member(v_quote.company_id) then
    raise exception 'Orçamento não encontrado ou sem acesso.';
  end if;
  if v_quote.created_by<>auth.uid()
     and not public.has_company_role(v_quote.company_id,array['owner','admin']) then
    raise exception 'Você não tem permissão para finalizar este documento.';
  end if;
  if v_quote.status<>'draft' then raise exception 'Somente rascunhos podem receber o documento inicial.'; end if;
  update public.rental_quotes set quote_snapshot=coalesce(p_snapshot,'{}'::jsonb)
    where id=p_quote_id and company_id=v_quote.company_id;
  return true;
end;
$function$;

create or replace function public.update_rental_quote_status(p_quote_id uuid,p_status text)
returns boolean language plpgsql security definer set search_path = ''
as $function$
declare v_quote public.rental_quotes%rowtype;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  select * into v_quote from public.rental_quotes where id=p_quote_id for update;
  if not found or not public.is_company_member(v_quote.company_id) then
    raise exception 'Orçamento não encontrado ou sem acesso.';
  end if;
  if not ((v_quote.status='draft' and p_status='sent')
       or (v_quote.status='sent' and p_status in ('accepted','rejected'))) then
    raise exception 'Esta mudança de situação não é permitida.';
  end if;
  update public.rental_quotes set status=p_status
    where id=p_quote_id and company_id=v_quote.company_id;
  return true;
end;
$function$;

create or replace function public.convert_rental_quote_to_rental(p_quote_id uuid)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  v_quote public.rental_quotes%rowtype;
  v_items jsonb;
  v_rental_id uuid;
begin
  if auth.uid() is null then raise exception 'Sessão inválida.'; end if;
  select * into v_quote from public.rental_quotes where id=p_quote_id for update;
  if not found or not public.is_company_member(v_quote.company_id) then
    raise exception 'Orçamento não encontrado ou sem acesso.';
  end if;
  if v_quote.status<>'accepted' then raise exception 'Apenas orçamentos aprovados podem virar locação.'; end if;
  if v_quote.customer_id is null or v_quote.event_date is null then
    raise exception 'O orçamento precisa ter cliente e data do evento para conversão.';
  end if;
  select jsonb_agg(jsonb_build_object('product_id',product_id,'quantity',quantity,'unit_price',unit_price))
    into v_items from public.rental_quote_items
    where quote_id=p_quote_id and company_id=v_quote.company_id;
  if v_items is null or jsonb_array_length(v_items)=0 then
    raise exception 'O orçamento não possui itens para conversão.';
  end if;
  v_rental_id := public.create_rental_with_items(
    v_quote.company_id,v_quote.customer_id,v_quote.event_date,v_quote.event_date,
    'pending',v_quote.delivery_method,v_quote.total_amount,v_items,
    v_quote.delivery_address,array[]::uuid[],
    coalesce(v_quote.start_time,time '09:00'),coalesce(v_quote.end_time,time '18:00')
  );
  update public.rentals set delivery_fee=v_quote.delivery_fee,discount=v_quote.discount
    where id=v_rental_id and company_id=v_quote.company_id;
  update public.rental_quotes set status='converted'
    where id=p_quote_id and company_id=v_quote.company_id;
  return v_rental_id;
end;
$function$;

revoke all on function public.create_rental_quote_with_items(uuid,uuid,date,date,time,time,text,text,numeric,numeric,text,jsonb) from public;
revoke all on function public.save_rental_quote_snapshot(uuid,jsonb) from public;
revoke all on function public.update_rental_quote_status(uuid,text) from public;
revoke all on function public.convert_rental_quote_to_rental(uuid) from public;
grant execute on function public.create_rental_quote_with_items(uuid,uuid,date,date,time,time,text,text,numeric,numeric,text,jsonb) to authenticated;
grant execute on function public.save_rental_quote_snapshot(uuid,jsonb) to authenticated;
grant execute on function public.update_rental_quote_status(uuid,text) to authenticated;
grant execute on function public.convert_rental_quote_to_rental(uuid) to authenticated;

drop policy if exists rental_quotes_insert_company_members on public.rental_quotes;
drop policy if exists rental_quotes_update_company_members on public.rental_quotes;
create policy rental_quotes_update_owner_admin on public.rental_quotes
  for update to authenticated
  using (public.has_company_role(company_id,array['owner','admin']))
  with check (public.has_company_role(company_id,array['owner','admin']));

drop policy if exists rental_quote_items_insert_company_members on public.rental_quote_items;
drop policy if exists rental_quote_items_update_company_members on public.rental_quote_items;
create policy rental_quote_items_insert_owner_admin on public.rental_quote_items
  for insert to authenticated
  with check (public.has_company_role(company_id,array['owner','admin']));

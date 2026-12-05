create or replace function public.sync_rental_financial_income()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_existing uuid;
  v_paid numeric(12,2);
  v_has_payment_history boolean;
begin
  if tg_op = 'INSERT' then
    if new.total_amount > 0 then
      insert into public.financial_transactions(
        company_id, rental_id, transaction_type, category, description,
        amount, due_date, status, created_by
      )
      values (
        new.company_id, new.id, 'income', 'locacao',
        'Locação #' || new.rental_number, new.total_amount, new.start_date,
        case when new.status = 'cancelled' then 'cancelled' else 'pending' end,
        new.created_by
      );
    end if;
    return new;
  end if;

  select id into v_existing
  from public.financial_transactions
  where rental_id = new.id
    and company_id = new.company_id
    and category = 'locacao'
  order by created_at
  limit 1;

  if v_existing is not null then
    select coalesce(sum(amount), 0)
      into v_paid
    from public.payments
    where transaction_id = v_existing
      and company_id = new.company_id
      and reversed_at is null;

    select exists (
      select 1
      from public.payments
      where transaction_id = v_existing
        and company_id = new.company_id
    ) into v_has_payment_history;

    -- Preserve legacy fully-paid entries that predate individual payment records.
    if v_paid = 0 and not v_has_payment_history then
      select amount into v_paid
      from public.financial_transactions
      where id = v_existing
        and company_id = new.company_id
        and status = 'paid';
      v_paid := coalesce(v_paid, 0);
    end if;

    if new.total_amount < v_paid then
      raise exception 'O novo valor da locação não pode ser menor que o total já recebido (R$ %). Estorne ou ajuste os recebimentos antes de reduzir o valor.',
        to_char(v_paid, 'FM999999990D00');
    end if;

    update public.financial_transactions
    set amount = new.total_amount,
        due_date = new.start_date,
        status = case
          when new.status = 'cancelled' and v_paid = 0 then 'cancelled'
          when v_paid >= new.total_amount and new.total_amount > 0 then 'paid'
          when v_paid > 0 then 'pending'
          when v_has_payment_history then 'pending'
          when status = 'cancelled' and new.status <> 'cancelled' then 'pending'
          else status
        end
    where id = v_existing
      and company_id = new.company_id;
  elsif new.total_amount > 0 then
    insert into public.financial_transactions(
      company_id, rental_id, transaction_type, category, description,
      amount, due_date, status, created_by
    )
    values (
      new.company_id, new.id, 'income', 'locacao',
      'Locação #' || new.rental_number, new.total_amount, new.start_date,
      case when new.status = 'cancelled' then 'cancelled' else 'pending' end,
      new.created_by
    );
  end if;

  return new;
end;
$function$;

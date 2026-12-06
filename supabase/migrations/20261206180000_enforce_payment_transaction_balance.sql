-- Prevent direct Data API writes from bypassing the payment RPC balance checks.
-- Lock the parent transaction so concurrent payments cannot over-collect it.
create or replace function public.enforce_payment_transaction_balance()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_transaction public.financial_transactions%rowtype;
  v_paid_total numeric(12,2) := 0;
  v_has_payment_history boolean := false;
  v_excluded_payment_id uuid := null;
begin
  if new.transaction_id is null then
    raise exception 'Todo recebimento deve estar vinculado a um lançamento financeiro.';
  end if;

  select f.* into v_transaction
  from public.financial_transactions f
  where f.id = new.transaction_id
    and f.company_id = new.company_id
  for update;

  if not found then
    raise exception 'Lançamento financeiro não encontrado nesta empresa.';
  end if;

  if v_transaction.transaction_type <> 'income' then
    raise exception 'Recebimentos só podem ser vinculados a lançamentos de receita.';
  end if;

  if tg_op = 'INSERT' and new.reversed_at is not null then
    raise exception 'Um recebimento não pode ser criado já estornado.';
  end if;

  if tg_op = 'UPDATE' then
    v_excluded_payment_id := old.id;
    if new.reversed_at is distinct from old.reversed_at
       and new.reversed_at is not null
       and new.reversed_by is distinct from (select auth.uid()) then
      raise exception 'O responsável pelo estorno deve ser o usuário autenticado.';
    end if;
  end if;

  if new.reversed_at is null then
    if v_transaction.status = 'cancelled' then
      raise exception 'Não é possível registrar recebimento em um lançamento cancelado.';
    end if;

    select coalesce(sum(p.amount), 0)::numeric(12,2)
      into v_paid_total
    from public.payments p
    where p.transaction_id = new.transaction_id
      and p.company_id = new.company_id
      and p.reversed_at is null
      and p.id is distinct from v_excluded_payment_id;

    select exists (
      select 1 from public.payments p
      where p.transaction_id = new.transaction_id
        and p.company_id = new.company_id
    ) into v_has_payment_history;

    -- Preserve legacy fully-paid transactions without individual payment rows.
    if v_paid_total = 0
       and v_transaction.status = 'paid'
       and not v_has_payment_history then
      v_paid_total := v_transaction.amount;
    end if;

    if new.amount > v_transaction.amount - v_paid_total then
      raise exception 'O recebimento ultrapassa o saldo pendente.';
    end if;
  end if;

  if tg_op = 'INSERT'
     and auth.uid() is not null
     and new.created_by is distinct from (select auth.uid()) then
    raise exception 'O responsável pelo recebimento deve ser o usuário autenticado.';
  end if;

  return new;
end;
$function$;

revoke all on function public.enforce_payment_transaction_balance() from public, anon, authenticated;

drop trigger if exists enforce_payment_transaction_balance on public.payments;
create trigger enforce_payment_transaction_balance
before insert or update of company_id, transaction_id, amount, reversed_at, reversed_by
on public.payments
for each row execute function public.enforce_payment_transaction_balance();

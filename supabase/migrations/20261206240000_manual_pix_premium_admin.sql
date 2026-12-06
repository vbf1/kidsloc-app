-- Manual Pix activation for KidsLoc Premium, controlled only by the platform owner.
alter table public.company_subscriptions
  add column if not exists activation_method text
    check (activation_method is null or activation_method in ('manual_pix', 'provider')),
  add column if not exists activated_by uuid references auth.users(id) on delete set null,
  add column if not exists activated_at timestamptz,
  add column if not exists payment_reference text,
  add column if not exists admin_note text;

alter table public.company_subscriptions
  drop constraint if exists company_subscriptions_premium_requires_provider;
alter table public.company_subscriptions
  add constraint company_subscriptions_premium_requires_provider check (
    plan = 'free' or status not in ('active', 'trialing')
    or (
      current_period_end is not null
      and (
        (activation_method = 'manual_pix' and activated_by is not null)
        or (activation_method = 'provider' and billing_provider is not null)
      )
    )
  );

create table if not exists public.company_subscription_audit (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  actor_user_id uuid not null references auth.users(id),
  action text not null check (action in ('activated_manual_pix', 'deactivated_manual')),
  previous_plan text not null,
  previous_status text not null,
  new_plan text not null,
  new_status text not null,
  activation_method text,
  payment_reference text,
  period_start timestamptz,
  period_end timestamptz,
  admin_note text,
  created_at timestamptz not null default now()
);
create index if not exists company_subscription_audit_company_created_idx
  on public.company_subscription_audit(company_id, created_at desc);
alter table public.company_subscription_audit enable row level security;
revoke all on public.company_subscription_audit from public, anon, authenticated;
grant all on public.company_subscription_audit to service_role;
comment on table public.company_subscription_audit is
  'Append-only audit trail for administrative KidsLoc Premium activations and deactivations.';

create or replace function public.admin_list_company_subscriptions()
returns table (
  company_id uuid,
  company_name text,
  plan text,
  status text,
  current_period_start timestamptz,
  current_period_end timestamptz,
  activation_method text,
  payment_reference text,
  activated_at timestamptz,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if not private.is_platform_owner() then
    raise exception 'Acesso restrito ao proprietário da plataforma.' using errcode = '42501';
  end if;
  return query
    select c.id, c.name,
      coalesce(s.plan, 'free'),
      coalesce(s.status, 'active'),
      s.current_period_start, s.current_period_end,
      s.activation_method, s.payment_reference, s.activated_at,
      s.updated_at
    from public.companies c
    left join public.company_subscriptions s on s.company_id = c.id
    order by c.name;
end;
$function$;
revoke all on function public.admin_list_company_subscriptions() from public, anon;
grant execute on function public.admin_list_company_subscriptions() to authenticated;

create or replace function public.admin_activate_company_premium(
  p_company_id uuid,
  p_period_end timestamptz,
  p_payment_reference text default null,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_old_plan text := 'free';
  v_old_status text := 'active';
  v_reference text := nullif(left(trim(coalesce(p_payment_reference, '')), 120), '');
  v_note text := nullif(left(trim(coalesce(p_admin_note, '')), 500), '');
begin
  if v_actor is null or not private.is_platform_owner() then
    raise exception 'Acesso restrito ao proprietário da plataforma.' using errcode = '42501';
  end if;
  if p_company_id is null or not exists (select 1 from public.companies c where c.id = p_company_id) then
    raise exception 'Empresa não encontrada.' using errcode = 'P0002';
  end if;
  if p_period_end is null or p_period_end <= now() or p_period_end > now() + interval '366 days' then
    raise exception 'A validade deve estar entre hoje e 366 dias.' using errcode = '22023';
  end if;

  select s.plan, s.status into v_old_plan, v_old_status
  from public.company_subscriptions s
  where s.company_id = p_company_id
  for update;
  v_old_plan := coalesce(v_old_plan, 'free');
  v_old_status := coalesce(v_old_status, 'active');

  insert into public.company_subscriptions (
    company_id, plan, status, billing_provider, provider_customer_id,
    provider_subscription_id, provider_price_id, currency, amount_minor,
    billing_interval, current_period_start, current_period_end,
    grace_period_ends_at, cancel_at_period_end, activation_method,
    activated_by, activated_at, payment_reference, admin_note
  ) values (
    p_company_id, 'premium', 'active', null, null, null, null, null, null,
    null, now(), p_period_end, null, false, 'manual_pix',
    v_actor, now(), v_reference, v_note
  )
  on conflict (company_id) do update set
    plan = 'premium',
    status = 'active',
    billing_provider = null,
    provider_customer_id = null,
    provider_subscription_id = null,
    provider_price_id = null,
    currency = null,
    amount_minor = null,
    billing_interval = null,
    current_period_start = now(),
    current_period_end = excluded.current_period_end,
    grace_period_ends_at = null,
    cancel_at_period_end = false,
    activation_method = 'manual_pix',
    activated_by = v_actor,
    activated_at = now(),
    payment_reference = v_reference,
    admin_note = v_note;

  insert into public.company_subscription_audit (
    company_id, actor_user_id, action, previous_plan, previous_status,
    new_plan, new_status, activation_method, payment_reference,
    period_start, period_end, admin_note
  ) values (
    p_company_id, v_actor, 'activated_manual_pix', v_old_plan, v_old_status,
    'premium', 'active', 'manual_pix', v_reference, now(), p_period_end, v_note
  );
end;
$function$;
revoke all on function public.admin_activate_company_premium(uuid,timestamptz,text,text) from public, anon;
grant execute on function public.admin_activate_company_premium(uuid,timestamptz,text,text) to authenticated;

create or replace function public.admin_deactivate_company_premium(
  p_company_id uuid,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_old_plan text;
  v_old_status text;
  v_note text := nullif(left(trim(coalesce(p_admin_note, '')), 500), '');
begin
  if v_actor is null or not private.is_platform_owner() then
    raise exception 'Acesso restrito ao proprietário da plataforma.' using errcode = '42501';
  end if;
  if p_company_id is null then
    raise exception 'Empresa inválida.' using errcode = '22023';
  end if;

  select s.plan, s.status into v_old_plan, v_old_status
  from public.company_subscriptions s
  where s.company_id = p_company_id
  for update;
  if not found or v_old_plan <> 'premium' then
    raise exception 'Esta empresa não possui Premium ativo para desativar.' using errcode = 'P0002';
  end if;

  update public.company_subscriptions set
    plan = 'free',
    status = 'expired',
    current_period_start = null,
    current_period_end = null,
    grace_period_ends_at = null,
    cancel_at_period_end = false,
    activation_method = null,
    activated_by = null,
    activated_at = null,
    payment_reference = null,
    admin_note = v_note
  where company_id = p_company_id;

  insert into public.company_subscription_audit (
    company_id, actor_user_id, action, previous_plan, previous_status,
    new_plan, new_status, admin_note
  ) values (
    p_company_id, v_actor, 'deactivated_manual', v_old_plan, v_old_status,
    'free', 'expired', v_note
  );
end;
$function$;
revoke all on function public.admin_deactivate_company_premium(uuid,text) from public, anon;
grant execute on function public.admin_deactivate_company_premium(uuid,text) to authenticated;

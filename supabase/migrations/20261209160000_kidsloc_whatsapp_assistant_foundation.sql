-- WhatsApp support assistant foundation with a fail-closed AI credit gate.
create schema if not exists private;

create table if not exists public.kidsloc_whatsapp_assistant_settings (
  singleton boolean primary key default true check (singleton),
  assistant_enabled boolean not null default false,
  monthly_free_ai_requests integer not null default 0 check (monthly_free_ai_requests >= 0),
  monthly_ai_requests_used integer not null default 0 check (monthly_ai_requests_used >= 0),
  monthly_free_whatsapp_replies integer not null default 800 check (monthly_free_whatsapp_replies >= 0),
  monthly_whatsapp_replies_used integer not null default 0 check (monthly_whatsapp_replies_used >= 0),
  usage_month date not null default (date_trunc('month', now())::date),
  paused_reason text not null default 'IA ainda não configurada',
  updated_at timestamptz not null default now()
);

insert into public.kidsloc_whatsapp_assistant_settings (singleton)
values (true)
on conflict (singleton) do nothing;

create table if not exists public.kidsloc_whatsapp_messages (
  id uuid primary key default gen_random_uuid(),
  wa_message_id text not null unique,
  sender_phone text not null,
  sender_is_admin boolean not null default false,
  message_type text not null default 'text',
  message_text text,
  received_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '90 days')
);

create index if not exists kidsloc_whatsapp_messages_sender_received_idx
  on public.kidsloc_whatsapp_messages (sender_phone, received_at desc);
create index if not exists kidsloc_whatsapp_messages_expiry_idx
  on public.kidsloc_whatsapp_messages (expires_at);

alter table public.kidsloc_whatsapp_assistant_settings enable row level security;
alter table public.kidsloc_whatsapp_messages enable row level security;
revoke all on table public.kidsloc_whatsapp_assistant_settings from public, anon, authenticated;
revoke all on table public.kidsloc_whatsapp_messages from public, anon, authenticated;
grant all on table public.kidsloc_whatsapp_assistant_settings to service_role;
grant all on table public.kidsloc_whatsapp_messages to service_role;

create or replace function public.consume_kidsloc_whatsapp_ai_credit()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.kidsloc_whatsapp_assistant_settings%rowtype;
  v_month date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
begin
  insert into public.kidsloc_whatsapp_assistant_settings (singleton)
  values (true)
  on conflict (singleton) do nothing;

  select * into v_settings
  from public.kidsloc_whatsapp_assistant_settings
  where singleton = true
  for update;

  if v_settings.usage_month <> v_month then
    update public.kidsloc_whatsapp_assistant_settings
      set usage_month = v_month,
          monthly_ai_requests_used = 0,
          monthly_whatsapp_replies_used = 0,
          updated_at = pg_catalog.now()
      where singleton = true
    returning * into v_settings;
  end if;

  if not v_settings.assistant_enabled then
    return pg_catalog.jsonb_build_object(
      'allowed', false, 'used', v_settings.monthly_ai_requests_used,
      'limit', v_settings.monthly_free_ai_requests,
      'remaining', greatest(0, v_settings.monthly_free_ai_requests - v_settings.monthly_ai_requests_used),
      'reason', coalesce(v_settings.paused_reason, 'Assistente pausado')
    );
  end if;

  if v_settings.monthly_free_ai_requests <= 0
     or v_settings.monthly_ai_requests_used >= v_settings.monthly_free_ai_requests then
    update public.kidsloc_whatsapp_assistant_settings
      set assistant_enabled = false,
          paused_reason = 'Créditos gratuitos de IA esgotados',
          updated_at = pg_catalog.now()
      where singleton = true;

    return pg_catalog.jsonb_build_object(
      'allowed', false, 'used', v_settings.monthly_ai_requests_used,
      'limit', v_settings.monthly_free_ai_requests, 'remaining', 0,
      'reason', 'Créditos gratuitos de IA esgotados'
    );
  end if;

  update public.kidsloc_whatsapp_assistant_settings
    set monthly_ai_requests_used = monthly_ai_requests_used + 1,
        updated_at = pg_catalog.now()
    where singleton = true
  returning * into v_settings;

  if v_settings.monthly_ai_requests_used >= v_settings.monthly_free_ai_requests then
    update public.kidsloc_whatsapp_assistant_settings
      set assistant_enabled = false,
          paused_reason = 'Cota gratuita de IA esgotada',
          updated_at = pg_catalog.now()
      where singleton = true
    returning * into v_settings;
  end if;

  return pg_catalog.jsonb_build_object(
    'allowed', true, 'used', v_settings.monthly_ai_requests_used,
    'limit', v_settings.monthly_free_ai_requests,
    'remaining', greatest(0, v_settings.monthly_free_ai_requests - v_settings.monthly_ai_requests_used),
    'reason', null
  );
end;
$$;

create or replace function public.consume_kidsloc_whatsapp_reply_credit()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.kidsloc_whatsapp_assistant_settings%rowtype;
  v_month date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
begin
  select * into v_settings
  from public.kidsloc_whatsapp_assistant_settings
  where singleton = true
  for update;

  if not found then
    return pg_catalog.jsonb_build_object('allowed', false, 'remaining', 0, 'reason', 'Configuração ausente');
  end if;

  if v_settings.usage_month <> v_month then
    update public.kidsloc_whatsapp_assistant_settings
      set usage_month = v_month,
          monthly_ai_requests_used = 0,
          monthly_whatsapp_replies_used = 0,
          updated_at = pg_catalog.now()
      where singleton = true
    returning * into v_settings;
  end if;

  if v_settings.monthly_whatsapp_replies_used >= v_settings.monthly_free_whatsapp_replies then
    return pg_catalog.jsonb_build_object(
      'allowed', false,
      'used', v_settings.monthly_whatsapp_replies_used,
      'limit', v_settings.monthly_free_whatsapp_replies,
      'remaining', 0,
      'reason', 'Limite de segurança de mensagens WhatsApp atingido'
    );
  end if;

  update public.kidsloc_whatsapp_assistant_settings
    set monthly_whatsapp_replies_used = monthly_whatsapp_replies_used + 1,
        updated_at = pg_catalog.now()
    where singleton = true
  returning * into v_settings;

  return pg_catalog.jsonb_build_object(
    'allowed', true,
    'used', v_settings.monthly_whatsapp_replies_used,
    'limit', v_settings.monthly_free_whatsapp_replies,
    'remaining', greatest(0, v_settings.monthly_free_whatsapp_replies - v_settings.monthly_whatsapp_replies_used),
    'reason', null
  );
end;
$$;

create or replace function public.get_kidsloc_whatsapp_assistant_status()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select pg_catalog.jsonb_build_object(
    'enabled', assistant_enabled,
    'monthly_limit', monthly_free_ai_requests,
    'used', monthly_ai_requests_used,
    'remaining', greatest(0, monthly_free_ai_requests - monthly_ai_requests_used),
    'usage_month', usage_month,
    'paused_reason', paused_reason,
    'whatsapp_replies_limit', monthly_free_whatsapp_replies,
    'whatsapp_replies_used', monthly_whatsapp_replies_used,
    'whatsapp_replies_remaining', greatest(0, monthly_free_whatsapp_replies - monthly_whatsapp_replies_used)
  )
  from public.kidsloc_whatsapp_assistant_settings
  where singleton = true;
$$;

create or replace function public.set_kidsloc_whatsapp_assistant_state(
  p_enabled boolean,
  p_monthly_free_ai_requests integer default null,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.kidsloc_whatsapp_assistant_settings%rowtype;
  v_month date := pg_catalog.date_trunc('month', pg_catalog.now())::date;
begin
  if p_monthly_free_ai_requests is not null and (p_monthly_free_ai_requests < 0 or p_monthly_free_ai_requests > 100000) then
    raise exception 'Limite mensal inválido';
  end if;

  insert into public.kidsloc_whatsapp_assistant_settings (singleton)
  values (true)
  on conflict (singleton) do nothing;

  update public.kidsloc_whatsapp_assistant_settings
  set assistant_enabled = p_enabled,
      monthly_free_ai_requests = coalesce(p_monthly_free_ai_requests, monthly_free_ai_requests),
      usage_month = case when usage_month <> v_month then v_month else usage_month end,
      monthly_ai_requests_used = case when usage_month <> v_month then 0 else monthly_ai_requests_used end,
      monthly_whatsapp_replies_used = case when usage_month <> v_month then 0 else monthly_whatsapp_replies_used end,
      paused_reason = coalesce(p_reason, case when p_enabled then null else 'Pausado pelo administrador' end),
      updated_at = pg_catalog.now()
  where singleton = true
  returning * into v_settings;

  return pg_catalog.jsonb_build_object(
    'enabled', v_settings.assistant_enabled,
    'monthly_limit', v_settings.monthly_free_ai_requests,
    'used', v_settings.monthly_ai_requests_used,
    'remaining', greatest(0, v_settings.monthly_free_ai_requests - v_settings.monthly_ai_requests_used),
    'paused_reason', v_settings.paused_reason
  );
end;
$$;

create or replace function public.purge_expired_kidsloc_whatsapp_messages()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
begin
  delete from public.kidsloc_whatsapp_messages
  where expires_at < pg_catalog.now();
  get diagnostics v_deleted = row_count;
  return v_deleted;
end;
$$;

revoke all on function public.consume_kidsloc_whatsapp_ai_credit() from public, anon, authenticated;
revoke all on function public.consume_kidsloc_whatsapp_reply_credit() from public, anon, authenticated;
revoke all on function public.get_kidsloc_whatsapp_assistant_status() from public, anon, authenticated;
revoke all on function public.set_kidsloc_whatsapp_assistant_state(boolean, integer, text) from public, anon, authenticated;
revoke all on function public.purge_expired_kidsloc_whatsapp_messages() from public, anon, authenticated;
grant execute on function public.consume_kidsloc_whatsapp_ai_credit() to service_role;
grant execute on function public.consume_kidsloc_whatsapp_reply_credit() to service_role;
grant execute on function public.get_kidsloc_whatsapp_assistant_status() to service_role;
grant execute on function public.set_kidsloc_whatsapp_assistant_state(boolean, integer, text) to service_role;
grant execute on function public.purge_expired_kidsloc_whatsapp_messages() to service_role;

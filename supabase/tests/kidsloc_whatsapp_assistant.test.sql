begin;
create extension if not exists pgtap with schema extensions;
select plan(19);

select ok(to_regclass('public.kidsloc_whatsapp_assistant_settings') is not null,
  'assistant settings table exists');
select ok(to_regclass('public.kidsloc_whatsapp_messages') is not null,
  'WhatsApp inbox table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.kidsloc_whatsapp_assistant_settings'::regclass),
  'assistant settings table has RLS enabled');
select ok((select relrowsecurity from pg_class where oid = 'public.kidsloc_whatsapp_messages'::regclass),
  'WhatsApp inbox table has RLS enabled');
select ok(not has_table_privilege('anon', 'public.kidsloc_whatsapp_assistant_settings', 'SELECT'),
  'anonymous role cannot read assistant settings');
select ok(not has_table_privilege('authenticated', 'public.kidsloc_whatsapp_messages', 'SELECT'),
  'authenticated role cannot read WhatsApp conversations');
select ok(not has_function_privilege('anon', 'public.consume_kidsloc_whatsapp_ai_credit()', 'EXECUTE'),
  'anonymous role cannot consume AI credits');
select ok(not has_function_privilege('authenticated', 'public.consume_kidsloc_whatsapp_ai_credit()', 'EXECUTE'),
  'authenticated role cannot consume AI credits');
select ok(has_function_privilege('service_role', 'public.consume_kidsloc_whatsapp_ai_credit()', 'EXECUTE'),
  'service role can consume AI credits');
select is((public.get_kidsloc_whatsapp_assistant_status())->>'enabled', 'false',
  'assistant starts disabled');
select is((public.get_kidsloc_whatsapp_assistant_status())->>'monthly_limit', '0',
  'AI request quota starts at zero');

select is((public.set_kidsloc_whatsapp_assistant_state(true, 2, null))->>'enabled', 'true',
  'admin can enable assistant with a bounded test quota');
select is((public.consume_kidsloc_whatsapp_ai_credit())->>'allowed', 'true',
  'first AI request is allowed');
select is((public.consume_kidsloc_whatsapp_ai_credit())->>'allowed', 'true',
  'last available AI request is allowed');
select is((public.get_kidsloc_whatsapp_assistant_status())->>'enabled', 'false',
  'assistant pauses immediately after reserving the last AI request');
select is((public.consume_kidsloc_whatsapp_ai_credit())->>'allowed', 'false',
  'request after quota exhaustion is denied');

update public.kidsloc_whatsapp_assistant_settings
set monthly_free_whatsapp_replies = 2,
    monthly_whatsapp_replies_used = 0,
    usage_month = date_trunc('month', now())::date
where singleton = true;
select is((public.consume_kidsloc_whatsapp_reply_credit())->>'allowed', 'true',
  'first WhatsApp reply is within the safety cap');
select is((public.consume_kidsloc_whatsapp_reply_credit())->>'allowed', 'true',
  'second WhatsApp reply is within the safety cap');
select is((public.consume_kidsloc_whatsapp_reply_credit())->>'allowed', 'false',
  'WhatsApp reply above the safety cap is denied');

select * from finish();
rollback;

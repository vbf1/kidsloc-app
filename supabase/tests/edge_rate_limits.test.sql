begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select ok(
  to_regclass('private.edge_rate_limits') is not null,
  'private rate limit storage table exists'
);
select ok(
  not has_table_privilege('anon', 'private.edge_rate_limits', 'SELECT'),
  'anonymous role cannot read rate limit buckets'
);
select ok(
  not has_table_privilege('authenticated', 'private.edge_rate_limits', 'SELECT'),
  'authenticated role cannot read rate limit buckets'
);
select ok(
  has_function_privilege('service_role', 'public.consume_edge_rate_limit(text,integer,integer)', 'EXECUTE'),
  'service role can consume rate limit buckets'
);
select ok(
  not has_function_privilege('anon', 'public.consume_edge_rate_limit(text,integer,integer)', 'EXECUTE'),
  'anonymous role cannot call rate limit function'
);
select ok(
  not has_function_privilege('authenticated', 'public.consume_edge_rate_limit(text,integer,integer)', 'EXECUTE'),
  'authenticated role cannot call rate limit function'
);
select ok(
  public.consume_edge_rate_limit('pgTAP:edge-rate-limit:allowed:' || pg_catalog.gen_random_uuid()::text, 2, 60),
  'first request is allowed'
);
select ok(
  not public.consume_edge_rate_limit('pgTAP:edge-rate-limit:blocked:' || pg_catalog.gen_random_uuid()::text, 0, 60),
  'invalid limits fail closed'
);

select * from finish();
rollback;

begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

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
  public.consume_edge_rate_limit('pgTAP:edge-rate-limit:sequence', 2, 60),
  'first request in a window is allowed'
);
select ok(
  public.consume_edge_rate_limit('pgTAP:edge-rate-limit:sequence', 2, 60),
  'second request within the limit is allowed'
);
select is(
  (select length(bucket_hash) from private.edge_rate_limits
   where bucket_hash = encode(extensions.digest(convert_to('pgTAP:edge-rate-limit:sequence', 'UTF8'), 'sha256'), 'hex')),
  64,
  'rate limit bucket identifiers are stored as SHA-256 hashes'
);
select ok(
  not public.consume_edge_rate_limit('pgTAP:edge-rate-limit:sequence', 2, 60),
  'request above the limit is denied'
);
select ok(
  not public.consume_edge_rate_limit('pgTAP:edge-rate-limit:invalid', 0, 60),
  'invalid limits fail closed'
);

select * from finish();
rollback;

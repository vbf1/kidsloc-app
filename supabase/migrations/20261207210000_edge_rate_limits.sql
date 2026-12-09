-- Atomic fixed-window rate limiting for public Edge Function endpoints.
-- Buckets are stored as hashes; raw IPs, tokens and user IDs are never persisted.
-- Fixed windows use one atomic upsert so concurrent requests cannot bypass limits.
create table if not exists private.edge_rate_limits (
  bucket_hash text primary key,
  window_started_at timestamptz not null,
  request_count integer not null check (request_count > 0),
  expires_at timestamptz not null
);

create index if not exists edge_rate_limits_expires_at_idx
  on private.edge_rate_limits (expires_at);

revoke all on table private.edge_rate_limits from public, anon, authenticated;
grant all on table private.edge_rate_limits to service_role;

create or replace function public.consume_edge_rate_limit(
  p_bucket text,
  p_limit integer,
  p_window_seconds integer default 60
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_count integer;
  v_now timestamptz := pg_catalog.clock_timestamp();
begin
  if p_bucket is null or pg_catalog.length(p_bucket) < 1 or pg_catalog.length(p_bucket) > 512
     or p_limit is null or p_limit < 1 or p_limit > 1000
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 3600 then
    return false;
  end if;

  v_hash := pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_bucket, 'UTF8'), 'sha256'), 'hex');

  insert into private.edge_rate_limits as current_bucket (
    bucket_hash, window_started_at, request_count, expires_at
  )
  values (
    v_hash, v_now, 1, v_now + pg_catalog.make_interval(secs => p_window_seconds)
  )
  on conflict (bucket_hash) do update
    set window_started_at = case
          when current_bucket.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= v_now
            then v_now
          else current_bucket.window_started_at
        end,
        request_count = case
          when current_bucket.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= v_now
            then 1
          else case when current_bucket.request_count >= 1001 then 1001 else current_bucket.request_count + 1 end
        end,
        expires_at = case
          when current_bucket.window_started_at + pg_catalog.make_interval(secs => p_window_seconds) <= v_now
            then v_now + pg_catalog.make_interval(secs => p_window_seconds)
          else current_bucket.expires_at
        end
  returning request_count into v_count;

  -- Opportunistically prune expired rows on a small fraction of new buckets.
  if v_count = 1 and pg_catalog.substr(v_hash, 1, 2) = '00' then
    delete from private.edge_rate_limits where expires_at < v_now;
  end if;

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_edge_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_edge_rate_limit(text, integer, integer) to service_role;

-- Public contract reads must pass through the rate-limited Edge Function.
revoke all on function public.get_public_rental_contract(text) from public, anon, authenticated, service_role;

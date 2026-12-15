-- 3D Investment Office · 009 a price right after adding a stock (design: review/invest-price-on-add.md, option A).
-- The Edge Function inv-price-now (supabase/functions/inv-price-now/index.ts) fetches ONE quote for the owner's new
-- holding. It must draw on the SAME free limits as the GitHub price job, and must not be used to spend them:
--   inv_take_calls(source, n, day cap, month cap)  takes n calls from a source's counters in inv_sync_status, atomically
--                                                  (row lock), only if both caps allow; returns the calls left, or -1.
--                                                  BOTH callers reserve through it before calling a source: the price
--                                                  job (inv_price_writer, sync-core.js) and the function (service role).
--                                                  So the two together never pass a cap, and neither overwrites the other.
--   inv_store_price(row)                           stores a price only where the stored one is not newer (as_of), in
--                                                  one statement: a job write between the function's read and save stays.
--   inv_price_now_calls + inv_price_now_allow()    at most N function calls an hour per owner (default 20 in the
--                                                  function); rows older than 2 days are cleared as it goes.
-- Only the service role (inside Supabase, the function) may use these, and the job's login inv_take_calls: nothing for
-- anon or authenticated.
-- Needs 001 and 002 (the job's login). Additive, safe to run twice. Undo: 009_inv_price_now.undo.sql. Check: 009_inv_price_now.check.sql.
-- Written 2026-12-15, NOT RUN. Public repo: no secret, id or e-mail here.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.inv_sync_status') is null or not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    raise exception '001 and 002 have not been run: stop';
  end if;
end $$;

-- ---------------------------------------------------------------- the shared call counter
create or replace function public.inv_take_calls(p_source text, p_n integer, p_day_cap integer, p_month_cap integer,
                                                 p_now timestamptz default now())
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  d date := (p_now at time zone 'utc')::date;
  m date := date_trunc('month', p_now at time zone 'utc')::date;
  used_d integer; used_m integer; left_d integer; left_m integer;
begin
  if p_source is null or char_length(p_source) not between 1 and 40 or p_n is null or p_n < 1 or p_n > 200 then
    raise exception 'inv_take_calls: bad arguments';
  end if;
  insert into public.inv_sync_status (source, calls_day, calls_count, month_start, month_count, updated_at)
  values (p_source, d, 0, m, 0, p_now) on conflict (source) do nothing;
  select case when calls_day = d then calls_count else 0 end, case when month_start = m then month_count else 0 end
    into used_d, used_m from public.inv_sync_status where source = p_source for update;
  left_d := case when p_day_cap is null then 1000000 else p_day_cap - used_d end;
  left_m := case when p_month_cap is null then 1000000 else p_month_cap - used_m end;
  if least(left_d, left_m) < p_n then return -1; end if;
  update public.inv_sync_status set calls_day = d, calls_count = used_d + p_n, month_start = m, month_count = used_m + p_n,
    updated_at = p_now where source = p_source;
  return least(left_d, left_m) - p_n;
end $$;

-- ---------------------------------------------------------------- a price, never over a newer one (one statement)
create or replace function public.inv_store_price(p_row jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, fetched_at, source, delayed_by, status)
  select x.market, x.symbol, x.price, x.prev_close, x.currency, x.unit, x.as_of, x.fetched_at, x.source, x.delayed_by, x.status
  from jsonb_to_record(p_row) as x(market text, symbol text, price numeric, prev_close numeric, currency text, unit text,
    as_of timestamptz, fetched_at timestamptz, source text, delayed_by integer, status text)
  on conflict (market, symbol) do update set price = excluded.price, prev_close = excluded.prev_close, currency = excluded.currency,
    unit = excluded.unit, as_of = excluded.as_of, fetched_at = excluded.fetched_at, source = excluded.source,
    delayed_by = excluded.delayed_by, status = excluded.status
  where public.inv_prices.as_of <= excluded.as_of;
  -- what is stored now: the new price, or the newer one that stayed
  return (select to_jsonb(p) from (select market, symbol, price::text as price, prev_close::text as prev_close, currency, unit, as_of,
    fetched_at, source, delayed_by, status from public.inv_prices where market = p_row->>'market' and symbol = p_row->>'symbol') p);
end $$;

-- ---------------------------------------------------------------- at most N calls an hour per owner
create table if not exists public.inv_price_now_calls (
  user_id   uuid not null references auth.users (id) on delete cascade,
  called_at timestamptz not null default now()
);
create index if not exists inv_price_now_calls_user_at on public.inv_price_now_calls (user_id, called_at);

create or replace function public.inv_price_now_allow(p_user uuid, p_cap integer, p_now timestamptz default now())
returns boolean language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  if p_user is null or p_cap is null or p_cap < 1 or p_cap > 200 then raise exception 'inv_price_now_allow: bad arguments'; end if;
  perform pg_advisory_xact_lock(hashtext('inv_price_now:' || p_user::text));       -- one owner's calls in turn
  delete from public.inv_price_now_calls where user_id = p_user and called_at < p_now - interval '2 days';
  select count(*) into n from public.inv_price_now_calls where user_id = p_user and called_at > p_now - interval '1 hour';
  if n >= p_cap then return false; end if;
  insert into public.inv_price_now_calls (user_id, called_at) values (p_user, p_now);
  return true;
end $$;

-- ---------------------------------------------------------------- only the service role
alter table public.inv_price_now_calls enable row level security;                  -- no policy: nobody but the service role
revoke all on public.inv_price_now_calls from public, anon, authenticated;
revoke all on function public.inv_take_calls(text, integer, integer, integer, timestamptz) from public, anon, authenticated;
revoke all on function public.inv_store_price(jsonb) from public, anon, authenticated;
revoke all on function public.inv_price_now_allow(uuid, integer, timestamptz) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant select, insert, delete on public.inv_price_now_calls to service_role';
    execute 'grant execute on function public.inv_take_calls(text, integer, integer, integer, timestamptz) to service_role';
    execute 'grant execute on function public.inv_price_now_allow(uuid, integer, timestamptz) to service_role';
    execute 'grant execute on function public.inv_store_price(jsonb) to service_role';
  end if;
end $$;
-- the price job reserves its calls through the same counter (its login already reads and writes inv_sync_status, 002);
-- only inv_take_calls, nothing else here
grant execute on function public.inv_take_calls(text, integer, integer, integer, timestamptz) to inv_price_writer;

commit;

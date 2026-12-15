-- 3D Investment Office · 011 the job's own price samples, for the cards' 1D line (design: review/invest-index-data.md §3-4).
-- There is no free intraday source for stocks or indices, so the 1D chip draws what the price job itself saw: one row per
-- priced symbol per run, kept 48 hours (SPY and US stocks every run while open; gold 2 a day; MY and KLCI one close a day; BTC every run).
-- Owner-only to read, like inv_prices; the job (inv_price_writer) inserts and deletes rows past 48 h. About 10k rows at most.
-- Needs 001, 002. Additive, safe to run twice. Undo: 011_inv_price_ticks.undo.sql (before 002's and 001's undo).
-- Check: 011_inv_price_ticks.check.sql. Written 2026-12-15, NOT RUN. Public repo: no secret, id or e-mail here.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.inv_owner') is null or not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    raise exception '001 and 002 have not been run: stop';
  end if;
end $$;

create table if not exists public.inv_price_ticks (
  market   text not null,
  symbol   text not null,
  ts       timestamptz not null,                 -- the quote's own time (as_of), not the fetch time
  price    numeric(24, 8) not null,
  primary key (market, symbol, ts),
  constraint inv_ticks_market_chk check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_ticks_symbol_chk check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_ticks_price_chk  check (price > 0)
);
create index if not exists inv_price_ticks_ts on public.inv_price_ticks (ts);

alter table public.inv_price_ticks enable row level security;
revoke all on public.inv_price_ticks from public, anon, authenticated;
grant select                 on public.inv_price_ticks to authenticated;
grant select, insert, delete on public.inv_price_ticks to inv_price_writer;   -- inserts each run; deletes past 48 h

drop policy if exists inv_ticks_select_owner on public.inv_price_ticks;
create policy inv_ticks_select_owner on public.inv_price_ticks for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_ticks_select_writer on public.inv_price_ticks;
drop policy if exists inv_ticks_insert_writer on public.inv_price_ticks;
drop policy if exists inv_ticks_delete_writer on public.inv_price_ticks;
create policy inv_ticks_select_writer on public.inv_price_ticks for select to inv_price_writer using (true);
create policy inv_ticks_insert_writer on public.inv_price_ticks for insert to inv_price_writer with check (true);
create policy inv_ticks_delete_writer on public.inv_price_ticks for delete to inv_price_writer using (ts < now() - interval '48 hours');

commit;

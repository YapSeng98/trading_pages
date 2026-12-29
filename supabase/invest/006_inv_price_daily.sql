-- 3D Investment Office · 006 private daily price history: one completed daily bar per instrument and session date, for
-- the Market Strategist's rules (SMA20/50/200, RSI14, ATR14, 20-day highs: review/invest-strategist-rules.md §0) and the
-- 2F trend charts. Owner-only to read, like inv_prices (the free sources' licences allow display to their own user only).
-- Written by the price job (inv_price_writer): the completed bar after each close, plus a one-time 220-bar back-fill
-- (plan: review/invest-strategist-pipeline.md §7). Read by the strategist job (inv_brief_writer, if 005 is in).
-- Needs 001, 002. Additive, safe to run twice. Undo: 006_inv_price_daily.undo.sql (run it before 002's or 001's undo).
-- Check: 006_inv_price_daily.check.sql. Written 2026-12-12, NOT RUN.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.inv_owner') is null or not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    raise exception '001 and 002 have not been run: stop';
  end if;
end $$;

create table if not exists public.inv_price_daily (
  market     text not null,
  symbol     text not null,                    -- holdings' symbols plus the benchmarks (SPY, ES3, KLCI, XAU, BTC, ETH)
  bar_date   date not null,                    -- the session date: exchange close (US, SG, MY); a UTC day (gold: EODHD's
                                               -- FOREX bars end 00:00 UTC = 08:00 SGT; no weekend or closed-day bar, F.barDayOk);
                                               -- 00:00 UTC (crypto)
  open       numeric(24, 8) not null,
  high       numeric(24, 8) not null,
  low        numeric(24, 8) not null,
  close      numeric(24, 8) not null,
  volume     numeric(28, 4),                   -- null where the source has none (gold, indices)
  adj_close  numeric(24, 8),                   -- the source's split/dividend-adjusted close, if given (factor = adj/close)
  currency   text not null,
  unit       text not null default 'unit',     -- unit, or oz for gold
  source     text not null,                    -- SRC_* key from data/invest-markets.json
  fetched_at timestamptz not null default now(),
  primary key (market, symbol, bar_date),
  constraint inv_daily_market_chk   check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_daily_symbol_chk   check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_daily_positive_chk check (open > 0 and high > 0 and low > 0 and close > 0),
  -- a bar whose high/low don't contain its open and close is refused (it would corrupt ATR and the 20-day high)
  constraint inv_daily_range_chk    check (low <= least(open, close) and high >= greatest(open, close)),
  constraint inv_daily_volume_chk   check (volume is null or volume >= 0),
  constraint inv_daily_adj_chk      check (adj_close is null or adj_close > 0),
  constraint inv_daily_currency_chk check (currency ~ '^[A-Z]{3,5}$'),
  constraint inv_daily_unit_chk     check (unit in ('unit', 'oz', 'g')),
  constraint inv_daily_source_chk   check (char_length(source) between 1 and 40),
  constraint inv_daily_date_chk     check (bar_date >= date '2000-01-01')
);

alter table public.inv_price_daily enable row level security;
revoke all on public.inv_price_daily from public, anon, authenticated;
grant select                 on public.inv_price_daily to authenticated;
grant select, insert, update on public.inv_price_daily to inv_price_writer;   -- no delete: history is kept

drop policy if exists inv_daily_select_owner on public.inv_price_daily;
create policy inv_daily_select_owner on public.inv_price_daily for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

drop policy if exists inv_daily_select_writer on public.inv_price_daily;
drop policy if exists inv_daily_insert_writer on public.inv_price_daily;
drop policy if exists inv_daily_update_writer on public.inv_price_daily;
create policy inv_daily_select_writer on public.inv_price_daily for select to inv_price_writer using (true);
create policy inv_daily_insert_writer on public.inv_price_daily for insert to inv_price_writer with check (true);
create policy inv_daily_update_writer on public.inv_price_daily for update to inv_price_writer using (true) with check (true);

-- the strategist job reads the bars (only if 005 has made its login; 005 grants the same when run after this file)
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'inv_brief_writer') then
    grant select on public.inv_price_daily to inv_brief_writer;
    drop policy if exists inv_daily_select_brief on public.inv_price_daily;
    create policy inv_daily_select_brief on public.inv_price_daily for select to inv_brief_writer using (true);
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

-- 3D Investment Office · 001 UNDO. Removes everything 001 made, and nothing else (no pnl_* object is touched).
-- LOSES: every holding typed on the page, the daily snapshots (history that cannot be rebuilt), the price cache and
-- feed status. Before running it, the run pack saves
-- inv_holdings and inv_snapshots once (save-once CSVs). Run the undos in reverse order: 011, 008, 007, 006, 005, 004, 003,
-- 002, then this one (it refuses while 003's, 005's, 006's, 007's, 008's or 011's tables exist).
-- Safe to run twice. Written 2026-12-10, NOT RUN.

begin;
set local lock_timeout = '5s';

-- later files' tables point at inv_owner: undo them first, with a clear message instead of a dependency error
do $$
begin
  if to_regclass('public.inv_briefs') is not null then
    raise exception 'inv_briefs still exists: run 005_inv_briefs.undo.sql first';
  end if;
  if to_regclass('public.inv_price_daily') is not null then
    raise exception 'inv_price_daily still exists: run 006_inv_price_daily.undo.sql first';
  end if;
  if to_regclass('public.inv_news') is not null then
    raise exception 'inv_news still exists: run 003_inv_news.undo.sql first';
  end if;
  if to_regclass('public.inv_trades') is not null or to_regclass('public.inv_watchlist') is not null
     or to_regclass('public.inv_limits') is not null then
    raise exception 'inv_trades / inv_watchlist still exist: run 007_inv_trades.undo.sql first';
  end if;
  if to_regclass('public.inv_symbol_dir') is not null or to_regclass('public.inv_symbol_alias') is not null
     or to_regclass('public.inv_symbol_status') is not null then
    raise exception 'inv_symbol_* still exist: run 008_inv_symbol_codes.undo.sql first';
  end if;
  if to_regclass('public.inv_price_ticks') is not null then
    raise exception 'inv_price_ticks still exists: run 011_inv_price_ticks.undo.sql first';
  end if;
end $$;

-- the tables take their policies, indexes, constraints and trigger with them
drop table if exists public.inv_snapshots;
drop table if exists public.inv_sync_status;
drop table if exists public.inv_prices;
drop table if exists public.inv_holdings;
drop table if exists public.inv_owner;
drop function if exists public.inv_touch_updated_at();

commit;

notify pgrst, 'reload schema';

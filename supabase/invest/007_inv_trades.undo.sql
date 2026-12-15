-- 3D Investment Office · 007 UNDO. Removes the watchlist, the trades, the caps and the two functions; nothing else.
-- LOSES: every watchlist entry and every trade (open and closed) with its figures. The run pack saves inv_watchlist and
-- inv_trades once (save-once CSVs) before this.
-- KEPT: the journal rows that closing wrote (pnl_trades, id 'ro-...'): they are ordinary journal rows now, and the
-- journal is never touched by an undo here. Run it BEFORE 002's and 001's undo (001's undo refuses while these exist).
-- Safe to run twice. Written 2026-12-15, NOT RUN.

begin;
set local lock_timeout = '5s';

drop function if exists public.inv_close_trade(uuid, numeric, timestamptz, numeric, numeric, numeric, numeric, date, numeric, numeric);
drop function if exists public.inv_link_mt5(uuid, text);
drop table if exists public.inv_trades;        -- takes its trigger, index, policies and grants with it
drop table if exists public.inv_watchlist;     -- takes its cap trigger, policies and grants
drop table if exists public.inv_limits;
drop function if exists public.inv_watch_cap();

commit;

notify pgrst, 'reload schema';

-- 3D Investment Office · 009 UNDO. Removes the three functions and the hourly call log; nothing else.
-- The price job then counts its calls the old way by itself (sync-core.js falls back when inv_take_calls is missing).
-- LOSES: only the log of inv-price-now calls (used for the hourly limit). The call counters in inv_sync_status stay:
-- they belong to 001 and the price job. Delete or disable the Edge Function inv-price-now FIRST (it calls these).
-- Safe to run twice. Written 2026-12-15, NOT RUN.

begin;
set local lock_timeout = '5s';

drop function if exists public.inv_price_now_allow(uuid, integer, timestamptz);
drop function if exists public.inv_take_calls(text, integer, integer, integer, timestamptz);
drop function if exists public.inv_store_price(jsonb);
drop table if exists public.inv_price_now_calls;

commit;

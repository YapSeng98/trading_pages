-- 3D Investment Office · 006 UNDO. Drops the daily price history (its policies and grants go with it).
-- LOSES: every stored bar. Rebuilding needs the back-fill again (free-source budgets: pipeline §7). The run pack saves
-- inv_price_daily once (save-once CSV) before this. Run it BEFORE 002's or 001's undo (their roles and inv_owner are
-- referenced here). Safe to run twice. Written 2026-12-12, NOT RUN.
begin;
set local lock_timeout = '5s';
drop table if exists public.inv_price_daily;
commit;
notify pgrst, 'reload schema';

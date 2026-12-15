-- 3D Investment Office · 011 UNDO. Removes the 1D samples table; nothing else. LOSES: at most 48 hours of samples (the
-- cards' 1D line comes back as the job runs again). Run it BEFORE 002's and 001's undo. Safe to run twice. Written 2026-12-15, NOT RUN.

begin;
set local lock_timeout = '5s';
drop table if exists public.inv_price_ticks;
commit;

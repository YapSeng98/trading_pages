-- 3D Investment Office · 008 UNDO. Drops the ticker directory (the job fetches it again: 1 EODHD call), the owner's
-- confirmed names (LOST: each must be confirmed again; holdings keep their quote_code) and the per-symbol states.
-- Run it BEFORE 002's and 001's undo (001's undo refuses while these exist). Safe to run twice.
-- Written 2026-12-15, NOT RUN.
begin;
set local lock_timeout = '5s';
drop table if exists public.inv_symbol_status;
drop table if exists public.inv_symbol_alias;
drop table if exists public.inv_symbol_dir;
commit;
notify pgrst, 'reload schema';

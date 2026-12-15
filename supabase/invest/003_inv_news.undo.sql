-- 3D Investment Office · 003 UNDO. Drops the news cache (headlines only; the job fetches them again). Safe to run twice.
-- Written 2026-12-10, NOT RUN.
begin;
set local lock_timeout = '5s';
drop table if exists public.inv_news;   -- takes its policies, index and grants with it
commit;
notify pgrst, 'reload schema';

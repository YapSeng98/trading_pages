-- 3D Investment Office · 004 UNDO. The account stops being the office owner: the page then shows no holdings and the
-- job fetches nothing (the holdings rows stay, only hidden). Safe to run twice. psql only.
--   psql "$TRADING_DB_URL" -v owner_id=<uuid> -f 004_inv_owner_seed.undo.sql
-- Written 2026-12-10, NOT RUN.
\set ON_ERROR_STOP on

begin;
set local lock_timeout = '5s';
select set_config('inv.owner_id', :'owner_id', true) is not null as id_set;
do $$
begin
  if to_regclass('public.inv_owner') is not null then
    delete from public.inv_owner where user_id = current_setting('inv.owner_id')::uuid;
  end if;
end $$;
commit;
-- Post-check (expect 0): select count(*) from public.inv_owner;

-- 3D Investment Office · 005 UNDO. FIRST unset the repository variable INV_STRAT_ENABLED, so no strategist run reconnects.
-- LOSES: every brief, signal, news item and status row (the owner's history of them). The run pack saves inv_briefs
-- once (save-once CSV) before this. Afterwards delete the GitHub secret INV_BRIEF_DB_URL.
-- Order: run it BEFORE 002's and 001's undo (001's undo refuses while inv_briefs exists); before or after 006's undo.
-- Safe to run twice. Written 2026-12-12, note fixed 2026-12-14; NOT RUN.

begin;
set local lock_timeout = '5s';

drop table if exists public.inv_briefs;           -- takes its policies, indexes and grants with it

do $$
declare t text;
begin
  if to_regclass('public.inv_owner') is not null then
    drop policy if exists inv_owner_select_brief on public.inv_owner;
  end if;
  if to_regclass('public.inv_holdings') is not null then
    drop policy if exists inv_holdings_select_brief on public.inv_holdings;
  end if;
  if to_regclass('public.inv_prices') is not null then
    drop policy if exists inv_prices_select_brief on public.inv_prices;
  end if;
  if to_regclass('public.inv_sync_status') is not null then
    drop policy if exists inv_sync_select_brief on public.inv_sync_status;
  end if;
  if to_regclass('public.inv_price_daily') is not null then
    drop policy if exists inv_daily_select_brief on public.inv_price_daily;
  end if;
  if exists (select 1 from pg_roles where rolname = 'inv_brief_writer') then
    foreach t in array array['inv_owner', 'inv_holdings', 'inv_prices', 'inv_sync_status', 'inv_price_daily'] loop
      if to_regclass('public.' || t) is not null then
        execute format('revoke all on public.%I from inv_brief_writer', t);
      end if;
    end loop;
    revoke usage on schema public from inv_brief_writer;
    perform pg_terminate_backend(pid) from pg_stat_activity where usename = 'inv_brief_writer';
  end if;
end $$;

drop role if exists inv_brief_writer;

commit;

notify pgrst, 'reload schema';

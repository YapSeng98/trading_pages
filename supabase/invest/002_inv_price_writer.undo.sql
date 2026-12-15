-- 3D Investment Office · 002 UNDO. Disable the workflow "Investment prices" FIRST (GitHub → Actions → Disable), so no
-- run reconnects. Then this removes the job's login and its policies; rows it wrote stay (001's undo drops them).
-- Then delete the GitHub secret INV_DB_URL (the owner, in repository settings). Undo 003 and 011 first if they were run.
-- Safe to run twice, and after 001's undo. Written 2026-12-10, NOT RUN.

begin;
set local lock_timeout = '5s';

do $$
declare t text;
begin
  if to_regclass('public.inv_news') is not null then
    raise exception 'inv_news still exists: run 003_inv_news.undo.sql first';
  end if;
  if to_regclass('public.inv_price_ticks') is not null then        -- its writer policies and grants hold the role
    raise exception 'inv_price_ticks still exists: run 011_inv_price_ticks.undo.sql first';
  end if;
  -- policies exist only while their tables do
  if to_regclass('public.inv_owner') is not null then
    drop policy if exists inv_owner_select_writer on public.inv_owner;
  end if;
  if to_regclass('public.inv_holdings') is not null then
    drop policy if exists inv_holdings_select_writer on public.inv_holdings;
  end if;
  if to_regclass('public.inv_prices') is not null then
    drop policy if exists inv_prices_select_writer on public.inv_prices;
    drop policy if exists inv_prices_insert_writer on public.inv_prices;
    drop policy if exists inv_prices_update_writer on public.inv_prices;
  end if;
  if to_regclass('public.inv_sync_status') is not null then
    drop policy if exists inv_sync_select_writer on public.inv_sync_status;
    drop policy if exists inv_sync_insert_writer on public.inv_sync_status;
    drop policy if exists inv_sync_update_writer on public.inv_sync_status;
  end if;
  if to_regclass('public.inv_snapshots') is not null then
    drop policy if exists inv_snap_select_writer on public.inv_snapshots;
    drop policy if exists inv_snap_insert_writer on public.inv_snapshots;
    drop policy if exists inv_snap_update_writer on public.inv_snapshots;
  end if;
  -- grants exist only while the role does (a second run finds no role and skips this)
  if exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    foreach t in array array['inv_owner', 'inv_holdings', 'inv_prices', 'inv_sync_status', 'inv_snapshots'] loop
      if to_regclass('public.' || t) is not null then
        execute format('revoke all on public.%I from inv_price_writer', t);   -- also revokes its column grants
      end if;
    end loop;
    revoke usage on schema public from inv_price_writer;
    perform pg_terminate_backend(pid) from pg_stat_activity where usename = 'inv_price_writer';
  end if;
end $$;

drop role if exists inv_price_writer;

commit;

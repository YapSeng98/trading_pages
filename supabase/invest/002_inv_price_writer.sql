-- 3D Investment Office · 002 the price job's own database login (least privilege; instead of the service key).
-- It can: read the owner's holdings columns the shared figure module needs (market, symbol, quote_code, shares, unit,
-- avg_cost, currency, account), write prices, feed status and daily snapshots. Nothing else: no notes, no holding
-- edits, no journal table, no auth table, no delete, and no way in through the web API (PostgREST's authenticator
-- is not granted this role). Why it reads quantities and costs: the daily snapshot must be taken by the job
-- with the page's own figure module (Finance rule 6), even on days the page is not opened.
-- NO PASSWORD HERE (this repo is public). The run pack sets it right after this file, from the Keychain:
--   psql "$TRADING_DB_URL" -v pw="$INV_WRITER_PW" -c "alter role inv_price_writer password :'pw'"   (never echoed)
-- The same password goes into the GitHub secret INV_DB_URL (pooler connection string). Undo: 002_inv_price_writer.undo.sql.
-- Needs 001. Safe to run twice. Written 2026-12-10, NOT RUN.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.inv_prices') is null then
    raise exception '001_inv_core.sql has not been run: stop';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    create role inv_price_writer with login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls
      connection limit 3;
  end if;
end $$;

-- short leashes: a stuck run can never hold locks or a connection for long
alter role inv_price_writer set statement_timeout = '20s';
alter role inv_price_writer set lock_timeout = '5s';
alter role inv_price_writer set idle_in_transaction_session_timeout = '30s';

grant usage on schema public to inv_price_writer;
grant select (user_id)                            on public.inv_owner    to inv_price_writer;
grant select (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency, account)
  on public.inv_holdings to inv_price_writer;
grant select, insert, update on public.inv_prices, public.inv_sync_status, public.inv_snapshots to inv_price_writer;

-- Policies for this role (one per command). It sees only the owner's holdings, so another account in this shared
-- project cannot make the job fetch (and burn the free sources' limits on) its own list.
drop policy if exists inv_owner_select_writer on public.inv_owner;
create policy inv_owner_select_writer on public.inv_owner for select to inv_price_writer using (true);

drop policy if exists inv_holdings_select_writer on public.inv_holdings;
create policy inv_holdings_select_writer on public.inv_holdings for select to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o));

drop policy if exists inv_prices_select_writer on public.inv_prices;
drop policy if exists inv_prices_insert_writer on public.inv_prices;
drop policy if exists inv_prices_update_writer on public.inv_prices;
create policy inv_prices_select_writer on public.inv_prices for select to inv_price_writer using (true);
create policy inv_prices_insert_writer on public.inv_prices for insert to inv_price_writer with check (true);
create policy inv_prices_update_writer on public.inv_prices for update to inv_price_writer using (true) with check (true);

drop policy if exists inv_sync_select_writer on public.inv_sync_status;
drop policy if exists inv_sync_insert_writer on public.inv_sync_status;
drop policy if exists inv_sync_update_writer on public.inv_sync_status;
create policy inv_sync_select_writer on public.inv_sync_status for select to inv_price_writer using (true);
create policy inv_sync_insert_writer on public.inv_sync_status for insert to inv_price_writer with check (true);
create policy inv_sync_update_writer on public.inv_sync_status for update to inv_price_writer using (true) with check (true);

drop policy if exists inv_snap_select_writer on public.inv_snapshots;
drop policy if exists inv_snap_insert_writer on public.inv_snapshots;
drop policy if exists inv_snap_update_writer on public.inv_snapshots;
create policy inv_snap_select_writer on public.inv_snapshots for select to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o));
create policy inv_snap_insert_writer on public.inv_snapshots for insert to inv_price_writer
  with check (user_id in (select o.user_id from public.inv_owner o));
create policy inv_snap_update_writer on public.inv_snapshots for update to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o)) with check (user_id in (select o.user_id from public.inv_owner o));

commit;

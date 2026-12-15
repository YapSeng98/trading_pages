-- 3D Investment Office · 001 core tables: owner allowlist, holdings, price cache, feed status, daily snapshots.
-- Additive: creates only inv_* objects. Touches no pnl_* (journal) table, policy or grant, and no Auth setting.
-- Safe to run twice (same result). Undo: 001_inv_core.undo.sql. Check: 001_inv_core.check.sql.
-- Run only by the CEO, with the owner's OK, as postgres. Written 2026-12-10, NOT RUN.
-- This file is in a PUBLIC repo: it holds no secret, no e-mail and no user id.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

-- Who may use the office. At most one row (the unique index on a constant), seeded by 004.
create table if not exists public.inv_owner (
  user_id  uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);
create unique index if not exists inv_owner_one_row on public.inv_owner ((true));

-- Holdings, typed once on the page and edited later. shares = 0 means "watch only" (price shown, not in totals).
create table if not exists public.inv_holdings (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  market     text not null,
  symbol     text not null,                    -- what the owner types: MAYBANK, YTLREIT, AAPL, BTC, XAU, EURUSD
  quote_code text,                             -- the price source's code for it; null = same as symbol
  shares     numeric(24, 8) not null default 0, -- quantity held, in `unit` (units, not board lots); long only in step 1
  unit       text not null default 'unit',     -- unit (shares, coins, FX base units); gold only: oz (troy) or g
  avg_cost   numeric(24, 8),                   -- average cost per `unit`, buying fees included, in currency
  currency   text not null,                    -- the currency avg_cost is in, and the price must be in
  account    text not null default '',         -- optional broker label; lets one symbol sit in two accounts
  note       text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint inv_holdings_market_chk   check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_holdings_symbol_chk   check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_holdings_quote_chk    check (quote_code is null or quote_code ~ '^[A-Za-z0-9.^=/_:-]{1,40}$'),
  constraint inv_holdings_shares_chk   check (shares >= 0),
  constraint inv_holdings_unit_chk     check (unit in ('unit', 'oz', 'g') and ((market = 'GOLD') = (unit in ('oz', 'g')))),
  constraint inv_holdings_cost_chk     check (avg_cost is null or avg_cost >= 0),
  constraint inv_holdings_cost_req_chk check (shares = 0 or avg_cost is not null),
  constraint inv_holdings_currency_chk check (currency ~ '^[A-Z]{3,5}$'),
  constraint inv_holdings_account_chk  check (char_length(account) <= 40),
  constraint inv_holdings_note_chk     check (note is null or char_length(note) <= 500),
  constraint inv_holdings_one_row      unique (user_id, market, symbol, account)
);

-- Latest delayed price per instrument. Written only by the price job (role inv_price_writer, 002).
create table if not exists public.inv_prices (
  market     text not null,
  symbol     text not null,
  price      numeric(24, 8) not null,
  prev_close numeric(24, 8),                   -- previous session's close, for the day change
  currency   text not null,
  unit       text not null default 'unit',     -- what one price is for: unit (share, coin, FX base unit) or oz (gold)
  as_of      timestamptz not null,             -- the source's quote time
  fetched_at timestamptz not null default now(),
  source     text not null,                    -- placeholder names until the Analyst picks: SRC_US, SRC_SG, ...
  delayed_by integer not null default 0,       -- minutes of delay the source states
  status     text not null default 'ok',       -- ok, or suspect (a jump the job could not confirm)
  primary key (market, symbol),
  constraint inv_prices_market_chk   check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_prices_symbol_chk   check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_prices_price_chk    check (price > 0),
  constraint inv_prices_prev_chk     check (prev_close is null or prev_close > 0),
  constraint inv_prices_currency_chk check (currency ~ '^[A-Z]{3,5}$'),
  constraint inv_prices_unit_chk     check (unit in ('unit', 'oz', 'g')),
  constraint inv_prices_source_chk   check (char_length(source) between 1 and 40),
  constraint inv_prices_delay_chk    check (delayed_by between 0 and 1440),
  constraint inv_prices_status_chk   check (status in ('ok', 'suspect'))
);

-- One row per source (and '_job' for the run itself): feed health for the page; the job's back-off and call budget.
create table if not exists public.inv_sync_status (
  source        text primary key,
  last_ok_at    timestamptz,
  last_error_at timestamptz,
  last_error    text,                          -- short and sanitised: never a symbol, URL or key
  fail_count    integer not null default 0,
  backoff_until timestamptz,
  calls_day     date,                          -- the UTC day calls_count is for (daily limits, e.g. 20 a day)
  calls_count   integer not null default 0,
  month_start   date,                          -- the UTC month month_count is for (monthly limits, e.g. 100 a month)
  month_count   integer not null default 0,
  updated_at    timestamptz not null default now(),
  constraint inv_sync_source_chk check (char_length(source) between 1 and 40),
  constraint inv_sync_error_chk  check (last_error is null or char_length(last_error) <= 200),
  constraint inv_sync_counts_chk check (fail_count >= 0 and calls_count >= 0 and month_count >= 0)
);

-- Daily snapshot, one row per block (market + currency) per session date, from day 1: charts, chained returns,
-- benchmark and goals need history that cannot be recorded after the fact. Written by the price job with the SAME
-- figure module the page uses (assets/invest-figures.js); money in integer minor units (cents).
create table if not exists public.inv_snapshots (
  user_id          uuid not null references auth.users (id) on delete cascade,
  snap_date        date not null,               -- the market's own session date
  market           text not null,
  currency         text not null,
  value_minor      bigint not null,             -- sum of rounded row values (priced rows only)
  cost_minor       bigint not null,             -- sum of rounded row costs (same rows)
  pnl_minor        bigint not null,             -- value - cost, to the cent
  prev_value_minor bigint,                      -- the same holdings at the previous close (day-return base)
  day_change_minor bigint,
  day_return       numeric(20, 12),             -- day_change / prev_value; chained for the period return
  minor_digits     smallint not null default 2,
  holdings_count   integer not null default 0,
  left_out_count   integer not null default 0,  -- no price or currency mismatch: not in value or cost
  stale_count      integer not null default 0,
  lines            jsonb,                       -- per-row detail (symbol, shares, avg_cost, price, value, cost)
  figures_version  text not null,               -- version of assets/invest-figures.js that computed this row
  taken_at         timestamptz not null default now(),
  primary key (user_id, snap_date, market, currency),
  constraint inv_snap_market_chk   check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_snap_currency_chk check (currency ~ '^[A-Z]{3,5}$'),
  constraint inv_snap_pnl_chk      check (pnl_minor = value_minor - cost_minor),
  constraint inv_snap_digits_chk   check (minor_digits between 0 and 8),
  constraint inv_snap_counts_chk   check (holdings_count >= 0 and left_out_count >= 0 and stale_count >= 0),
  constraint inv_snap_lines_chk    check (lines is null or (jsonb_typeof(lines) = 'array' and octet_length(lines::text) <= 65536)),
  constraint inv_snap_version_chk  check (char_length(figures_version) between 1 and 20)
);

-- updated_at on every edit of a holding (server time, not the phone's clock).
create or replace function public.inv_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
revoke all on function public.inv_touch_updated_at() from public, anon, authenticated, service_role;
drop trigger if exists inv_holdings_touch on public.inv_holdings;
create trigger inv_holdings_touch before update on public.inv_holdings
  for each row execute function public.inv_touch_updated_at();

-- Row level security: on for every table, before any grant.
alter table public.inv_owner       enable row level security;
alter table public.inv_holdings    enable row level security;
alter table public.inv_prices      enable row level security;
alter table public.inv_sync_status enable row level security;
alter table public.inv_snapshots   enable row level security;

-- Grants: nothing for anon; the signed-in page gets only what it uses. service_role keeps Supabase's default (admin path).
revoke all on public.inv_owner, public.inv_holdings, public.inv_prices, public.inv_sync_status, public.inv_snapshots
  from public, anon, authenticated;
grant select                         on public.inv_owner                         to authenticated;
grant select, insert, update, delete on public.inv_holdings                      to authenticated;
grant select                         on public.inv_prices, public.inv_sync_status to authenticated;
grant select                         on public.inv_snapshots                     to authenticated;

-- Policies: one per command, to authenticated, owner-only. Drop + create in this one transaction (never a gap).
-- "Owner" = signed in AND listed in inv_owner. Other accounts in this shared project (the journal's sign-up is open)
-- see no rows and can write none.
drop policy if exists inv_owner_select_self on public.inv_owner;
create policy inv_owner_select_self on public.inv_owner for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists inv_holdings_select_owner on public.inv_holdings;
drop policy if exists inv_holdings_insert_owner on public.inv_holdings;
drop policy if exists inv_holdings_update_owner on public.inv_holdings;
drop policy if exists inv_holdings_delete_owner on public.inv_holdings;
create policy inv_holdings_select_owner on public.inv_holdings for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_holdings_insert_owner on public.inv_holdings for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_holdings_update_owner on public.inv_holdings for update to authenticated
  using      (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_holdings_delete_owner on public.inv_holdings for delete to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

drop policy if exists inv_prices_select_owner on public.inv_prices;
create policy inv_prices_select_owner on public.inv_prices for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

drop policy if exists inv_sync_select_owner on public.inv_sync_status;
create policy inv_sync_select_owner on public.inv_sync_status for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

drop policy if exists inv_snap_select_owner on public.inv_snapshots;
create policy inv_snap_select_owner on public.inv_snapshots for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

commit;

-- make the API see the new tables at once
notify pgrst, 'reload schema';

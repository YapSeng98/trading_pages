-- 3D Investment Office · 007 watchlist, open trades, and the link to the journal (PM requirements T3, T4, T5:
-- review/invest-trading-ux-requirements.md; design: review/invest-trades-design.md).
--   inv_limits     the free sources' caps per market (MY 8, SG 4), changeable without a migration
--   inv_watchlist  what the owner watches besides holdings; the database refuses an add over its market's cap
--   inv_trades     forex, XAUUSD and crypto trades: entry, SL, TP, size, open/close, fees, swap, result in R and money
--   inv_close_trade(...)  closes a trade AND writes its one journal row (pnl_trades), in one transaction
--   inv_link_mt5(...)     links a closed trade to the matching MT5-imported journal row and removes the Office's copy
-- The journal (supabase/journal.sql, assets/journal.js) is NOT changed: no column, policy, grant or trigger on pnl_*.
-- The two functions are SECURITY INVOKER: they run with the signed-in owner's own rights and RLS, nothing more.
-- Needs 001, 002 (and the journal's pnl_trades for closing). Additive, safe to run twice. Undo: 007_inv_trades.undo.sql.
-- Check: 007_inv_trades.check.sql. Written 2026-12-15 (watchlist state moved to 008 the same day), NOT RUN. This repo is public: no secret, id or e-mail here.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.inv_owner') is null or not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    raise exception '001 and 002 have not been run: stop';
  end if;
end $$;

-- ---------------------------------------------------------------- the caps
create table if not exists public.inv_limits (
  market      text primary key,
  max_symbols integer not null,                 -- distinct symbols watched or held in this market
  reason      text not null,                    -- shown with the refusal
  constraint inv_limits_market_chk check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_limits_max_chk    check (max_symbols between 0 and 500),
  constraint inv_limits_reason_chk check (char_length(reason) between 1 and 120)
);
insert into public.inv_limits (market, max_symbols, reason) values
  ('MY', 8, 'EODHD free plan: 20 calls a day, 2 per ticker'),
  ('SG', 4, 'Marketstack free plan: 100 calls a month')
on conflict (market) do nothing;                -- a value changed later (e.g. MY 7 with KLCI) is kept on a rerun

-- ---------------------------------------------------------------- the watchlist
create table if not exists public.inv_watchlist (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  market     text not null,
  symbol     text not null,                     -- as shown: XAUUSD, EURUSD, BTC, MAYBANK, D05
  quote_code text,                              -- the source's code if it differs (1155 for MAYBANK); null = symbol
  added_at   timestamptz not null default now(),   -- its state (ok, needs code, unknown...) is in 008's inv_symbol_status
  constraint inv_watch_market_chk check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_watch_symbol_chk check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_watch_quote_chk  check (quote_code is null or quote_code ~ '^[A-Za-z0-9.^=/_:-]{1,40}$'),
  constraint inv_watch_one        unique (user_id, market, symbol)
);

-- The cap: distinct symbols held (inv_holdings, any shares) or watched in that market. Holdings are never refused
-- (they are facts); only a watchlist add or change is. A lock per owner and market makes two quick adds count right.
create or replace function public.inv_watch_cap() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare cap integer; why text; n integer;
begin
  select l.max_symbols, l.reason into cap, why from public.inv_limits l where l.market = new.market;
  if cap is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('inv_watch:' || new.user_id::text || ':' || new.market, 0));
  select count(*) into n from (
    select h.symbol from public.inv_holdings h where h.user_id = new.user_id and h.market = new.market
    union
    select w.symbol from public.inv_watchlist w where w.user_id = new.user_id and w.market = new.market and w.id <> new.id
  ) s where s.symbol <> new.symbol;
  if n + 1 > cap then
    raise exception using errcode = 'P0001',
      message = format('%s watch limit reached: %s of %s (%s). Remove one first.', new.market, n, cap, why);
  end if;
  return new;
end $$;
revoke all on function public.inv_watch_cap() from public, anon, authenticated, service_role;
drop trigger if exists inv_watch_cap on public.inv_watchlist;
create trigger inv_watch_cap before insert or update of market, symbol on public.inv_watchlist
  for each row execute function public.inv_watch_cap();

-- ---------------------------------------------------------------- trades
create table if not exists public.inv_trades (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  market        text not null,                  -- FX, GOLD, CRYPTO (US, SG, MY allowed, optional)
  symbol        text not null,                  -- as traded: XAUUSD, EURUSD, BTCUSD
  direction     text not null,                  -- long, short
  entry         numeric(24, 8) not null,
  sl            numeric(24, 8),                 -- null = no stop (then no R)
  tp            numeric(24, 8),
  size          numeric(24, 8) not null,        -- lots (size_unit lot) or units
  size_unit     text not null default 'lot',
  contract_size numeric(24, 8),                 -- units per lot, shown on the form: FX 100000, XAUUSD 100 (oz), crypto 1
  quote_currency text not null,                 -- the instrument's own currency: every money figure here is in it
  platform      text not null default '',       -- the broker; becomes the journal row's plat
  opened_at     timestamptz not null,
  closed_at     timestamptz,
  close_price   numeric(24, 8),
  fees          numeric(14, 2) not null default 0,   -- commission paid (>= 0)
  swap          numeric(14, 2) not null default 0,   -- financing: + received, - paid
  result_money  numeric(14, 2),                 -- net result at close, from the page's figure module (one definition)
  result_r      numeric(12, 4),                 -- result in R (null without an SL)
  journal_id    text,                           -- its pnl_trades row: 'ro-<id>', or the MT5 row's id once linked
  mt5_id        text,                           -- the linked MT5 journal row (rm5...): one MT5 row, one trade
  note          text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint inv_trades_market_chk    check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_trades_symbol_chk    check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,15}$'),   -- <= 16: the journal's sym
  constraint inv_trades_dir_chk       check (direction in ('long', 'short')),
  constraint inv_trades_prices_chk    check (entry > 0 and (sl is null or sl > 0) and (tp is null or tp > 0)
                                             and (close_price is null or close_price > 0)),
  constraint inv_trades_sl_side_chk   check (sl is null or (direction = 'long' and sl < entry) or (direction = 'short' and sl > entry)),
  constraint inv_trades_tp_side_chk   check (tp is null or (direction = 'long' and tp > entry) or (direction = 'short' and tp < entry)),
  constraint inv_trades_size_chk      check (size > 0 and size_unit in ('lot', 'unit')),
  -- coalesce: a NULL in a CHECK passes, so a lot without a contract size must count as a refusal
  constraint inv_trades_contract_chk  check ((contract_size is null or contract_size > 0)
                                             and (size_unit = 'unit' or coalesce(contract_size > 0, false))),
  constraint inv_trades_currency_chk  check (quote_currency ~ '^[A-Z]{3,5}$'),
  constraint inv_trades_platform_chk  check (char_length(platform) <= 40),
  constraint inv_trades_closed_chk    check ((closed_at is null) = (close_price is null)
                                             and (closed_at is null) = (result_money is null)
                                             and (closed_at is not null or result_r is null)),
  constraint inv_trades_time_chk      check (closed_at is null or closed_at >= opened_at),
  constraint inv_trades_fees_chk      check (fees >= 0),
  constraint inv_trades_journal_chk   check (journal_id is null or char_length(journal_id) between 1 and 64),
  constraint inv_trades_mt5_chk       check (mt5_id is null or (mt5_id like 'rm5%' and char_length(mt5_id) <= 64)),
  constraint inv_trades_note_chk      check (note is null or char_length(note) <= 500),
  constraint inv_trades_one_mt5       unique (user_id, mt5_id)
);
create index if not exists inv_trades_open_idx on public.inv_trades (user_id) where closed_at is null;

drop trigger if exists inv_trades_touch on public.inv_trades;
create trigger inv_trades_touch before update on public.inv_trades
  for each row execute function public.inv_touch_updated_at();

-- ---------------------------------------------------------------- closing: the trade and its journal row together
-- The page computes the figures with assets/invest-figures.js and passes them in; the database only stores them.
-- p_journal_amount is in the journal's currency (the same as result_money for USD-quoted instruments; see the design).
create or replace function public.inv_close_trade(p_trade uuid, p_close_price numeric, p_closed_at timestamptz,
    p_fees numeric, p_swap numeric, p_result_money numeric, p_result_r numeric,
    p_journal_day date, p_journal_amount numeric, p_risk_money numeric)
returns text language plpgsql security invoker set search_path = '' as $$
declare t public.inv_trades; me uuid := (select auth.uid()); jid text;
begin
  if me is null then raise exception 'not signed in'; end if;
  if to_regclass('public.pnl_trades') is null then
    raise exception 'the journal table pnl_trades is missing: run supabase/journal.sql first';
  end if;
  select * into t from public.inv_trades where id = p_trade and user_id = me for update;
  if not found then raise exception 'trade not found'; end if;
  if p_close_price is null or p_close_price <= 0 then raise exception 'close price must be above 0'; end if;
  if p_closed_at is null or p_closed_at < t.opened_at then raise exception 'close time is before the open time'; end if;
  if p_result_money is null or p_journal_amount is null or p_journal_day is null then raise exception 'result missing'; end if;
  jid := coalesce(t.journal_id, 'ro-' || t.id::text);
  update public.inv_trades set closed_at = p_closed_at, close_price = p_close_price, fees = coalesce(p_fees, 0),
         swap = coalesce(p_swap, 0), result_money = round(p_result_money, 2), result_r = p_result_r, journal_id = jid
   where id = t.id;
  if jid like 'ro-%' then           -- the Office's own journal row; a linked MT5 row is the broker's and stays as it is
    insert into public.pnl_trades (user_id, id, d, amt, sym, side, lots, risk, plat, note, t, u)
    values (me, jid, p_journal_day, round(p_journal_amount, 2), t.symbol, t.direction,
            case when t.size_unit = 'lot' then t.size end, round(p_risk_money, 2), t.platform, 'Office trade',
            (extract(epoch from p_closed_at) * 1000)::bigint, (extract(epoch from clock_timestamp()) * 1000)::bigint)
    on conflict (user_id, id) do update set d = excluded.d, amt = excluded.amt, sym = excluded.sym, side = excluded.side,
       lots = excluded.lots, risk = excluded.risk, plat = excluded.plat, t = excluded.t, u = excluded.u;  -- note and rule stay the journal's
  end if;
  return jid;
end $$;

-- linking: the MT5 import already wrote its own row (id rm5<account>-<ticket>); keep that one, drop the Office copy
create or replace function public.inv_link_mt5(p_trade uuid, p_mt5_id text)
returns text language plpgsql security invoker set search_path = '' as $$
declare t public.inv_trades; me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not signed in'; end if;
  if to_regclass('public.pnl_trades') is null then
    raise exception 'the journal table pnl_trades is missing: run supabase/journal.sql first';
  end if;
  if p_mt5_id is null or p_mt5_id not like 'rm5%' or char_length(p_mt5_id) > 64 then
    raise exception 'not an MT5 journal row id';
  end if;
  select * into t from public.inv_trades where id = p_trade and user_id = me for update;
  if not found then raise exception 'trade not found'; end if;
  if t.closed_at is null then raise exception 'close the trade first'; end if;
  if not exists (select 1 from public.pnl_trades j where j.user_id = me and j.id = p_mt5_id) then
    raise exception 'that MT5 row is not in the journal';
  end if;
  if t.journal_id like 'ro-%' then
    delete from public.pnl_trades j where j.user_id = me and j.id = t.journal_id;
  end if;
  update public.inv_trades set journal_id = p_mt5_id, mt5_id = p_mt5_id where id = t.id;   -- unique: one trade per MT5 row
  return p_mt5_id;
end $$;

revoke all on function public.inv_close_trade(uuid, numeric, timestamptz, numeric, numeric, numeric, numeric, date, numeric, numeric)
  from public, anon, authenticated, service_role;
revoke all on function public.inv_link_mt5(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.inv_close_trade(uuid, numeric, timestamptz, numeric, numeric, numeric, numeric, date, numeric, numeric)
  to authenticated;
grant execute on function public.inv_link_mt5(uuid, text) to authenticated;

-- ---------------------------------------------------------------- RLS and grants
alter table public.inv_limits    enable row level security;
alter table public.inv_watchlist enable row level security;
alter table public.inv_trades    enable row level security;
revoke all on public.inv_limits, public.inv_watchlist, public.inv_trades from public, anon, authenticated;

grant select on public.inv_limits to authenticated;                         -- changed only by a run pack (service role)
grant select, delete on public.inv_watchlist to authenticated;
grant insert (market, symbol, quote_code) on public.inv_watchlist to authenticated;
grant update (quote_code) on public.inv_watchlist to authenticated;
grant select, insert, update, delete on public.inv_trades to authenticated;

-- the price job: which symbols to fetch (its verdict goes to 008's inv_symbol_status); of a trade only market, symbol
-- and open/closed
grant select on public.inv_limits to inv_price_writer;
grant select (id, user_id, market, symbol, quote_code) on public.inv_watchlist to inv_price_writer;
grant select (user_id, market, symbol, closed_at) on public.inv_trades to inv_price_writer;

drop policy if exists inv_limits_select_owner on public.inv_limits;
create policy inv_limits_select_owner on public.inv_limits for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_limits_select_writer on public.inv_limits;
create policy inv_limits_select_writer on public.inv_limits for select to inv_price_writer using (true);

drop policy if exists inv_watch_select_owner on public.inv_watchlist;
drop policy if exists inv_watch_insert_owner on public.inv_watchlist;
drop policy if exists inv_watch_update_owner on public.inv_watchlist;
drop policy if exists inv_watch_delete_owner on public.inv_watchlist;
create policy inv_watch_select_owner on public.inv_watchlist for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_watch_insert_owner on public.inv_watchlist for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_watch_update_owner on public.inv_watchlist for update to authenticated
  using      (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_watch_delete_owner on public.inv_watchlist for delete to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_watch_select_writer on public.inv_watchlist;
create policy inv_watch_select_writer on public.inv_watchlist for select to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o));

drop policy if exists inv_trades_select_owner on public.inv_trades;
drop policy if exists inv_trades_insert_owner on public.inv_trades;
drop policy if exists inv_trades_update_owner on public.inv_trades;
drop policy if exists inv_trades_delete_owner on public.inv_trades;
create policy inv_trades_select_owner on public.inv_trades for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_trades_insert_owner on public.inv_trades for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_trades_update_owner on public.inv_trades for update to authenticated
  using      (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_trades_delete_owner on public.inv_trades for delete to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_trades_select_writer on public.inv_trades;
create policy inv_trades_select_writer on public.inv_trades for select to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o));

-- the strategist job (005) reads the watchlist too, if its login exists
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'inv_brief_writer') then
    grant select (user_id, market, symbol, quote_code) on public.inv_watchlist to inv_brief_writer;
    drop policy if exists inv_watch_select_brief on public.inv_watchlist;
    create policy inv_watch_select_brief on public.inv_watchlist for select to inv_brief_writer
      using (user_id in (select o.user_id from public.inv_owner o));
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

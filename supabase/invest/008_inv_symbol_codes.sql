-- 3D Investment Office · 008 symbol -> exchange code: a private directory, the owner's confirmed names, and one clear
-- state per symbol (design: review/invest-office-design.md §7; sources: review/invest-office-data.md §7).
-- Why: Bursa's EODHD code is a number (MAXIS -> 6012.KLSE), so a typed name priced nothing and said only "no price".
--   inv_symbol_dir     the exchange's ticker list (MY: EODHD exchange-symbol-list/KLSE, weekly, 1 call), filled by the job.
--                      Licensed for the owner's own use: owner-only to read, never copied to the public repo.
--   inv_symbol_alias   what the owner typed, confirmed once (MAXIS -> 6012); used by the forms and the job
--   inv_symbol_status  one state per (market, symbol) for holdings AND the watchlist: ok, auto (priced by an automatic
--                      match: confirm), needs_code (pick one of the candidates), unknown, over_limit
-- Needs 001, 002. Additive, safe to run twice. Undo: 008_inv_symbol_codes.undo.sql (before 002's and 001's undo).
-- Check: 008_inv_symbol_codes.check.sql. Written 2026-12-15, NOT RUN. Public repo: no secret, id or e-mail here.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.inv_owner') is null or not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    raise exception '001 and 002 have not been run: stop';
  end if;
end $$;

create table if not exists public.inv_symbol_dir (
  market     text not null,
  code       text not null,                     -- the source's code: 6012 (Bursa), D05 (SGX)
  name       text not null,                     -- Maxis Berhad
  isin       text,
  currency   text,
  type       text,                              -- Common Stock, ETF, REIT, ...
  source     text not null,                     -- SRC_* key
  fetched_at timestamptz not null default now(),
  primary key (market, code),
  constraint inv_dir_market_chk   check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_dir_code_chk     check (code ~ '^[A-Za-z0-9.^=/_:-]{1,40}$'),
  constraint inv_dir_name_chk     check (char_length(name) between 1 and 200),
  constraint inv_dir_isin_chk     check (isin is null or isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  constraint inv_dir_currency_chk check (currency is null or currency ~ '^[A-Z]{3,5}$'),
  constraint inv_dir_type_chk     check (type is null or char_length(type) <= 40),
  constraint inv_dir_source_chk   check (char_length(source) between 1 and 40)
);

create table if not exists public.inv_symbol_alias (
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  market       text not null,
  alias        text not null,                   -- as typed: MAXIS, MAYBANK
  code         text not null,                   -- confirmed: 6012, 1155
  confirmed_at timestamptz not null default now(),
  primary key (user_id, market, alias),
  constraint inv_alias_market_chk check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_alias_alias_chk  check (alias ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_alias_code_chk   check (code ~ '^[A-Za-z0-9.^=/_:-]{1,40}$')
);

create table if not exists public.inv_symbol_status (
  user_id    uuid not null references auth.users (id) on delete cascade,
  market     text not null,
  symbol     text not null,
  state      text not null,                     -- ok, auto, needs_code, unknown, over_limit
  code       text,                              -- the code used (ok, auto)
  candidates jsonb,                             -- for needs_code: [{code, name}], at most 10
  reason     text,                              -- plain words, never a URL or a key
  checked_at timestamptz not null default now(),
  primary key (user_id, market, symbol),
  constraint inv_status_market_chk check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_status_symbol_chk check (symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_status_state_chk  check (state in ('ok', 'auto', 'needs_code', 'unknown', 'over_limit')),
  constraint inv_status_code_chk   check (code is null or code ~ '^[A-Za-z0-9.^=/_:-]{1,40}$'),
  -- ok and auto name their code; coalesce: a NULL in a CHECK passes
  constraint inv_status_needs_chk  check (state not in ('ok', 'auto') or coalesce(code is not null, false)),
  constraint inv_status_cand_chk   check (candidates is null or (jsonb_typeof(candidates) = 'array'
                                          and jsonb_array_length(candidates) <= 10 and octet_length(candidates::text) <= 4096)),
  constraint inv_status_reason_chk check (reason is null or char_length(reason) <= 120)
);

alter table public.inv_symbol_dir    enable row level security;
alter table public.inv_symbol_alias  enable row level security;
alter table public.inv_symbol_status enable row level security;
revoke all on public.inv_symbol_dir, public.inv_symbol_alias, public.inv_symbol_status from public, anon, authenticated;

grant select                         on public.inv_symbol_dir    to authenticated;   -- the forms search it
grant select, insert, update, delete on public.inv_symbol_alias  to authenticated;
grant select                         on public.inv_symbol_status to authenticated;
grant select, insert, update, delete on public.inv_symbol_dir    to inv_price_writer; -- weekly refresh replaces the list
grant select                         on public.inv_symbol_alias  to inv_price_writer;
grant select, insert, update         on public.inv_symbol_status to inv_price_writer;

drop policy if exists inv_dir_select_owner on public.inv_symbol_dir;
create policy inv_dir_select_owner on public.inv_symbol_dir for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_dir_select_writer on public.inv_symbol_dir;
drop policy if exists inv_dir_insert_writer on public.inv_symbol_dir;
drop policy if exists inv_dir_update_writer on public.inv_symbol_dir;
drop policy if exists inv_dir_delete_writer on public.inv_symbol_dir;
create policy inv_dir_select_writer on public.inv_symbol_dir for select to inv_price_writer using (true);
create policy inv_dir_insert_writer on public.inv_symbol_dir for insert to inv_price_writer with check (true);
create policy inv_dir_update_writer on public.inv_symbol_dir for update to inv_price_writer using (true) with check (true);
create policy inv_dir_delete_writer on public.inv_symbol_dir for delete to inv_price_writer using (true);

drop policy if exists inv_alias_select_owner on public.inv_symbol_alias;
drop policy if exists inv_alias_insert_owner on public.inv_symbol_alias;
drop policy if exists inv_alias_update_owner on public.inv_symbol_alias;
drop policy if exists inv_alias_delete_owner on public.inv_symbol_alias;
create policy inv_alias_select_owner on public.inv_symbol_alias for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_alias_insert_owner on public.inv_symbol_alias for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_alias_update_owner on public.inv_symbol_alias for update to authenticated
  using      (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_alias_delete_owner on public.inv_symbol_alias for delete to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_alias_select_writer on public.inv_symbol_alias;
create policy inv_alias_select_writer on public.inv_symbol_alias for select to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o));

drop policy if exists inv_status_select_owner on public.inv_symbol_status;
create policy inv_status_select_owner on public.inv_symbol_status for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
drop policy if exists inv_status_select_writer on public.inv_symbol_status;
drop policy if exists inv_status_insert_writer on public.inv_symbol_status;
drop policy if exists inv_status_update_writer on public.inv_symbol_status;
create policy inv_status_select_writer on public.inv_symbol_status for select to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o));
create policy inv_status_insert_writer on public.inv_symbol_status for insert to inv_price_writer
  with check (user_id in (select o.user_id from public.inv_owner o));
create policy inv_status_update_writer on public.inv_symbol_status for update to inv_price_writer
  using (user_id in (select o.user_id from public.inv_owner o)) with check (user_id in (select o.user_id from public.inv_owner o));

commit;

notify pgrst, 'reload schema';

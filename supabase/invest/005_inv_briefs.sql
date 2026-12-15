-- 3D Investment Office · 005 the Market Strategist's private output: briefs, signals, news and run status, for the
-- page's popups (design: .claude/team/review/invest-strategist-pipeline.md). Owner-only, like inv_holdings.
-- Adds a second job login, inv_brief_writer (least privilege): reads market data, the daily bars (006) and the owner's
-- holding symbols and average costs (never shares, account or note), inserts briefs, and can't update or delete anything.
-- NO PASSWORD HERE (public repo): set at run time as a SCRAM verifier (the run pack's invest-writer-secret.cjs pattern).
-- Needs 001, 002 (the owner list and price tables). Additive, safe to run twice. Undo: 005_inv_briefs.undo.sql.
-- Check: 005_inv_briefs.check.sql. Written 2026-12-12 (run names replace slot: rules §1, same day; the watch kind and
-- the no-levels rule 2026-12-15), NOT RUN.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if to_regclass('public.inv_owner') is null or to_regclass('public.inv_prices') is null then
    raise exception '001_inv_core.sql has not been run: stop';
  end if;
  if not exists (select 1 from pg_roles where rolname = 'inv_brief_writer') then
    create role inv_brief_writer with login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls
      connection limit 2;
  end if;
end $$;

alter role inv_brief_writer set statement_timeout = '20s';
alter role inv_brief_writer set lock_timeout = '5s';
alter role inv_brief_writer set idle_in_transaction_session_timeout = '30s';

create table if not exists public.inv_briefs (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  market       text not null,                 -- US, SG, MY, CRYPTO, GOLD, FX, or ASIA (SG + MY together) / ALL
  kind         text not null,                 -- brief, signal, watch (an alert with no proven edge), news, or status
  session_date date not null,                 -- the market's own session date
  run          text not null default 'adhoc', -- which run wrote it: asia_open, us_open, weekend, asia_mid, us_mid, adhoc
  title        text not null,
  payload      jsonb not null,                -- the content; for a signal it must carry entry, stop, target, risk_pct
  source       text not null,                 -- strategist-api (an LLM call) or facts-code (no LLM)
  model        text,                          -- the model id used, or null for facts-code
  created_at   timestamptz not null default now(),
  seen_at      timestamptz,                   -- set by the owner's "mark seen"; null = shows as new (popup)
  constraint inv_briefs_market_chk  check (market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX', 'ASIA', 'ALL')),
  constraint inv_briefs_kind_chk    check (kind in ('brief', 'signal', 'watch', 'news', 'status')),
  -- only a signal may carry trade levels: a Watch alert, brief, news or status row with an entry, SL or TP is refused
  -- (the Accountant's contract gap, 2026-12-15; invest-alerts.md §4: "a Watch has no trade lines")
  constraint inv_briefs_levels_chk  check (kind = 'signal' or not (payload ?| array['entry', 'entry_zone', 'stop', 'sl',
                                           'target', 'targets', 'tp', 'tp1', 'tp2'])),
  constraint inv_briefs_run_chk     check (run in ('asia_open', 'us_open', 'weekend', 'asia_mid', 'us_mid', 'adhoc')),
  constraint inv_briefs_title_chk   check (char_length(title) between 1 and 140),
  constraint inv_briefs_payload_chk check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 32768),
  constraint inv_briefs_source_chk  check (source in ('strategist-api', 'facts-code')),
  constraint inv_briefs_model_chk   check (model is null or char_length(model) between 1 and 60),
  -- every signal carries a plan the owner can act on or reject: entry, stop and target as positive numbers (stop not equal
-- to entry; rules §2 payload: target = T1), a 'wrong if' line and a risk size (0 < risk <= 5 %)
  -- coalesce: a missing key makes these tests NULL, and a CHECK lets NULL through, so NULL must count as a refusal
  constraint inv_briefs_signal_chk  check (kind <> 'signal' or coalesce((
        jsonb_typeof(payload -> 'entry') = 'number' and (payload ->> 'entry')::numeric > 0
    and jsonb_typeof(payload -> 'stop') = 'number' and (payload ->> 'stop')::numeric > 0
    and jsonb_typeof(payload -> 'target') = 'number' and (payload ->> 'target')::numeric > 0
    and (payload ->> 'stop')::numeric <> (payload ->> 'entry')::numeric
    and payload ? 'invalidation'
    and jsonb_typeof(payload -> 'risk_pct') = 'number'
    and (payload ->> 'risk_pct')::numeric > 0 and (payload ->> 'risk_pct')::numeric <= 5), false))
);
-- one brief per market, session date and run: a second dispatch of the same run writes nothing (idempotent, no double
-- cost), while gold and crypto still get both their Asia-open and their US-open brief on the same session date
-- (strategist rules §1). Ad hoc briefs are not limited.
create unique index if not exists inv_briefs_one_per_run on public.inv_briefs (user_id, market, session_date, run)
  where kind = 'brief' and run <> 'adhoc';
create index if not exists inv_briefs_new_idx on public.inv_briefs (user_id, created_at desc) where seen_at is null;

alter table public.inv_briefs enable row level security;
revoke all on public.inv_briefs from public, anon, authenticated;
grant select, delete             on public.inv_briefs to authenticated;
grant update (seen_at)           on public.inv_briefs to authenticated;   -- the owner can only mark seen
grant select (id, user_id, market, kind, session_date, run, created_at) on public.inv_briefs to inv_brief_writer;
grant insert (user_id, market, kind, session_date, run, title, payload, source, model) on public.inv_briefs to inv_brief_writer;

-- what the strategist job reads: market data, and the owner's symbols with average cost (for "your position is +6%")
grant usage on schema public to inv_brief_writer;
grant select (user_id) on public.inv_owner to inv_brief_writer;
grant select (user_id, market, symbol, quote_code, unit, currency, avg_cost) on public.inv_holdings to inv_brief_writer;
grant select on public.inv_prices, public.inv_sync_status to inv_brief_writer;

-- Owner policies (one per command, owner-only as in 001)
drop policy if exists inv_briefs_select_owner on public.inv_briefs;
drop policy if exists inv_briefs_update_owner on public.inv_briefs;
drop policy if exists inv_briefs_delete_owner on public.inv_briefs;
create policy inv_briefs_select_owner on public.inv_briefs for select to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_briefs_update_owner on public.inv_briefs for update to authenticated
  using      (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())))
  with check (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));
create policy inv_briefs_delete_owner on public.inv_briefs for delete to authenticated
  using (user_id = (select auth.uid()) and exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

-- Writer policies: only for the owner, only new rows, never already seen
drop policy if exists inv_briefs_select_writer on public.inv_briefs;
drop policy if exists inv_briefs_insert_writer on public.inv_briefs;
create policy inv_briefs_select_writer on public.inv_briefs for select to inv_brief_writer
  using (user_id in (select o.user_id from public.inv_owner o));
create policy inv_briefs_insert_writer on public.inv_briefs for insert to inv_brief_writer
  with check (user_id in (select o.user_id from public.inv_owner o) and seen_at is null);

drop policy if exists inv_owner_select_brief on public.inv_owner;
create policy inv_owner_select_brief on public.inv_owner for select to inv_brief_writer using (true);
drop policy if exists inv_holdings_select_brief on public.inv_holdings;
create policy inv_holdings_select_brief on public.inv_holdings for select to inv_brief_writer
  using (user_id in (select o.user_id from public.inv_owner o));
drop policy if exists inv_prices_select_brief on public.inv_prices;
create policy inv_prices_select_brief on public.inv_prices for select to inv_brief_writer using (true);
drop policy if exists inv_sync_select_brief on public.inv_sync_status;
create policy inv_sync_select_brief on public.inv_sync_status for select to inv_brief_writer using (true);

-- the daily bars (006), if that file has run first; 006 grants the same when it runs after this one
do $$
begin
  if to_regclass('public.inv_price_daily') is not null then
    grant select on public.inv_price_daily to inv_brief_writer;
    drop policy if exists inv_daily_select_brief on public.inv_price_daily;
    create policy inv_daily_select_brief on public.inv_price_daily for select to inv_brief_writer using (true);
  end if;
end $$;

commit;

notify pgrst, 'reload schema';

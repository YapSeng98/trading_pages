-- 3D Investment Office · 007 check. READ-ONLY, one row (the Supabase CLI shows only the last result).
-- Expected values on the right; after the undo: tables 0, functions 0. The journal fingerprint (run pack's
-- invest-run-journal.sql) must be identical before and after 007.
select
  (select count(*) from pg_tables where schemaname = 'public'
    and tablename in ('inv_limits', 'inv_watchlist', 'inv_trades'))                                     as tables,          -- 3
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public'
    and tablename in ('inv_limits', 'inv_watchlist', 'inv_trades'))                                     as rls_on,          -- true
  case when to_regclass('public.inv_limits') is null then null else (xpath('/row/c/text()', query_to_xml(
    'select string_agg(market || ''='' || max_symbols, '','' order by market) as c from public.inv_limits',
    false, true, '')))[1]::text end                                                                      as caps,            -- null: no caps seeded since 2026-12-15 (null after the undo too)
  (select count(*) from pg_policies where schemaname = 'public'
    and tablename in ('inv_limits', 'inv_watchlist', 'inv_trades'))                                     as policies,        -- 12 (13 with 005)
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name in ('inv_limits', 'inv_watchlist', 'inv_trades') and grantee in ('anon', 'PUBLIC'))  as anon_grants,     -- 0
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'
    and p.proname in ('inv_close_trade', 'inv_link_mt5', 'inv_watch_cap'))                              as functions,       -- 3
  (select bool_and(not p.prosecdef) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('inv_close_trade', 'inv_link_mt5', 'inv_watch_cap'))   as all_invoker,     -- true
  (select string_agg(r, ',' order by r) from unnest(array['anon', 'authenticated', 'service_role']) r
    where has_function_privilege(r, to_regprocedure('public.inv_close_trade(uuid, numeric, timestamptz, numeric, numeric, numeric, numeric, date, numeric, numeric)'), 'execute')) as close_callers, -- authenticated (null after the undo)
  (select string_agg(column_name, ',' order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'inv_trades' and grantee = 'inv_price_writer')       as writer_trade_cols, -- closed_at,market,symbol,user_id
  (select count(*) from information_schema.triggers where event_object_schema = 'public'
    and event_object_table like 'pnl\_%')                                                               as journal_triggers; -- 0

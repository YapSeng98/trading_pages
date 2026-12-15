-- 3D Investment Office · 002 check. READ-ONLY. Expect the values below after 002; after its undo expect role 0, policies 0.

-- Expect: 1 row: inv_price_writer, login true, super false, bypassrls false, createrole false, connlimit 3
select rolname, rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolconnlimit
  from pg_roles where rolname = 'inv_price_writer';

-- Expect: 11 (writer policies)
select count(*) as writer_policies from pg_policies
 where schemaname = 'public' and tablename like 'inv\_%' and 'inv_price_writer' = any (roles);

-- Expect: inv_prices, inv_snapshots, inv_sync_status each INSERT,SELECT,UPDATE (no DELETE, nothing on pnl_*)
select table_name, string_agg(privilege_type, ',' order by privilege_type) as privs
  from information_schema.role_table_grants
 where table_schema = 'public' and grantee = 'inv_price_writer' group by 1 order by 1;

-- Expect SELECT on inv_holdings: account, avg_cost, currency, market, quote_code, shares, symbol, unit, user_id (never note,
-- id, created_at, updated_at); and user_id on inv_owner
select table_name, column_name, privilege_type from information_schema.column_privileges
 where table_schema = 'public' and grantee = 'inv_price_writer' and table_name in ('inv_holdings', 'inv_owner')
 order by 1, 2;

-- Expect: false, false (the web API's login role cannot become this role)
select pg_has_role('authenticator', 'inv_price_writer', 'member') as api_can_switch,
       has_table_privilege('inv_price_writer', 'public.pnl_trades', 'select') as reads_journal;
-- (if pnl_trades does not exist the second column errors: then check with any pnl_ table from 000 section 3)

-- From the Mac, through the pooler, as the job will connect (the run pack's post-check; prints no secret):
--   psql "$INV_DB_URL" -Atc "select current_user, (select count(*) from public.inv_prices) >= 0"
--   expect: inv_price_writer|t
--   psql "$INV_DB_URL" -Atc "select note from public.inv_holdings limit 1"     expect: ERROR permission denied

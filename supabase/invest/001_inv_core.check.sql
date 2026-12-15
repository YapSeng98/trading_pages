-- 3D Investment Office · 001 check. READ-ONLY. Run after 001 (expect the values below) and after its undo
-- (expect: tables 0, policies 0, function 0). Compare section 3 of 000_preflight.sql with the "before" file: identical.

-- Expect: 5
select count(*) as inv_tables from pg_tables
 where schemaname = 'public' and tablename in ('inv_owner', 'inv_holdings', 'inv_prices', 'inv_sync_status', 'inv_snapshots');

-- Expect: true (row level security on for every inv_ table)
select coalesce(bool_and(rowsecurity), false) as rls_on from pg_tables where schemaname = 'public' and tablename like 'inv\_%';

-- Expect: 8 after 001 only; 19 after 002 (11 writer policies); 24 after 003 (5 news policies)
select count(*) as inv_policies from pg_policies where schemaname = 'public' and tablename like 'inv\_%';

-- Expect: 0 rows (anon and PUBLIC hold nothing on inv_ tables)
select table_name, grantee, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and table_name like 'inv\_%' and grantee in ('anon', 'PUBLIC');

-- Expect exactly: inv_holdings DELETE,INSERT,SELECT,UPDATE · inv_owner SELECT · inv_prices SELECT · inv_snapshots SELECT
-- · inv_sync_status SELECT
select table_name, string_agg(privilege_type, ',' order by privilege_type) as privs
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name like 'inv\_%' and grantee = 'authenticated'
 group by 1 order by 1;

-- Expect: false, false, false, false (the trigger function is callable by no API role)
select has_function_privilege('anon',          'public.inv_touch_updated_at()', 'execute') as anon_exec,
       has_function_privilege('authenticated', 'public.inv_touch_updated_at()', 'execute') as auth_exec,
       has_function_privilege('service_role',  'public.inv_touch_updated_at()', 'execute') as service_exec,
       has_function_privilege('public',        'public.inv_touch_updated_at()', 'execute') as public_exec;

-- Expect: 1 (the updated_at trigger) and 0 triggers on any pnl_ table
select count(*) filter (where event_object_table = 'inv_holdings') as inv_trigger,
       count(*) filter (where event_object_table like 'pnl\_%')     as pnl_triggers
  from information_schema.triggers where event_object_schema = 'public';

-- Expect: 0 (empty until the owner types holdings; 0 or 1 in inv_owner after 004)
select (select count(*) from public.inv_holdings) as holdings, (select count(*) from public.inv_prices) as prices;

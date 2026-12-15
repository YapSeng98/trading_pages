-- 3D Investment Office · 009 check. READ-ONLY, one row (the Supabase CLI shows only the last result).
-- Expected values on the right; after the undo: functions 0, log_table 0, writer_exec 0.
select
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('inv_take_calls', 'inv_price_now_allow', 'inv_store_price')) as functions,    -- 3
  (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('inv_take_calls', 'inv_price_now_allow', 'inv_store_price') and p.prosecdef) as definer, -- 0 (invoker)
  (select count(*) from pg_tables where schemaname = 'public' and tablename = 'inv_price_now_calls')      as log_table,       -- 1
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public' and tablename = 'inv_price_now_calls') as rls_on, -- true
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'inv_price_now_calls')    as policies,        -- 0
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name = 'inv_price_now_calls' and grantee in ('anon', 'authenticated', 'PUBLIC'))            as open_grants,     -- 0
  (select count(*) from information_schema.routine_privileges where routine_schema = 'public'
    and routine_name in ('inv_take_calls', 'inv_price_now_allow', 'inv_store_price') and grantee in ('anon', 'authenticated', 'PUBLIC')) as open_exec, -- 0
  (select string_agg(routine_name, ',' order by routine_name) from information_schema.routine_privileges where routine_schema = 'public'
    and routine_name in ('inv_take_calls', 'inv_price_now_allow', 'inv_store_price') and grantee = 'inv_price_writer') as writer_exec; -- inv_take_calls

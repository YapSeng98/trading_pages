-- 3D Investment Office · 006 check. READ-ONLY, one row (the Supabase CLI shows only the last result).
-- Expected values on the right; after the undo: daily_table 0, daily_policies 0.
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename = 'inv_price_daily')         as daily_table,    -- 1
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'inv_price_daily')      as rls_on,         -- true
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'inv_price_daily')       as daily_policies, -- 4 (5 with 005)
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name = 'inv_price_daily' and grantee in ('anon', 'PUBLIC'))                               as anon_grants,    -- 0
  (select string_agg(grantee || ':' || p, ' ' order by grantee) from (
     select grantee, string_agg(privilege_type, ',' order by privilege_type) p
       from information_schema.role_table_grants where table_schema = 'public' and table_name = 'inv_price_daily'
        and grantee in ('authenticated', 'inv_price_writer', 'inv_brief_writer') group by 1) g)           as grants,
     -- authenticated:SELECT inv_price_writer:INSERT,SELECT,UPDATE   (+ inv_brief_writer:SELECT with 005)
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name = 'inv_price_daily' and privilege_type = 'DELETE'
    and grantee in ('authenticated', 'inv_price_writer', 'inv_brief_writer'))                           as deletes;        -- 0

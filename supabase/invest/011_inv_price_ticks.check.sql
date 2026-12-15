-- 3D Investment Office · 011 check. READ-ONLY, one row. Expected on the right; after the undo: tables 0.
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename = 'inv_price_ticks')                  as tables,      -- 1
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public' and tablename = 'inv_price_ticks')    as rls_on,      -- true
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'inv_price_ticks')               as policies,    -- 4
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name = 'inv_price_ticks' and grantee in ('anon', 'PUBLIC'))                                         as anon_grants, -- 0
  (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'inv_price_ticks' and grantee = 'inv_price_writer')            as writer,      -- DELETE,INSERT,SELECT
  (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'inv_price_ticks' and grantee = 'authenticated')               as owner_read;  -- SELECT

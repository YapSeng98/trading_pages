-- 3D Investment Office · 008 check. READ-ONLY, one row. Expected values on the right; after the undo: tables 0.
select
  (select count(*) from pg_tables where schemaname = 'public'
    and tablename in ('inv_symbol_dir', 'inv_symbol_alias', 'inv_symbol_status'))                       as tables,       -- 3
  (select bool_and(rowsecurity) from pg_tables where schemaname = 'public'
    and tablename in ('inv_symbol_dir', 'inv_symbol_alias', 'inv_symbol_status'))                       as rls_on,       -- true
  (select count(*) from pg_policies where schemaname = 'public'
    and tablename in ('inv_symbol_dir', 'inv_symbol_alias', 'inv_symbol_status'))                       as policies,     -- 14
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name in ('inv_symbol_dir', 'inv_symbol_alias', 'inv_symbol_status')
    and grantee in ('anon', 'PUBLIC'))                                                                  as anon_grants,  -- 0
  (select string_agg(table_name || ':' || p, ' ' order by table_name) from (
     select table_name, string_agg(privilege_type, ',' order by privilege_type) p
       from information_schema.role_table_grants where table_schema = 'public' and grantee = 'authenticated'
        and table_name in ('inv_symbol_dir', 'inv_symbol_alias', 'inv_symbol_status') group by 1) a)    as owner_grants,
     -- inv_symbol_alias:DELETE,INSERT,SELECT,UPDATE inv_symbol_dir:SELECT inv_symbol_status:SELECT
  (select string_agg(table_name || ':' || p, ' ' order by table_name) from (
     select table_name, string_agg(privilege_type, ',' order by privilege_type) p
       from information_schema.role_table_grants where table_schema = 'public' and grantee = 'inv_price_writer'
        and table_name in ('inv_symbol_dir', 'inv_symbol_alias', 'inv_symbol_status') group by 1) w)    as writer_grants;
     -- inv_symbol_alias:SELECT inv_symbol_dir:DELETE,INSERT,SELECT,UPDATE inv_symbol_status:INSERT,SELECT,UPDATE

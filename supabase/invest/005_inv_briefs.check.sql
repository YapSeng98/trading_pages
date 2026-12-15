-- 3D Investment Office · 005 check. READ-ONLY, one row (the Supabase CLI shows only the last result).
-- Expected values on the right; after the undo: briefs_table 0, brief_role null, brief_policies 0.
select
  (select count(*) from pg_tables where schemaname = 'public' and tablename = 'inv_briefs')              as briefs_table,   -- 1
  (select rowsecurity from pg_tables where schemaname = 'public' and tablename = 'inv_briefs')           as rls_on,         -- true
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'inv_briefs')            as briefs_policies,-- 5
  (select count(*) from pg_policies where schemaname = 'public' and 'inv_brief_writer' = any (roles))    as brief_policies, -- 6 (7 with 006)
  (select count(*) from information_schema.role_table_grants where table_schema = 'public'
    and table_name = 'inv_briefs' and grantee in ('anon', 'PUBLIC'))                                    as anon_grants,    -- 0
  (select string_agg(privilege_type, ',' order by privilege_type) from information_schema.role_table_grants
    where table_schema = 'public' and table_name = 'inv_briefs' and grantee = 'authenticated')          as auth_table,     -- DELETE,SELECT
  (select string_agg(column_name, ',' order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'inv_briefs' and grantee = 'authenticated'
      and privilege_type = 'UPDATE')                                                                    as auth_update,    -- seen_at
  (select format('%s/%s/%s/%s', rolcanlogin, rolsuper, rolbypassrls, rolconnlimit)
     from pg_roles where rolname = 'inv_brief_writer')                                                  as brief_role,     -- t/f/f/2
  (select string_agg(table_name || ':' || p, ' ' order by table_name) from (
     select table_name, string_agg(privilege_type, ',' order by privilege_type) p
       from information_schema.role_table_grants where table_schema = 'public'
        and grantee = 'inv_brief_writer' group by 1) w)                                                 as brief_tables,   -- inv_prices:SELECT inv_sync_status:SELECT (inv_price_daily:SELECT first, with 006)
  (select string_agg(column_name, ',' order by column_name) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'inv_holdings' and grantee = 'inv_brief_writer')     as brief_holding_cols, -- avg_cost,currency,market,quote_code,symbol,unit,user_id
  (select string_agg(distinct privilege_type, ',' order by privilege_type) from information_schema.column_privileges
    where table_schema = 'public' and table_name = 'inv_briefs' and grantee = 'inv_brief_writer')       as brief_on_briefs,-- INSERT,SELECT
  (exists (select 1 from pg_roles where rolname = 'inv_brief_writer') and pg_has_role('authenticator', 'inv_brief_writer', 'member'))                                            as api_can_switch; -- false

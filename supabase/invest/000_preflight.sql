-- 3D Investment Office · pre-flight. READ-ONLY: changes nothing. Run before 001 and save the output once
-- (save-once file "before-000.txt"); run it again after each step and compare.
-- psql "$TRADING_DB_URL" -v owner_id=<uuid shown on the office page> -f 000_preflight.sql
-- Design: .claude/team/review/invest-office-design.md. Written 2026-12-10, NOT RUN.

-- 1. Right project. Expect: postgres, and the API schema list from the dashboard.
select current_database() as db, current_setting('server_version') as pg;

-- 2. Nothing of ours exists yet. Expect 0, 0, 0 before 001 (after 001: 5 tables, 1 function; after 002: 1 role).
select count(*) as inv_tables   from pg_tables where schemaname = 'public' and tablename like 'inv\_%';
select count(*) as inv_role     from pg_roles  where rolname = 'inv_price_writer';
select count(*) as inv_function from pg_proc   where proname like 'inv\_%';

-- 3. The journal's objects (shared project): must be identical before and after every step.
select tablename, rowsecurity from pg_tables where schemaname = 'public' order by 1;
select tablename, policyname, cmd, roles::text, qual, with_check
  from pg_policies where schemaname = 'public' and tablename not like 'inv\_%' order by 1, 2;
select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) as privs
  from information_schema.role_table_grants
 where table_schema = 'public' and table_name like 'pnl\_%' group by 1, 2 order by 1, 2;
select c.relname as journal_table,
       (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from public.%I', c.relname), false, true, '')))[1]::text::bigint as row_count
  from pg_class c join pg_namespace s on s.oid = c.relnamespace
 where s.nspname = 'public' and c.relkind = 'r' and c.relname like 'pnl\_%' order by 1;

-- 4. Triggers on the journal's tables (expect none; ours never adds any there).
select event_object_table, trigger_name from information_schema.triggers
 where event_object_schema = 'public' and event_object_table like 'pnl\_%';

-- 5. The owner's account exists. Expect: true (prints no e-mail).
select exists (select 1 from auth.users where id = :'owner_id'::uuid) as owner_exists;

-- 6. What new tables get by default in public (informational: 001 revokes and grants explicitly either way).
select pg_get_userbyid(defaclrole) as for_role, defaclobjtype as kind, defaclacl::text as acl
  from pg_default_acl where defaclnamespace = 'public'::regnamespace order by 1, 2;

-- 7. gen_random_uuid() is there (core since Postgres 13). Expect: true.
select exists (select 1 from pg_proc where proname = 'gen_random_uuid') as has_uuid;

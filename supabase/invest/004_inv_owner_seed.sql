-- 3D Investment Office · 004 make the owner's account the office owner. Needs 001. psql only (uses a psql variable).
-- The id is never written in this public file. Get it from the office page: after the owner signs in, it says
-- "This account is not the office owner yet" and shows the account id (a uuid, not the e-mail).
--   psql "$TRADING_DB_URL" -v owner_id=<uuid> -f 004_inv_owner_seed.sql
-- Safe to run twice with the same id. An unknown id, or a second owner, raises and rolls back: STOP and report.
-- Undo: 004_inv_owner_seed.undo.sql. Written 2026-12-10, NOT RUN.
\set ON_ERROR_STOP on

begin;
set local lock_timeout = '5s';
select set_config('inv.owner_id', :'owner_id', true) is not null as id_set;

do $$
declare v uuid := current_setting('inv.owner_id')::uuid;
begin
  if not exists (select 1 from auth.users where id = v) then
    raise exception 'no account with that id: stop';
  end if;
  insert into public.inv_owner (user_id) values (v) on conflict (user_id) do nothing;  -- a 2nd owner fails here
  if (select count(*) from public.inv_owner) <> 1 or not exists (select 1 from public.inv_owner where user_id = v) then
    raise exception 'inv_owner is not exactly this one account: stop';
  end if;
end $$;

commit;
-- Post-check (expect 1): select count(*) from public.inv_owner;

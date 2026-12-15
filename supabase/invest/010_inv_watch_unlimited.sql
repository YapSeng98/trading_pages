-- 3D Investment Office · 010 no limit on how many MY or SG stocks the owner watches or holds (owner, 2026-12-15:
-- "don't limit how much MY stock I can add"). Design: review/invest-unlimited-my.md.
-- How: deletes the MY and SG rows of inv_limits (007). 007's cap trigger allows any number for a market without a row,
-- so the mechanism stays for later, and a cap comes back by re-inserting one row (the undo).
-- The free call limits are handled by the price job instead: every symbol is priced, more symbols mean less frequent
-- updates (rotation), and every price shows its time.
-- Works whether or not 007 has run (if inv_limits doesn't exist yet, nothing to do; 007 itself no longer seeds caps).
-- Safe to run twice. Undo: 010_inv_watch_unlimited.undo.sql. Check: 010_inv_watch_unlimited.check.sql.
-- Written 2026-12-15, NOT RUN.

begin;
set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.inv_limits') is not null then
    delete from public.inv_limits where market in ('MY', 'SG');
  end if;
end $$;

commit;

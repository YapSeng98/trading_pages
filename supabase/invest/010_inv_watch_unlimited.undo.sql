-- 3D Investment Office · 010 UNDO: puts the old caps back (MY 8, SG 4). Existing watch rows over a cap stay; only new
-- adds over it are refused. Safe to run twice. Written 2026-12-15, NOT RUN.
begin;
set local lock_timeout = '5s';
do $$
begin
  if to_regclass('public.inv_limits') is not null then
    insert into public.inv_limits (market, max_symbols, reason) values
      ('MY', 8, 'EODHD free plan: 20 calls a day, 2 per ticker'),
      ('SG', 4, 'Marketstack free plan: 100 calls a month')
    on conflict (market) do nothing;
  end if;
end $$;
commit;

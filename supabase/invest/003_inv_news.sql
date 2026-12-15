-- 3D Investment Office · 003 OPTIONAL news cache (build step 3, not needed for step 1). Headlines with links only;
-- the "summarise news" LLM call is a later design (its key must never be in the page).
-- Needs 001 and 002. Safe to run twice. Undo: 003_inv_news.undo.sql. Written 2026-12-10, NOT RUN.
-- FX needs no table of its own: FX pairs are rows in inv_prices with market = 'FX'.

begin;
set local lock_timeout = '5s';

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'inv_price_writer') then
    raise exception '002_inv_price_writer.sql has not been run: stop';
  end if;
end $$;

create table if not exists public.inv_news (
  id           text primary key,                -- hash of the url, made by the job
  market       text,                            -- null = general
  symbol       text,                            -- null = the whole market
  title        text not null,
  url          text not null,
  source       text not null,
  published_at timestamptz,
  fetched_at   timestamptz not null default now(),
  constraint inv_news_id_chk     check (char_length(id) between 8 and 64),
  constraint inv_news_market_chk check (market is null or market in ('US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX')),
  constraint inv_news_symbol_chk check (symbol is null or symbol ~ '^[A-Z0-9][A-Z0-9./_-]{0,19}$'),
  constraint inv_news_title_chk  check (char_length(title) between 1 and 300),
  constraint inv_news_url_chk    check (url ~ '^https://' and char_length(url) <= 600),
  constraint inv_news_source_chk check (char_length(source) between 1 and 60)
);
create index if not exists inv_news_published_idx on public.inv_news (published_at desc);

alter table public.inv_news enable row level security;
revoke all on public.inv_news from public, anon, authenticated;
grant select on public.inv_news to authenticated;
grant select, insert, update, delete on public.inv_news to inv_price_writer;

drop policy if exists inv_news_select_owner on public.inv_news;
create policy inv_news_select_owner on public.inv_news for select to authenticated
  using (exists (select 1 from public.inv_owner o where o.user_id = (select auth.uid())));

drop policy if exists inv_news_select_writer on public.inv_news;
drop policy if exists inv_news_insert_writer on public.inv_news;
drop policy if exists inv_news_update_writer on public.inv_news;
drop policy if exists inv_news_delete_writer on public.inv_news;
create policy inv_news_select_writer on public.inv_news for select to inv_price_writer using (true);
create policy inv_news_insert_writer on public.inv_news for insert to inv_price_writer with check (true);
create policy inv_news_update_writer on public.inv_news for update to inv_price_writer using (true) with check (true);
-- the job may prune only old headlines
create policy inv_news_delete_writer on public.inv_news for delete to inv_price_writer
  using (fetched_at < now() - interval '14 days');

commit;

notify pgrst, 'reload schema';
-- Check: inv_news exists with RLS on; 5 inv_news policies; anon holds nothing; authenticated has SELECT only.

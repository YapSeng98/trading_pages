// Shared test database: PGlite (the Architect's scratch copy) with a Supabase-like stub and the real 001, 002, 004, 005, 006,
// one owner, made-up holdings, prices and seeded daily bars. Made-up data only.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const PGLITE = process.env.PGLITE || '/tmp/arch-pglite-pkg/node_modules/@electric-sql/pglite/dist/index.js';
export const A = '11111111-1111-1111-1111-111111111111';
// seeded walk; kind: up | down | flat; last: 'breakout' | 'breakdown' | null. Dates: weekdays (or every day for crypto) ending at `end`.
export function seededBars(seed, n, kind, last, end, everyDay) {
  let a = seed >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const dates = []; let t = Date.parse(end + 'T12:00:00Z');
  while (dates.length < n) { const d = new Date(t); if (everyDay || (d.getUTCDay() !== 0 && d.getUTCDay() !== 6)) dates.unshift(d.toISOString().slice(0, 10)); t -= 864e5; }
  const drift = kind === 'up' ? 0.002 : kind === 'down' ? -0.002 : 0, bars = []; let p = 100;
  for (let i = 0; i < n; i++) {
    const o = p; p = Math.max(1, p * (1 + drift + (rnd() - 0.5) * 0.02));
    if (i === n - 1 && last) { const w = bars.slice(-20); p = last === 'breakout' ? Math.max(...w.map((b) => b.h)) * 1.012 : Math.min(...w.map((b) => b.l)) * 0.988; }
    bars.push({ d: dates[i], o, h: Math.max(o, p) * (1 + rnd() * 0.004), l: Math.min(o, p) * (1 - rnd() * 0.004), c: p, v: 1000 + Math.round(rnd() * 500) });
  }
  return bars;
}
export async function makeDb() {
  if (!fs.existsSync(PGLITE)) throw new Error('PGlite not found at ' + PGLITE);
  const { PGlite } = await import(pathToFileURL(PGLITE).href);
  const pg = new PGlite();
  await pg.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role authenticator login noinherit;
    grant anon, authenticated, service_role to authenticator; create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to public; grant usage on schema public to anon, authenticated, service_role;
    insert into auth.users values ('${A}');`);
  for (const f of ['001_inv_core.sql', '002_inv_price_writer.sql', '005_inv_briefs.sql', '006_inv_price_daily.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_owner (user_id) values ('${A}');`);
  const db = { query: async (q, p) => { const r = await pg.query(q, p || []); return { rows: r.rows, affectedRows: r.affectedRows, rowCount: r.affectedRows }; } };
  return { pg, db };
}
// The Strategist's test world for Mon 14 Dec 2026, 09:10 SGT (Asia open): bars end at the last completed sessions.
export const NOW = Date.parse('2026-12-14T09:30:00+08:00');   // the Asia brief is due from 09:25 (open + MY's 15 min + 10; data fix 4)
export async function seedStrategist(pg) {
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
    ('${A}', 'MY', 'MAYBANK', '1155', 1000, 'unit', 9.80, 'MYR'), ('${A}', 'SG', 'D05', null, 200, 'unit', 38.00, 'SGD'), ('${A}', 'CRYPTO', 'BTC', null, 0.12345678, 'unit', 60000, 'USD');`);
  const set = [['SG', 'ES3', 11, 'flat', null, '2026-12-11', false, 'SGD', 'SRC_SG'], ['SG', 'D05', 12, 'up', null, '2026-12-11', false, 'SGD', 'SRC_SG'], ['MY', 'KLCI', 13, 'up', null, '2026-12-11', false, 'MYR', 'SRC_MY'],
    ['MY', 'MAYBANK', 14, 'down', null, '2026-12-11', false, 'MYR', 'SRC_MY'], ['GOLD', 'XAU', 15, 'up', 'breakout', '2026-12-11', false, 'USD', 'SRC_GOLD'], ['CRYPTO', 'BTC', 21, 'flat', 'breakdown', '2026-12-13', true, 'USD', 'SRC_CRYPTO'],
    ['CRYPTO', 'ETH', 16, 'up', 'breakout', '2026-12-13', true, 'USD', 'SRC_CRYPTO']];
  const bars = [], prices = [];
  for (const [m, s, seed, kind, last, end, every, cur, src] of set) {
    const b = seededBars(seed, 260, kind, last, end, every);
    b.forEach((x) => bars.push({ market: m, symbol: s, bar_date: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: m === 'GOLD' ? null : x.v, currency: cur, unit: m === 'GOLD' ? 'oz' : 'unit', source: src }));
    const lc = b[b.length - 1].c;
    prices.push({ market: m, symbol: s, price: lc, prev_close: b[b.length - 2].c, currency: cur, unit: m === 'GOLD' ? 'oz' : 'unit', as_of: new Date(NOW - 5 * 60e3).toISOString(), source: src, delayed_by: 0 });
  }
  await pg.query(`insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, volume, currency, unit, source)
    select * from jsonb_to_recordset($1::jsonb) as x(market text, symbol text, bar_date date, open numeric, high numeric, low numeric, close numeric, volume numeric, currency text, unit text, source text)`, [JSON.stringify(bars)]);
  await pg.query(`insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, source, delayed_by)
    select * from jsonb_to_recordset($1::jsonb) as x(market text, symbol text, price numeric, prev_close numeric, currency text, unit text, as_of timestamptz, source text, delayed_by int)`, [JSON.stringify(prices)]);
}

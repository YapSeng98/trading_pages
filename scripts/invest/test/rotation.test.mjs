// No cap on MY and SG stocks (review/invest-unlimited-my.md): every stock is priced, the pace drops as the list grows. MY's
// end of day takes what EODHD's 18 a day leave after gold and KLCI, held first then the oldest price; SG takes an even share
// of Marketstack's month. PGlite; made-up answers.
//   node --test --test-concurrency=1 scripts/invest/test/rotation.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, A, makeDb } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const ENV = { INV_SRC_EODHD_KEY: 'k', INV_SRC_FINNHUB_KEY: 'k', INV_SRC_MARKETSTACK_KEY: 'k' };
const bar = (d, c) => ({ date: d, open: c, high: c, low: c, close: c, volume: 1 });

async function world(rows) {
  const { pg, db } = await makeDb();
  await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '009_inv_price_now.sql'), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ${rows};`);
  const w = { pg, db, my: [] };
  w.fetch = async (u) => { const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes('/api/eod/') && u.includes('KLSE')) { w.my.push(decodeURIComponent(u.split('/api/eod/')[1].split('?')[0])); return J([bar(w.yday, 1), bar(w.day, 1.1)]); }
    if (u.includes('/api/eod/XAUUSD.FOREX')) { w.goldBars = (w.goldBars || 0) + 1; return J([bar(w.yday, 3990), bar(w.day, 4000)]); }   // gold's one daily bar
    if (u.includes('api.gold-api.com')) return J({ price: 4001, updatedAt: new Date(w.now - 60000).toISOString() });                      // gold's price: keyless
    if (u.includes('marketstack.com')) { const s = new URL(u).searchParams.get('symbols'); (w.sg = w.sg || []).push(s); return J({ data: [{ date: w.day + 'T00:00:00+0000', close: 2, open: 2, high: 2, low: 2, volume: 1, price_currency: 'SGD' }] }); }
    return J([]); };
  w.run = (iso, yday, day) => { w.now = Date.parse(iso); w.yday = yday; w.day = day; return core.run({ db, cal: CAL, env: ENV, now: w.now, fetch: w.fetch }); };
  w.count = async () => ((await pg.query(`select calls_count from public.inv_sync_status where source = 'EODHD'`)).rows[0] || {}).calls_count;
  return w;
}
const myRows = (n) => Array.from({ length: n }, (_, i) => `('${A}', 'MY', 'S${String(i).padStart(2, '0')}', '${7000 + i}', ${i < 10 ? 100 : 0}, 'unit', 1, 'MYR')`).join(', ');

test('RT-1: 20 MY stocks: each evening prices what fits after gold (held first, then the oldest); the next evening the rest; never over 18', async () => {
  const w = await world(myRows(20));
  const c1 = await w.run('2026-12-15T20:50:00+08:00', '2026-12-14', '2026-12-15');
  const first = [...w.my];
  assert.equal(c1.rotation.SRC_MY, '17 of 20', '18 - gold\'s one daily bar (its price comes from gold-api.com, keyless): one more MY stock than before');
  assert.equal(w.goldBars, 1, 'the bar: one EODHD call a day');
  assert.ok(first.slice(0, 10).every((c) => parseInt(c, 10) < 7010), 'the 10 held first: ' + first.slice(0, 10).join(' '));
  assert.ok(await w.count() <= 18, 'never over the cap: ' + await w.count());
  w.my.length = 0;
  await w.run('2026-12-16T20:50:00+08:00', '2026-12-15', '2026-12-16');
  assert.ok(['7017.KLSE', '7018.KLSE', '7019.KLSE'].every((c) => w.my.includes(c)), 'the 3 left out yesterday are the oldest now: priced first among the unheld');
});

test('RT-2: SG takes an even share of what is left of the month per weekday, oldest first (ES3 among them)', async () => {
  const w = await world(Array.from({ length: 12 }, (_, i) => `('${A}', 'SG', 'G${String(i).padStart(2, '0')}', null, 10, 'unit', 1, 'SGD')`).join(', '));
  await w.pg.query(`insert into public.inv_sync_status (source, month_start, month_count) values ('SRC_SG', '2026-12-01', 60)`);
  const c = await w.run('2026-12-15T17:50:00+08:00', '2026-12-14', '2026-12-15');
  // 90 - 60 = 30 left; weekdays left in December from the 15th: 13 -> 2 today
  assert.deepEqual([c.rotation.SRC_SG, w.sg.length], ['2 of 13', 2]);
});

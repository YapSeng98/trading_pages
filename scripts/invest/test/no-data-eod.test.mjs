// The owner's MY stocks with no price (QA 2026-12-15, my-no-data.test.mjs): EODHD's live feed answered "NA". Here: the
// end-of-day fallback in the job and in inv-price-now (1 call each, from the shared budget), and "no data" recorded for
// every source, never a silent ok. PGlite with 008 and 009; made-up answers.
//   node --test --test-concurrency=1 scripts/invest/test/no-data-eod.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { ROOT, A, makeDb } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
const PN = await import(pathToFileURL(path.join(ROOT, 'supabase', 'functions', 'inv-price-now', 'index.ts')).href);
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const ENV = { INV_SRC_EODHD_KEY: 'eod-test', INV_SRC_FINNHUB_KEY: 'fh-test', INV_SRC_MARKETSTACK_KEY: 'ms-test' };
const NA = (code) => ({ code, timestamp: 'NA', open: 'NA', high: 'NA', low: 'NA', close: 'NA', volume: 'NA', previousClose: 'NA' });
const EOD = [{ date: '2026-12-14', open: 9.9, high: 10.1, low: 9.8, close: 10.0, volume: 1000 }, { date: '2026-12-15', open: 10.0, high: 10.3, low: 9.9, close: 10.2, volume: 1200 }];

async function world(rows) {
  const { pg, db } = await makeDb();
  for (const f of ['008_inv_symbol_codes.sql', '009_inv_price_now.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ${rows};`);
  return { pg, db, urls: [] };
}
const fetchWith = (w, eod) => async (u) => {
  w.urls.push(u.replace(/(api_token|access_key|token)=[^&]+/, '$1=KEY'));
  const J = (b) => new Response(JSON.stringify(b), { status: 200 });
  if (u.includes('/real-time/')) { const first = decodeURIComponent(u.split('/real-time/')[1].split('?')[0]), rest = (new URL(u).searchParams.get('s') || '').split(',').filter(Boolean); const all = [first, ...rest].map(NA); return J(all.length > 1 ? all : all[0]); }
  if (u.includes('/api/eod/')) return J(eod ? EOD : []);
  if (u.includes('api.gold-api.com')) return J(eod ? { name: 'Gold', price: 4010.2, symbol: 'XAU', updatedAt: '2026-12-15T12:40:00Z' } : { error: 'no price' });   // keyless
  if (u.includes('finnhub.io')) return J({ c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 });   // Finnhub's "no data"
  if (u.includes('marketstack.com')) return J({ data: [] });
  return J([]);
};
const status = async (w, src) => (await w.pg.query(`select last_ok_at, last_error from public.inv_sync_status where source = $1`, [src])).rows[0] || {};
const calls = async (w) => ((await w.pg.query(`select calls_count from public.inv_sync_status where source = 'EODHD'`)).rows[0] || {}).calls_count;

test('ND-1: MY at the evening slot: one end-of-day call per code (no live call: it is empty), the day\'s close; gold from gold-api.com, its daily bar from EODHD', async () => {
  const w = await world(`('${A}', 'MY', 'MAXIS', '6012', 1000, 'unit', 4, 'MYR'), ('${A}', 'MY', 'MAYBANK', '1155', 1000, 'unit', 9.8, 'MYR'), ('${A}', 'MY', 'SCICOM', '0099', 1000, 'unit', 0.9, 'MYR')`);
  const c = await core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-15T20:50:00+08:00'), fetch: fetchWith(w, true) });
  assert.deepEqual([c.sources.SRC_MY, c.sources.SRC_GOLD, c.goldBar, c.eod], ['ok 3', 'ok 1', 'ok 1', undefined], 'MY 3 from end of day directly; gold (the XAU benchmark) from gold-api.com; its one daily bar');
  assert.ok(!w.urls.some((u) => /real-time\/[^?]*KLSE/.test(u)), 'no live call for MY');
  assert.deepEqual(w.urls.filter((u) => u.includes('/api/eod/')).map((u) => u.split('/api/eod/')[1].split('?')[0]).sort(), ['0099.KLSE', '1155.KLSE', '6012.KLSE', 'XAUUSD.FOREX']);
  const p = (await w.pg.query(`select symbol, price::text as price, prev_close::text as prev, as_of from public.inv_prices where market = 'MY' order by symbol`)).rows;
  assert.deepEqual(p.map((r) => [r.symbol, r.price, r.prev, r.as_of.toISOString()]), [['MAXIS', '10.20000000', '10.00000000', '2026-12-15T09:00:00.000Z'],
    ['MAYBANK', '10.20000000', '10.00000000', '2026-12-15T09:00:00.000Z'], ['SCICOM', '10.20000000', '10.00000000', '2026-12-15T09:00:00.000Z']], 'today\'s close, at 17:00 MYT');
  assert.equal(await calls(w), 1 + 1 + 3 + 1, 'EODHD: the Bursa list and the index list (008, first run) + 3 MY end of day + gold\'s daily bar: one budget (gold\'s price is keyless)');
  assert.deepEqual([(await status(w, 'SRC_MY')).last_error], [null], 'priced: no error');
});

test('ND-2: no live and no end-of-day data: "no data N" in the run and as last_error, never ok; the same for US, SG and gold', async () => {
  const w = await world(`('${A}', 'MY', 'MAXIS', '6012', 1000, 'unit', 4, 'MYR'), ('${A}', 'US', 'AAPL', null, 10, 'unit', 150, 'USD'), ('${A}', 'SG', 'D05', null, 100, 'unit', 38, 'SGD')`);
  const c = await core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-15T20:50:00+08:00'), fetch: fetchWith(w, false) });
  assert.match(c.sources.SRC_MY, /^ok 0, no data 1$/);
  assert.match(c.sources.SRC_SG, /^ok 0, no data 2$/, 'D05 and the ES3 benchmark');
  assert.match(c.sources.SRC_GOLD, /^ok 0, no data 1$/, 'gold-api.com with no price: no data, never ok');
  for (const src of ['SRC_MY', 'SRC_SG', 'SRC_GOLD']) { const s = await status(w, src); assert.ok(/^no data \d+(: Marketstack not covered)?$/.test(s.last_error) && !s.last_ok_at, `${src}: ${JSON.stringify(s)}`); }
  const u = await core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-15T23:00:00+08:00'), fetch: fetchWith(w, false) });
  assert.match(u.sources.SRC_US, /^ok 0, no data 2$/, 'AAPL and SPY: Finnhub\'s zero quote is no data');
  assert.equal((await status(w, 'SRC_US')).last_error, 'no data 2');
});

test('ND-3: inv-price-now: MY is one end-of-day call (Bursa\'s live quote is empty), stored and labelled end of day; none -> a plain message', async () => {
  const w = await world(`('${A}', 'MY', 'MAXIS', '6012', 1000, 'unit', 4, 'MYR')`);
  const J = (b, st = 200) => new Response(b === undefined ? '' : JSON.stringify(b), { status: st });
  let eod = true;
  const deps = {
    now: () => Date.parse('2026-12-15T17:20:00+08:00'), env: (k) => ({ SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_ROLE_KEY: 's', SUPABASE_ANON_KEY: 'a', ...ENV })[k],
    fetch: async (u) => fetchWith(w, eod)(u),
    rest: async (u, init = {}) => {
      const url = new URL(u), p = url.pathname;
      if (p === '/auth/v1/user') return J({ id: A });
      if (p.startsWith('/rest/v1/rpc/')) { const fn = p.slice(13), args = { ...JSON.parse(init.body), ...(/take_calls|allow/.test(fn) ? { p_now: new Date(deps.now()).toISOString() } : {}) }, ks = Object.keys(args);
        const r = await w.pg.query(`select public.${fn}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`, ks.map((k) => (args[k] && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]))); return J(r.rows[0].v); }
      const t = p.slice(9), cols = url.searchParams.get('select'), vals = [], where = [];
      for (const [k, v] of url.searchParams) if (v.startsWith('eq.')) { vals.push(v.slice(3)); where.push(`${k} = $${vals.length}`); }
      try { const r = await w.pg.query(`select ${cols} from public.${t} where ${where.join(' and ')} limit 1`, vals); return J(r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])))); }
      catch (e) { return J({ message: e.message }, 404); }
    },
  };
  const ask = () => PN.handle(new Request('https://db.example.test/functions/v1/inv-price-now', { method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ market: 'MY', symbol: 'MAXIS' }) }), deps).then((r) => r.json());
  const r = await ask();
  assert.deepEqual([r.ok, r.price.price, r.price.as_of.slice(0, 19)], [true, '10.20000000', '2026-12-15T09:00:00'], JSON.stringify(r));
  assert.equal(await calls(w), 1, 'one end-of-day call, from the same budget');
  await w.pg.query(`delete from public.inv_prices`); eod = false;
  const n = await ask();
  assert.deepEqual([n.ok, n.reason, n.message], [false, 'no price', 'EODHD has no end-of-day price for this code yet: the next price run will try again.']);
});

test('ND-4: the evening close: not out at 20:45 -> kept as the last close, retried at 21:45; once in, no more calls that day', async () => {
  const w = await world(`('${A}', 'MY', 'MAXIS', '6012', 1000, 'unit', 4, 'MYR')`);
  let bars = [EOD[0]];                                                     // only Mon 14 Dec: Tue's bar is not out yet
  const f = async (u) => (u.includes('/api/eod/') && u.includes('KLSE') ? new Response(JSON.stringify(bars), { status: 200 }) : fetchWith(w, true)(u));
  const run = (iso) => core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse(iso), fetch: f });
  const n = () => w.urls.length;
  const eodCalls = async () => (await w.pg.query(`select 1`)) && 0;
  void eodCalls;
  const c1 = await run('2026-12-15T20:50:00+08:00');
  assert.match(c1.sources.SRC_MY, /^ok 1, not out yet 1$/);
  assert.deepEqual([(await status(w, 'SRC_MY')).last_error, !!(await status(w, 'SRC_MY')).last_ok_at], ['end of day not out yet 1', false], 'not done for the day');
  bars = EOD;                                                              // out by the retry
  const c2 = await run('2026-12-15T21:50:00+08:00');
  assert.equal(c2.sources.SRC_MY, 'ok 1');
  assert.equal((await w.pg.query(`select as_of from public.inv_prices where symbol = 'MAXIS'`)).rows[0].as_of.toISOString(), '2026-12-15T09:00:00.000Z', 'today\'s close');
  const before = n();
  const c3 = await run('2026-12-15T22:30:00+08:00');
  assert.equal(c3.sources.SRC_MY, 'not due');
  assert.ok(!w.urls.slice(before).some((u) => u.includes('/api/eod/') && u.includes('KLSE')), 'no more MY calls that day');
  assert.ok(!w.urls.slice(before).some((u) => u.includes('exchange-symbol-list')), 'and the Bursa list is not asked again that day (it came back short)');
});

test('ND-5: gold\'s day-change base is the bar of the trading day before the price\'s own trade date, never an older one: none yet -> no previous close', async () => {
  // Wed 16 Dec 07:00 SGT = Tue 18:00 New York: gold's trade date is Wed 16th, its base is Tue 15th's bar. The bar slot (08:30)
  // has not come: only Mon 14th's bar is stored, two days old, so no base yet (the page says it waits for today's base)
  const w = await world(`('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD')`);
  await w.pg.exec(`insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, currency, unit, source, fetched_at) values ('GOLD', 'XAU', '2026-12-14', 3990, 4000, 3980, 3995, 'USD', 'oz', 'SRC_GOLD', '2026-12-15T00:30:00Z')`);
  const c = await core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-16T07:00:00+08:00'), fetch: fetchWith(w, true) });
  const row = async () => (await w.pg.query(`select price::text as p, prev_close::text as prev from public.inv_prices where market = 'GOLD' and symbol = 'XAU-G'`)).rows[0];
  assert.deepEqual([c.sources.SRC_GOLD, c.goldBar, (await row()).prev], ['ok 2', undefined, null], 'priced, but no base two days old');
  // 08:40: the bar call brings Mon 14th and Tue 15th (made-up answer): Tue's close is the base
  const c2 = await core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-16T08:40:00+08:00'), fetch: fetchWith(w, true) });
  assert.deepEqual([c2.goldBar, (await row()).prev], ['ok 2', '10.20000000'], 'the trading day before: Tue 15th\'s bar close (10.20 in the made-up answer)');
  assert.deepEqual([core.prevWeekday('2026-12-16'), core.prevWeekday('2026-12-14'), core.prevWeekday('2026-12-19')], ['2026-12-15', '2026-12-11', '2026-12-18'], 'Monday\'s is Friday');
});

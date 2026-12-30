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

test('ND-6 (M1b): gold on its holidays and with a frozen feed: no call on 25 Dec or 1 Jan; a repeated price never gets a newer time ("no data, price unchanged" once 20 min old); Monday\'s base after the holiday; no weekend bars written or read', async () => {
  const ST = require(path.join(ROOT, 'scripts', 'invest', 'strategist-core.js'));
  const w = await world(`('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD')`);
  let gold = { price: 3636.99, at: null }, eodBars = [];
  const fetchGold = async (u) => { w.urls.push(u.replace(/(api_token|access_key|token)=[^&]+/, '$1=KEY')); const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes('api.gold-api.com')) return J({ name: 'Gold', price: gold.price, symbol: 'XAU', updatedAt: new Date(gold.at).toISOString() });
    if (u.includes('/api/eod/XAUUSD.FOREX')) return J(eodBars);
    return J([]); };
  const run = (iso) => { const now = Date.parse(iso); if (gold.at == null || gold.fresh) gold.at = now - 30000; return core.run({ db: w.db, cal: CAL, env: ENV, now, fetch: fetchGold }); };
  const row = async () => (await w.pg.query(`select price::text as p, prev_close::text as prev, as_of from public.inv_prices where market = 'GOLD' and symbol = 'XAU-G'`)).rows[0];
  const goldCalls = () => w.urls.filter((u) => u.includes('gold-api')).length;
  // 1. an open day with a frozen feed (Tue 15 Dec 2026, 14:00 SGT = 01:00 New York): first price stored; 30 min later the
  //    same price with a fresh time: kept at its first time, "no data (price unchanged)", last_ok_at not moved on
  gold = { price: 3636.99, at: null, fresh: true };
  const c1 = await run('2026-12-15T14:00:00+08:00'), first = await row();
  assert.equal(c1.sources.SRC_GOLD, 'ok 2', 'the first price: XAU-G and the XAU benchmark');
  const c2 = await run('2026-12-15T14:10:00+08:00'), ok2 = (await status(w, 'SRC_GOLD')).last_ok_at;
  assert.deepEqual([c2.sources.SRC_GOLD, (await row()).as_of.toISOString()], ['ok 2', first.as_of.toISOString()], '10 min, same price: still ok, but its time stays the first one');
  const c3 = await run('2026-12-15T14:30:00+08:00'), s3 = await status(w, 'SRC_GOLD');
  assert.match(c3.sources.SRC_GOLD, /^ok 0, no data 1 \(price unchanged since 2026-12-15 05:59 UTC\)$/, '30 min unchanged: no new data (one gold request, as in ND-2)');
  assert.equal((await row()).as_of.toISOString(), first.as_of.toISOString(), 'never a newer time for the same price');
  assert.equal(s3.last_error, 'no data 1: price unchanged', 'the status (40 characters) says why'); assert.equal(String(s3.last_ok_at), String(ok2), 'last_ok_at stays at the 14:10 run');
  gold.price = 3641.2;
  const c4 = await run('2026-12-15T14:45:00+08:00');
  assert.deepEqual([c4.sources.SRC_GOLD, (await row()).p, (await row()).as_of.toISOString()], ['ok 2', '3641.20000000', new Date(Date.parse('2026-12-15T14:45:00+08:00') - 30000).toISOString()], 'it moves again: ok, its new time');
  // 2. weekend bars: EODHD's UTC-day FOREX bars include a Sunday stub; never written (Tue 22 Dec 08:40, after the bar slot)
  eodBars = [{ date: '2026-12-18', open: 3600, high: 3620, low: 3590, close: 3610, volume: 900 }, { date: '2026-12-20', open: 3610, high: 3612, low: 3608, close: 3611, volume: 70 },
    { date: '2026-12-21', open: 3611, high: 3640, low: 3605, close: 3630, volume: 1000 }];
  gold.price = 3633.1;
  const c6 = await run('2026-12-22T08:40:00+08:00');
  const days = async () => (await w.pg.query(`select bar_date::text as d from public.inv_price_daily where market = 'GOLD' order by 1`)).rows.map((r) => r.d);
  assert.deepEqual([c6.goldBar, await days()], ['ok 3', ['2026-12-18', '2026-12-21']], 'the Sunday 20 Dec stub is not stored');
  assert.deepEqual([core.goodBar({ market: 'GOLD', bar_date: '2026-12-19', open: 1, high: 1, low: 1, close: 1 }), core.goodBar({ market: 'CRYPTO', bar_date: '2026-12-19', open: 1, high: 1, low: 1, close: 1 })], [false, true], 'gold only: coins trade every day');
  // 3. holidays: Fri 25 Dec 2026 (10:00 SGT = Thu 21:00 New York, trade date Fri 25; 23:00 SGT = Fri 10:00) and Fri 1 Jan 2027:
  //    no gold-api call, the stored price untouched
  const before = await row(), callsBefore = goldCalls();
  for (const t of ['2026-12-25T10:00:00+08:00', '2026-12-25T23:00:00+08:00', '2027-01-01T10:00:00+08:00']) {
    const c = await run(t);
    assert.equal(c.sources.SRC_GOLD, 'market closed', t);
  }
  assert.deepEqual([goldCalls() - callsBefore, (await row()).as_of.toISOString()], [0, before.as_of.toISOString()], 'no gold call and no new price on the holidays');
  // 4. Monday 28 Dec 2026 after the Christmas holiday: the base is Thu 24 Dec's bar (Fri 25 had no session)
  await w.pg.exec(`insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, currency, unit, source, fetched_at) values ('GOLD', 'XAU', '2026-12-24', 3630, 3650, 3620, 3636.99, 'USD', 'oz', 'SRC_GOLD', '2026-12-25T00:30:00Z')`);
  gold.price = 3650.5;
  const c5 = await run('2026-12-28T10:00:00+08:00');
  assert.deepEqual([c5.sources.SRC_GOLD, (await row()).prev], ['ok 2', '3636.99000000'], 'Mon 28 Dec: the day change is since Thu 24 Dec\'s close');
  // 5. and never read: a weekend gold bar already stored is left out of the brief's bars (coins keep theirs)
  await w.pg.exec(`insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, currency, unit, source, fetched_at) values
    ('GOLD', 'XAU', '2026-12-13', 3500, 3500, 3500, 3500, 'USD', 'oz', 'SRC_GOLD', now()), ('CRYPTO', 'BTC', '2026-12-13', 90000, 90000, 90000, 90000, 'USD', 'unit', 'SRC_CRYPTO', now())`);
  const read = async (m, s) => (await w.db.query(ST.SQL.bars, [m, s])).rows.map((r) => r.d);
  assert.deepEqual([(await read('GOLD', 'XAU')).includes('2026-12-13'), (await read('CRYPTO', 'BTC')).includes('2026-12-13')], [false, true], 'the brief reads no Sunday gold bar');
});

test('ND-7 (M1b follow-up): no gold bar on a gold closed day: the 25 Dec 2026 stub of EODHD\'s UTC-day bars is never written (job, back-fill) or read (the brief)', async () => {
  const ST = require(path.join(ROOT, 'scripts', 'invest', 'strategist-core.js'));
  const w = await world(`('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD')`);
  const fetchGold = async (u) => { w.urls.push(u); const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes('api.gold-api.com')) return J({ error: 'no price' });
    if (u.includes('/api/eod/XAUUSD.FOREX')) return J([{ date: '2026-12-23', open: 3600, high: 3640, low: 3590, close: 3630, volume: 1000 },
      { date: '2026-12-24', open: 3630, high: 3650, low: 3620, close: 3636.99, volume: 600 }, { date: '2026-12-25', open: 3636.99, high: 3637, low: 3636.5, close: 3636.99, volume: 3 }]);
    return J([]); };
  // Sat 26 Dec 08:40 SGT: the bar slot (Tue-Sat 08:30) brings 23, 24 and the 25 Dec stub; gold's trade date is Sat 26 (after Fri's
  // 17:00 roll), so the stub passes the "before today" test: only the closed-day rule keeps it out
  const c = await core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-26T08:40:00+08:00'), fetch: fetchGold });
  const days = (await w.pg.query(`select bar_date::text as d from public.inv_price_daily where market = 'GOLD' order by 1`)).rows.map((r) => r.d);
  assert.deepEqual([c.goldBar, days], ['ok 3', ['2026-12-23', '2026-12-24']], 'the 25 Dec stub is not stored');
  // the back-fill writes through the same goodBar, with the calendar
  const bar = (d) => ({ market: 'GOLD', symbol: 'XAU', bar_date: d, open: 1, high: 1, low: 1, close: 1, volume: 1 });
  assert.deepEqual([core.goodBar(bar('2026-12-25'), CAL), core.goodBar(bar('2026-12-24'), CAL), core.goodBar({ ...bar('2026-12-25'), market: 'CRYPTO' }, CAL)], [false, true, true], 'goodBar: gold\'s closed day no; a gold weekday and a coin\'s 25 Dec yes');
  assert.match(fs.readFileSync(path.join(ROOT, 'scripts', 'invest', 'backfill.js'), 'utf8'), /rows\.filter\(\(x\) => core\.goodBar\(x, cal\)\)/, 'the back-fill passes its calendar to goodBar');
  // and never read: a 25 Dec gold bar already stored is left out of the brief's bars (a coin's 25 Dec bar stays)
  await w.pg.exec(`insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, currency, unit, source, fetched_at) values
    ('GOLD', 'XAU', '2026-12-25', 3636.99, 3637, 3636.5, 3636.99, 'USD', 'oz', 'SRC_GOLD', now()), ('CRYPTO', 'BTC', '2026-12-25', 90000, 90000, 90000, 90000, 'USD', 'unit', 'SRC_CRYPTO', now())`);
  const gold = (await ST.barsOf(w.db, CAL, 'GOLD', 'XAU')).map((b) => b.d), btc = (await ST.barsOf(w.db, CAL, 'CRYPTO', 'BTC')).map((b) => b.d);
  assert.deepEqual([gold, btc.includes('2026-12-25')], [['2026-12-23', '2026-12-24'], true], 'the brief reads 23 and 24 Dec for gold, oldest first');
});

test('DF-9 (data fix 9): the 08:30 gold bar slot counts as done only once the base bar is in: tried again at most hourly until 12:00 SGT, then no more calls', async () => {
  // Wed 16 Dec: gold's base is Tue 15th's bar. At 08:40 EODHD has only Mon 14th (its FOREX bar comes 2-3 h after 00:00 UTC)
  const w = await world(`('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD')`);
  let bars = [{ date: '2026-12-14', open: 3990, high: 4000, low: 3980, close: 3995, volume: 0 }];
  const fetchBars = async (u) => {
    w.urls.push(u.replace(/(api_token|access_key|token)=[^&]+/, '$1=KEY'));
    const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes('/api/eod/XAUUSD.FOREX')) return J(bars);
    if (u.includes('api.gold-api.com')) return J({ name: 'Gold', price: 4010.2, symbol: 'XAU', updatedAt: '2026-12-16T00:40:00Z' });
    return J([]);
  };
  const calls = () => w.urls.filter((u) => u.includes('/api/eod/XAUUSD.FOREX')).length;
  const prev = async () => (await w.pg.query(`select prev_close::text as prev from public.inv_prices where market = 'GOLD' and symbol = 'XAU-G'`)).rows[0].prev;
  const at = (hhmm) => core.run({ db: w.db, cal: CAL, env: ENV, now: Date.parse('2026-12-16T' + hhmm + ':00+08:00'), fetch: fetchBars });
  let c = await at('08:40');
  assert.deepEqual([calls(), c.goldBar, await prev()], [1, 'partial: 1 bars, no 2026-12-15 bar yet', null], '08:40: Monday only, so no base yet, and the slot is not done');
  c = await at('09:10');
  assert.equal(calls(), 1, '09:10: under an hour since the last try: no call');
  bars = bars.concat([{ date: '2026-12-15', open: 3995, high: 4040, low: 3990, close: 4030, volume: 0 }]);
  c = await at('09:45');
  assert.deepEqual([calls(), c.goldBar, await prev()], [2, 'ok 2', '4030.00000000'], '09:45: tried again, Tuesday\'s bar is in: the base');
  c = await at('10:50');
  assert.equal(calls(), 2, 'once the base is in, no more calls that day');
  // another day, the bar never comes: tries at 08:40, 09:45, 10:50, 11:55, and none after 12:00
  const w2 = await world(`('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD')`);
  w.urls.length = 0; bars = [{ date: '2026-12-14', open: 3990, high: 4000, low: 3980, close: 3995, volume: 0 }];
  for (const t of ['08:40', '09:45', '10:50', '11:55', '12:30', '13:40']) await core.run({ db: w2.db, cal: CAL, env: ENV, now: Date.parse('2026-12-16T' + t + ':00+08:00'), fetch: fetchBars });
  assert.equal(calls(), 4, 'at most 4 calls (the slot and 3 tries) and none after 12:00');
});

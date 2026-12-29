// The one-off back-fill (scripts/invest/backfill.js) for the cards' 1M/YTD/1Y: a year of daily bars for every holding and
// benchmark, on PGlite with made-up answers. US history comes from EODHD (SYMBOL.US), FX from Frankfurter (close only).
//   node --test --test-concurrency=1 scripts/invest/test/backfill.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, A, makeDb } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const bf = require(path.join(ROOT, 'scripts', 'invest', 'backfill.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const NOW = Date.parse('2026-12-19T10:00:00+08:00'), DAY = 864e5;
const days = (n) => Array.from({ length: n }, (_, i) => new Date(NOW - (n - i) * DAY).toISOString().slice(0, 10));

test('BF-1: a year for every holding and benchmark: US via EODHD (SPY.US), FX via Frankfurter, within the budgets; again: nothing', async () => {
  const { pg, db } = await makeDb();
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
    ('${A}', 'US', 'AAPL', null, 10, 'unit', 150, 'USD'), ('${A}', 'MY', 'MAXIS', '6012', 1000, 'unit', 4, 'MYR'), ('${A}', 'SG', 'D05', null, 100, 'unit', 38, 'SGD');`);
  const urls = [];
  const fetchFn = async (u) => {
    urls.push(u.replace(/(api_token|access_key)=[^&]+/, '$1=KEY'));
    const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    // gold (XAUUSD.FOREX): EODHD's FOREX bars are UTC days, weekend stubs included, over the 380 days asked for (M1b)
    if (u.includes('eodhd.com/api/eod/XAUUSD.FOREX')) return J(days(380).map((d, i) => ({ date: d, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 })));
    if (u.includes('eodhd.com/api/eod/')) return J(days(260).map((d, i) => ({ date: d, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 })));
    if (u.includes('marketstack.com')) return J({ data: days(260).map((d, i) => ({ date: d + 'T00:00:00+0000', open: 3 + i / 100, high: 3.1 + i / 100, low: 2.9 + i / 100, close: 3 + i / 100, volume: 10 })) });
    if (u.includes('/candles')) return J(days(300).map((d, i) => [Date.parse(d) / 1000, 90 + i, 110 + i, 100 + i, 101 + i, 5]));
    if (u.includes('frankfurter')) { const pair = new URL(u).searchParams.get('symbols'); return J({ rates: Object.fromEntries(days(255).map((d, i) => [d, { [pair]: 1.3 + i / 10000 }])) }); }
    return new Response('[]', { status: 200 });
  };
  const env = { INV_SRC_EODHD_KEY: 'k', INV_SRC_MARKETSTACK_KEY: 'k' };
  const c = await bf.run({ db, cal: CAL, env, fetch: fetchFn, now: NOW });
  assert.ok(urls.includes('https://eodhd.com/api/eod/SPY.US?api_token=KEY&fmt=json&from=' + new Date(NOW - 380 * DAY).toISOString().slice(0, 10)), 'SPY from EODHD, a year and more');
  assert.ok(urls.some((u) => u.includes('/eod/AAPL.US')) && !urls.some((u) => u.includes('finnhub')), 'US stocks too; never Finnhub (its candles are premium)');
  assert.ok(urls.some((u) => u.includes('frankfurter.dev/v1/') && u.includes('base=USD&symbols=SGD')) && urls.some((u) => u.includes('base=MYR&symbols=SGD')), 'the rates the page needs, from Frankfurter');
  const n = Object.fromEntries((await pg.query(`select market || '/' || symbol as k, count(*)::int as n from public.inv_price_daily group by 1`)).rows.map((r) => [r.k, r.n]));
  for (const k of ['US/SPY', 'US/AAPL', 'MY/MAXIS', 'SG/ES3', 'SG/D05', 'GOLD/XAU', 'CRYPTO/BTC', 'FX/USDSGD', 'FX/MYRSGD']) assert.ok(n[k] >= 250, `${k}: ${n[k]} bars`);
  assert.equal((await pg.query(`select count(*)::int as n from public.inv_price_daily where market = 'GOLD' and extract(isodow from bar_date) in (6, 7)`)).rows[0].n, 0, 'no weekend gold bar stored (M1b)');
  const fx = (await pg.query(`select open, high, low, close from public.inv_price_daily where market = 'FX' limit 1`)).rows[0];
  assert.ok(fx.open === fx.close && fx.high === fx.close && fx.low === fx.close, 'FX bars are close only');
  const eodhd = (await pg.query(`select calls_count from public.inv_sync_status where source = 'EODHD'`)).rows[0].calls_count;
  assert.equal(eodhd, urls.filter((u) => u.includes('eodhd.com')).length, 'every EODHD call is counted in its one daily budget (US included)');
  assert.ok(eodhd <= 18, 'and stays under the cap');
  const before = urls.length;
  const again = await bf.run({ db, cal: CAL, env, fetch: fetchFn, now: NOW });
  assert.deepEqual([urls.length - before, again.bars], [0, 0], 'a second run: complete already, no call');
  void c;
});

// a made-up answer for every source, and the URLs asked
function answers(urls, onCall) {
  return async (u) => {
    urls.push(u.replace(/(api_token|access_key)=[^&]+/, '$1=KEY'));
    if (onCall) await onCall(u);
    const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes('eodhd.com/api/eod/')) return J(days(260).map((d, i) => ({ date: d, open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: 1000 })));
    if (u.includes('marketstack.com')) return J({ data: days(260).map((d, i) => ({ date: d + 'T00:00:00+0000', open: 3, high: 3.1, low: 2.9, close: 3, volume: 10 })) });
    if (u.includes('/candles')) return J(days(300).map((d, i) => [Date.parse(d) / 1000, 90 + i, 110 + i, 100 + i, 101 + i, 5]));
    if (u.includes('frankfurter')) { const pair = new URL(u).searchParams.get('symbols'); return J({ rates: Object.fromEntries(days(255).map((d, i) => [d, { [pair]: 1.3 + i / 10000 }])) }); }
    return new Response('[]', { status: 200 });
  };
}
const ENV = { INV_SRC_EODHD_KEY: 'k', INV_SRC_MARKETSTACK_KEY: 'k' };
const run009 = (pg) => pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '009_inv_price_now.sql'), 'utf8'));

test('BF-2: mid-month, the Marketstack month count grows by the back-fill\'s own calls only (before and after 009); the job\'s status stays', async () => {
  for (const with009 of [false, true]) {
    const { pg, db } = await makeDb();
    if (with009) await run009(pg);
    await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'D05', null, 100, 'unit', 38, 'SGD');
      insert into public.inv_sync_status (source, last_ok_at, calls_day, calls_count, month_start, month_count) values ('SRC_SG', '2026-12-18T09:40:00Z', '2026-12-18', 3, '2026-12-01', 40);`);
    const urls = [];
    await bf.run({ db, cal: CAL, env: ENV, fetch: answers(urls), now: NOW });
    const ms = urls.filter((u) => u.includes('marketstack.com')).length;
    const s = (await pg.query(`select calls_day::text as d, calls_count, month_count, last_ok_at from public.inv_sync_status where source = 'SRC_SG'`)).rows[0];
    assert.ok(ms >= 2, `${ms} Marketstack calls (ES3 and D05)`);
    assert.deepEqual([s.month_count, s.calls_count, s.d], [40 + ms, ms, '2026-12-19'], `${with009 ? 'with' : 'before'} 009: 40 + this run's ${ms}, never 40 twice`);
    assert.ok(s.last_ok_at instanceof Date && s.last_ok_at.toISOString() === '2026-12-18T09:40:00.000Z', 'the job\'s last_ok_at is kept');
  }
});

test('BF-3: the job, inv-price-now and the back-fill share one EODHD cap: with the function taking calls during the back-fill, the day never passes 18', async () => {
  const { pg, db } = await makeDb();
  await run009(pg);
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
    ${['AAPL', 'MSFT', 'GOOG', 'NVDA', 'AMZN', 'META', 'TSLA', 'NFLX'].map((s) => `('${A}', 'US', '${s}', null, 1, 'unit', 100, 'USD')`).join(', ')};
    insert into public.inv_sync_status (source, calls_day, calls_count, month_start, month_count) values ('EODHD', '2026-12-19', 14, '2026-12-01', 200);`);   // the job's 14 today
  const urls = []; let fnTook = 0;
  const fnTake = async (u) => {      // inv-price-now: a new holding's price, from the same cap, while the back-fill runs
    if (!u.includes('eodhd.com')) return;
    const r = await pg.query(`select public.inv_take_calls('EODHD', 1, 18, null, '2026-12-19T02:00:00Z') as v`);
    if (r.rows[0].v >= 0) fnTook++;
  };
  const c = await bf.run({ db, cal: CAL, env: ENV, fetch: answers(urls, fnTake), now: NOW });
  const eod = urls.filter((u) => u.includes('eodhd.com')).length, count = (await pg.query(`select calls_count from public.inv_sync_status where source = 'EODHD'`)).rows[0].calls_count;
  assert.equal(count, 14 + eod + fnTook, `every call counted once: the job 14, the back-fill ${eod}, the function ${fnTook}`);
  assert.ok(count <= 18, `${count} EODHD calls today: never over the 90% cap`);
  assert.ok(eod >= 1 && c.budget >= 1, 'the back-fill took what was left, then stopped at the cap');
});

test('BF-4: the back-fill uses the job\'s own list: SGX codes for SG names, Bursa numbers from 008, the KLCI code, the watchlist, the 7 coins; done at 220 bars', async () => {
  const { pg, db } = await makeDb();
  for (const f of ['007_inv_trades.sql', '008_inv_symbol_codes.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'DBS', null, 100, 'unit', 38, 'SGD'), ('${A}', 'MY', 'MAYBANK', null, 1000, 'unit', 9.8, 'MYR');
    insert into public.inv_symbol_status (user_id, market, symbol, state, code, reason) values ('${A}', 'MY', 'MAYBANK', 'auto', '1155', 'matched');
    insert into public.inv_symbol_dir (market, code, name, type, source, fetched_at) values ('MY', 'TESTKLCI', 'FTSE Bursa Malaysia KLCI', 'INDEX', 'SRC_MY', now());
    insert into public.inv_watchlist (user_id, market, symbol) values ('${A}', 'US', 'MSFT');`);
  const urls = [];
  await bf.run({ db, cal: CAL, env: ENV, fetch: answers(urls), now: NOW });
  const has = (re) => urls.some((u) => re.test(u));
  assert.ok(has(/marketstack\.com\/v2\/eod\?access_key=KEY&symbols=D05\.XSES/) && !has(/symbols=DBS\.XSES/), 'DBS as D05 (SGX list), on Marketstack v2');
  assert.ok(has(/eodhd\.com\/api\/eod\/1155\.KLSE/) && !has(/MAYBANK\.KLSE/), 'MAYBANK as its Bursa number from 008');
  assert.ok(has(/eodhd\.com\/api\/eod\/TESTKLCI\.INDX|eodhd\.com\/api\/eod\/TESTKLCI\?/), 'the KLCI by the code the job found');
  assert.ok(has(/eodhd\.com\/api\/eod\/MSFT\.US/), 'the watchlist too');
  for (const c of ['BNB', 'LTC', 'XRP', 'ADA', 'DOGE', 'SOL']) assert.ok(has(new RegExp('/products/' + c + '-USD/candles')), c + ': the scanned coins');
  const n = Object.fromEntries((await pg.query(`select symbol, count(*)::int as n from public.inv_price_daily group by symbol`)).rows.map((r) => [r.symbol, r.n]));
  assert.ok(n.DBS >= 220 && n.MAYBANK >= 220 && n.MSFT >= 220 && n.SOL >= 220, JSON.stringify(n));
});

test('BF-5: the daily top-up in the price job: once a day, at most 3 EODHD and 2 Marketstack calls; nothing again the same day', async () => {
  const { pg, db } = await makeDb();
  await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '009_inv_price_now.sql'), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ${['AAPL', 'MSFT', 'NVDA', 'AMZN', 'META'].map((s) => `('${A}', 'US', '${s}', null, 1, 'unit', 100, 'USD')`).join(', ')}, ('${A}', 'SG', 'D05', null, 100, 'unit', 38, 'SGD'), ('${A}', 'SG', 'O39', null, 100, 'unit', 15, 'SGD'), ('${A}', 'SG', 'U11', null, 100, 'unit', 30, 'SGD');`);
  const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js')), urls = [];
  const at = Date.parse('2026-12-19T10:00:00+08:00');
  const c = await core.run({ db, cal: CAL, env: ENV, now: at, fetch: answers(urls), backfill: true });
  const eod = urls.filter((u) => /eodhd\.com\/api\/eod\/[A-Z]+\.US/.test(u)).length, ms = urls.filter((u) => /marketstack\.com\/v2\/eod\?.*limit=320/.test(u)).length;
  assert.ok(eod <= 3 && ms <= 2 && eod >= 1, `the top-up: ${eod} EODHD, ${ms} Marketstack (${c.backfill})`);
  assert.match(c.backfill, /^bars \d+, instruments \d+, over budget \d+$/);
  const n = urls.length;
  const c2 = await core.run({ db, cal: CAL, env: ENV, now: at + 30 * 6e4, fetch: answers(urls), backfill: true });
  assert.equal(c2.backfill, undefined, 'not again the same day');
  assert.ok(!urls.slice(n).some((u) => /limit=320|from=2025/.test(u)), 'no history call the second time');
});

test('BF-6: a failed top-up says so in its status row ("top-up: <cause>"), never a clean last_ok_at; it waits for the next day', async () => {
  const { pg, db } = await makeDb();
  const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
  const bad = { query: (q, p) => (/count\(\*\)::int as n from public\.inv_price_daily/.test(q) ? Promise.reject(new Error('boom')) : db.query(q, p)) };
  const at = Date.parse('2026-12-19T10:00:00+08:00');
  const c = await core.run({ db: bad, cal: CAL, env: ENV, now: at, fetch: answers([]), backfill: true });
  const s = (await pg.query(`select last_ok_at, last_error from public.inv_sync_status where source = '_backfill'`)).rows[0];
  assert.deepEqual([c.backfill, s.last_ok_at, s.last_error], ['top-up: network', null, 'top-up: network']);
  const c2 = await core.run({ db: bad, cal: CAL, env: ENV, now: at + 30 * 6e4, fetch: answers([]), backfill: true });
  assert.equal(c2.backfill, undefined, 'tried today: not again until tomorrow');
});

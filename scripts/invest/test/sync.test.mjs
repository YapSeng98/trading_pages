// The price job (scripts/invest/sync-core.js) on PGlite (Postgres 16 in WASM) with the real migrations 001 and 002,
// a Supabase-like stub and a fake fetch: no network, no Supabase. The job runs as inv_price_writer, so these tests
// also prove its grants are enough. Made-up holdings only.
//   PGlite: the Architect's scratch copy (review/invest-sql-test.mjs), or PGLITE=<path to dist/index.js>
//   node --test --test-concurrency=1 scripts/invest/test/sync.test.mjs
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const PGLITE = process.env.PGLITE || '/tmp/arch-pglite-pkg/node_modules/@electric-sql/pglite/dist/index.js';
const A = '11111111-1111-1111-1111-111111111111';
const KEYS = { INV_SRC_FINNHUB_KEY: 'fk-FINNHUB-SECRET', INV_SRC_EODHD_KEY: 'fk-EODHD-SECRET', INV_SRC_MARKETSTACK_KEY: 'fk-MS-SECRET' };
// What must never appear in a log line or a stored error: symbols, codes, the owner's id, URLs, keys.
const NEVER = ['MAYBANK', 'YTLREIT', '1155', '5109', 'D05', 'C38U', 'OXMU', 'BTC', 'XAU', 'FRAC', A, 'http', '.KLSE', '.XSES', 'fk-', 'SECRET', 'secret note', '1000', '0.12345678'];

let pg, db;
const logs = [];
const T = (s) => Date.parse(s);
const sql = async (q, p) => (await pg.query(q, p || [])).rows;

// The fake price sources. Each answers like the real API (shapes from the providers' docs); `mode` changes them.
const mode = { finnhub: 'ok', coinbase: 'ok', coinbaseTime: null, gold: 0 };
const calls = [];
async function fakeFetch(url) {
  calls.push(url);
  const u = new URL(url), j = (status, body) => ({ ok: status < 400, status, json: async () => body });
  if (u.host === 'finnhub.io') {
    if (mode.finnhub === '429') return j(429, { error: 'API limit reached' });
    return j(200, { c: 100.01, pc: 99.83, t: Math.floor(T('2026-12-10T23:40:00+08:00') / 1000) });
  }
  if (u.host === 'eodhd.com') {
    const codes = [decodeURIComponent(u.pathname.split('/').pop()), ...(u.searchParams.get('s') ? u.searchParams.get('s').split(',') : [])];
    const q = { '1155.KLSE': ['10.36', '10.30'], '5109.KLSE': ['1.19', '1.20'], 'XAUUSD.FOREX': ['4000.00', '3980.01'] };
    // MY is priced from end of day (Bursa's live quote is empty on EODHD's free plan): the day's bar and the one before
    if (u.pathname.includes('/api/eod/')) { const x = q[codes[0]]; return j(200, [{ date: '2026-12-09', open: Number(x[1]), high: Number(x[1]), low: Number(x[1]), close: Number(x[1]), volume: 900 }, { date: '2026-12-10', open: Number(x[1]), high: Math.max(Number(x[0]), Number(x[1])), low: Math.min(Number(x[0]), Number(x[1])), close: Number(x[0]), volume: 1000 }]); }
    const rows = codes.map((c) => ({ code: c, timestamp: Math.floor(T('2026-12-10T17:00:00+08:00') / 1000), close: Number(q[c][0]), previousClose: Number(q[c][1]) }));
    return j(200, rows.length === 1 ? rows[0] : rows);
  }
  // keyless, US$ per oz; a trading market moves between runs (4000.00 first, then +0.25 a call): an unchanged price is a frozen feed (M1b)
  if (u.host === 'api.gold-api.com') return j(200, { name: 'Gold', price: 4000.0 + 0.25 * mode.gold++, symbol: 'XAU', updatedAt: new Date(T('2026-12-10T17:00:00+08:00')).toISOString() });
  if (u.host === 'api.marketstack.com') {
    const s = u.searchParams.get('symbols'), q = { 'D05.XSES': [42.5, 42.8, 'SGD'], 'C38U.XSES': [1.5, 1.49, 'SGD'], 'OXMU.XSES': [0.155, 0.16, 'USD'], 'ES3.XSES': [4.10, 4.08, 'SGD'] }[s];
    return j(200, { data: [{ symbol: s, open: q[1], high: Math.max(q[0], q[1]) * 1.01, low: Math.min(q[0], q[1]) * 0.99, close: q[0], volume: 1000, date: '2026-12-10T00:00:00+0000', price_currency: q[2] }, { symbol: s, open: q[1], high: q[1] * 1.01, low: q[1] * 0.99, close: q[1], volume: 900, date: '2026-12-09T00:00:00+0000', price_currency: q[2] }] });
  }
  if (u.host === 'api.exchange.coinbase.com') {
    if (mode.coinbase === 'throw') throw new TypeError('fetch failed for ' + url);
    if (u.pathname.endsWith('/ticker')) return j(200, { price: '97123.45', time: mode.coinbaseTime || new Date(T('2026-12-10T17:44:00+08:00')).toISOString() });
    const day = Math.floor(Date.parse(new Date(mode.coinbaseNow || T('2026-12-10T17:45:00+08:00')).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000);
    return j(200, [[day, 95000, 98000, 96500.04, 97000, 10]]);
  }
  if (u.host === 'api.frankfurter.dev') {
    const quote = u.searchParams.get('symbols'), base = u.searchParams.get('base');
    const r = { USDSGD: [1.3010, 1.3000], MYRSGD: [0.3001, 0.3000] }[base + quote];
    return j(200, { base, rates: { '2026-12-09': { [quote]: r[0] }, '2026-12-10': { [quote]: r[1] } } });
  }
  throw new TypeError('unexpected host');
}
async function runAt(when, extra = {}) {
  await pg.exec('set role inv_price_writer');
  try { return await core.run({ db, fetch: fakeFetch, env: { ...KEYS, ...extra.env }, now: T(when), cal: CAL, log: (m) => logs.push(m) }); }
  finally { await pg.exec('reset role'); }
}
const statusOf = async (src) => (await sql(`select source, last_ok_at, last_error, fail_count, backoff_until, calls_day::text as calls_day, calls_count from public.inv_sync_status where source = $1`, [src]))[0];

before(async () => {
  assert.ok(fs.existsSync(PGLITE), `PGlite not found at ${PGLITE}: see review/invest-sql-test.mjs for the scratch install, or set PGLITE`);
  const { PGlite } = await import(pathToFileURL(PGLITE).href);
  pg = new PGlite();
  db = { query: async (q, p) => { const r = await pg.query(q, p || []); return { rows: r.rows, affectedRows: r.affectedRows, rowCount: r.affectedRows }; } };
  // the Supabase-like stub (as the Architect's harness)
  await pg.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role authenticator login noinherit;
    grant anon, authenticated, service_role to authenticator;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role; grant execute on function auth.uid() to public;
    grant usage on schema public to anon, authenticated, service_role;
    insert into auth.users values ('${A}');`);
  for (const f of ['001_inv_core.sql', '002_inv_price_writer.sql', '006_inv_price_daily.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_owner (user_id) values ('${A}');
    insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency, note) values
      ('${A}', 'MY', 'MAYBANK', '1155', 1000, 'unit', 9.80, 'MYR', 'secret note'),
      ('${A}', 'MY', 'YTLREIT', '5109', 5000, 'unit', 1.12, 'MYR', null),
      ('${A}', 'SG', 'D05', null, 200, 'unit', 38.00, 'SGD', null),
      ('${A}', 'SG', 'C38U', null, 2000, 'unit', 1.80, 'SGD', null),
      ('${A}', 'SG', 'OXMU', null, 10000, 'unit', 0.20, 'USD', null),
      ('${A}', 'CRYPTO', 'BTC', null, 0.12345678, 'unit', 60000, 'USD', null),
      ('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD', null),
      ('${A}', 'US', 'FRAC', null, 0.25, 'unit', 90, 'USD', null);`);
});

test('J-1: after the Asian closes: MY, SG, crypto, gold and FX fetched once each, checked and written; US waits for its open', async () => {
  const c = await runAt('2026-12-10T20:50:00+08:00');                            // MY's end-of-day slot (20:45 SGT), SG's 17:40; gold every run, its bar after 08:30
  assert.equal(c.sources.SRC_US, 'market closed');
  assert.ok(calls.some((u) => /\/api\/eod\/1155\.KLSE/.test(u)) && !calls.some((u) => /\/real-time\/[^?]*KLSE/.test(u)), 'MY from end of day only: no live call (it is empty on the free plan)');
  for (const s of ['SRC_MY', 'SRC_SG', 'SRC_CRYPTO', 'SRC_GOLD', 'SRC_FX']) assert.match(c.sources[s], /^ok \d+$/, s + ': ' + c.sources[s]);
  assert.equal(c.written, 18, 'MY 2, SG 3 + the ES3 benchmark, BTC + ETH + the 6 other SIGNAL coins scanned (keyless), gold + the XAU benchmark, USDSGD and MYRSGD: ' + JSON.stringify(c));
  assert.equal((await sql(`select count(*)::int as n from public.inv_price_daily where market = 'SG'`))[0].n, 8, 'the completed end-of-day bars Marketstack already returns: 2 each for D05, C38U, OXMU, ES3');
  assert.equal((await sql(`select count(*)::int as n from public.inv_price_daily where market = 'MY'`))[0].n, 4, 'and EODHD\'s for MY: 2 each for MAYBANK and YTLREIT');
  const fxBars = await sql(`select symbol, open::text as o, high::text as h, low::text as l, close::text as c from public.inv_price_daily where market = 'FX'`);
  assert.ok(fxBars.length >= 2 && fxBars.every((x) => x.o === x.c && x.h === x.c && x.l === x.c), 'FX: the daily reference rates it already fetched, kept as close-only bars (the FX card\'s 1M/1Y)');
  assert.deepEqual((await sql(`select bar_date::text as d, close::text as c from public.inv_price_daily where market = 'GOLD'`)), [{ d: '2026-12-09', c: '3980.01000000' }], 'gold\'s one daily bar from EODHD (gold-api.com has none): the completed day before today\'s trade date');
  assert.equal(c.bars, 8 + 4 + fxBars.length + 1);
  assert.equal((await sql(`select count(*)::int as n from public.inv_price_daily where symbol = 'ES3'`))[0].n, 2);
  const p = Object.fromEntries((await sql(`select market || '/' || symbol as k, price::text as price, prev_close::text as prev, currency, unit, source, delayed_by from public.inv_prices`)).map((r) => [r.k, r]));
  assert.deepEqual([p['MY/MAYBANK'].price, p['MY/MAYBANK'].prev, p['MY/MAYBANK'].currency, p['MY/MAYBANK'].delayed_by], ['10.36000000', '10.30000000', 'MYR', 0], 'the day\'s close');
  assert.equal(p['SG/OXMU'].currency, 'USD', 'the source\'s own currency is kept (the page compares it with the holding\'s)');
  assert.deepEqual([p['GOLD/XAU-G'].price, p['GOLD/XAU-G'].prev, p['GOLD/XAU-G'].unit, p['GOLD/XAU-G'].currency, p['GOLD/XAU-G'].source], ['4000.00000000', '3980.01000000', 'oz', 'USD', 'SRC_GOLD'], 'gold from gold-api.com, per ounce; the previous close from its daily bar');
  assert.ok(calls.some((u) => u === 'https://api.gold-api.com/price/XAU') && !calls.some((u) => /real-time\/XAUUSD/.test(u)), 'gold\'s price: gold-api.com, never EODHD\'s live quote');
  assert.equal(p['CRYPTO/BTC'].prev, '96500.04000000', 'since 00:00 UTC: the day candle\'s open');
  assert.equal(p['FX/USDSGD'].price, '1.30000000');
  assert.equal(p['FX/MYRSGD'].currency, 'SGD', 'rates for the approximate S$ total');
  assert.equal((await statusOf('EODHD')).calls_count, 3, 'EODHD\'s one daily budget: MY 2 + gold\'s daily bar 1');
  assert.ok((await statusOf('_job')).last_ok_at, 'heartbeat');
});

test('J-2: the daily snapshots after each close use the page\'s figures, block by block (MY = the book\'s B-MY)', async () => {
  const rows = await sql(`select snap_date::text as d, market, currency, value_minor::int as v, cost_minor::int as c, pnl_minor::int as p, prev_value_minor::int as pv,
    day_change_minor::int as dc, day_return::text as dr, holdings_count as n, left_out_count as lo, stale_count as st, figures_version as ver from public.inv_snapshots order by market, currency`);
  assert.deepEqual(rows.map((r) => `${r.d} ${r.market}/${r.currency}`), ['2026-12-10 MY/MYR', '2026-12-10 SG/SGD', '2026-12-10 SG/USD']);
  const my = rows[0];
  // B-MY: 16,310.00 / 15,400.00 / +910.00 / previous 16,300.00 / day +10.00 = 0.000613496933 (12 dp)
  assert.deepEqual([my.v, my.c, my.p, my.pv, my.dc, my.dr, my.n, my.lo, my.st], [1631000, 1540000, 91000, 1630000, 1000, '0.000613496933', 2, 0, 0]);
  // SG SGD: 8,500.00 + 3,000.00 = 11,500.00; cost 11,200.00; previous 8,560.00 + 2,980.00 = 11,540.00; day -40.00
  assert.deepEqual([rows[1].v, rows[1].c, rows[1].p, rows[1].pv, rows[1].dc], [1150000, 1120000, 30000, 1154000, -4000]);
  assert.deepEqual([rows[2].v, rows[2].c, rows[2].p], [155000, 200000, -45000], 'OXMU in its own USD block');
  assert.equal(my.ver, '1.2.0');
});

test('J-snap (figures 1.2.0, R6 v2): in the day\'s snapshot a +25% US move is counted (Big move); a 1:2 split-like price is left out as "split?", its cost listed', () => {
  const hold = (symbol, shares, avg) => ({ market: 'US', symbol, shares, avg_cost: avg, currency: 'USD', unit: 'unit', account: '' });
  const at = '2026-12-10T21:00:00Z', fetched = '2026-12-10T22:00:00Z';   // 16:00 New York: Thu 10 Dec's close, fetched an hour later
  const px = (symbol, price, prev) => ({ market: 'US', symbol, price, prev_close: prev, currency: 'USD', unit: 'unit', as_of: at, fetched_at: fetched, source: 'SRC_US', delayed_by: 0, status: 'ok' });
  const rows = core.buildSnapshots(CAL, A, [hold('XYZ', '100', '50.00'), hold('SPL', '100', '50.00'), hold('FRAC', '10', '100.00')],
    [px('XYZ', '75.00', '60.00'), px('SPL', '30.30', '60.00'), px('FRAC', '101.00', '100.00')], [{ market: 'US', date: '2026-12-10' }], new Set(), T('2026-12-11T06:00:00+08:00'));
  assert.equal(rows.length, 1);
  const r = rows[0];
  // XYZ 100 x 75.00 = 7,500.00 + FRAC 10 x 101.00 = 1,010.00 = 8,510.00; cost 5,000.00 + 1,000.00 = 6,000.00; previous 6,000.00 + 1,000.00;
  // day +1,500.00 + 10.00 = +1,510.00 of 7,000.00 = 0.215714285714 (12 dp); SPL left out (cost 5,000.00), not in value or cost
  assert.deepEqual([r.value_minor, r.cost_minor, r.pnl_minor, r.prev_value_minor, r.day_change_minor, r.day_return, r.holdings_count, r.left_out_count, r.figures_version],
    [851000, 600000, 251000, 700000, 151000, '0.215714285714', 3, 1, '1.2.0']);
  assert.deepEqual(r.lines.map((l) => [l.symbol, l.status, l.reason, l.value, l.cost]), [['XYZ', 'OK', null, 750000, 500000], ['SPL', 'LEFT_OUT', 'split?', null, 500000], ['FRAC', 'OK', null, 101000, 100000]]);
});

test('J-3: the next run fetches only what is due; nothing is counted twice; an older quote never replaces a newer one', async () => {
  const c = await runAt('2026-12-10T21:50:00+08:00');                            // past the 21:45 retry slot: done for the day already
  assert.deepEqual([c.sources.SRC_MY, c.sources.SRC_SG, c.sources.SRC_GOLD, c.sources.SRC_FX], ['not due', 'not due', 'ok 2', 'not due'], 'gold every run while it trades (keyless); its bar not again');
  assert.equal((await statusOf('EODHD')).calls_count, 3);
  assert.equal(c.snapshots, 0, 'each snapshot once');
  mode.coinbaseTime = new Date(T('2026-12-10T15:00:00+08:00')).toISOString();      // older than the stored 17:44 quote
  const before = (await sql(`select as_of from public.inv_prices where symbol = 'BTC'`))[0].as_of.getTime();
  const c2 = await runAt('2026-12-10T21:55:00+08:00');
  assert.equal(c2.keptNewer, 8, 'the older quotes (the 8 coins) are refused by the database');
  assert.equal((await sql(`select as_of from public.inv_prices where symbol = 'BTC'`))[0].as_of.getTime(), before);
  mode.coinbaseTime = null;
});

test('J-4: HTTP 429 backs off (5 min, doubling); an error is stored and logged as a short category, never its own text', async () => {
  mode.finnhub = '429';
  const c = await runAt('2026-12-10T23:45:00+08:00');                            // US open: 10:45 New York
  assert.equal(c.sources.SRC_US, 'HTTP 429');
  let s = await statusOf('SRC_US');
  assert.deepEqual([s.last_error, s.fail_count, s.backoff_until.getTime()], ['HTTP 429', 1, T('2026-12-10T23:50:00+08:00')]);
  assert.equal((await runAt('2026-12-10T23:47:00+08:00')).sources.SRC_US, 'backing off');
  await runAt('2026-12-10T23:51:00+08:00');                                     // still 429: the wait doubles
  s = await statusOf('SRC_US');
  assert.deepEqual([s.fail_count, s.backoff_until.getTime()], [2, T('2026-12-11T00:01:00+08:00')]);
  mode.finnhub = 'ok';
  const ok = await runAt('2026-12-11T00:02:00+08:00');
  assert.equal(ok.sources.SRC_US, 'ok 2', 'FRAC and the SPY benchmark');
  s = await statusOf('SRC_US');
  assert.deepEqual([s.last_error, s.fail_count, s.backoff_until], [null, 0, null]);
  mode.coinbase = 'throw';                                                          // an error whose text holds a URL
  await runAt('2026-12-11T00:03:00+08:00');
  assert.equal((await statusOf('SRC_CRYPTO')).last_error, 'network');
  mode.coinbase = 'ok';
});

test('J-5: budgets: at most 90% of a free limit; a source over it waits, the others go on', async () => {
  await sql(`update public.inv_sync_status set calls_day = '2026-12-11', calls_count = 17 where source = 'EODHD'`);
  const c = await runAt('2026-12-11T20:50:00+08:00');                            // MY's 20:45 slot; 2 tickers, 1 left of 18, kept for gold
  assert.equal(c.sources.SRC_MY, 'budget', 'gold\'s daily bar takes the last call: no MY call fits');
  assert.equal(c.goldBar, 'ok 2', 'the bar call first (its answer holds the 9th and 10th, both before the 11th)');
  assert.equal(c.sources.SRC_GOLD, 'ok 2', 'gold\'s price needs no EODHD call (gold-api.com): XAU-G and the XAU benchmark');
  assert.equal((await statusOf('EODHD')).calls_count, 18);
  assert.equal(core.budgetLeft('X', { perMonth: 100 }, new Map([['X', { month_start: '2026-12-01', month_count: 85 }]]), T('2026-12-20T00:00:00Z'), 0.9).left, 5, 'SG: 90 of 100 a month');
  assert.equal(core.budgetLeft('X', { perMonth: 100 }, new Map([['X', { month_start: '2026-11-01', month_count: 99 }]]), T('2026-12-20T00:00:00Z'), 0.9).left, 90, 'a new month starts again');
});

test('J-6: no holiday fetch: SG and MY slots skip a holiday; a missing key is a short status, not a crash', async () => {
  const st = new Map();
  assert.equal(core.due('SRC_SG', CAL.sources.SRC_SG, CAL, st, T('2026-12-25T17:45:00+08:00')), 'not a trading day');
  assert.equal(core.due('SRC_MY', CAL.sources.SRC_MY, CAL, st, T('2026-12-12T20:50:00+08:00')), 'not a trading day', 'Saturday');
  assert.equal(core.due('SRC_MY', CAL.sources.SRC_MY, CAL, st, T('2026-12-14T12:40:00+08:00')), 'not due', 'no midday attempt any more (live is empty)');
  assert.equal(core.due('SRC_MY', CAL.sources.SRC_MY, CAL, st, T('2026-12-14T20:50:00+08:00')), '');
  assert.equal(core.due('SRC_MY', CAL.sources.SRC_MY, CAL, new Map([['SRC_MY', { last_ok_at: '2026-12-14T12:50:00Z' }]]), T('2026-12-14T21:50:00+08:00')), 'not due', 'the 20:45 run got the day\'s close: the 21:45 retry is skipped');
  assert.equal(core.due('SRC_MY', CAL.sources.SRC_MY, CAL, new Map([['SRC_MY', { last_ok_at: '2026-12-13T12:50:00Z', last_error: 'end of day not out yet 2' }]]), T('2026-12-14T21:50:00+08:00')), '', 'not out at 20:45: retried at 21:45');
  const c = await runAt('2026-12-14T17:45:00+08:00', { env: { INV_SRC_MARKETSTACK_KEY: '' } });
  assert.equal(c.sources.SRC_SG, 'no key');
  assert.equal((await statusOf('SRC_SG')).last_error, 'no key');
});

test('J-7: the logs and stored errors never hold a symbol, code, quantity, id, URL or key; the job can\'t read notes', async () => {
  assert.ok(logs.length >= 8);
  for (const line of logs) for (const bad of NEVER) assert.ok(!line.includes(bad), `log line holds "${bad}": ${line}`);
  for (const r of await sql('select last_error from public.inv_sync_status where last_error is not null')) for (const bad of NEVER) assert.ok(!r.last_error.includes(bad), r.last_error);
  assert.ok(calls.some((u) => u.includes('fk-FINNHUB-SECRET')), 'keys go only into the request itself');
  await pg.exec('set role inv_price_writer');
  try { await assert.rejects(pg.query('select note from public.inv_holdings'), /permission denied/); } finally { await pg.exec('reset role'); }
});

test('J-8: a missing database secret stops the run with exit 1 and says so; nothing else is printed', () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'invest', 'sync.js')], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
  assert.equal(r.status, 1);
  assert.equal(r.stdout.trim(), 'Missing secret INV_DB_URL: stopping (the chain stops too).');
});

test('J-9: no CA certificate, no connection: the run stops with a clear message and never connects unverified', () => {
  const url = 'postgresql://inv_price_writer.ref:pw-SECRET@127.0.0.1:9/postgres?sslmode=require';
  for (const ca of [undefined, '', 'not a certificate']) {
    const env = { PATH: process.env.PATH, INV_DB_URL: url, ...KEYS };
    if (ca !== undefined) env.INV_DB_CA = ca;
    const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'invest', 'sync.js')], { env, encoding: 'utf8' });
    assert.equal(r.status, 1, 'stops: ' + JSON.stringify(ca));
    assert.equal(r.stdout.trim(), "Missing secret INV_DB_CA (the database's CA certificate, needed to verify TLS): stopping (the chain stops too).");
    for (const bad of ['pw-SECRET', '127.0.0.1', 'fk-', 'SECRET']) assert.ok(!(r.stdout + r.stderr).includes(bad), 'nothing secret printed: ' + bad);
  }
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'invest', 'sync.js'), 'utf8');
  assert.ok(!/rejectUnauthorized:\s*false/.test(src), 'no unverified TLS anywhere');
});

// SG and MY near-live from Yahoo Finance (the owner's decision, 17 Dec: "push it"). Today SG has no price at all (Marketstack
// refuses C38U.XSES and ES3.XSES) and MY only an evening close (EODHD). Yahoo's chart API v8 is keyless and unofficial; it is
// stubbed here (shapes from a real ES3.SI answer, 17 Dec): no network, no Supabase. Made-up holdings and prices only.
//   node --test --test-concurrency=1 scripts/invest/test/yahoo.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, A, makeDb } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const ENV = { INV_SRC_EODHD_KEY: 'eod-test', INV_SRC_FINNHUB_KEY: 'fh-test', INV_SRC_MARKETSTACK_KEY: 'ms-test' };
const T = (s) => Date.parse(s);
const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
const sec = (s) => Math.floor(T(s) / 1000);

// Yahoo's chart answer: meta (the regular-market price and time) and daily bars (09:00 local), closes with float noise
const chart = (cur, px, at, bars) => ({ chart: { error: null, result: [{
  meta: { currency: cur, exchangeTimezoneName: 'Asia/Singapore', instrumentType: 'EQUITY', regularMarketPrice: px, regularMarketTime: sec(at), chartPreviousClose: 0.01, dataGranularity: '1d', range: '5d' },
  timestamp: bars.map((b) => sec(b[0] + 'T09:00:00+08:00')), indicators: { quote: [{ close: bars.map((b) => b[1]) }] } }] } });
const DAY = '2026-12-15';   // a Tuesday: SG and MY both trade
const YQ = (at) => ({
  'C38U.SI': chart('SGD', 2.31, at, [['2026-12-11', 2.25], ['2026-12-14', 2.2800000190734863], [DAY, 2.31]]),
  'ES3.SI': chart('SGD', 4.773, at, [['2026-12-11', 4.80], ['2026-12-14', 4.8460001945495605], [DAY, null]]),
  '1155.KL': chart('MYR', 10.36, at, [['2026-12-14', 10.3], [DAY, 10.36]]),
});
// Yahoo, Marketstack and EODHD stand-ins; `yahoo(code, host)` may answer a code another way (a refusal, an outage)
function sources({ yahoo, at = DAY + 'T14:20:00+08:00' } = {}) {
  const log = { urls: [], ua: [], sleeps: [] };
  const fetch = async (url, init = {}) => {
    log.urls.push(url);
    const u = new URL(url);
    if (/^query[12]\.finance\.yahoo\.com$/.test(u.host)) {
      log.ua.push((init.headers || {})['user-agent']);
      const code = decodeURIComponent(u.pathname.split('/').pop()), alt = yahoo && yahoo(code, u.host);
      if (alt) return alt;
      const q = YQ(at)[code] || (/^\d{4}\.KL$/.test(code) ? chart('MYR', 5, at, [['2026-12-14', 4.9], [DAY, 5]]) : null);   // any other Bursa number
      return q ? J(q) : J({ chart: { result: null, error: { code: 'Not Found', description: 'No data found, symbol may be delisted' } } }, 404);
    }
    if (u.host === 'api.marketstack.com') {
      const s = u.searchParams.get('symbols');
      if (s !== 'C38U.XSES') return J({ pagination: { count: 0 }, data: [] });
      return J({ data: [{ symbol: s, open: 2.27, high: 2.3, low: 2.26, close: 2.29, volume: 1000, date: DAY + 'T00:00:00+0000', price_currency: 'SGD' }, { symbol: s, open: 2.26, high: 2.29, low: 2.25, close: 2.28, volume: 900, date: '2026-12-14T00:00:00+0000', price_currency: 'SGD' }] });
    }
    if (u.host === 'eodhd.com' && u.pathname === '/api/eod/1155.KLSE') return J([{ date: '2026-12-14', open: 10.2, high: 10.4, low: 10.2, close: 10.3, volume: 900 }, { date: DAY, open: 10.3, high: 10.4, low: 10.25, close: 10.34, volume: 1000 }]);
    return J({}, 404);
  };
  return { log, fetch, sleep: async (ms) => { log.sleeps.push(ms); } };
}
async function world(extraSql = '') {
  const { pg, db } = await makeDb();
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
    ('${A}', 'SG', 'C38U', 'C38U', 1000, 'unit', 2.10, 'SGD'), ('${A}', 'MY', 'MAYBANK', '1155', 500, 'unit', 9.80, 'MYR');` + extraSql);
  return { pg, db };
}
async function runAt(w, when, s) {
  const logs = [];
  await w.pg.exec('set role inv_price_writer');          // the job's own login: its grants are enough
  try { return { c: await core.run({ db: w.db, cal: CAL, env: ENV, now: T(when), fetch: s.fetch, sleep: s.sleep, log: (m) => logs.push(m) }), logs }; }
  finally { await w.pg.exec('reset role'); }
}
const prices = async (pg) => Object.fromEntries((await pg.query(`select market, symbol, price::text as price, prev_close::text as prev, currency, source, delayed_by, as_of
  from public.inv_prices order by market, symbol`)).rows.map((r) => [`${r.market}/${r.symbol}`, { price: String(Number(r.price)), prev: r.prev == null ? null : String(Number(r.prev)), currency: r.currency, source: r.source, delay: r.delayed_by, at: new Date(r.as_of).toISOString() }]));
const statusOf = async (pg, src) => (await pg.query(`select last_ok_at, last_error, backoff_until from public.inv_sync_status where source = $1`, [src])).rows[0] || {};
const NEVER = ['C38U', 'ES3', '1155', 'MAYBANK', '.SI', '.KL', 'yahoo.com', 'http', A];

test('Y-1: SG and MY priced from Yahoo during the session: {code}.SI and {code}.KL, the regular-market price at its own time, the previous close, an honest label', async () => {
  const w = await world(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'ZZZ9', 'ZZZ9', 10, 'unit', 1, 'SGD');`);
  const s = sources();
  const { c, logs } = await runAt(w, DAY + 'T14:40:00+08:00', s);
  const p = await prices(w.pg), at = T(DAY + 'T14:20:00+08:00');
  assert.deepEqual(p['SG/C38U'], { price: '2.31', prev: '2.28', currency: 'SGD', source: 'SRC_YAHOO', delay: 10, at: new Date(at).toISOString() }, 'SG: Yahoo C38U.SI, the previous close is the 14 Dec bar (float noise rounded)');
  assert.deepEqual(p['MY/MAYBANK'], { price: '10.36', prev: '10.3', currency: 'MYR', source: 'SRC_YAHOO', delay: 15, at: new Date(at).toISOString() }, 'MY: Yahoo 1155.KL (the Bursa number)');
  assert.deepEqual(p['SG/ES3'], { price: '4.773', prev: '4.846', currency: 'SGD', source: 'SRC_YAHOO', delay: 10, at: new Date(at).toISOString() }, 'the STI card (ES3) too; a null bar is skipped');
  assert.equal(p['SG/ZZZ9'], undefined, 'a code Yahoo does not know: no price, no guess');
  const ys = s.log.urls.filter((u) => u.includes('yahoo'));
  // the benchmark (ES3) first, so a long holdings list never pushes it out of the 25 (design §4.2, T2), then the oldest prices
  assert.deepEqual(ys, ['ES3.SI', 'C38U.SI', 'ZZZ9.SI', '1155.KL'].map((x) => `https://query1.finance.yahoo.com/v8/finance/chart/${x}?range=5d&interval=1d`), 'one keyless v8 chart request per code, no key in the URL');
  assert.ok(s.log.ua.every((x) => x === 'Mozilla/5.0'), 'a normal User-Agent');
  assert.deepEqual(s.log.sleeps, [3000, 3000, 3000], 'a polite 3 s between requests, none before the first');
  assert.ok(!s.log.urls.some((u) => /marketstack|1155\.KLSE/.test(u)), 'the fallback sources keep their own slots (SG 17:40, MY 20:45)');
  assert.equal(c.sources.SRC_YAHOO, 'ok 3, no data 1');
  const st = await statusOf(w.pg, 'SRC_YAHOO');
  assert.ok(st.last_ok_at, 'Yahoo ok');
  assert.equal(st.last_error, 'Yahoo: no data 1', 'the one unknown code is said plainly');
  assert.deepEqual([CAL.sources.SRC_YAHOO.name, CAL.sources.SRC_YAHOO.labels.SG, CAL.sources.SRC_YAHOO.labels.MY], ['Yahoo · unofficial', 'Yahoo · ~10 min delay · unofficial', 'Yahoo · ~15 min delay · unofficial'],
    'the source\'s name claims no delay; its words per market do: SG ~10 min, MY ~15 min (data fix 6, measured 28-29 Dec)');
  for (const x of NEVER) assert.ok(!logs.join(' ').includes(x) && !String(st.last_error).includes(x), 'nothing private in the log or the error: ' + x);
});

test('Y-2: a Yahoo failure is said ("Yahoo: ..."), backs off and never crashes; Marketstack (SG) and EODHD\'s evening close (MY) still price', async () => {
  // refused on both hosts at 20:50 SGT: the SG 17:40 and MY 20:45 slots are due in the same run
  const w = await world(), s = sources({ yahoo: () => J({ finance: { error: { code: 'Too Many Requests' } } }, 429) });
  const { c } = await runAt(w, DAY + 'T20:50:00+08:00', s);
  assert.equal(c.sources.SRC_YAHOO, 'Yahoo: HTTP 429');
  const st = await statusOf(w.pg, 'SRC_YAHOO');
  assert.equal(st.last_error, 'Yahoo: HTTP 429');
  assert.ok(st.backoff_until && Date.parse(st.backoff_until) > T(DAY + 'T20:50:00+08:00'), 'it backs off');
  assert.deepEqual(s.log.urls.filter((u) => u.includes('yahoo')).map((u) => new URL(u).host), ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'], 'query2 once, then the batch stops: no hammering');
  const p = await prices(w.pg);
  assert.equal(p['SG/C38U'].source, 'SRC_SG', 'SG: Marketstack\'s end of day');
  assert.equal(p['SG/C38U'].price, '2.29');
  assert.deepEqual([p['MY/MAYBANK'].source, p['MY/MAYBANK'].price], ['SRC_MY', '10.34'], 'MY: EODHD\'s close');
  // the next run is backing off: no Yahoo call
  const s2 = sources();
  const { c: c2 } = await runAt(w, DAY + 'T20:53:00+08:00', s2);   // within the first back-off (5 min)
  assert.equal(c2.sources.SRC_YAHOO, 'backing off');
  assert.ok(!s2.log.urls.some((u) => u.includes('yahoo')));

  // down part way (MY's code: HTTP 5xx after a retry): what came is kept, the rest is "no data" with the cause
  const w2 = await world(), s3 = sources({ yahoo: (code) => (code === '1155.KL' ? J({}, 503) : null) });
  const { c: c3 } = await runAt(w2, DAY + 'T14:40:00+08:00', s3);
  assert.equal(c3.sources.SRC_YAHOO, 'ok 2, no data 1');
  assert.equal((await statusOf(w2.pg, 'SRC_YAHOO')).last_error, 'Yahoo: HTTP 5xx, no data 1');
  const p3 = await prices(w2.pg);
  assert.equal(p3['SG/C38U'].source, 'SRC_YAHOO');
  assert.equal(p3['MY/MAYBANK'], undefined, 'no MY price invented');

  // a network failure: the same, never a crash
  const w3 = await world(), s4 = sources({ yahoo: () => { throw new TypeError('fetch failed'); } });
  const { c: c4 } = await runAt(w3, DAY + 'T14:40:00+08:00', s4);
  assert.equal(c4.sources.SRC_YAHOO, 'Yahoo: network');
  assert.equal((await statusOf(w3.pg, 'SRC_YAHOO')).last_error, 'Yahoo: network');
});

test('Y-3: never overwrite a newer price: a newer stored row stays; Yahoo and Marketstack on one row in one run write the newer once', async () => {
  const w = await world(`insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, source, delayed_by)
    values ('SG', 'C38U', 9.99, 9.9, 'SGD', 'unit', '${DAY}T14:39:00+08:00', 'SRC_SG', 0);`);
  const { c } = await runAt(w, DAY + 'T14:40:00+08:00', sources());
  const p = await prices(w.pg);
  assert.deepEqual([p['SG/C38U'].price, p['SG/C38U'].source], ['9.99', 'SRC_SG'], 'Yahoo\'s 14:20 quote never replaces a 14:39 price');
  assert.equal(c.keptNewer, 1);
  assert.equal(p['MY/MAYBANK'].source, 'SRC_YAHOO', 'the other rows are written');

  // 17:45: Yahoo's after-close run (C38U at 17:14) and Marketstack's 17:40 slot both price C38U
  const w2 = await world();
  const { c: c2 } = await runAt(w2, DAY + 'T17:45:00+08:00', sources({ at: DAY + 'T17:14:00+08:00' }));
  assert.match(c2.sources.SRC_SG, /^ok /, 'Marketstack ran');
  const p2 = await prices(w2.pg);
  assert.deepEqual([p2['SG/C38U'].price, p2['SG/C38U'].source], ['2.31', 'SRC_YAHOO'], 'one write: the newer (Yahoo 17:14), not the end-of-day bar stamped 08:00');
  const bars = (await w2.pg.query(`select source from public.inv_price_daily where market = 'SG' and symbol = 'C38U'`)).rows;
  assert.ok(bars.length && bars.every((b) => b.source === 'SRC_SG'), 'Marketstack\'s daily bars are still kept');
});

test('Y-4: when Yahoo runs, per market and per row: every run while open; in a lunch break and after the close until each row\'s price was fetched after the session end + delay + 5 min (or an end-of-day close is in)', () => {
  const src = CAL.sources.SRC_YAHOO, rows = [{ market: 'SG', symbol: 'ES3' }, { market: 'MY', symbol: 'MAYBANK' }];
  const row = (m, sym, fetched, source = 'SRC_YAHOO', asOf) => [`${m}/${sym}`, { market: m, symbol: sym, source, as_of: asOf || new Date(T(fetched) - 20 * 60e3).toISOString(), fetched_at: new Date(T(fetched)).toISOString() }];
  const st = (okAt) => new Map(okAt ? rows.map((r) => row(r.market, r.symbol, DAY + 'T' + okAt + ':00+08:00')) : []);
  const at = (hm, okAt) => core.dueMarkets(src, CAL, T(DAY + 'T' + hm + ':00+08:00'), st(okAt), rows);
  assert.deepEqual(at('08:30'), [], 'before the open');
  assert.deepEqual(at('10:00', '09:30'), ['SG', 'MY']);
  assert.deepEqual(at('12:15', '12:00'), ['SG', 'MY'], 'SG\'s lunch from 12:00: its morning\'s late trades');
  assert.deepEqual(at('12:45', '12:30'), ['MY'], 'SG\'s morning is in; MY\'s lunch from 12:30');
  assert.deepEqual(at('13:30', '13:00'), ['SG'], 'MY\'s lunch, once its morning is in');
  assert.deepEqual(at('17:30', '17:00'), ['SG', 'MY'], 'after each close, until fetched after close + 25 min');
  assert.deepEqual(at('18:00', '17:30'), ['SG'], 'MY done (17:25); SG closes 17:16: until 17:41');
  assert.deepEqual(at('18:30', '18:00'), [], 'both done');
  assert.deepEqual(at('21:00'), ['SG', 'MY'], 'never fetched since the close: still due (with the back-off on errors)');
  // per row: one MY row fetched after 17:25, another not (capped or failed): MY stays due
  const two = [...rows, { market: 'MY', symbol: 'TENAGA' }], mixed = new Map([row('MY', 'MAYBANK', DAY + 'T17:30:00+08:00'), row('MY', 'TENAGA', DAY + 'T17:00:00+08:00'), row('SG', 'ES3', DAY + 'T17:45:00+08:00')]);
  assert.deepEqual(core.dueMarkets(src, CAL, T(DAY + 'T18:00:00+08:00'), mixed, two), ['MY']);
  // EODHD's close of the day (an end-of-day source) is final, whenever fetched
  const eod = new Map([row('MY', 'MAYBANK', DAY + 'T20:45:00+08:00', 'SRC_MY', DAY + 'T09:00:00Z'), row('SG', 'ES3', DAY + 'T18:00:00+08:00')]);
  assert.deepEqual(core.dueMarkets(src, CAL, T(DAY + 'T21:00:00+08:00'), eod, rows), []);
  assert.deepEqual(core.dueMarkets(src, CAL, T('2026-12-25T10:00:00+08:00'), new Map(), rows), [], 'a holiday');
  assert.deepEqual(core.dueMarkets(src, CAL, T('2026-12-19T10:00:00+08:00'), new Map(), rows), [], 'a Saturday');
  assert.equal(core.due('SRC_YAHOO', src, CAL, new Map(), T('2026-12-19T10:00:00+08:00')), 'market closed');
  const h = [{ market: 'MY', shares: '500' }, { market: 'SG', shares: '1000' }];
  const snap = (hm) => core.snapshotsDue(CAL, h, T(DAY + 'T' + hm + ':00+08:00')).map((x) => x.market).sort();
  assert.deepEqual(snap('17:10'), [], 'MY closed at 17:00, but its Yahoo close is not in before 17:25');
  assert.deepEqual(snap('17:30'), ['MY']);
  assert.deepEqual(snap('17:45'), ['MY', 'SG']);
});

test('Y-5: the day\'s snapshot holds the close: never a delayed mid-session trade (an after-close call failed); taken once each held row\'s price is final', async () => {
  const h = [{ market: 'MY', symbol: 'MAYBANK', quote_code: '1155', shares: '100', unit: 'unit', avg_cost: '10', currency: 'MYR', account: '' }];
  const at = T('2026-12-16T17:30:00+08:00'), wanted = core.snapshotsDue(CAL, h, at);
  assert.deepEqual(wanted, [{ market: 'MY', date: '2026-12-16' }]);
  const p = (fetched, source = 'SRC_YAHOO', asOf = '2026-12-16T16:40:00+08:00') => [{ market: 'MY', symbol: 'MAYBANK', price: '10.50', prev_close: '10.40', currency: 'MYR', unit: 'unit',
    as_of: new Date(T(asOf)).toISOString(), fetched_at: new Date(T(fetched)).toISOString(), source, delayed_by: 20, status: 'ok' }];
  const n = (prices) => core.buildSnapshots(CAL, A, h, prices, wanted, new Set(), at).length;
  assert.equal(n(p('2026-12-16T17:00:00+08:00')), 0, 'the 16:40 trade fetched at 17:00 (the 17:30 call failed): no snapshot yet');
  assert.equal(n(p('2026-12-16T17:30:00+08:00', 'SRC_YAHOO', '2026-12-16T17:00:00+08:00')), 1, 'fetched after 17:25: the close');
  assert.equal(n(p('2026-12-16T20:45:00+08:00', 'SRC_MY', '2026-12-16T17:00:00+08:00')), 1, 'EODHD\'s close (end of day)');
  assert.equal(n(p('2026-12-15T17:30:00+08:00', 'SRC_YAHOO', '2026-12-15T17:00:00+08:00')), 0, 'only an older day\'s price: no snapshot for today (as before)');

  // the job: 17:00 (a delayed 16:40 trade), 17:30 Yahoo refused (no snapshot), 18:00 Yahoo answers: the snapshot holds its close
  const w = await world();
  await runAt(w, DAY + 'T17:00:00+08:00', sources({ at: DAY + 'T16:40:00+08:00' }));
  await runAt(w, DAY + 'T17:30:00+08:00', sources({ yahoo: () => J({}, 429) }));
  const snaps = async () => (await w.pg.query(`select market, lines from public.inv_snapshots where market = 'MY' and snap_date = '${DAY}'`)).rows;
  assert.equal((await snaps()).length, 0, 'no MY snapshot from the 16:40 trade');
  await runAt(w, DAY + 'T18:00:00+08:00', sources({ at: DAY + 'T17:00:00+08:00', }));
  const s = await snaps();
  assert.equal(s.length, 1);
  assert.equal(Number(s[0].lines[0].price), 10.36, 'the price fetched after the close');
});

test('Y-6: after the close the Yahoo pass goes on run after run until every held code has its final price (25 a run), per market', async () => {
  const { pg, db } = await makeDb(), w = { pg, db };
  const codes = Array.from({ length: 30 }, (_, i) => String(1001 + i));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ` +
    codes.map((c) => `('${A}', 'MY', 'M${c}', '${c}', 100, 'unit', 4, 'MYR')`).join(', ') + ';');
  const asked = async (hm) => { const s = sources({ at: DAY + 'T17:00:00+08:00' }); const { c } = await runAt(w, DAY + 'T' + hm + ':00+08:00', s); return { c, codes: s.log.urls.filter((u) => u.includes('query1.finance.yahoo.com')).map((u) => decodeURIComponent(new URL(u).pathname.split('/').pop())) }; };
  const r1 = await asked('17:30');
  assert.equal(r1.codes.length, 25, 'the cap: ES3 and 24 MY codes');
  const r2 = await asked('18:00');
  assert.deepEqual(r2.codes.sort(), ['1025.KL', '1026.KL', '1027.KL', '1028.KL', '1029.KL', '1030.KL', 'ES3.SI'], 'the 6 MY codes left, and ES3 (SG settles at 17:41)');
  const r3 = await asked('18:30');
  assert.deepEqual([r3.codes, r3.c.sources.SRC_YAHOO], [[], 'not due'], 'all final: no more calls');
  const late = (await pg.query(`select count(*)::int as n from public.inv_prices where market = 'MY' and source = 'SRC_YAHOO' and fetched_at >= $1::timestamptz`, [new Date(T(DAY + 'T17:25:00+08:00')).toISOString()])).rows[0].n;
  assert.equal(late, 30, 'each MY code fetched after 17:25');
  assert.equal((await pg.query(`select count(*)::int as n from public.inv_snapshots where market = 'MY' and snap_date = '${DAY}'`)).rows[0].n, 1, 'and the MY snapshot is taken');
});

// QA's check (17 Dec), as QA wrote it
test('Y-QA: each market\'s Yahoo answer is empty, "NA" or unknown: the run says "no data", never "ok", and stores no price', async () => {
  const nothing = { chart: { error: null, result: [] } };
  const na = chart('SGD', null, DAY + 'T14:20:00+08:00', [['2026-12-14', 2.28]]);
  const w = await world(), s = sources({ yahoo: (code) => (code === 'C38U.SI' ? J(na) : code === 'ES3.SI' ? J(nothing)
    : J({ chart: { result: null, error: { code: 'Not Found', description: 'No data found' } } }, 404)) });
  const { c } = await runAt(w, DAY + 'T14:40:00+08:00', s);
  assert.match(String(c.sources.SRC_YAHOO), /^ok 0, no data \d+$/);
  const st = await statusOf(w.pg, 'SRC_YAHOO');
  assert.match(String(st.last_error), /^Yahoo: no data \d+$/);
  assert.ok(!st.last_ok_at, 'never marked ok');
  const p = await prices(w.pg);
  assert.ok(!Object.values(p).some((r) => r.source === 'SRC_YAHOO'), 'no Yahoo price invented');
});

test('DF-2 (data fix 2): the previous close is the previous trading day\'s own close or none: with no bar for Mon 21 Dec, ES3 on Tue 22 Dec has no base (never Friday\'s)', () => {
  const SG = CAL.markets.SG, tz = SG.tz, prev = (d) => core.prevSession(SG, d);
  const ts = (d) => Math.floor(Date.parse(d + 'T09:00:00Z') / 1000);
  const chart = (rows, at) => ({ chart: { result: [{ meta: { regularMarketPrice: 4.80, regularMarketTime: Math.floor(Date.parse(at) / 1000), currency: 'SGD' }, timestamp: rows.map((r) => ts(r[0])), indicators: { quote: [{ close: rows.map((r) => r[1]) }] } }] } });
  const tue = '2026-12-22T03:00:00Z';
  assert.equal(core.yahooQuote(chart([['2026-12-18', 4.75], ['2026-12-21', null], ['2026-12-22', null]], tue), tz, prev).prev_close, null, 'Monday\'s bar is missing: no base, not Friday\'s 4.75');
  assert.equal(core.yahooQuote(chart([['2026-12-18', 4.75], ['2026-12-21', 4.79], ['2026-12-22', null]], tue), tz, prev).prev_close, '4.79', 'Monday\'s close when it is there');
  assert.equal(core.prevSession(SG, '2026-12-28'), '2026-12-24', 'Mon 28 Dec: the trading day before is Thu 24 Dec (25 Dec closed, the weekend)');
});

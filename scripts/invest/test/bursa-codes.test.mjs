// MY names -> Bursa numbers in the price job (008), on PGlite with 008 and 009 run for real, a MADE-UP Bursa list and
// made-up quotes. The owner's MAXIS, MAYBANK and SCICOM had no Exchange code, so the job asked EODHD for NAME.KLSE.
//   node --test --test-concurrency=1 scripts/invest/test/bursa-codes.test.mjs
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
// a made-up Bursa list: the names the tests need, and filler so it is long enough to replace a list
const LIST = [['6012', 'Maxis Berhad'], ['4677', 'YTL Corporation Berhad'], ['6742', 'YTL Power International Berhad'], ['5109', 'YTL Hospitality REIT'],
  ['1155', 'Malayan Banking Berhad'], ['0099', 'Scicom (MSC) Berhad'], ['5347', 'Tenaga Nasional Berhad']]
  .concat(Array.from({ length: 60 }, (_, i) => [String(7000 + i), 'Filler Holdings ' + i + ' Berhad']))
  .map(([Code, Name]) => ({ Code, Name, Country: 'Malaysia', Exchange: 'KLSE', Currency: 'MYR', Type: 'Common Stock', Isin: null }));

async function world(opts = {}) {
  const { pg, db } = await makeDb();
  if (opts.with008 !== false) for (const f of ['008_inv_symbol_codes.sql', '009_inv_price_now.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
    ('${A}', 'MY', 'MAXIS', null, 1000, 'unit', 4, 'MYR'), ('${A}', 'MY', 'MAYBANK', null, 1000, 'unit', 9.8, 'MYR'),
    ('${A}', 'MY', 'SCICOM', null, 1000, 'unit', 0.9, 'MYR'), ('${A}', 'MY', 'YTL', null, 1000, 'unit', 2.1, 'MYR'),
    ('${A}', 'MY', 'TENAGA', '5347', 100, 'unit', 13, 'MYR');`);
  if (opts.with008 !== false && opts.alias !== false) await pg.exec(`insert into public.inv_symbol_alias (user_id, market, alias, code) values ('${A}', 'MY', 'MAYBANK', '1155');`);
  const w = { pg, db, urls: [] };
  w.fetch = async (u) => {
    w.urls.push(u.replace(/api_token=[^&]+/, 'api_token=KEY'));
    if (u.includes('/exchange-symbol-list/KLSE')) return new Response(JSON.stringify(w.list || LIST), { status: 200 });
    // a made-up index list: one KLCI row among others (codes here are made up)
    if (u.includes('/exchange-symbol-list/INDX')) return new Response(JSON.stringify([{ Code: 'TESTKLCI', Name: 'FTSE Bursa Malaysia KLCI' }, { Code: 'TESTSPX', Name: 'S&P 500 Index' }, { Code: 'TESTKLCITR', Name: 'FTSE Bursa Malaysia KLCI Total Return' }]), { status: 200 });
    if (u.includes('/api/eod/')) return new Response(JSON.stringify([{ date: '2026-12-15', open: 2.4, high: 2.6, low: 2.3, close: 2.45, volume: 100 }, { date: '2026-12-16', open: 2.45, high: 2.6, low: 2.4, close: 2.5, volume: 120 }]), { status: 200 });
    if (u.includes('/real-time/')) {
      const first = decodeURIComponent(u.split('/real-time/')[1].split('?')[0]), rest = (new URL(u).searchParams.get('s') || '').split(',').filter(Boolean);
      return new Response(JSON.stringify([first, ...rest].map((code) => ({ code, close: 2.5, previousClose: 2.4, timestamp: Math.floor(w.now / 1000) - 600 }))), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  };
  w.run = (now) => { w.now = now; return core.run({ db, cal: CAL, env: ENV, now, fetch: w.fetch }); };
  w.state = async () => Object.fromEntries((await pg.query(`select symbol, state, code, candidates, reason from public.inv_symbol_status order by symbol`)).rows.map((r) => [r.symbol, r]));
  w.eodhd = async () => ((await pg.query(`select calls_count from public.inv_sync_status where source = 'EODHD'`)).rows[0] || {}).calls_count;
  return w;
}
const realtime = (w) => w.urls.filter((u) => u.includes('/real-time/') || u.includes('/api/eod/'));
const codesAsked = (w) => realtime(w).flatMap((u) => [decodeURIComponent(u.split(u.includes('/api/eod/') ? '/api/eod/' : '/real-time/')[1].split('?')[0]), ...(new URL(u).searchParams.get('s') || '').split(',').filter(Boolean)]);

test('BC-1: the first run fills the Bursa list with ONE call, then prices MY by number: alias, one match, never NAME.KLSE', async () => {
  const w = await world();
  const c = await w.run(T('2026-12-16T20:50:00+08:00'));                    // a Wednesday, MY's end-of-day slot (20:45)
  assert.equal(w.urls.filter((u) => u.includes('exchange-symbol-list/KLSE')).length, 1, 'one call for the whole list');
  assert.equal(w.urls.filter((u) => u.includes('exchange-symbol-list/INDX')).length, 1, 'and one, once, for KLCI\'s index code');
  assert.deepEqual([c.klci, (await w.pg.query(`select code, type from public.inv_symbol_dir where type = 'INDEX'`)).rows], ['found', [{ code: 'TESTKLCI.INDX', type: 'INDEX' }]], 'the one KLCI row (not the total-return one)');
  assert.equal(w.urls.find((u) => u.includes('exchange-symbol-list')), 'https://eodhd.com/api/exchange-symbol-list/KLSE?api_token=KEY&fmt=json');
  assert.deepEqual([c.directory, (await w.pg.query(`select count(*)::int as n from public.inv_symbol_dir where market = 'MY' and coalesce(type, '') <> 'INDEX'`)).rows[0].n], ['ok ' + LIST.length, LIST.length]);
  const s = await w.state();
  assert.deepEqual([s.MAXIS.state, s.MAXIS.code, s.MAXIS.reason], ['auto', '6012', 'matched Maxis Berhad: confirm'], 'MAXIS -> Maxis Berhad, the name\'s first word');
  assert.deepEqual([s.SCICOM.state, s.SCICOM.code], ['auto', '0099'], 'SCICOM -> Scicom (MSC) Berhad');
  assert.deepEqual([s.MAYBANK.state, s.MAYBANK.code], ['ok', '1155'], 'MAYBANK: the owner\'s alias (the list says Malayan Banking)');
  assert.deepEqual([s.YTL.state, s.YTL.code, s.YTL.candidates.map((x) => x.code)], ['needs_code', null, ['5109', '4677', '6742']], 'YTL: several matches, a pick-list, no guess');
  assert.equal(s.TENAGA, undefined, 'a row with its number needs no lookup');
  const asked = codesAsked(w);
  assert.deepEqual(asked.filter((x) => /\.KLSE$/.test(x)).sort(), ['0099.KLSE', '1155.KLSE', '5347.KLSE', '6012.KLSE'], 'priced by number only');
  assert.ok(!asked.some((x) => /^(MAXIS|MAYBANK|SCICOM|YTL)\.KLSE$/.test(x)), 'never a name: no call spent on nothing');
  assert.deepEqual([c.sources.SRC_MY, await w.eodhd()], ['ok 5', 1 + 1 + 4 + 1 + 1], 'EODHD: the list 1 + KLCI\'s code 1 + 4 MY tickers + KLCI 1 + gold 1');
  assert.ok(codesAsked(w).includes('TESTKLCI.INDX'), 'KLCI with the evening close');
  const p = (await w.pg.query(`select symbol from public.inv_prices where market = 'MY' order by symbol`)).rows.map((r) => r.symbol);
  assert.deepEqual(p, ['KLCI', 'MAXIS', 'MAYBANK', 'SCICOM', 'TENAGA'], 'stored under the owner\'s names, and KLCI');
});

test('BC-2: the list costs one call a week: not again the same day or week, again on a Sunday when a week old; a short answer is kept out', async () => {
  const w = await world();
  await w.run(T('2026-12-16T20:50:00+08:00'));
  const n = () => w.urls.filter((u) => u.includes('exchange-symbol-list/KLSE')).length;
  await w.run(T('2026-12-16T21:50:00+08:00')); await w.run(T('2026-12-20T09:00:00+08:00'));   // the same day; Sunday, 4 days old
  assert.equal(n(), 1);
  w.list = LIST.slice(0, 10);                                                                // a broken, short answer
  const c = await w.run(T('2026-12-27T09:00:00+08:00'));                                     // Sunday, 11 days old
  assert.deepEqual([n(), c.directory, (await w.pg.query(`select count(*)::int as n from public.inv_symbol_dir where coalesce(type, '') <> 'INDEX'`)).rows[0].n], [2, 'too short: kept', LIST.length]);
});

test('BC-3: within the shared free limit only; and before 008 the job runs as before', async () => {
  const w = await world();
  await w.pg.query(`insert into public.inv_sync_status (source, calls_day, calls_count) values ('EODHD', '2026-12-16', 18)`);
  const c = await w.run(T('2026-12-16T09:00:00+08:00'));
  assert.deepEqual([c.directory, w.urls.filter((u) => u.includes('eodhd.com')).length, await w.eodhd()], ['budget', 0, 18], 'the cap is reached: no EODHD call');
  const o = await world({ with008: false });
  const oc = await o.run(T('2026-12-16T20:50:00+08:00'));
  assert.equal(oc.directory, undefined);
  assert.ok(codesAsked(o).includes('MAXIS.KLSE'), 'without 008 nothing changes (the form\'s code is the way then)');
});

test('BC-4: KLCI with the evening end of day, by the code from the index list: one call, stored as MY/KLCI; never looked up again', async () => {
  const w = await world();
  await w.run(T('2026-12-16T20:50:00+08:00'));
  const c = await w.run(T('2026-12-17T20:50:00+08:00'));
  assert.ok(codesAsked(w).includes('TESTKLCI.INDX'), 'priced by its index code');
  assert.equal(w.urls.filter((u) => u.includes('exchange-symbol-list/INDX')).length, 1, 'the index list was asked once');
  const k = (await w.pg.query(`select price::text as price, currency, source from public.inv_prices where market = 'MY' and symbol = 'KLCI'`)).rows[0];
  assert.deepEqual([k && k.currency, k && k.source], ['MYR', 'SRC_MY'], JSON.stringify(c.sources));
});

test('BC-5: no alias of the owner: the built-in short names (data/invest-markets.json) find MAYBANK by its company name; a short name never stands for a code', async () => {
  assert.equal(CAL.bursaShortNames.MAYBANK, 'Malayan Banking', 'the seed holds the start of a company name');
  assert.ok(Object.values(CAL.bursaShortNames).every((v) => typeof v === 'string' && !/^\d{4}$/.test(v)), 'name starts only, never a Bursa number');
  const w = await world({ alias: false });
  await w.run(T('2026-12-16T20:50:00+08:00'));
  const s = await w.state();
  assert.deepEqual([s.MAYBANK.state, s.MAYBANK.code, /Malayan Banking/.test(s.MAYBANK.reason)], ['auto', '1155', true], 'MAYBANK -> Malayan Banking Berhad (1155) from the seed, shown to confirm');
  assert.ok(codesAsked(w).includes('1155.KLSE'), 'priced by the number');
  assert.ok(!codesAsked(w).includes('MAYBANK.KLSE'), 'never by the name');
});

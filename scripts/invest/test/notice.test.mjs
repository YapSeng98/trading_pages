// T2 (design §4.2): the price run's public notice and log line come only from benchmark rows (US SPY, SG ES3, Crypto,
// Gold XAU), which every run asks for whatever is held, so the words never tell what the owner holds: no counts, no
// symbols, the same line with or without holdings. A listed market whose benchmark was due and got no data makes it a
// warning. PGlite with the real migrations; every source is a stand-in (no network). Made-up holdings only.
//   PGLITE=<pglite dist/index.js> node --test --test-concurrency=1 scripts/invest/test/notice.test.mjs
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
const MIN = 60e3;
// words that must never be public: symbols, codes, the owner's id, source ids, counts and the old per-source lines
const NEVER = ['SPY', 'ES3', 'BTC', 'ETH', 'SOL', 'XAU', 'AAPL', 'FRAC', 'C38U', 'D05', 'MAYBANK', '1155', '.SI', '.KL', 'SRC_', 'nothing held',
  'written', 'budget', 'partial', 'USDSGD', 'MYR', 'MY ', 'FX', 'http', A];

// Every source answers `now`-relative: Finnhub 15 min old, Yahoo 20 min, Coinbase 1 min, gold 2 min (moving unless frozen).
function sources(now, o = {}) {
  const urls = [];
  let gold = 0;
  const fetch = async (url) => {
    urls.push(url);
    const u = new URL(url);
    if (u.host === 'finnhub.io') {
      if (o.finnhubEmpty) return J({ c: 0, d: null, dp: null, h: 0, l: 0, o: 0, pc: 0, t: 0 });
      return J({ c: 500.25, pc: 498.1, o: 499, h: 501, l: 497, t: Math.floor((now - 15 * MIN) / 1000) });
    }
    if (/^query[12]\.finance\.yahoo\.com$/.test(u.host)) {
      const at = Math.floor((now - 20 * MIN) / 1000), day = Math.floor(now / 1000) - 86400;
      return J({ chart: { error: null, result: [{ meta: { currency: 'SGD', regularMarketPrice: 4.5, regularMarketTime: at }, timestamp: [day], indicators: { quote: [{ close: [4.4] }] } }] } });
    }
    if (u.host === 'api.exchange.coinbase.com') {
      if (o.coinbaseDown) throw new TypeError('fetch failed');
      if (u.pathname.endsWith('/ticker')) return J({ price: '100.5', time: new Date(now - MIN).toISOString() });
      const d0 = Math.floor(Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000);
      return J([[d0, 99, 101, 100, 100.5, 10], [d0 - 86400, 98, 100, 99, 100, 10]]);
    }
    if (u.host === 'api.gold-api.com') return J({ name: 'Gold', price: o.goldFrozen ? 4000 : 4000 + 0.25 * gold++, symbol: 'XAU', updatedAt: new Date(now - 2 * MIN).toISOString() });
    if (u.host === 'api.frankfurter.dev') {
      const q = u.searchParams.get('symbols'), b = u.searchParams.get('base');
      return J({ base: b, rates: { [new Date(now - 86400e3).toISOString().slice(0, 10)]: { [q]: 1.3 } } });
    }
    return J({ data: [] });   // EODHD / Marketstack: nothing (they keep their own slots)
  };
  return { urls, fetch, sleep: async () => {} };
}
const HOLD = `insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
  ('${A}', 'US', 'AAPL', null, 10, 'unit', 150, 'USD'), ('${A}', 'US', 'FRAC', null, 0.5, 'unit', 90, 'USD'), ('${A}', 'US', 'SPY', null, 3, 'unit', 400, 'USD'),
  ('${A}', 'SG', 'C38U', 'C38U', 1000, 'unit', 2.1, 'SGD'), ('${A}', 'SG', 'D05', 'D05', 200, 'unit', 38, 'SGD'), ('${A}', 'MY', 'MAYBANK', '1155', 500, 'unit', 9.8, 'MYR'),
  ('${A}', 'CRYPTO', 'BTC', null, 0.1, 'unit', 60000, 'USD'), ('${A}', 'CRYPTO', 'SOL', null, 5, 'unit', 100, 'USD'), ('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD');`;
async function world(sql = '') {
  const w = await makeDb();
  if (sql) await w.pg.exec(sql);
  return w;
}
async function runAt(w, when, o = {}) {
  const now = T(when), s = sources(now, o), logs = [];
  await w.pg.exec('set role inv_price_writer');
  try { return { c: await core.run({ db: w.db, cal: CAL, env: { ...ENV, ...(o.env || {}) }, now, fetch: s.fetch, sleep: s.sleep, log: (m) => logs.push(m) }), logs, urls: s.urls }; }
  finally { await w.pg.exec('reset role'); }
}
const noticeOf = (logs) => logs.filter((l) => /^::(notice|warning) title=Prices::/.test(l));
const LINE = /^US [a-z ()]+ · SG [a-z ()]+ · Crypto [a-z ()]+ · Gold [a-z ()]+( · newest \d+ min)?$/;
const shape = (r) => {
  const n = noticeOf(r.logs);
  assert.equal(n.length, 1, 'one notice per run: ' + JSON.stringify(r.logs));
  const words = n[0].replace(/^::(notice|warning) title=Prices::/, '');
  assert.match(words, LINE, 'only the four benchmark markets, in words');
  assert.ok(r.logs.includes(words), 'the log line says the same words as the notice');
  for (const l of r.logs) for (const bad of NEVER) assert.ok(!l.includes(bad), `public line holds "${bad}": ${l}`);
  return { level: n[0].startsWith('::warning') ? 'warning' : 'notice', words };
};
const TUE_US_OPEN = '2026-12-15T23:30:00+08:00';   // US open (10:30 New York), SG after its close, gold open, crypto always

test('N-1: the same words with or without holdings (a held benchmark, many held rows, MY and FX held): only benchmark rows count', async () => {
  const empty = shape(await runAt(await world(), TUE_US_OPEN));
  const held = shape(await runAt(await world(HOLD), TUE_US_OPEN));
  assert.deepEqual(held, empty, 'the holdings change nothing in the public line');
  assert.deepEqual(empty, { level: 'notice', words: 'US ok · SG ok · Crypto ok · Gold ok · newest 1 min' });
});

test('N-2: a due benchmark with no data is a warning, said as "no data"; the other markets keep their words', async () => {
  const r = shape(await runAt(await world(HOLD), TUE_US_OPEN, { finnhubEmpty: true }));
  assert.deepEqual(r, { level: 'warning', words: 'US no data · SG ok · Crypto ok · Gold ok · newest 1 min' });
});

test('N-3: gold repeating its price (a frozen feed) is "no data (price unchanged)", a warning', async () => {
  const w = await world();
  shape(await runAt(w, TUE_US_OPEN, { goldFrozen: true }));
  const r = shape(await runAt(w, '2026-12-15T23:55:00+08:00', { goldFrozen: true }));
  assert.equal(r.level, 'warning');
  assert.match(r.words, / · Gold no data \(price unchanged\) · /);
});

test('N-4: a source that fails is "error" (a warning); the next run says "backing off" (a notice)', async () => {
  const w = await world();
  const a = shape(await runAt(w, TUE_US_OPEN, { coinbaseDown: true }));
  assert.equal(a.level, 'warning');
  assert.match(a.words, / · Crypto error · /);
  const b = shape(await runAt(w, '2026-12-15T23:32:00+08:00', { coinbaseDown: true }));
  assert.match(b.words, / · Crypto backing off · /);
  assert.equal(b.level, 'notice');
});

test('N-5: a weekend: US, SG and gold "closed", crypto still ok', async () => {
  const r = shape(await runAt(await world(HOLD), '2026-12-20T12:00:00+08:00'));
  assert.equal(r.level, 'notice');
  assert.match(r.words, /^US closed · SG closed · Crypto ok · Gold closed · newest \d+ min$/);
});

test('N-6: no Finnhub key while the US is open: "US no key", a warning', async () => {
  const r = shape(await runAt(await world(), TUE_US_OPEN, { env: { INV_SRC_FINNHUB_KEY: '' } }));
  assert.equal(r.level, 'warning');
  assert.match(r.words, /^US no key · /);
});

test('N-7: SG in its lunch break with the benchmark already final: "SG not due"', async () => {
  const w = await world();
  shape(await runAt(w, '2026-12-15T12:30:00+08:00'));                 // fetched after the 12:00 break + 25 min settle
  const r = shape(await runAt(w, '2026-12-15T12:40:00+08:00'));
  assert.match(r.words, /^US [a-z ]+ · SG not due · Crypto ok · /);
});

test('N-8: Yahoo asks for the benchmark first, so 30 held SG names with older prices never push ES3 out of the 25 a run', async () => {
  const names = Array.from({ length: 30 }, (_, i) => `Z${String(i).padStart(3, '0')}`);
  const sql = `insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ${names.map((n) => `('${A}', 'SG', '${n}', '${n}', 10, 'unit', 1, 'SGD')`).join(', ')};
    insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, fetched_at, source, delayed_by) values
    ${names.map((n) => `('SG', '${n}', 1, 1, 'SGD', 'unit', '2026-12-14T09:00:00Z', '2026-12-14T09:00:00Z', 'SRC_YAHOO', 20)`).join(', ')},
    ('SG', 'ES3', 4.4, 4.3, 'SGD', 'unit', '2026-12-15T01:00:00Z', '2026-12-15T01:00:00Z', 'SRC_YAHOO', 20);`;
  const when = '2026-12-15T10:30:00+08:00';                            // SG open
  const many = await runAt(await world(sql), when), none = await runAt(await world(`insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, fetched_at, source, delayed_by) values ('SG', 'ES3', 4.4, 4.3, 'SGD', 'unit', '2026-12-15T01:00:00Z', '2026-12-15T01:00:00Z', 'SRC_YAHOO', 20);`), when);
  const ys = many.urls.filter((u) => u.includes('yahoo'));
  assert.equal(ys.length, 25, 'at most 25 Yahoo calls a run');
  assert.ok(ys[0].includes('/ES3.SI?'), 'the benchmark is asked first');
  assert.match(shape(many).words, / · SG ok · /);
  assert.equal(shape(many).words.split(' · ')[1], shape(none).words.split(' · ')[1], "SG's word is the same with 30 held names or none");
});

test('N-9: summary() is the notice\'s words; the per-source detail is not in the public line', async () => {
  const r = await runAt(await world(HOLD), TUE_US_OPEN);
  assert.equal(core.summary(r.c), shape(r).words);
  assert.ok(r.c.sources.SRC_FX && r.c.sources.SRC_US, 'the per-source tally is still kept for the status table');
});

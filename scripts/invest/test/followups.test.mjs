// Reliability follow-ups (CR cr-multi-2026-12-28 §5, signals review P8). PGlite with the real migrations; every source is
// a stand-in (no network). Made-up holdings only.
//   PGLITE=<pglite dist/index.js> TZ=UTC node --test --test-concurrency=1 scripts/invest/test/followups.test.mjs
// FU-1  Finnhub short of budget (54 a run): the benchmark goes first and the list is trimmed to the budget, instead of the
//       whole source being skipped (54+ US holdings used to leave SPY unasked: "US no data", a holdings-count signal).
// FU-3  the trimmed list goes oldest stored price first (CR 2026-12-29), so the holdings left out of one run are the first
//       asked in the next: every holding is priced within two runs.
// FU-2  P8: a Finnhub daily bar is written only when the quote's own date is the session's (a stale quote after a closure
//       the calendar doesn't know was stored as a duplicate bar for the new day).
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
function sources(now, o = {}) {
  const urls = [];
  const fetch = async (url) => {
    urls.push(url);
    const u = new URL(url);
    if (u.host === 'finnhub.io') return J({ c: 500.25, pc: 498.1, o: 499, h: 501, l: 497, t: Math.floor((o.quoteAt || now - 15 * MIN) / 1000) });
    if (/^query[12]\.finance\.yahoo\.com$/.test(u.host)) { const at = Math.floor((now - 20 * MIN) / 1000); return J({ chart: { error: null, result: [{ meta: { currency: 'SGD', regularMarketPrice: 4.5, regularMarketTime: at }, timestamp: [at - 86400], indicators: { quote: [{ close: [4.4] }] } }] } }); }
    if (u.host === 'api.exchange.coinbase.com') { if (u.pathname.endsWith('/ticker')) return J({ price: '100.5', time: new Date(now - MIN).toISOString() }); const d0 = Math.floor(Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000); return J([[d0, 99, 101, 100, 100.5, 10]]); }
    if (u.host === 'api.gold-api.com') return J({ name: 'Gold', price: 4000.5, symbol: 'XAU', updatedAt: new Date(now - 2 * MIN).toISOString() });
    if (u.host === 'api.frankfurter.dev') { const q = u.searchParams.get('symbols'), b = u.searchParams.get('base'); return J({ base: b, rates: { [new Date(now - 86400e3).toISOString().slice(0, 10)]: { [q]: 1.3 } } }); }
    return J({ data: [] });
  };
  return { urls, fetch, sleep: async () => {} };
}
async function runAt(w, when, o = {}) {
  const now = T(when), s = sources(now, o), logs = [];
  await w.pg.exec('set role inv_price_writer');
  try { return { c: await core.run({ db: w.db, cal: CAL, env: ENV, now, fetch: s.fetch, sleep: s.sleep, log: (m) => logs.push(m) }), logs, urls: s.urls }; }
  finally { await w.pg.exec('reset role'); }
}
const notice = (logs) => (logs.find((l) => /^::(notice|warning) title=Prices::/.test(l)) || '').replace(/^::(notice|warning) title=Prices::/, '');
const TUE_US_OPEN = '2026-12-15T23:30:00+08:00';

test('FU-1: 60 US holdings (Finnhub allows 54 a run): SPY goes first, 54 calls are made, and the public line says "US ok"', async () => {
  const w = await makeDb();
  const rows = Array.from({ length: 60 }, (_, i) => `('${A}', 'US', 'T${String(i).padStart(2, '0')}', null, 1, 'unit', 10, 'USD')`).join(', ');
  await w.pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ${rows};`);
  const r = await runAt(w, TUE_US_OPEN);
  const fh = r.urls.filter((u) => /finnhub\.io/.test(u)).map((u) => new URL(u).searchParams.get('symbol'));
  assert.equal(fh[0], 'SPY', 'the benchmark is asked first: ' + fh.slice(0, 3).join(','));
  assert.equal(fh.length, 54, 'trimmed to the budget (54), not skipped: ' + fh.length);
  assert.match(notice(r.logs), /^US ok · /, notice(r.logs));
  const priced = (await w.pg.query("select count(*)::int as n from public.inv_prices where market = 'US'")).rows[0].n;
  assert.equal(priced, 54, 'SPY and 53 holdings are priced this run; the other 7 have no price yet and go first in the next run (FU-3)');
});

test('FU-3: the holdings left out of a trimmed run are the first asked in the next (oldest stored price first): all 60 are priced after two runs', async () => {
  const w = await makeDb();
  const rows = Array.from({ length: 60 }, (_, i) => `('${A}', 'US', 'T${String(i).padStart(2, '0')}', null, 1, 'unit', 10, 'USD')`).join(', ');
  await w.pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ${rows};`);
  const asked = (r) => r.urls.filter((u) => /finnhub\.io/.test(u)).map((u) => new URL(u).searchParams.get('symbol'));
  const r1 = await runAt(w, TUE_US_OPEN), a1 = asked(r1);
  const left = Array.from({ length: 60 }, (_, i) => 'T' + String(i).padStart(2, '0')).filter((x) => !a1.includes(x));
  assert.equal(left.length, 7, 'run 1 leaves 7 out: ' + left.join(','));
  const r2 = await runAt(w, '2026-12-15T23:45:00+08:00'), a2 = asked(r2);
  assert.equal(a2[0], 'SPY', 'the benchmark still first');
  assert.deepEqual(a2.slice(1, 8), left, 'the 7 left out (no stored price) come next, before any holding priced in run 1');
  const priced = (await w.pg.query("select count(*)::int as n from public.inv_prices where market = 'US'")).rows[0].n;
  assert.equal(priced, 61, 'SPY and all 60 holdings have a price after two runs');
});

test('FU-2: after the US close, a Finnhub quote from an earlier day writes no bar for the new session; a quote from that day does', async () => {
  const after = '2026-12-16T05:10:00+08:00';   // Tue 15 Dec, 16:10 New York: the session is closed
  const stale = T('2026-12-14T21:00:00Z'), fresh = T('2026-12-15T21:00:00Z');   // Mon's close, Tue's close (16:00 New York)
  const bars = async (w) => (await w.pg.query("select bar_date::text as d from public.inv_price_daily where market = 'US' and symbol = 'SPY' order by bar_date")).rows.map((x) => x.d);
  const w1 = await makeDb();
  const r1 = await runAt(w1, after, { quoteAt: stale });
  assert.ok(r1.urls.some((u) => /finnhub\.io/.test(u)), 'Finnhub is asked after the close');
  assert.deepEqual(await bars(w1), [], 'a stale quote (Mon 14 Dec) is not stored as Tue 15 Dec\'s bar');
  const w2 = await makeDb();
  await runAt(w2, after, { quoteAt: fresh });
  assert.deepEqual(await bars(w2), ['2026-12-15'], 'the quote of the session itself gives its bar');
});

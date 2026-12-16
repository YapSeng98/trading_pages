// QA 2026-12-16, the owner's bug: an SG stock gets no current price after adding.
// Marketstack knows SGX stocks by their SGX code (D05 = DBS, O39 = OCBC, ...) as "{code}.XSES". The app has a name->code
// lookup only for Bursa (MY); for SG the symbol typed is sent as it is. A name ("DBS") becomes DBS.XSES, Marketstack has
// nothing for it, and the owner only reads "No price for this symbol from the source yet." with no hint to type the SGX code.
// The other tests' stand-in Marketstack answers every symbol, so this never showed. Here it knows D05.XSES only.
//   node --test --test-concurrency=1 scripts/invest/test/sg-no-price.test.mjs  (QA's test, moved here with the fix)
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
const J = (b, s = 200) => new Response(b === undefined ? '' : JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });

// Marketstack as it is: a bar for a real SGX code, no data for anything else
const marketstack = (urls) => async (u) => {
  urls.push(u.replace(/access_key=[^&]+/, 'access_key=KEY'));
  if (u.includes('api.marketstack.com/v2/eod')) {                // v2 only: v1 is deprecated after 30 June 2025
    const s = new URL(u).searchParams.get('symbols'), hit = s === 'D05.XSES';
    return J({ pagination: { limit: 2, offset: 0, count: hit ? 2 : 0, total: hit ? 2 : 0 },
      data: hit ? [{ symbol: 'D05.XSES', exchange: 'XSES', date: '2026-12-15T00:00:00+0000', close: 39.1 }, { symbol: 'D05.XSES', exchange: 'XSES', date: '2026-12-14T00:00:00+0000', close: 38.8 }] : [] });
  }
  if (u.includes('api.marketstack.com/v2/tickers') || u.includes('api.marketstack.com/v2/exchanges/XSES/tickers'))
    return J({ data: [{ name: 'DBS GROUP HOLDINGS LTD', symbol: 'D05.XSES', stock_exchange: { mic: 'XSES' } }] });
  return J([]);
};

test('SG-1: the job, an SG stock added by name ("DBS"): it gets the D05 price, or the owner is told to type the SGX code', async () => {
  const { pg, db } = await makeDb();
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'DBS', null, 100, 'unit', 38, 'SGD');`);
  const urls = [];
  const c = await core.run({ db, cal: CAL, env: ENV, now: Date.parse('2026-12-15T17:45:00+08:00'), fetch: marketstack(urls) });
  const sg = (await pg.query(`select price::text as price from public.inv_prices where market = 'SG' and symbol = 'DBS'`)).rows[0];
  const st = (await pg.query(`select last_error from public.inv_sync_status where source = 'SRC_SG'`)).rows[0] || {};
  const asked = urls.filter((u) => u.includes('marketstack'));
  assert.ok(asked.length, 'the 17:40 SG run asked Marketstack: ' + JSON.stringify(c.sources));
  assert.ok(sg || /SGX code/i.test(String(st.last_error)),
    `DBS has a price (via its SGX code D05) or the reason names the SGX code. Asked: ${asked.join(' ')} · SRC_SG: "${c.sources.SRC_SG}" · last_error: ${st.last_error}`);
});

test('SG-2: price on add, SG stock typed by name: a price via D05, or the answer tells the owner to type the SGX code', async () => {
  const { pg } = await makeDb();
  await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '009_inv_price_now.sql'), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'DBS', null, 100, 'unit', 38, 'SGD');`);
  const now = Date.parse('2026-12-16T10:20:00+08:00'), urls = [];
  const deps = {
    now: () => now,
    env: (k) => ({ SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_ROLE_KEY: 'service-test', SUPABASE_ANON_KEY: 'anon-test', ...ENV })[k],
    fetch: marketstack(urls),
    rest: async (u, init = {}) => {
      const url = new URL(u), p = url.pathname;
      if (p === '/auth/v1/user') return J({ id: A });
      if (p.startsWith('/rest/v1/rpc/')) {
        const fn = p.slice(13), args = { ...JSON.parse(init.body), ...(/take_calls|price_now_allow/.test(fn) ? { p_now: new Date(now).toISOString() } : {}) }, ks = Object.keys(args);
        try { const r = await pg.query(`select public.${fn}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`, ks.map((k) => (args[k] && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]))); return J(r.rows[0].v); }
        catch (e) { return J({ message: e.message }, 404); }
      }
      const table = p.slice(9), cols = url.searchParams.get('select'), where = [], vals = [];
      for (const [k, v] of url.searchParams) if (v.startsWith('eq.')) { vals.push(v.slice(3)); where.push(`${k} = $${vals.length}`); }
      try { const r = await pg.query(`select ${cols} from public.${table}${where.length ? ' where ' + where.join(' and ') : ''} limit 1`, vals); return J(r.rows); }
      catch (e) { return J({ code: '42P01', message: e.message }, 404); }
    },
  };
  const res = await PN.handle(new Request('https://db.example.test/functions/v1/inv-price-now', { method: 'POST', headers: { authorization: 'Bearer tok-A', origin: 'https://yapseng98.github.io', 'content-type': 'application/json' }, body: JSON.stringify({ market: 'SG', symbol: 'DBS' }) }), deps);
  const body = await res.json();
  assert.ok(urls.length, 'Marketstack was asked: ' + JSON.stringify(body));
  assert.ok(body.ok === true || /SGX code/i.test(String(body.message)), `a price via D05, or the message names the SGX code. Asked: ${urls.join(' ')} · got ${JSON.stringify(body)}`);
});

test('SG-3: an unknown SG name is never sent (no Marketstack call: 100 a month): its state and the function\'s answer say to type the SGX code; the function\'s list is the page\'s', async () => {
  const S = require(path.join(ROOT, 'assets', 'invest-sgx.js'));
  const { pg, db } = await makeDb();
  for (const f of ['008_inv_symbol_codes.sql', '009_inv_price_now.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'FOOBAR', null, 100, 'unit', 1, 'SGD'), ('${A}', 'SG', 'OCBC', null, 100, 'unit', 15, 'SGD');`);
  const urls = [];
  const c = await core.run({ db, cal: CAL, env: ENV, now: Date.parse('2026-12-15T17:45:00+08:00'), fetch: marketstack(urls) });
  const asked = urls.filter((u) => u.includes('marketstack')).map((u) => new URL(u).searchParams.get('symbols')).sort();
  assert.deepEqual(asked, ['ES3.XSES', 'O39.XSES'], 'OCBC as O39 and the ES3 benchmark; FOOBAR never: ' + JSON.stringify(c.sources));
  const st = Object.fromEntries((await pg.query(`select symbol, state, code, reason from public.inv_symbol_status where market = 'SG'`)).rows.map((r) => [r.symbol, [r.state, r.code, r.reason]]));
  assert.deepEqual(st, { FOOBAR: ['unknown', null, 'type its SGX code (e.g. D05 for DBS)'], OCBC: ['auto', 'O39', 'matched OCBC to O39 (Oversea-Chinese Banking Corporation): confirm'] });
  assert.equal(c.sgNeedsCode, 1);
  // the function: no call, a plain answer
  const want = {}; const n = (x) => String(x).toUpperCase().replace(/[.,&'()_-]/g, ' ').replace(/\s+/g, ' ').trim();
  S.LIST.forEach((x) => { want[n(x[1])] = x[0]; x[2].forEach((a) => { want[n(a)] = x[0]; }); });
  assert.deepEqual([PN.SGX_NAMES, PN.SGX_CODES], [want, S.LIST.map((x) => x[0])], 'inv-price-now\'s copy equals assets/invest-sgx.js');
  assert.deepEqual(['DBS', 'D05', 'C38U', 'FOOBAR', 'OXMU', 'DBS-GROUP', 'STI_ETF'].map(PN.sgxCode), ['D05', 'D05', 'C38U', null, 'OXMU', 'D05', 'ES3'], 'a code-shaped word is tried as a code; a longer word is a name');
});

test('SG-4: Marketstack v2: /v2/eod with the SGX code and limit=2, never v1; a refusal or no data says the cause plainly (key, plan, limit, not covered)', async () => {
  const run = async (answer) => {
    const { pg, db } = await makeDb(); const urls = [];
    await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values ('${A}', 'SG', 'D05', null, 100, 'unit', 38, 'SGD');`);
    const c = await core.run({ db, cal: CAL, env: ENV, now: Date.parse('2026-12-15T17:45:00+08:00'), fetch: async (u) => { urls.push(u); return answer(u); } });
    return { c, urls, err: ((await pg.query(`select last_error from public.inv_sync_status where source = 'SRC_SG'`)).rows[0] || {}).last_error };
  };
  const ok = await run(marketstack([]));
  assert.ok(ok.urls.filter((u) => u.includes('marketstack')).every((u) => /^https:\/\/api\.marketstack\.com\/v2\/eod\?access_key=[^&]+&symbols=(D05|ES3)\.XSES&limit=2$/.test(u)), ok.urls.join(' '));
  assert.match(ok.err || '', /^no data 1: Marketstack not covered$/, 'ES3 has no bar in this stand-in: said plainly');
  const refused = (code, type, status) => async () => J({ success: false, error: { code, type } }, status);
  assert.equal((await run(refused(105, 'function_access_restricted', 403))).err, 'Marketstack: not on the free plan');
  assert.equal((await run(refused(101, 'invalid_access_key', 401))).err, 'Marketstack: key refused');
  assert.equal((await run(refused(104, 'usage_limit_reached', 429))).err, 'Marketstack: free limit reached');
});

// The Edge Function inv-price-now (supabase/functions/inv-price-now/index.ts) and migration 009, with Supabase mocked:
// PGlite plays the database (001, 002, 005, 006, then 009 for real), a small stand-in answers the REST and auth calls the
// function makes, and the price sources are made-up answers. Nothing is sent anywhere.
//   node --test --test-concurrency=1 scripts/invest/test/price-now.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { ROOT, A, makeDb } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const FN = path.join(ROOT, 'supabase', 'functions', 'inv-price-now', 'index.ts');
const PN = await import(pathToFileURL(FN).href);
const sync = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
const CALJSON = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const B = '22222222-2222-2222-2222-222222222222', SITE = 'https://yapseng98.github.io';
const T = (s) => Date.parse(s);

// ---------------------------------------------------------------- the stand-in Supabase (service role) on PGlite
async function world(now) {
  const { pg } = await makeDb();
  await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '009_inv_price_now.sql'), 'utf8'));
  await pg.exec(`insert into auth.users values ('${B}');
    insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
      ('${A}', 'MY', 'YTL', '4677', 1000, 'unit', 2.10, 'MYR'), ('${A}', 'MY', 'NEWCO', null, 100, 'unit', 1, 'MYR'),
      ('${A}', 'US', 'AAPL', null, 10, 'unit', 150, 'USD'), ('${A}', 'SG', 'D05', null, 100, 'unit', 38, 'SGD'),
      ('${A}', 'CRYPTO', 'ETH', null, 1, 'unit', 3000, 'USD'), ('${A}', 'GOLD', 'XAU-G', null, 50, 'g', 100, 'USD'),
      ('${A}', 'FX', 'USDSGD', null, 0, 'unit', null, 'SGD');`);
  const w = { pg, now, calls: [], rest: [] };
  const J = (b, s = 200) => new Response(b === undefined ? '' : JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  w.deps = (env = {}) => ({
    now: () => w.now,
    env: (k) => ({ SUPABASE_URL: 'https://db.example.test', SUPABASE_SERVICE_ROLE_KEY: 'service-test', SUPABASE_ANON_KEY: 'anon-test',
      INV_SRC_FINNHUB_KEY: 'fh-test', INV_SRC_EODHD_KEY: 'eod-test', INV_SRC_MARKETSTACK_KEY: 'ms-test', ...env })[k],
    fetch: async (u) => { w.calls.push(u); return w.source(u); },
    rest: async (u, init = {}) => {
      const url = new URL(u), m = init.method || 'GET', p = url.pathname, h = init.headers || {};
      w.rest.push(m + ' ' + p);
      if (p === '/auth/v1/user') { const tok = String(h.authorization || '').replace('Bearer ', ''); return tok === 'tok-A' ? J({ id: A }) : tok === 'tok-B' ? J({ id: B }) : J({ msg: 'bad jwt' }, 401); }
      assert.equal(h.authorization, 'Bearer service-test', 'the database is reached with the service role only');
      if (p === '/rest/v1/rpc/inv_store_price' || (m === 'POST' && p === '/rest/v1/inv_prices')) { if (w.beforeSave) { const f = w.beforeSave; w.beforeSave = null; await f(); } }   // a job write lands here
      if (p.startsWith('/rest/v1/rpc/')) {
        const fn = p.slice(13), args = { ...JSON.parse(init.body), ...(/take_calls|price_now_allow/.test(fn) ? { p_now: new Date(w.now).toISOString() } : {}) }, ks = Object.keys(args);
        try { const r = await pg.query(`select public.${fn}(${ks.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as v`, ks.map((k) => (args[k] && typeof args[k] === 'object' ? JSON.stringify(args[k]) : args[k]))); return J(r.rows[0].v); }
        catch (e) { return J({ message: e.message }, 404); }
      }
      const table = p.slice(9);
      if (m === 'POST' && table === 'inv_prices') {
        const x = JSON.parse(init.body);
        await pg.query(`insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, fetched_at, source, delayed_by, status)
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) on conflict (market, symbol) do update set price = excluded.price, prev_close = excluded.prev_close,
          currency = excluded.currency, unit = excluded.unit, as_of = excluded.as_of, fetched_at = excluded.fetched_at, source = excluded.source,
          delayed_by = excluded.delayed_by, status = excluded.status`, [x.market, x.symbol, x.price, x.prev_close, x.currency, x.unit, x.as_of, x.fetched_at, x.source, x.delayed_by, x.status]);
        return J(undefined, 201);
      }
      const cols = url.searchParams.get('select'), where = [], vals = [];
      for (const [k, v] of url.searchParams) if (v.startsWith('eq.')) { vals.push(v.slice(3)); where.push(`${k} = $${vals.length}`); }
      try {
        const r = await pg.query(`select ${cols.split(',').map((c) => (c === 'price' || c === 'prev_close' ? c + '::text as ' + c : c)).join(', ')} from public.${table}${where.length ? ' where ' + where.join(' and ') : ''} limit 1`, vals);
        return J(r.rows.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v]))));
      } catch (e) { return J({ code: '42P01', message: e.message }, 404); }
    },
  });
  // made-up source answers
  w.source = (u) => {
    const J2 = (b) => new Response(JSON.stringify(b), { status: 200 });
    const t = Math.floor(w.now / 1000) - 600;
    if (u.includes('eodhd.com/api/eod/')) {
      // EODHD has a day's bar about 3 hours after Bursa's 17:00 close: from 20:00 SGT the day's own bar is there
      const days = [], sgtNow = new Date(w.now + 8 * 36e5), today = sgtNow.getUTCHours() >= 20 ? w.now : w.now - 864e5;
      for (let t = today; days.length < 2; t -= 864e5) { const d = new Date(t + 8 * 36e5); if (d.getUTCDay() % 6) days.unshift(d.toISOString().slice(0, 10)); }
      return J2([{ date: days[0], open: 2.3, high: 2.32, low: 2.28, close: 2.3, volume: 100 }, { date: days[1], open: 2.3, high: 2.37, low: 2.29, close: 2.35, volume: 120 }]);
    }
    if (u.includes('eodhd.com/api/real-time/')) {      // every code asked for (the first in the path, the rest in s=)
      const codes = [decodeURIComponent(u.split('/real-time/')[1].split('?')[0]), ...(new URL(u).searchParams.get('s') || '').split(',').filter(Boolean)];
      const one = (code) => ({ code, close: code.includes('XAUUSD') ? 4010.5 : 2.35, previousClose: code.includes('XAUUSD') ? 4000 : 2.3, timestamp: t });
      return J2(codes.length > 1 ? codes.map(one) : one(codes[0]));
    }
    if (u.includes('api.gold-api.com')) return J2({ name: 'Gold', price: 4010.5, symbol: 'XAU', updatedAt: new Date(t * 1000).toISOString() });   // keyless
    if (u.includes('finnhub.io')) return J2({ c: 251.2, pc: 249, t });
    if (u.includes('marketstack.com')) return J2({ data: [{ date: '2026-12-11T00:00:00+0000', close: 39.1, price_currency: 'SGD' }, { date: '2026-12-10T00:00:00+0000', close: 38.8 }] });
    if (u.includes('/ticker')) return J2({ price: '3550.10', time: new Date(w.now - 5000).toISOString() });
    if (u.includes('/candles')) return J2([[Date.parse(new Date(w.now).toISOString().slice(0, 10)) / 1000, 3400, 3600, 3500, 3550, 10]]);
    if (u.includes('frankfurter')) return J2({ rates: { '2026-12-11': { SGD: 1.35 }, '2026-12-14': { SGD: 1.351 } } });
    return new Response('', { status: 404 });
  };
  return w;
}
const ask = (w, body, { token = 'tok-A', origin = SITE, method = 'POST', env } = {}) =>
  PN.handle(new Request('https://db.example.test/functions/v1/inv-price-now', { method, headers: { authorization: token ? 'Bearer ' + token : '', origin, 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body) : undefined }), w.deps(env))
    .then(async (r) => ({ status: r.status, headers: r.headers, body: r.status === 204 ? null : await r.json() }));
const priceRow = async (w, m, s) => (await w.pg.query(`select price::text as price, source, delayed_by, unit, fetched_at from public.inv_prices where market = $1 and symbol = $2`, [m, s])).rows[0];
const counter = async (w, src) => (await w.pg.query(`select calls_day::text as d, calls_count as n, month_count as mn from public.inv_sync_status where source = $1`, [src])).rows[0];

test('PN-1: one file, nothing to install, no key in it; its source settings agree with data/invest-markets.json', () => {
  const src = fs.readFileSync(FN, 'utf8');
  assert.ok(!/^\s*import\s/m.test(src) && !/require\(/.test(src), 'no imports: it pastes into the dashboard editor as one file');
  assert.match(src, /if \(typeof Deno !== 'undefined'\) Deno\.serve\(/);
  assert.ok(!/sb_secret_|service_role"|eyJ[A-Za-z0-9_-]{20,}/.test(src), 'no key or token in the file');
  for (const [id, s] of Object.entries(PN.CAL.sources)) for (const k of ['kind', 'key', 'format', 'delayMin', 'perDay', 'perMonth', 'perMinute', 'budget', 'slots', 'priceUnit', 'mode'])
    assert.deepEqual(s[k], CALJSON.sources[id][k], `${id}.${k}`);
  for (const [m, x] of Object.entries(PN.CAL.markets)) assert.deepEqual([x.source, x.currency, x.kind], [CALJSON.markets[m].source, CALJSON.markets[m].currency, CALJSON.markets[m].kind], m);
  assert.deepEqual([PN.CAL.budgetShare, PN.CAL.suspectRatios.map(String), String(PN.CAL.suspectTolerance)], [CALJSON.job.budgetShare, CALJSON.job.suspectRatios.map((x) => String(Number(x))), CALJSON.job.suspectTolerance]);
});

test('PN-2: only the signed-in office owner, for a symbol they hold; CORS only for the site', async () => {
  const w = await world(T('2026-12-15T14:20:00+08:00'));
  assert.deepEqual((await ask(w, { market: 'MY', symbol: 'YTL' }, { token: '' })).status, 401);
  assert.equal((await ask(w, { market: 'MY', symbol: 'YTL' }, { token: 'tok-X' })).status, 401);
  const b = await ask(w, { market: 'MY', symbol: 'YTL' }, { token: 'tok-B' });
  assert.deepEqual([b.status, b.body.reason], [403, 'owner'], 'signed in, but not the owner');
  const n = await ask(w, { market: 'MY', symbol: 'MAXIS' });
  assert.deepEqual([n.status, n.body.reason], [403, 'not held'], 'not in the holdings (and no watchlist yet): no call spent');
  assert.deepEqual([(await ask(w, { market: 'XX', symbol: 'YTL' })).status, (await ask(w, { market: 'MY', symbol: 'bad sym!' })).status], [400, 400]);
  assert.deepEqual(w.calls, [], 'no source was called');
  const o = await ask(w, null, { method: 'OPTIONS' });
  assert.deepEqual([o.status, o.headers.get('access-control-allow-origin'), o.headers.get('access-control-allow-headers')], [204, SITE, 'authorization, apikey, content-type, x-client-info']);
  assert.equal((await ask(w, null, { method: 'OPTIONS', origin: 'https://evil.example' })).headers.get('access-control-allow-origin'), null);
});

test('PN-3: YTL (MY) right after adding: one EODHD call from the shared daily budget, checked, stored and returned', async () => {
  const w = await world(T('2026-12-15T14:20:00+08:00'));
  const r = await ask(w, { market: 'MY', symbol: 'YTL' });
  assert.equal(r.status, 200); assert.equal(r.body.ok, true);
  assert.deepEqual([r.body.price.price, r.body.price.prev_close, r.body.price.currency, r.body.price.source, r.body.price.delayed_by, r.body.price.as_of], ['2.35000000', '2.30000000', 'MYR', 'SRC_MY', 0, '2026-12-14T09:00:00+00:00'], 'the last close (Mon 14 Dec, 17:00 MYT)');
  assert.deepEqual(w.calls.map((u) => u.replace(/api_token=[^&]+/, 'api_token=KEY')), ['https://eodhd.com/api/eod/4677.KLSE?api_token=KEY&fmt=json&from=2026-12-03'], 'one end-of-day call: Bursa\'s live quote is empty on the free plan');
  assert.ok(w.calls[0].includes('api_token=eod-test') && !JSON.stringify(r.body).includes('eod-test'), 'the key is used server-side and never returned');
  assert.deepEqual(await priceRow(w, 'MY', 'YTL'), { price: '2.35000000', source: 'SRC_MY', delayed_by: 0, unit: 'unit', fetched_at: (await priceRow(w, 'MY', 'YTL')).fetched_at });
  assert.deepEqual(await counter(w, 'EODHD'), { d: '2026-12-15', n: 1, mn: 1 }, 'one call from EODHD\'s one budget (MY and gold)');
  // asked again within 10 minutes: the stored price, no call
  const again = await ask(w, { market: 'MY', symbol: 'YTL' });
  assert.deepEqual([again.body.ok, again.body.fresh, w.calls.length, (await counter(w, 'EODHD')).n], [true, true, 1, 1]);
});

test('PN-4: free calls used up: "next update" with the job\'s next slot after the budget resets, never an error, no call', async () => {
  const w = await world(T('2026-12-15T17:30:00+08:00'));                       // a Tuesday afternoon
  await w.pg.query(`insert into public.inv_sync_status (source, calls_day, calls_count) values ('EODHD', '2026-12-15', 18)`);
  const r = await ask(w, { market: 'MY', symbol: 'YTL' });
  assert.deepEqual([r.status, r.body.ok, r.body.reason, r.body.next, r.body.nextDay], [200, false, 'budget', '20:45', 'Wed'], 'the day\'s calls are gone: the job\'s evening close after the reset');
  assert.equal(r.body.message, 'The free price calls are used up for now: next update Wed 20:45 SGT.');
  assert.deepEqual([w.calls.length, await priceRow(w, 'MY', 'YTL'), (await counter(w, 'EODHD')).n], [0, undefined, 18], 'nothing called, stored or counted');
  // gold no longer shares the EODHD budget: gold-api.com is keyless, so its price comes even with EODHD's calls used up
  const g = await ask(w, { market: 'GOLD', symbol: 'XAU-G' });
  assert.deepEqual([g.body.ok, g.body.price && g.body.price.price, (await counter(w, 'EODHD')).n], [true, '4010.50000000', 18], 'gold priced; EODHD untouched');
  // the SG source has a monthly limit: used up -> the 1st of next month, on a weekday
  await w.pg.query(`insert into public.inv_sync_status (source, month_start, month_count) values ('SRC_SG', '2026-12-01', 90)`);
  const s = await ask(w, { market: 'SG', symbol: 'D05' });
  assert.deepEqual([s.body.reason, s.body.message], ['budget', 'The free price calls are used up for now: next update Fri 17:40 SGT.'], '1 Jan 2027 is a Friday');
  // Friday after the last MY slot: the next weekday is Monday
  const f = await world(T('2026-12-18T18:00:00+08:00'));
  await f.pg.query(`insert into public.inv_sync_status (source, calls_day, calls_count) values ('EODHD', '2026-12-18', 18)`);
  assert.deepEqual((await ask(f, { market: 'MY', symbol: 'YTL' })).body.message, 'The free price calls are used up for now: next update Mon 20:45 SGT.');
});

test('PN-5: every market: one quote each, the job\'s counting (Coinbase 2), its checks, never over a newer price', async () => {
  const w = await world(T('2026-12-15T23:00:00+08:00'));
  const got = {};
  for (const [m, s] of [['US', 'AAPL'], ['SG', 'D05'], ['CRYPTO', 'ETH'], ['GOLD', 'XAU-G'], ['FX', 'USDSGD']]) { const r = await ask(w, { market: m, symbol: s }); assert.equal(r.body.ok, true, m + ' ' + JSON.stringify(r.body)); got[m] = r.body.price; }
  assert.deepEqual(Object.values(got).map((p) => [p.price, p.currency, p.unit, p.source]), [['251.20000000', 'USD', 'unit', 'SRC_US'], ['39.10000000', 'SGD', 'unit', 'SRC_SG'], ['3550.10000000', 'USD', 'unit', 'SRC_CRYPTO'],
    ['4010.50000000', 'USD', 'oz', 'SRC_GOLD'], ['1.35100000', 'SGD', 'unit', 'SRC_FX']], 'what is stored, as stored');
  assert.deepEqual([(await counter(w, 'SRC_US')).n, (await counter(w, 'SRC_SG')).mn, (await counter(w, 'SRC_CRYPTO')).n, (await counter(w, 'SRC_GOLD')).n, (await counter(w, 'SRC_FX')).n], [1, 1, 2, 1, 1], 'gold counted on its own row (gold-api.com, no shared limit)');
  assert.ok(w.calls.some((u) => u.includes('symbol=AAPL&token=fh-test')) && w.calls.some((u) => u.includes('symbols=D05.XSES')) && w.calls.some((u) => u.includes('/products/ETH-USD/ticker')) && w.calls.some((u) => u === 'https://api.gold-api.com/price/XAU') && w.calls.some((u) => u.includes('base=USD&symbols=SGD')));
  // a stored price newer than the source's is kept
  await w.pg.query(`update public.inv_prices set as_of = '2026-12-15T15:30:00Z', fetched_at = '2026-12-15T10:00:00Z', price = 252 where market = 'US' and symbol = 'AAPL'`);
  const k = await ask(w, { market: 'US', symbol: 'AAPL' });
  assert.deepEqual([k.body.ok, (await priceRow(w, 'US', 'AAPL')).price], [true, '252.00000000']);
  // a quote in the wrong currency is refused, as the job does; a MY name with no Bursa number says how to fix it
  assert.deepEqual(PN.check({ price: '1', as_of: w.now, currency: 'USD' }, { market: 'MY', currency: 'MYR' }, null, w.now), { bad: 'currency' });
  w.source = () => new Response(JSON.stringify({}), { status: 200 });
  const nc = await ask(w, { market: 'MY', symbol: 'NEWCO' });
  assert.deepEqual([nc.body.ok, nc.body.reason], [false, 'no price']); assert.match(nc.body.message, /Bursa number/);
});

test('PN-6: no key in Supabase yet, a source failing, and the hourly limit: plain answers, nothing broken', async () => {
  const w = await world(T('2026-12-15T14:20:00+08:00'));
  const nk = await ask(w, { market: 'US', symbol: 'AAPL' }, { env: { INV_SRC_FINNHUB_KEY: '' } });
  assert.deepEqual([nk.status, nk.body.reason, w.calls.length, await counter(w, 'SRC_US')], [200, 'no key', 0, undefined]);
  w.source = () => new Response('', { status: 503 });
  const sf = await ask(w, { market: 'CRYPTO', symbol: 'ETH' });
  assert.deepEqual([sf.status, sf.body.reason, (await counter(w, 'SRC_CRYPTO')).n], [200, 'source', 2], 'calls taken are counted, as the job counts them');
  for (let i = 0; i < 17; i++) await w.pg.query(`insert into public.inv_price_now_calls (user_id, called_at) values ($1, $2)`, [A, new Date(w.now - 60000).toISOString()]);
  const last = await ask(w, { market: 'US', symbol: 'AAPL' });          // the 20th this hour
  assert.notEqual(last.body.reason, 'rate');
  const over = await ask(w, { market: 'US', symbol: 'AAPL' });
  assert.deepEqual([over.status, over.body.reason], [200, 'rate'], 'at most 20 an hour');
  w.now += 61 * 60000;
  assert.notEqual((await ask(w, { market: 'US', symbol: 'AAPL' })).body.reason, 'rate', 'an hour later, again');
});

test('PN-7: 009 on its own: atomic caps, a new day starts again, only the service role; the job adds to the same counter', async () => {
  const w = await world(T('2026-12-15T14:20:00+08:00'));
  const take = async (n, day, month, now = '2026-12-15T06:00:00Z') => (await w.pg.query(`select public.inv_take_calls('EODHD', $1, $2, $3, $4) as v`, [n, day, month, now])).rows[0].v;
  assert.deepEqual([await take(1, 18, null), await take(10, 18, null), await take(6, 18, null), await take(2, 18, null), await take(1, 18, null)], [17, 7, 1, -1, 0]);
  await assert.rejects(take(201, 1000, null), /bad arguments/, 'at most 200 at a time');
  assert.equal(await take(1, 18, null), -1, 'full');
  assert.equal(await take(1, 18, null, '2026-12-16T00:00:01Z'), 17, 'a new UTC day');
  const g = (await w.pg.query(`select grantee, privilege_type from information_schema.routine_privileges where routine_name in ('inv_take_calls', 'inv_price_now_allow', 'inv_store_price') and grantee in ('anon', 'authenticated', 'PUBLIC')`)).rows;
  assert.deepEqual(g, [], 'nothing for anon or authenticated');
  const wr = (await w.pg.query(`select routine_name from information_schema.routine_privileges where routine_schema = 'public' and grantee = 'inv_price_writer' and routine_name like 'inv_%'`)).rows.map((x) => x.routine_name);
  assert.deepEqual(wr, ['inv_take_calls'], 'the job\'s login may reserve calls, and nothing else here');
  // the job, run while the function took 2 calls between its read and its write, keeps both (it adds, never overwrites)
  const { db } = { db: { query: async (q, p) => { if (/insert into public\.inv_sync_status/.test(q)) await w.pg.query(`select public.inv_take_calls('EODHD', 2, null, null, '2026-12-16T03:00:00Z')`); const r = await w.pg.query(q, p || []); return { rows: r.rows, affectedRows: r.affectedRows, rowCount: r.affectedRows }; } } };
  const before = (await counter(w, 'EODHD')).n;
  const c = await sync.run({ db, cal: CALJSON, env: { INV_SRC_EODHD_KEY: 'k', INV_SRC_FINNHUB_KEY: 'k', INV_SRC_MARKETSTACK_KEY: 'k' }, now: T('2026-12-16T20:50:00+08:00'), fetch: async (u) => w.source(u) });
  const used = c.sources.SRC_MY && /^ok/.test(c.sources.SRC_MY) ? 1 : 0, gold = c.sources.SRC_GOLD && /^ok/.test(c.sources.SRC_GOLD) ? 1 : 0;
  assert.ok(used >= 1, JSON.stringify(c.sources));
  const after = (await counter(w, 'EODHD')).n;
  assert.equal(after, before + 2 + (await w.pg.query(`select count(*)::int as n from public.inv_holdings where market = 'MY'`)).rows[0].n * used + gold, 'the function\'s 2 calls survive the job\'s write');
});

test('PN-8: the job\'s next slot helper: weekdays for exchanges; gold has no slot (gold-api.com, every run)', () => {
  const s = (iso, m) => { const x = PN.nextUpdate(PN.CAL.sources[PN.CAL.markets[m].source], m, T(iso)); return x && (x.day ? x.day + ' ' : '') + x.time; };
  assert.deepEqual([s('2026-12-15T10:00:00+08:00', 'MY'), s('2026-12-15T13:00:00+08:00', 'MY'), s('2026-12-19T09:00:00+08:00', 'MY'), s('2026-12-19T09:00:00+08:00', 'GOLD'), s('2026-12-15T10:00:00+08:00', 'US')],
    ['20:45', '20:45', 'Mon 20:45', null, null]);
});

test('PN-9: "never over a newer price" holds in one statement: a job write between the function\'s read and its save stays', async () => {
  const w = await world(T('2026-12-15T14:20:00+08:00'));
  await w.pg.query(`insert into public.inv_prices (market, symbol, price, currency, unit, as_of, fetched_at, source) values ('MY', 'YTL', 2.2, 'MYR', 'unit', '2026-12-15T04:00:00Z', '2026-12-15T04:00:00Z', 'SRC_MY')`);
  // the job's newer price (a minute ago) lands after the function read the stored row, before it saves its older quote
  w.beforeSave = () => w.pg.query(`update public.inv_prices set price = 2.40, as_of = '2026-12-15T06:19:00Z' where market = 'MY' and symbol = 'YTL'`);
  const r = await ask(w, { market: 'MY', symbol: 'YTL' });
  assert.deepEqual([r.body.ok, (await priceRow(w, 'MY', 'YTL')).price], [true, '2.40000000'], 'the newer price stays');
  assert.deepEqual([r.body.kept, r.body.price.price], [true, '2.40000000'], 'and the page is given what is stored');
  // with nothing newer, the quote is stored
  const v = await world(T('2026-12-15T14:20:00+08:00'));
  assert.deepEqual([(await ask(v, { market: 'MY', symbol: 'YTL' })).body.kept, (await priceRow(v, 'MY', 'YTL')).price], [undefined, '2.35000000']);
});

test('PN-10: the job reserves its calls first: with inv-price-now taking calls during its run, the two never pass the 90% cap', async () => {
  const w = await world(T('2026-12-16T20:50:00+08:00'));
  const env = { INV_SRC_EODHD_KEY: 'k', INV_SRC_FINNHUB_KEY: 'k', INV_SRC_MARKETSTACK_KEY: 'k' };
  // MY's evening close: YTL and NEWCO need 2; gold's daily bar is unserved today (1); 4 left of 18. The job reserves the bar
  // first; at its first EODHD call the function takes 2; 1 is left for MY
  await w.pg.query(`insert into public.inv_sync_status (source, calls_day, calls_count) values ('EODHD', '2026-12-16', 14)`);
  let fnTook = null;
  const fetchFn = async (u) => { if (u.includes('eodhd.com') && fnTook === null) fnTook = (await w.pg.query(`select public.inv_take_calls('EODHD', 2, 18, null, '2026-12-16T12:50:00Z') as v`)).rows[0].v; return w.source(u); };
  const wrap = (pg) => ({ query: async (q, p) => { const r = await pg.query(q, p || []); return { rows: r.rows, affectedRows: r.affectedRows, rowCount: r.affectedRows }; } });
  const c = await sync.run({ db: wrap(w.pg), cal: CALJSON, env, now: w.now, fetch: fetchFn });
  const n = (await counter(w, 'EODHD')).n;
  assert.ok(n <= 18, `EODHD calls today ${n}, cap 18 (job: ${JSON.stringify(c.sources)}, the function's take: ${fnTook})`);
  assert.equal(fnTook, 1, 'the job had reserved its bar first; the function got 2 of the 3 left');
  // the job planned MY's 2 before the function's take; the database refuses that reservation (1 left), so MY waits for its
  // 21:45 retry: the cap is never passed
  assert.deepEqual([c.goldBar, c.rotation.SRC_MY, c.sources.SRC_MY, c.sources.SRC_GOLD, n], ['ok 1', '2 of 2', 'budget', 'ok 2', 17], 'gold\'s bar 1, the function 2, MY refused; gold\'s price is keyless');
  // before 009 is run the job counts the old way (no inv_take_calls), and still runs
  const o = await world(T('2026-12-16T20:50:00+08:00'));
  await o.pg.query(`drop function public.inv_take_calls(text, integer, integer, integer, timestamptz)`);
  const oc = await sync.run({ db: wrap(o.pg), cal: CALJSON, env, now: o.now, fetch: async (u) => o.source(u) });
  assert.deepEqual([oc.sources.SRC_MY, oc.sources.SRC_GOLD, (await counter(o, 'EODHD')).n], ['ok 2', 'ok 2', 3], 'MY 2 + gold\'s daily bar 1 (gold\'s price is keyless)');
});

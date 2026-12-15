// QA 2026-12-15, the owner's bug: MAXIS 6012, MAYBANK 1155 and SCICOM 0099 have their Bursa numbers, yet no price.
// Live facts: SRC_MY last_ok_at 17:16 SGT with last_error NULL, and no MY price rows. When EODHD's real-time answer carries no
// usable close/timestamp ("NA", as it does for tickers its live feed doesn't cover), the job drops the rows silently and
// marks the source ok: the owner and the office see "ok" and nothing says why there is no price.
//   node --test --test-concurrency=1 scripts/invest/test/my-no-data.test.mjs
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

test('MY-ND: EODHD answers "NA" for the three .KLSE codes: the job says no data (not a silent ok), and counts the calls', async () => {
  const { pg, db } = await makeDb();
  for (const f of ['008_inv_symbol_codes.sql', '009_inv_price_now.sql']) await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8'));
  await pg.exec(`insert into public.inv_holdings (user_id, market, symbol, quote_code, shares, unit, avg_cost, currency) values
    ('${A}', 'MY', 'MAXIS', '6012', 1000, 'unit', 4, 'MYR'), ('${A}', 'MY', 'MAYBANK', '1155', 1000, 'unit', 9.8, 'MYR'), ('${A}', 'MY', 'SCICOM', '0099', 1000, 'unit', 0.9, 'MYR');`);
  const urls = [];
  const fetch = async (u) => { urls.push(u);
    if (u.includes('/real-time/')) { const first = decodeURIComponent(u.split('/real-time/')[1].split('?')[0]), rest = (new URL(u).searchParams.get('s') || '').split(',').filter(Boolean);
      return new Response(JSON.stringify([first, ...rest].map((code) => ({ code, timestamp: 'NA', gmtoffset: 0, open: 'NA', high: 'NA', low: 'NA', close: 'NA', volume: 'NA', previousClose: 'NA', change: 'NA', change_p: 'NA' }))), { status: 200 }); }
    return new Response('[]', { status: 200 }); };
  const now = Date.parse('2026-12-15T20:50:00+08:00');   // MY's slot is now the evening end of day (20:45 SGT); was the 17:10 live run (Developer, 2026-12-15)
  const c = await core.run({ db, cal: CAL, env: ENV, now, fetch });
  const st = (await pg.query(`select source, last_ok_at, last_error from public.inv_sync_status where source = 'SRC_MY'`)).rows[0] || {};
  const my = (await pg.query(`select count(*)::int as n from public.inv_prices where market = 'MY'`)).rows[0].n;
  assert.ok(urls.some((u) => /(real-time|eod)\/6012\.KLSE/.test(u)), 'EODHD was asked for 6012.KLSE: ' + urls.map((u) => u.replace(/api_token=[^&]+/, 'api_token=KEY')).join(' '));
  assert.equal(my, 0, 'no MY price stored (as live)');
  assert.match(String(c.sources.SRC_MY), /no data 3/, `the run says the 3 codes had no data (got "${c.sources.SRC_MY}")`);
  assert.ok(st.last_error, `SRC_MY records why there is no price (got last_ok_at ${st.last_ok_at}, last_error ${st.last_error})`);
});

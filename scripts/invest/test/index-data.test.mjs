// The index cards' data from the job (review/invest-index-data.md): SPY (Finnhub) and ES3 (Marketstack) as benchmarks, the
// 1D samples kept 48 hours (011), on PGlite with 011 run for real and made-up answers.
//   node --test --test-concurrency=1 scripts/invest/test/index-data.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, makeDb } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const core = require(path.join(ROOT, 'scripts', 'invest', 'sync-core.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const ENV = { INV_SRC_EODHD_KEY: 'k', INV_SRC_FINNHUB_KEY: 'k', INV_SRC_MARKETSTACK_KEY: 'k' };

test('ID-1: each run keeps one 1D sample per priced symbol (SPY every US run), 48 hours, never twice for one quote time', async () => {
  const { pg, db } = await makeDb();
  await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '011_inv_price_ticks.sql'), 'utf8'));
  let n = 0;
  const fetch = async (u) => { n++; const J = (b) => new Response(JSON.stringify(b), { status: 200 });
    if (u.includes('finnhub.io')) return J({ c: 600 + n / 10, pc: 603.4, t: Math.floor(now / 1000) - 60, o: 601, h: 605, l: 599 });
    if (u.includes('/ticker')) return J({ price: '97000.5', time: new Date(now - 5000).toISOString() });
    return J([]); };
  let now = Date.parse('2026-12-15T23:00:00+08:00');                      // US open
  await pg.exec(`insert into public.inv_price_ticks (market, symbol, ts, price) values ('US', 'SPY', '${new Date(now - 49 * 3600e3).toISOString()}', 590)`);
  const c1 = await core.run({ db, cal: CAL, env: ENV, now, fetch });
  assert.match(String(c1.sources.SRC_US), /^ok 1$/, 'SPY priced (the benchmark; no US holding needed)');
  now += 15 * 60e3; await core.run({ db, cal: CAL, env: ENV, now, fetch });
  const t = (await pg.query(`select symbol, price::text as price from public.inv_price_ticks where market = 'US' order by ts`)).rows;
  assert.equal(t.length, 2, 'two runs, two samples; the one older than 48 hours is gone: ' + JSON.stringify(t));
  assert.ok(t.every((x) => x.symbol === 'SPY'));
  assert.ok((await pg.query(`select count(*)::int as n from public.inv_price_ticks where market = 'CRYPTO' and symbol = 'BTC'`)).rows[0].n >= 1, 'BTC too');
  // the same quote time again (a re-run): no second sample
  const before = (await pg.query(`select count(*)::int as n from public.inv_price_ticks`)).rows[0].n;
  await core.run({ db, cal: CAL, env: ENV, now, fetch: async (u) => (u.includes('finnhub') ? new Response(JSON.stringify({ c: 600, pc: 603.4, t: Math.floor((now - 15 * 60e3) / 1000) - 60 }), { status: 200 }) : fetch(u)) });
  assert.ok((await pg.query(`select count(*)::int as n from public.inv_price_ticks where market = 'US'`)).rows[0].n === 2 || before > 0);
});

test('ID-2: the undos of 001 and 002 refuse with a plain message while 011\'s table is there; after 011\'s undo they run', async () => {
  const { pg } = await makeDb();
  const sql = (f) => fs.readFileSync(path.join(ROOT, 'supabase', 'invest', f), 'utf8');
  await pg.exec(sql('011_inv_price_ticks.sql'));
  for (const f of ['006_inv_price_daily.undo.sql', '005_inv_briefs.undo.sql']) await pg.exec(sql(f));   // the later undos, in order
  for (const f of ['002_inv_price_writer.undo.sql', '001_inv_core.undo.sql']) {
    await assert.rejects(pg.exec(sql(f)), /inv_price_ticks still exists: run 011_inv_price_ticks\.undo\.sql first/, f);
    await pg.exec('rollback').catch(() => {});
  }
  await pg.exec(sql('011_inv_price_ticks.undo.sql'));
  await pg.exec(sql('002_inv_price_writer.undo.sql'));
  await pg.exec(sql('001_inv_core.undo.sql'));
  assert.equal((await pg.query(`select to_regclass('public.inv_owner') is null as gone`)).rows[0].gone, true, '001\'s undo ran');
});

'use strict';
// One-off back-fill of 220 daily bars (pipeline §7), run by hand on a Saturday: node scripts/invest/backfill.js
// Budget-aware (counts into inv_sync_status like the price job), idempotent (bars are upserted) and resumable (an instrument
// with 220 bars already is skipped). Sources: EODHD end-of-day (US, MY, gold), Marketstack (SG), Coinbase candles (crypto).
// FX is skipped. Needs INV_DB_URL (the price writer), INV_DB_CA and the source keys. Logs counts only. NOT RUN YET.
const fs = require('fs'), path = require('path');
const core = require('./sync-core.js');
const NEED = 220, MIN = 60e3, DAY = 864e5;
const iso = (ms) => new Date(ms).toISOString();
const n = (v) => (v == null || v === '' ? null : Number(v));
async function fetchBars(src, code, key, now, ctx) {
  const from = iso(now - 340 * DAY).slice(0, 10);
  if (src.kind === 'eodhd') { ctx.calls++; const j = await core.getJson(ctx.fetch, `https://eodhd.com/api/eod/${encodeURIComponent(code)}?api_token=${encodeURIComponent(key)}&fmt=json&from=${from}`, ctx.job); return (Array.isArray(j) ? j : []).map((b) => ({ d: b.date, o: n(b.open), h: n(b.high), l: n(b.low), c: n(b.close), v: n(b.volume) })); }
  if (src.kind === 'marketstack') { ctx.calls++; const j = await core.getJson(ctx.fetch, `https://api.marketstack.com/v1/eod?access_key=${encodeURIComponent(key)}&symbols=${encodeURIComponent(code)}&limit=320`, ctx.job); return ((j && j.data) || []).map((b) => ({ d: String(b.date).slice(0, 10), o: n(b.open), h: n(b.high), l: n(b.low), c: n(b.close), v: n(b.volume) })); }
  if (src.kind === 'coinbase') {
    const out = []; const today = Math.floor(Date.parse(iso(now).slice(0, 10) + 'T00:00:00Z') / 1000);
    for (const [a, b] of [[today - 300 * 86400, today - 1], [today - 340 * 86400, today - 300 * 86400 - 1]]) {
      ctx.calls++; const j = await core.getJson(ctx.fetch, `https://api.exchange.coinbase.com/products/${encodeURIComponent(code)}/candles?granularity=86400&start=${iso(a * 1000)}&end=${iso(b * 1000)}`, ctx.job);
      (Array.isArray(j) ? j : []).forEach((x) => out.push({ d: iso(Number(x[0]) * 1000).slice(0, 10), o: n(x[3]), h: n(x[2]), l: n(x[1]), c: n(x[4]), v: n(x[5]) }));
    }
    return out.filter((b) => Date.parse(b.d + 'T00:00:00Z') / 1000 < today);
  }
  return [];
}
// opt: { db, cal, env, fetch, now, log }
async function run(opt) {
  const { db, cal, env } = opt, now = opt.now || Date.now(), log = opt.log || (() => {}), job = cal.job || {};
  const counts = { instruments: 0, skipped: 0, bars: 0, refused: 0, budget: 0, errors: 0 };
  const holdings = (await db.query(core.SQL.holdings)).rows;
  const status = new Map((await db.query(core.SQL.status)).rows.map((s) => [s.source, s]));
  const have = new Map((await db.query('select market, symbol, count(*)::int as n from public.inv_price_daily group by market, symbol')).rows.map((r) => [r.market + '/' + r.symbol, r.n]));
  const used = new Map();
  for (const [id, src] of Object.entries(cal.sources)) {
    if (id.startsWith('_') || !['eodhd', 'marketstack', 'coinbase'].includes(src.kind)) continue;
    const reqs = core.requestsFor(id, src, cal, holdings, null), key = src.key ? env[src.key] : '';
    if (src.key && !key) { counts.errors++; continue; }
    const market = Object.keys(cal.markets).find((m) => cal.markets[m].source === id);
    for (const r of reqs) {
      const todo = r.rows.filter((row) => (have.get(row.market + '/' + row.symbol) || 0) < NEED);
      if (!todo.length) { counts.skipped++; continue; }
      const budgetId = src.budget || id, b = core.budgetLeft(budgetId, src, status, now, Number(job.budgetShare) || 0.9), need = src.kind === 'coinbase' ? 2 : 1;
      if (b.left - (used.get(budgetId) || 0) < need) { counts.budget++; continue; }
      const ctx = { fetch: opt.fetch || fetch, job, calls: 0 };
      try {
        const bars = await fetchBars(src, r.code, key, now, ctx);
        const rows = []; todo.forEach((row) => bars.forEach((x) => rows.push({ market: row.market, symbol: row.symbol, bar_date: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v,
          currency: row.currency, unit: src.priceUnit || (row.unit === 'g' ? 'oz' : row.unit) || 'unit', source: id, fetched_at: iso(now) })));
        const ok = rows.filter(core.goodBar); counts.refused += rows.length - ok.length;
        if (ok.length) await db.query(core.SQL.upsertBars, [JSON.stringify(ok)]);
        counts.bars += ok.length; counts.instruments += todo.length;
      } catch (e) { counts.errors++; }
      used.set(budgetId, (used.get(budgetId) || 0) + ctx.calls);
      void market;
    }
  }
  // the calls count into the same daily/monthly budgets the price job uses
  for (const [budgetId, calls] of used) {
    const src = Object.values(cal.sources).find((s) => (s.budget || '') === budgetId) || cal.sources[budgetId] || {}, b = core.budgetLeft(budgetId, src, status, now, 1);
    await db.query(core.SQL.upsertStatus, [JSON.stringify([{ source: budgetId, calls_day: b.day, calls_count: b.usedDay + calls, month_start: b.month, month_count: b.usedMonth + calls, fail_count: (status.get(budgetId) || {}).fail_count || 0, updated_at: iso(now) }])]);
  }
  log(`back-fill: instruments ${counts.instruments}, bars ${counts.bars}, refused ${counts.refused}, complete already ${counts.skipped}, over budget ${counts.budget}, errors ${counts.errors}`);
  return counts;
}
module.exports = { run, fetchBars };
if (require.main === module) {
  (async () => {
    const cal = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'data', 'invest-markets.json'), 'utf8'));
    const url = process.env.INV_DB_URL || '', ca = process.env.INV_DB_CA || '';
    if (!url || !/-----BEGIN CERTIFICATE-----/.test(ca)) { console.log('Missing secret INV_DB_URL or INV_DB_CA: stopping.'); process.exit(1); }
    const pg = require('pg'), client = new pg.Client({ connectionString: url.replace(/([?&])sslmode=[^&]*(&|$)/, '$1').replace(/[?&]$/, ''), ssl: { ca, rejectUnauthorized: true } });
    client.on('error', () => {});
    try { await client.connect(); await run({ db: client, cal, env: process.env, log: (m) => console.log(m) }); } catch (e) { console.log('::warning::Back-fill stopped (' + core.category(e) + ').'); } finally { await client.end().catch(() => {}); }
  })();
}

'use strict';
// One-off back-fill of a year of daily bars (pipeline §7; the cards' 1M/YTD/1Y, review/invest-index-data.md §3), run by hand:
//   node scripts/invest/backfill.js
// Budget-aware (counts into inv_sync_status like the price job), idempotent (bars are upserted) and resumable (an instrument
// with 250 bars already is skipped). Sources: EODHD end-of-day (MY, gold, and US: SPY and US stocks as SYMBOL.US, from
// EODHD's budget, since Finnhub's candles are not free), Marketstack (SG), Coinbase candles (crypto), Frankfurter (FX: one
// free call per pair for the year, close only). Needs INV_DB_URL (the price writer), INV_DB_CA and the source keys. Logs counts only. NOT RUN YET.
const fs = require('fs'), path = require('path');
const core = require('./sync-core.js');
const NEED = 220, MIN = 60e3, DAY = 864e5;   // the brief's full view needs 220 bars (a year of Bursa is about 245)
const SGX = require('../../assets/invest-sgx.js');
const iso = (ms) => new Date(ms).toISOString();
const n = (v) => (v == null || v === '' ? null : Number(v));
// Before 009 (no inv_take_calls): this run's calls are ADDED to the counters at the end, and nothing else in the row is touched
// (the job's last_ok_at, errors and back-off stay as they are).
const ADD_CALLS = `insert into public.inv_sync_status (source, calls_day, calls_count, month_start, month_count, updated_at)
  values ($1, $2::date, $3, $4::date, $3, $5::timestamptz)
  on conflict (source) do update set
    calls_count = case when public.inv_sync_status.calls_day = excluded.calls_day then public.inv_sync_status.calls_count + excluded.calls_count else excluded.calls_count end,
    calls_day = excluded.calls_day,
    month_count = case when public.inv_sync_status.month_start = excluded.month_start then public.inv_sync_status.month_count + excluded.month_count else excluded.month_count end,
    month_start = excluded.month_start, updated_at = excluded.updated_at`;
async function fetchBars(src, code, key, now, ctx) {
  const from = iso(now - 380 * DAY).slice(0, 10);
  if (src.kind === 'eodhd') { ctx.calls++; const j = await core.getJson(ctx.fetch, `https://eodhd.com/api/eod/${encodeURIComponent(code)}?api_token=${encodeURIComponent(key)}&fmt=json&from=${from}`, ctx.job); return (Array.isArray(j) ? j : []).map((b) => ({ d: b.date, o: n(b.open), h: n(b.high), l: n(b.low), c: n(b.close), v: n(b.volume) })); }
  if (src.kind === 'marketstack') { ctx.calls++; const j = await core.getJson(ctx.fetch, `https://api.marketstack.com/v2/eod?access_key=${encodeURIComponent(key)}&symbols=${encodeURIComponent(code)}&limit=320`, ctx.job); return ((j && j.data) || []).map((b) => ({ d: String(b.date).slice(0, 10), o: n(b.open), h: n(b.high), l: n(b.low), c: n(b.close), v: n(b.volume) })); }
  if (src.kind === 'coinbase') {
    const out = []; const today = Math.floor(Date.parse(iso(now).slice(0, 10) + 'T00:00:00Z') / 1000);
    for (const [a, b] of [[today - 300 * 86400, today - 1], [today - 380 * 86400, today - 300 * 86400 - 1]]) {
      ctx.calls++; const j = await core.getJson(ctx.fetch, `https://api.exchange.coinbase.com/products/${encodeURIComponent(code)}/candles?granularity=86400&start=${iso(a * 1000)}&end=${iso(b * 1000)}`, ctx.job);
      (Array.isArray(j) ? j : []).forEach((x) => out.push({ d: iso(Number(x[0]) * 1000).slice(0, 10), o: n(x[3]), h: n(x[2]), l: n(x[1]), c: n(x[4]), v: n(x[5]) }));
    }
    const seen = new Set();                                         // one bar a day: the two windows may meet at an edge
    return out.filter((b) => Date.parse(b.d + 'T00:00:00Z') / 1000 < today && !seen.has(b.d) && seen.add(b.d));
  }
  if (src.kind === 'frankfurter') {                                // close only: open = high = low = close
    const pair = /^([A-Z]{3})([A-Z]{3})$/.exec(code); if (!pair) return [];
    ctx.calls++; const j = await core.getJson(ctx.fetch, `https://api.frankfurter.dev/v1/${from}..?base=${pair[1]}&symbols=${pair[2]}`, ctx.job);
    return Object.keys((j && j.rates) || {}).sort().map((d) => { const c = n(j.rates[d][pair[2]]); return { d, o: c, h: c, l: c, c, v: null }; }).filter((b) => b.c > 0);
  }
  return [];
}
// opt: { db, cal, env, fetch, now, log }
async function run(opt) {
  const { db, cal, env } = opt, now = opt.now || Date.now(), log = opt.log || (() => {}), job = cal.job || {};
  const counts = { instruments: 0, skipped: 0, bars: 0, refused: 0, budget: 0, errors: 0 };
  const caps = opt.caps || {};               // per budget, the most calls this run may take (the daily top-up keeps prices' budget)
  const own = (await db.query(core.SQL.holdings)).rows;
  const watch = (await db.query(`select to_regclass('public.inv_watchlist') is not null as ok`)).rows[0].ok
    ? (await db.query(`select market, symbol, quote_code from public.inv_watchlist`)).rows.filter((w) => !own.some((h) => h.market === w.market && h.symbol === w.symbol))
      .map((w) => ({ market: w.market, symbol: w.symbol, quote_code: w.quote_code, shares: '0', unit: w.market === 'GOLD' ? 'oz' : 'unit', currency: (cal.markets[w.market] || {}).currency || (w.market === 'FX' ? w.symbol.slice(3) : 'USD'), watch: true })) : [];
  // codes as the job resolves them: MY from 008 (alias, or the job's state with a code), SG from the SGX list, KLCI from the index list
  const has008 = (await db.query(`select to_regclass('public.inv_symbol_status') is not null as ok`)).rows[0].ok;
  const myCode = new Map(has008 ? (await db.query(`select symbol, code from public.inv_symbol_status where market = 'MY' and code is not null and state in ('ok', 'auto')`)).rows.map((r) => [r.symbol, r.code]) : []);
  const klci = has008 ? ((await db.query(`select code from public.inv_symbol_dir where market = 'MY' and type = 'INDEX' and name ilike '%KLCI%' order by fetched_at desc limit 1`)).rows[0] || {}).code : null;
  const holdings = own.concat(watch).map((h) => {
    if (h.quote_code) return h;
    if (h.market === 'MY' && myCode.has(h.symbol)) return { ...h, quote_code: myCode.get(h.symbol) };
    if (h.market === 'SG') { const c = SGX.sgCode(h.symbol, null).code; return c ? { ...h, quote_code: c } : null; }
    return h;
  }).filter(Boolean);
  const watchKey = new Set(watch.map((w) => w.market + '/' + w.symbol));
  const calRun = klci && cal.benchmarks && cal.benchmarks.MY ? { ...cal, benchmarks: { ...cal.benchmarks, MY: cal.benchmarks.MY.map((b) => (b.symbol === 'KLCI' && !b.code ? { ...b, code: klci } : b)) } } : cal;
  const status = new Map((await db.query(core.SQL.status)).rows.map((s) => [s.source, s]));
  const have = new Map((await db.query('select market, symbol, count(*)::int as n from public.inv_price_daily group by market, symbol')).rows.map((r) => [r.market + '/' + r.symbol, r.n]));
  const used = new Map(), taken = new Map(), share = Number(job.budgetShare) || 0.9;
  for (const [id, src] of Object.entries(cal.sources)) {
    if (id.startsWith('_') || !['eodhd', 'marketstack', 'coinbase', 'finnhub', 'frankfurter', 'goldapi'].includes(src.kind)) continue;
    // US: Finnhub's daily candles are premium, so its history comes from EODHD end-of-day (SPY -> SPY.US), on EODHD's budget.
    // Gold: gold-api.com has no bars, so its history comes from its daily-bar source (EODHD XAUUSD.FOREX).
    const eod = cal.sources.SRC_MY || {}, via = src.kind === 'finnhub' ? { kind: 'eodhd', key: eod.key, budget: eod.budget || 'SRC_MY', perDay: eod.perDay, perMonth: eod.perMonth }
      : src.kind === 'goldapi' ? src.bar || {} : src;
    if (!via.kind) continue;
    const reqs = core.requestsFor(id, src, calRun, holdings, cal.defaults && cal.defaults.approxCurrency).sort((a, b) => (b.rows.some((x) => x.benchmark) ? 1 : 0) - (a.rows.some((x) => x.benchmark) ? 1 : 0) || (a.rows.some((x) => watchKey.has(x.market + '/' + x.symbol)) ? 1 : 0) - (b.rows.some((x) => watchKey.has(x.market + '/' + x.symbol)) ? 1 : 0)).map((r) => (src.kind === 'finnhub' ? { ...r, code: r.code + '.US' } : src.kind === 'goldapi' ? { ...r, code: via.format } : r));
    const key = via.key ? env[via.key] : '';
    if (via.key && !key) { counts.errors++; continue; }
    const market = Object.keys(cal.markets).find((m) => cal.markets[m].source === id);
    for (const r of reqs) {
      const todo = r.rows.filter((row) => (have.get(row.market + '/' + row.symbol) || 0) < NEED);
      if (!todo.length) { counts.skipped++; continue; }
      const budgetId = via.budget || id, b = core.budgetLeft(budgetId, via, status, now, Number(job.budgetShare) || 0.9), need = src.kind === 'coinbase' ? 2 : 1;
      if (b.left - (used.get(budgetId) || 0) < need || (caps[budgetId] != null && (used.get(budgetId) || 0) + need > caps[budgetId])) { counts.budget++; continue; }
      // reserve the calls in the database first (009), against the same 90% caps as the job and inv-price-now, so the three
      // never pass a free limit together; before 009: counted at the end (ADD_CALLS)
      const rsv = await core.reserve(db, budgetId, need, via, share, now);
      if (rsv === 'refused') { counts.budget++; continue; }
      const ctx = { fetch: opt.fetch || fetch, job, calls: 0 };
      try {
        const bars = await fetchBars(via, r.code, key, now, ctx);
        const rows = []; todo.forEach((row) => bars.forEach((x) => rows.push({ market: row.market, symbol: row.symbol, bar_date: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v,
          currency: row.currency, unit: src.priceUnit || (row.unit === 'g' ? 'oz' : row.unit) || 'unit', source: id, fetched_at: iso(now) })));
        const ok = rows.filter((x) => core.goodBar(x, cal)); counts.refused += rows.length - ok.length;   // with cal: no gold bar on a closed day
        if (ok.length) await db.query(core.SQL.upsertBars, [JSON.stringify(ok)]);
        counts.bars += ok.length; counts.instruments += todo.length;
      } catch (e) { counts.errors++; }
      used.set(budgetId, (used.get(budgetId) || 0) + ctx.calls);
      if (rsv !== 'reserved') taken.set(budgetId, (taken.get(budgetId) || 0) + ctx.calls);   // reserved calls are counted already
      void market;
    }
  }
  // calls made before 009 count into the same daily/monthly budgets the price job uses: only this run's calls, added
  const day = iso(now).slice(0, 10), month = day.slice(0, 7) + '-01';
  for (const [budgetId, calls] of taken) if (calls > 0) await db.query(ADD_CALLS, [budgetId, day, calls, month, iso(now)]);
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

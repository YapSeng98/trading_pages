'use strict';
// The free, code-only Strategist brief (no AI): one run at each market open (pipeline §1). Rules: review/invest-strategist-rules.md.
// Reads, as inv_brief_writer (005): the owner, holdings (symbol, avg cost), inv_prices, inv_sync_status and the daily bars
// (inv_price_daily, 006). Writes inv_briefs rows: one brief per market and run, at most 3 signals, and (Asia open) the
// pattern of the day. Logs counts only (the repository is public). Idempotent: a market whose brief exists is skipped.
const F = require('../../assets/invest-figures.js');
const SR = require('../../assets/invest-strategy.js');
const E = require('./xau-engine-node.js');

const MIN = 60e3, DAY = 864e5;
const RUNS = {   // run -> the markets it covers, and its open (market, minutes after which the window starts)
  asia_open: { markets: ['SG', 'MY', 'GOLD', 'CRYPTO'], anchor: 'SG' },
  us_open: { markets: ['US', 'GOLD', 'CRYPTO'], anchor: 'US' },
  weekend: { markets: ['CRYPTO'], anchor: null },
};
const WINDOW_MIN = 90;

function sgtWall(ms) { const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Singapore', hourCycle: 'h23', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; }); return { date: `${p.year}-${p.month}-${p.day}`, wd: p.weekday, min: (Number(p.hour) % 24) * 60 + Number(p.minute), hm: `${p.hour % 24}:${p.minute}` }; }
const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
// The instant a market's first session opened today (its own time zone), or null if it doesn't trade today.
function openToday(cal, market, now) {
  const m = cal.markets[market], s = F.marketState(cal, market, now);
  if (!m || m.kind !== 'exchange' || s.why === 'holiday' || s.why === 'weekend') return null;
  const open = ((m.half || {})[s.session] || m.sessions)[0][0];
  for (let back = 0; back <= 24 * 60; back++) { const t = now - back * MIN, w = wall(t, m.tz); if (w.date === s.session && w.min === hm(open)) return t; if (w.date < s.session) break; }
  return null;
}
const dayName = (date) => { const d = new Date(Date.parse(date + 'T12:00:00Z')); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; };   // 'Fri 11 Dec'
function wall(ms, tz) { const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; }); return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) }; }
// A market's near-live delay (minutes): its fastest non-end-of-day source that serves it (Yahoo: SG 10, MY 15).
function liveDelay(cal, market) {
  const ds = Object.values(cal.sources || {}).filter((x) => x && !x.eod && Array.isArray(x.markets) && x.markets.includes(market)).map((x) => F.srcDelayMin(x, market));
  return ds.length ? Math.min(...ds) : 0;
}
// Which run is due now: an open within the last 90 minutes (US; for Asia 90 minutes from the due start), else the weekend run (Sat and Sun from 09:05 SGT).
// asia_open waits until every Asian market trading today can have its first prices of the day: its open + its delay + 10 min
// (data fix 4: briefs at 09:13-09:14 on 22-24 Dec read MY's previous session, so every MY instrument was "data not current").
function runFor(cal, now) {
  for (const [run, r] of Object.entries(RUNS)) {
    if (!r.anchor) continue;
    if (run === 'asia_open') {
      const opens = ['SG', 'MY'].map((a) => ({ a, t: openToday(cal, a, now) })).filter((x) => x.t);
      if (!opens.length) continue;
      const first = Math.min(...opens.map((x) => x.t)), from = Math.max(...opens.map((x) => x.t + (liveDelay(cal, x.a) + 10) * MIN));
      if (now >= from && now <= from + WINDOW_MIN * MIN) return { run, opened: first };   // C2 (Strategist 2026-12-30): 90 min from the due start (09:25-10:55)
      continue;
    }
    const t = openToday(cal, r.anchor, now);
    if (t && now >= t + 5 * MIN && now <= t + WINDOW_MIN * MIN) return { run, opened: t };
  }
  const w = sgtWall(now);
  const asiaShut = ['SG', 'MY'].every((m) => !openToday(cal, m, now));
  if ((w.wd === 'Sat' || w.wd === 'Sun' || asiaShut) && w.min >= hm('09:05') && w.min <= hm('09:05') + WINDOW_MIN) return { run: 'weekend', opened: null };   // weekends and Asian holidays (25 Dec)
  return null;
}
// The last completed session date before now, for a market (its bar must be at least this new, else STALE)
function lastCompleted(cal, market, now) {
  if (market === 'CRYPTO') return new Date(now - DAY).toISOString().slice(0, 10);
  const s = F.marketState(cal, market, now);
  // gold: the trading day before the open session, over weekends and its closed days (P3: Mon 28 Dec asked for Fri 25 Dec)
  if (cal.markets[market].kind === 'weekly') return s.state === 'OPEN' ? prevTrading(cal, market, s.session) : s.session;
  return s.state === 'CLOSED' && s.why === 'after the close' ? s.session : prevTrading(cal, market, s.session);
}
function prevTrading(cal, market, d) { const m = cal.markets[market]; let t = Date.parse(d + 'T12:00:00Z') - DAY; for (let i = 0; i < 15; i++) { const x = new Date(t).toISOString().slice(0, 10), wd = new Date(t).getUTCDay(); if (wd !== 0 && wd !== 6 && !(m.closed && m.closed[x])) return x; t -= DAY; } return d; }
// N sessions after a date, in the market's calendar (crypto: every day; gold and FX: weekdays)
function sessionsAhead(cal, market) {
  return (d, n) => { const m = cal.markets[market]; let t = Date.parse(d + 'T12:00:00Z'), k = 0; while (k < n) { t += DAY; const x = new Date(t).toISOString().slice(0, 10), wd = new Date(t).getUTCDay(); if (market === 'CRYPTO' || (wd !== 0 && wd !== 6 && !(m.closed && m.closed[x]))) k++; } return new Date(t).toISOString().slice(0, 10); };
}

// fix B: the 7 coins' S2 longs, bought spot (review/invest-alerts.md §2, back-test of 2026-12-14): win = share of trades with R > 0
const COINS7 = ['ETH', 'BNB', 'LTC', 'XRP', 'ADA', 'DOGE', 'SOL'];
const LONG7 = { n: 274, win2: 44, avg2: 0.29, win3: 39, avg3: 0.46, group: '7 coins, long only, bought spot', source: 'invest-alerts.md §2 (2026-12-14)' };
const SQL = {
  owner: 'select user_id from public.inv_owner limit 1',
  holdings: 'select market, symbol, quote_code, unit, currency, avg_cost::text as avg_cost from public.inv_holdings order by market, symbol',
  watch: `select market, symbol from public.inv_watchlist where to_regclass('public.inv_watchlist') is not null order by market, symbol`,
  prices: 'select market, symbol, price::text as price, prev_close::text as prev_close, currency, unit, as_of, source, delayed_by from public.inv_prices',
  bars: `select bar_date::text as d, open::float8 as o, high::float8 as h, low::float8 as l, close::float8 as c, volume::float8 as v
         from public.inv_price_daily where market = $1 and symbol = $2 and ($1 <> 'GOLD' or extract(isodow from bar_date) < 6)   -- gold: no weekend stub bars
         order by bar_date desc limit 400`,
  done: 'select market from public.inv_briefs where kind = $1 and session_date = $2::date and run = $3',
  insert: `insert into public.inv_briefs (user_id, market, kind, session_date, run, title, payload, source, model)
           select x.user_id, x.market, x.kind, x.session_date, x.run, x.title, x.payload, 'facts-code', null
           from jsonb_to_recordset($1::jsonb) as x(user_id uuid, market text, kind text, session_date date, run text, title text, payload jsonb)
           on conflict do nothing`,
};

function priceLabel(cal, market, p) {
  if (!p) return 'Prices: none yet';
  const src = (cal.sources[p.source] || {}).name || p.source;
  return market === 'SG' ? `Prices: ${src}, end of day` : `Prices: ${src}, delayed ~${p.delayed_by || 0} min`;
}
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

// opt: { db, cal, now, run? (forces a run), log }. Returns counts.
async function run(opt) {
  const { db, cal } = opt, now = opt.now || Date.now(), log = opt.log || (() => {});
  const counts = { briefs: 0, signals: 0, patterns: 0, skipped: 0, markets: 0, run: null };
  // a forced run (the workflow's manual input) must be one of RUNS; anything else stops here, and the log never repeats it
  if (opt.run && !Object.prototype.hasOwnProperty.call(RUNS, opt.run)) { counts.invalid = true; log('Unknown run name: nothing done (use asia_open, us_open or weekend).'); return counts; }
  const due = opt.run ? { run: opt.run } : runFor(cal, now);
  if (!due) { log('No run is due now.'); return counts; }
  counts.run = due.run;
  const owner = (await db.query(SQL.owner)).rows[0];
  if (!owner) { log('No owner set yet: nothing to do.'); return counts; }
  const S = SR.create(E, { fmt: (x) => (x == null || !isFinite(x) ? '-' : Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(x) < 1 ? 4 : 2 })) });
  const holdings = (await db.query(SQL.holdings)).rows, watch = await db.query(SQL.watch).then((r) => r.rows, () => []), prices = new Map((await db.query(SQL.prices)).rows.map((p) => [`${p.market}/${p.symbol}`, p]));
  const results = [], signals = [], rows = [], sgt = (ms) => sgtWall(ms).hm + ' SGT';
  for (const market of RUNS[due.run].markets) {
    const session = F.marketState(cal, market, now).session;
    if ((await db.query(SQL.done, ['brief', session, due.run])).rows.some((r) => r.market === market)) { counts.skipped++; continue; }
    counts.markets++;
    const bench = (cal.benchmarks && cal.benchmarks[market]) || [];
    const syms = bench.map((b) => ({ symbol: b.symbol, name: b.name, benchmark: true })).concat(watch.filter((w) => w.market === market && !bench.some((b) => b.symbol === w.symbol) && !holdings.some((h) => h.market === market && h.symbol === w.symbol)).map((w) => ({ symbol: w.symbol, name: w.symbol, watch: true }))).concat(holdings.filter((h) => h.market === market && !bench.some((b) => b.symbol === h.symbol)).map((h) => ({ symbol: h.symbol, name: h.symbol, holding: h })));
    const need = lastCompleted(cal, market, now), out = [];
    for (const it of syms) {
      const bars = await barsOf(db, cal, market, it.symbol);
      const p = prices.get(`${market}/${it.symbol}`) || null, asOf = p ? Date.parse(p.as_of) : null;
      const ctx = p ? F.lineCtx(cal, market, now, { as_of: new Date(asOf).toISOString(), delayed_by: p.delayed_by }) : null;
      const stale = !bars.length || bars[bars.length - 1].d < need;
      // C1 (Strategist 2026-12-30): a market trading today whose price is from an earlier session names that day and says
      // today's first price is not in yet (fix 5 leaves it un-DELAYED just after the open; it must never read as today's)
      const st = ctx && (ctx.state === 'OPEN' || ctx.state === 'LUNCH') && cal.markets[market].kind !== 'always' ? F.marketState(cal, market, now).session : null;
      // the day named is the price's own SGT day, the clock the line shows (CR 2026-12-30 M1: the market's trading day read one day
      // early for US and gold, e.g. Mon 28 Dec's New York close is Tue 29 Dec 05:00 SGT)
      const pd = p && st ? F.priceDate(cal, market, p.as_of) : null, before = pd && pd < st ? dayName(sgtWall(asOf).date) : '';
      const data = p ? { last: Number(p.price), asOf, timeSgt: sgt(asOf), before, eod: !!(cal.sources[p.source] || {}).eod, source: (cal.sources[p.source] || {}).name || p.source, delayMin: p.delayed_by, delay: (cal.sources[p.source] || {}).eod ? 'end of day' : `delayed ~${p.delayed_by} min`,
        state: stale ? 'STALE' : ctx && F.isDelayed(ctx) ? 'DELAYED' : '' } : stale ? { last: bars.length ? bars[bars.length - 1].c : null, asOf: bars.length ? Date.parse(bars[bars.length - 1].d + 'T12:00:00Z') : now, timeSgt: bars.length ? bars[bars.length - 1].d + ' (last bar)' : '', source: 'no price row', delayMin: 0, delay: '', state: 'STALE' } : null;   // fix A: old bars, no price row: never a new signal
      // gold and crypto at the US run: no newly completed bar since the Asia run, so lines 5-7 only and no new signal
      const newBar = !(due.run === 'us_open' && (market === 'GOLD' || market === 'CRYPTO'));
      const ms = cal.markets[market] || {};   // the owner's per-market settings: shorts (off unless true), holdingType (cash | financed)
      const r = S.analyse({ market, symbol: it.symbol, name: it.name, benchmark: !!it.benchmark, bars, data, sessionsAhead: sessionsAhead(cal, market), shorts: ms.shorts === true, holdingType: ms.holdingType }, now, newBar);
      r.stale = stale; r.isBench = !!it.benchmark; r.holding = it.holding || null;
      if (r.signal) signals.push(r.signal);
      out.push(r); results.push(r);
    }
    const lines = (r) => (due.run === 'us_open' && (market === 'GOLD' || market === 'CRYPTO') ? r.lines.slice(4) : r.lines);
    const payload = { run: due.run, market, session_date: session, labels: SR.LABELS, price_label: priceLabel(cal, market, prices.get(`${market}/${(bench[0] || {}).symbol}`)),
      instruments: out.filter((r) => r.isBench || market === 'CRYPTO').map((r) => ({ symbol: r.symbol, trend: r.trend || null, lines: lines(r) })),
      holdings: market === 'CRYPTO' || market === 'GOLD' ? [] : out.filter((r) => r.holding).map((r) => {
        const h = r.holding, p = prices.get(`${market}/${h.symbol}`), l = p && h.avg_cost ? F.line({ symbol: h.symbol, market, currency: h.currency, shares: '1', avg_cost: h.avg_cost, unit: h.unit }, { ...p, as_of: new Date(Date.parse(p.as_of)).toISOString() }, { state: 'CLOSED' }) : null;
        return { symbol: h.symbol, ...S.holding(r, l && l.pnlPct ? F.fmtPct(l.pnlPct) : null) };
      }),
      news: [market === 'SG' || market === 'MY' ? 'News: not in the free version' : 'News: not in the free version yet (Finnhub news is checked at the first live run)', 'Events calendar: not in the free version; check it before entering.'] };
    if (market === 'CRYPTO') payload.breadth = S.breadth(out.filter((r) => r.sma));
    const head = out.find((r) => r.isBench) || out[0];
    const title = clip(`${market} brief · ${session}: ` + (head ? `${head.symbol} ${head.trend || ''}${head.signal ? ', signal' : head.noTrade ? ', no trade' : ''}` : 'no instruments'), 140);
    rows.push({ user_id: owner.user_id, market, kind: 'brief', session_date: session, run: due.run, title, payload });
  }
  // at most 3 signals across the run; the rest "also seen" in their market's brief
  const ranked = (results.length ? S.rank(signals) : { top: [], also: [] });
  ranked.top.forEach((sg) => {
    const session = F.marketState(cal, sg.market, now).session, { rank3, ...payload } = sg;
    if (sg.market === 'CRYPTO' && sg.direction === 'LONG' && COINS7.includes(sg.symbol)) payload.tested_long = LONG7;   // fix B: the 7 coins' long-only record (never BTC's)
    rows.push({ user_id: owner.user_id, market: sg.market, kind: 'signal', session_date: session, run: due.run, title: clip(`${sg.direction} ${sg.symbol} (S2)` + (sg.short_note ? ' · ' + sg.short_note : ''), 140), payload: { ...payload, labels: SR.LABELS } });
  });
  ranked.also.forEach((sg) => { const b = rows.find((r) => r.kind === 'brief' && r.market === sg.market); if (b) (b.payload.also_seen = b.payload.also_seen || []).push(`${sg.direction} ${sg.symbol} (S2), confidence ${sg.confidence}`); });
  // pattern of the day, once a day at the Asia run; repeats within the last 5 picks are skipped (re-run on earlier bars)
  if (due.run === 'asia_open' && results.length && rows.some((r) => r.kind === 'brief')) {
    const prev = [];
    for (let k = 5; k >= 1; k--) {
      const past = results.filter((r) => r.I && r.I.c.length > k + 60).map((r) => S.analyse({ market: r.market, symbol: r.symbol, bars: r.I.bars.slice(0, r.I.c.length - k), data: null }, now, true));
      const pk = S.patternOfDay(past, prev); if (pk.key) prev.push(pk.key);
    }
    const pick = S.patternOfDay(results, prev.slice(-5));
    rows.push({ user_id: owner.user_id, market: 'ALL', kind: 'brief', session_date: sgtWall(now).date, run: due.run, title: clip('Pattern of the day · ' + pick.text.replace(/^Pattern of the day: /, ''), 140), payload: { run: due.run, pattern: pick.text, reliability: pick.reliability, labels: SR.LABELS } });
    counts.patterns = 1;
  }
  // nothing forbidden may be written
  for (const r of rows) { const bad = S.forbidden(JSON.stringify(r.payload) + ' ' + r.title); if (bad.length) throw new Error('forbidden words in a ' + r.kind); }
  if (rows.length) {
    await db.query('begin');
    try { await db.query(SQL.insert, [JSON.stringify(rows)]); await db.query('commit'); } catch (e) { try { await db.query('rollback'); } catch { /* gone */ } throw e; }
  }
  counts.briefs = rows.filter((r) => r.kind === 'brief' && r.market !== 'ALL').length; counts.signals = ranked.top.length;
  log(`run ${due.run}: briefs ${counts.briefs}, signals ${counts.signals}, pattern ${counts.patterns}, markets done before ${counts.skipped}`);
  return counts;
}

// a market's daily bars, oldest first; gold: no weekend (also refused in SQL) or closed-day bar (F.barDayOk)
async function barsOf(db, cal, market, symbol) { return (await db.query(SQL.bars, [market, symbol])).rows.reverse().filter((b) => F.barDayOk(cal, market, b.d)); }
module.exports = { run, runFor, openToday, lastCompleted, sessionsAhead, barsOf, RUNS, SQL };

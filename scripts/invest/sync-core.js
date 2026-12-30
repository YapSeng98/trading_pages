'use strict';
// Investment Office price job: one run (design §2). sync.js connects and calls run(); the tests call it with PGlite
// and a fake fetch. The repository is public and its Actions logs are world-readable, so this file logs COUNTS ONLY:
// never a symbol, exchange code, quantity, account id, URL or key, and inv_sync_status.last_error holds a short
// category ("HTTP 429", "timeout"), never an error's own text.
//
// One run: read the owner's holdings -> for each source that is due (its market's hours, its slots, its budget and
// back-off) fetch the quotes -> check each one -> write them in one transaction (an older quote never replaces a
// newer one) -> update each source's status and the "_job" heartbeat -> take the daily snapshots that are due, with
// the page's own figure module (assets/invest-figures.js).
const F = require('../../assets/invest-figures.js');
const SGX = require('../../assets/invest-sgx.js');   // SGX names -> codes (DBS -> D05): SG holdings typed by name

const SGT = 'Asia/Singapore';
const MIN = 60e3, HOUR = 60 * MIN, DAY = 24 * HOUR;

// ---------------------------------------------------------------- small helpers
function sgtWall(ms) {
  const p = {};
  new Intl.DateTimeFormat('en-US', { timeZone: SGT, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
    .formatToParts(new Date(ms)).forEach((x) => { p[x.type] = x.value; });
  return { date: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
}
const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const sgtSlotMs = (date, slot) => Date.parse(`${date}T${slot}:00+08:00`);
const iso = (ms) => new Date(ms).toISOString();
// The short category stored as last_error and logged: never the error's own text (it can hold a URL or a code).
// Marketstack's refusal in plain words (apilayer's error envelope { success: false, error: { code, type } }), short enough
// for last_error (40 characters)
function msError(e) {
  if (!(e instanceof SourceError) || !e.http || e.http >= 500) return e;
  const t = String(e.detail || '');
  const w = /access_key|inactive_user|account_on_hold/.test(t) || e.http === 401 ? 'key refused' : /function_access_restricted|https_access_restricted/.test(t) || e.http === 403 ? 'not on the free plan'
    : /usage_limit|rate_limit|fair_use|api_access_blocked/.test(t) || e.http === 429 ? 'free limit reached' : e.http === 422 ? 'symbol not valid' : e.http === 404 ? 'not found' : 'HTTP ' + e.http;
  const x = new SourceError('Marketstack: ' + w); x.http = 0; return x;
}
function category(e) {
  if (!e) return 'error';
  if (e.http) return e.http >= 500 ? 'HTTP 5xx' : `HTTP ${e.http}`;
  if (e.name === 'AbortError' || e.timeout) return 'timeout';
  if (e.kind) return e.kind;
  return 'network';
}
class SourceError extends Error { constructor(kind, http) { super(kind); this.kind = kind; this.http = http || 0; } }

// ---------------------------------------------------------------- HTTP with a timeout and one retry
async function getJson(fetchFn, url, job, headers) {
  let last;
  for (let attempt = 0; attempt <= (job.retries ?? 1); attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), job.timeoutMs || 10000);
    try {
      const r = await fetchFn(url, { signal: ac.signal, headers: { accept: 'application/json', ...(headers || {}) } });
      if (!r.ok) {
        const err = new SourceError(r.status >= 500 ? 'HTTP 5xx' : `HTTP ${r.status}`, r.status);
        try { const b = await r.json(); err.detail = b && b.error ? String(b.error.type || b.error.code || '').slice(0, 40) : ''; } catch { err.detail = ''; }
        if (r.status >= 500 && attempt < (job.retries ?? 1)) { last = err; continue; }
        throw err;
      }
      try { return await r.json(); } catch { throw new SourceError('bad data'); }
    } catch (e) {
      if (e instanceof SourceError) throw e;
      last = e.name === 'AbortError' ? new SourceError('timeout') : new SourceError('network');
      if (attempt >= (job.retries ?? 1)) throw last;
    } finally { clearTimeout(timer); }
  }
  throw last || new SourceError('network');
}

// ---------------------------------------------------------------- what each source is asked for
function codeFor(src, h) {
  return src.format.replace('{symbol}', h.symbol).replace('{code}', h.quote_code || h.symbol).replace('{currency}', h.currency);
}
// The quote requests a source needs: one per distinct code; each lists the (market, symbol) rows it prices.
// A source for several markets (src.markets, Yahoo: SG and MY) has one code format per market (src.formats); `only` keeps
// the markets due this run.
function requestsFor(sourceId, src, cal, holdings, approxCurrency, now, only) {
  const markets = src.markets ? src.markets.filter((m) => !only || only.includes(m)) : [Object.keys(cal.markets).find((m) => cal.markets[m].source === sourceId)];
  const byCode = new Map();
  const add = (code, row) => { if (!byCode.has(code)) byCode.set(code, { code, rows: [] }); const e = byCode.get(code); if (!e.rows.some((x) => x.symbol === row.symbol)) e.rows.push(row); };
  for (const market of markets) {
    const s = src.markets ? { ...src, format: (src.formats || {})[market] } : src;
    if (!s.format) continue;
    for (const h of holdings) if (h.market === market) add(h.quote_code && s.kind === 'frankfurter' ? h.quote_code : codeFor(s, h), { market, symbol: h.symbol, currency: h.currency, unit: h.unit });
    // each market's benchmarks for the Strategist brief (data/invest-markets.json); a benchmark with no known code waits
    // `code` is a benchmark's full source code (KLCI: EODHD's index code, set once confirmed); `after` its first SGT hour of the
    // day (KLCI: one call a day, at the 17:10 close). That code is EODHD's: a source for several markets never sends it.
    for (const b of ((cal.benchmarks || {})[market] || [])) {
      if (market === 'MY' && !b.quote_code && !b.code) continue;
      if (src.markets && b.code) continue;
      if (b.after && now != null && sgtWall(now).min < hm(b.after)) continue;
      const cur = (cal.markets[market] || {}).currency || 'USD', h = { symbol: b.symbol, quote_code: b.quote_code || null, currency: cur, unit: market === 'GOLD' ? 'oz' : 'unit' };
      add(b.code || codeFor(s, h), { market, symbol: b.symbol, currency: cur, unit: h.unit, benchmark: true });
    }
  }
  // The approximate S$ total needs a rate for each other currency held (USDSGD, MYRSGD): FX rows, never holdings.
  if (src.kind === 'frankfurter' && approxCurrency) {
    const ccys = new Set(holdings.map((h) => h.currency).filter((c) => c && c !== approxCurrency && /^[A-Z]{3}$/.test(c)));
    for (const c of ccys) add(c + approxCurrency, { market: 'FX', symbol: c + approxCurrency, currency: approxCurrency, unit: 'unit' });
  }
  const list = [...byCode.values()];
  return src.maxTickers ? list.slice(0, src.maxTickers) : list;   // MY and SG rotate instead (rotateRequests)
}

// ---------------------------------------------------------------- the public run notice (design §4.2, T2)
// The repository is public, so anyone can read a run's notices and log. Every word comes only from benchmark rows, which
// each run asks for whatever is held (`benchmark: true` above; a holding of the same symbol counts as that benchmark), so
// the line never tells what the owner holds: no counts, no symbols. Only markets whose benchmark is asked every run:
// US (SPY, Finnhub), SG (ES3, Yahoo), Crypto (BTC, ETH and the scan coins, Coinbase), Gold (XAU, gold-api). MY and FX
// join once each has a benchmark priced every run. A market is told by its main source: the one whose `markets` list
// has it (Yahoo for SG), else markets[m].source, so SG's 17:40 Marketstack call never changes SG's word.
const NOTICE_MARKETS = [['US', 'US'], ['SG', 'SG'], ['CRYPTO', 'Crypto'], ['GOLD', 'Gold']];
function noticeSource(cal, market) {
  return Object.keys(cal.sources).find((id) => !id.startsWith('_') && (cal.sources[id].markets || []).includes(market)) || (cal.markets[market] || {}).source;
}
// a benchmark that was not asked for this run: the reason, in the notice's words (no "budget", no "partial")
const NOT_ASKED = { 'backing off': 'backing off', 'market closed': 'closed', 'not a trading day': 'closed', closed: 'closed', 'not due': 'not due', 'no key': 'no key' };
// t: { due, priced, frozen, error, why } for one market. ok only when every due benchmark row was priced.
function marketWord(t) {
  if (!t) return 'not due';
  if (t.due) return t.priced >= t.due ? 'ok' : t.error ? 'error' : 'no data' + (t.frozen ? ' (price unchanged)' : '');
  return NOT_ASKED[t.why] || 'not due';
}
// { level: 'notice' | 'warning', words }: a warning when a listed market's benchmark was due and got no data
function notice(c) {
  const words = NOTICE_MARKETS.map(([m, label]) => [label, marketWord((c.markets || {})[m])]);
  const parts = words.map(([label, w]) => `${label} ${w}`);
  if (c.newestMin != null) parts.push(`newest ${c.newestMin} min`);
  return { level: words.some(([, w]) => /^(no data|error|no key)/.test(w)) ? 'warning' : 'notice', words: parts.join(' · ') };
}

// ---------------------------------------------------------------- the sources (each returns quotes; throws SourceError)
// A quote: { code, price, prev_close, as_of (ms), currency }. Numbers stay text where the source gives text.
const num = (v) => (v == null || v === '' || v === 'NA' || !isFinite(Number(v)) ? null : String(v));
const SOURCES = {
  async finnhub(reqs, key, ctx) {
    const out = [];
    for (const r of reqs) {
      const j = await getJson(ctx.fetch, `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(r.code)}&token=${encodeURIComponent(key)}`, ctx.job);
      ctx.calls++;
      if (!j || !Number(j.c) || !Number(j.t)) { ctx.noData++; continue; }
      out.push({ code: r.code, price: num(j.c), prev_close: num(j.pc), as_of: Number(j.t) * 1000, currency: 'USD', day: { o: j.o, h: j.h, l: j.l, c: j.c, v: null } });
    }
    return out;
  },
  async eodhd(reqs, key, ctx, src, market) {
    if (!reqs.length) return [];
    const [first, ...rest] = reqs.map((r) => r.code);
    const url = `https://eodhd.com/api/real-time/${encodeURIComponent(first)}?api_token=${encodeURIComponent(key)}&fmt=json` + (rest.length ? `&s=${rest.map(encodeURIComponent).join(',')}` : '');
    const j = await getJson(ctx.fetch, url, ctx.job);
    ctx.calls += reqs.length;                                  // each ticker counts as one call (EODHD)
    const rows = Array.isArray(j) ? j : [j];
    const cur = market === 'MY' ? 'MYR' : 'USD';
    return rows.filter((x) => x && num(x.close) && Number(x.timestamp)).map((x) => ({ code: String(x.code), price: num(x.close), prev_close: num(x.previousClose), as_of: Number(x.timestamp) * 1000, currency: cur,
      day: market === 'MY' ? { o: x.open, h: x.high, l: x.low, c: x.close, v: x.volume } : null }));   // gold's day rolls at 17:00 New York: its bars come from the back-fill
  },
  // EODHD end of day (free plan: a year of daily bars): the last completed bar, for a code whose live quote came back "NA".
  // Its time is the session's close in that market (MY 17:00 MYT; gold 17:00 New York), so the page says "last close <day>".
  async eodhdEod(reqs, key, ctx, src, market) {
    const out = [], from = new Date(ctx.now - 12 * DAY).toISOString().slice(0, 10);
    for (const r of reqs) {
      let j = null;                                                   // one code failing here never loses the live prices
      try { j = await getJson(ctx.fetch, `https://eodhd.com/api/eod/${encodeURIComponent(r.code)}?api_token=${encodeURIComponent(key)}&fmt=json&from=${from}`, ctx.job); } catch (e) { j = null; }
      ctx.calls++;
      const bars = (Array.isArray(j) ? j : []).filter((b) => b && num(b.close) && /^\d{4}-\d\d-\d\d$/.test(String(b.date))).sort((a, b) => (a.date < b.date ? -1 : 1));
      const last = bars[bars.length - 1], prev = bars[bars.length - 2];
      if (!last) { ctx.noData++; continue; }
      const at = Date.parse(last.date + (market === 'MY' ? 'T09:00:00Z' : 'T22:00:00Z'));
      out.push({ code: r.code, price: num(last.close), prev_close: prev ? num(prev.close) : null, as_of: Math.min(at, ctx.now), currency: market === 'MY' ? 'MYR' : 'USD', eod: true,
        bars: market === 'MY' || market === 'GOLD' ? bars.slice(-3).map((b) => ({ d: b.date, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })) : null });
    }
    return out;
  },
  // gold-api.com (keyless, free, commercial use permitted): spot gold in US$ per troy oz, one call for every gold row. It has
  // no bars: the previous close is the daily bar of the trading day before the current trade date (ctx.goldPrev, from EODHD
  // once a day); none yet -> no previous close (no day change), never an older base.
  async goldapi(reqs, key, ctx) {
    if (!reqs.length) return [];
    const j = await getJson(ctx.fetch, 'https://api.gold-api.com/price/XAU', ctx.job);
    ctx.calls++;
    const at = j ? Date.parse(j.updatedAt) : NaN;
    if (!j || !num(j.price) || !isFinite(at)) { ctx.noData += reqs.length; return []; }
    return reqs.map((r) => ({ code: r.code, price: num(j.price), prev_close: ctx.goldPrev || null, as_of: Math.min(at, ctx.now), currency: 'USD' }));
  },
  // Marketstack v2 (v1 is deprecated after 30 June 2025): GET /v2/eod?symbols=<code>&limit=2, newest first (its sort default);
  // { pagination, data: [{ date, open, high, low, close, volume, price_currency, symbol, exchange, ... }] }. The SGX code form is
  // the config's one constant (SRC_SG.format, '{code}.XSES'): change it there if the first real call wants another form.
  async marketstack(reqs, key, ctx) {
    const out = [];
    for (const r of reqs) {
      let j;
      try { j = await getJson(ctx.fetch, `https://api.marketstack.com/v2/eod?access_key=${encodeURIComponent(key)}&symbols=${encodeURIComponent(r.code)}&limit=2`, ctx.job); }
      catch (e) { ctx.calls++; throw msError(e); }
      ctx.calls++;
      const bars = (j && Array.isArray(j.data) ? j.data : []).filter((b) => num(b.close) && b.date).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
      if (!bars.length) { ctx.noData++; continue; }
      // The bar's own currency where the source states it; else the exchange's (confirm with the key: design Open).
      out.push({ code: r.code, price: num(bars[0].close), prev_close: bars[1] ? num(bars[1].close) : null, as_of: Date.parse(bars[0].date), currency: bars[0].price_currency || bars[0].currency || 'SGD',
        bars: bars.map((b) => ({ d: String(b.date).slice(0, 10), o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })) });
    }
    return out;
  },
  async coinbase(reqs, key, ctx) {
    const out = [];
    for (const r of reqs) {
      const base = `https://api.exchange.coinbase.com/products/${encodeURIComponent(r.code)}`;
      const t = await getJson(ctx.fetch, `${base}/ticker`, ctx.job);
      const c = await getJson(ctx.fetch, `${base}/candles?granularity=86400`, ctx.job);
      ctx.calls += 2;
      if (!t || !num(t.price) || !t.time) { ctx.noData++; continue; }
      // Day change since 00:00 UTC: today's daily candle opens at the previous day's close.
      const today = Date.parse(new Date(ctx.now).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000;
      const candle = Array.isArray(c) ? c.find((x) => Array.isArray(x) && Number(x[0]) === today) : null;
      out.push({ code: r.code, price: num(t.price), prev_close: candle ? num(candle[3]) : null, as_of: Date.parse(t.time), currency: r.code.split('-')[1] || 'USD',
        bars: (Array.isArray(c) ? c : []).filter((x) => Array.isArray(x) && Number(x[0]) < today).slice(0, 3).map((x) => ({ d: new Date(Number(x[0]) * 1000).toISOString().slice(0, 10), o: x[3], h: x[2], l: x[1], c: x[4], v: x[5] })) });
    }
    return out;
  },
  async frankfurter(reqs, key, ctx) {
    const out = [];
    const start = new Date(ctx.now - 10 * DAY).toISOString().slice(0, 10);
    for (const r of reqs) {
      const pair = /^([A-Z]{3})([A-Z]{3})$/.exec(r.code);
      if (!pair) { ctx.noData++; continue; }
      const j = await getJson(ctx.fetch, `https://api.frankfurter.dev/v1/${start}..?base=${pair[1]}&symbols=${pair[2]}`, ctx.job);
      ctx.calls++;
      const days = Object.keys((j && j.rates) || {}).sort();
      const last = days[days.length - 1], prev = days[days.length - 2];
      if (!last || !num(j.rates[last][pair[2]])) { ctx.noData++; continue; }
      // Reference rates are set around 16:00 CET; a rate for today fetched earlier than that is stamped with the fetch time.
      out.push({ code: r.code, price: num(j.rates[last][pair[2]]), prev_close: prev ? num(j.rates[prev][pair[2]]) : null, as_of: Math.min(Date.parse(`${last}T15:00:00Z`), ctx.now), currency: pair[2],
        bars: days.filter((d) => num(j.rates[d][pair[2]])).map((d) => { const c = j.rates[d][pair[2]]; return { d, o: c, h: c, l: c, c, v: null }; }) });   // close only
    }
    return out;
  },
  // Yahoo Finance chart API v8 (keyless, unofficial, may break: the owner's choice, 17 Dec), as scripts/update_quotes.py
  // reads it: SG {code}.SI and MY {code}.KL at about 15-20 min delay. One request per code, src.gapMs apart, with a normal
  // User-Agent; query2 if query1 fails. The price is meta.regularMarketPrice at meta.regularMarketTime; the previous close
  // is the last daily bar before that day (range=5d), never a guess. A code Yahoo doesn't know (404, no result) is "no data";
  // a refusal, an outage or a timeout stops the batch: thrown if nothing came yet (the run backs off), else ctx.stopped.
  async yahoo(reqs, key, ctx, src) {
    const out = [];
    for (let i = 0; i < reqs.length; i++) {
      const r = reqs[i];
      if (i) await ctx.sleep(src.gapMs || 0);
      let j = null, err = null;
      for (const host of src.hosts || ['query1.finance.yahoo.com']) {
        ctx.calls++;
        try { j = await getJson(ctx.fetch, `https://${host}/v8/finance/chart/${encodeURIComponent(r.code)}?range=5d&interval=1d`, ctx.job, { 'user-agent': src.userAgent || 'Mozilla/5.0' }); err = null; break; }
        catch (e) { err = e; if (e.http === 404) break; }
      }
      if (err && err.http !== 404) { if (!out.length) throw err; ctx.stopped = err; break; }
      const mk = (ctx.cal.markets || {})[r.rows[0].market] || {}, tz = mk.tz || SGT;
      const q = err ? null : yahooQuote(j, tz, (d) => prevSession(mk, d));
      if (!q) { ctx.noData++; continue; }
      out.push({ code: r.code, ...q, currency: q.currency || r.rows[0].currency });
    }
    return out;
  },
};
// The day of an instant in a market's zone ('YYYY-MM-DD').
const dayIn = (tz, ms) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
// Yahoo's numbers carry float noise (4.846000194549561): 6 decimals, as text
const r6 = (v) => (num(v) == null ? null : String(Number(Number(v).toFixed(6))));
// Data fix 2 (2026-12-29): the previous close is the previous trading day's own close or none. When Yahoo has no bar for that
// day (ES3 on Mon 21 Dec), the close before it is never used: the page said "vs Mon 21 Dec close" over Friday's base
// (+1.35% instead of +0.33%). prevDay(day): the market's trading day before `day` (its calendar: weekends and closed days).
function yahooQuote(j, tz, prevDay) {
  const res = j && j.chart && Array.isArray(j.chart.result) ? j.chart.result[0] : null, m = res && res.meta;
  const at = m ? Number(m.regularMarketTime) * 1000 : NaN;
  if (!m || !r6(m.regularMarketPrice) || !(at > 0)) return null;
  const day = dayIn(tz, at), ts = Array.isArray(res.timestamp) ? res.timestamp : [], want = prevDay ? prevDay(day) : null;
  const close = (((res.indicators || {}).quote || [])[0] || {}).close || [];
  let prev = null, prevT = 0;
  ts.forEach((t, i) => { const d = dayIn(tz, Number(t) * 1000); if (r6(close[i]) && Number(close[i]) > 0 && Number(t) > prevT && d < day && (!want || d === want)) { prev = r6(close[i]); prevT = Number(t); } });
  return { price: r6(m.regularMarketPrice), prev_close: prev, as_of: at, currency: /^[A-Z]{3}$/.test(String(m.currency || '')) ? String(m.currency) : null };
}
// An exchange's trading day before a date: weekends and its closed days skipped (data/invest-markets.json closed).
function prevSession(m, date) { let t = Date.parse(date + 'T12:00:00Z') - DAY; for (let i = 0; i < 15; i++) { const x = new Date(t).toISOString().slice(0, 10), wd = new Date(t).getUTCDay(); if (wd !== 0 && wd !== 6 && !((m && m.closed) || {})[x]) return x; t -= DAY; } return null; }

// ---------------------------------------------------------------- is a source due this run?
function due(sourceId, src, cal, status, now) {
  const st = status.get(sourceId) || {};
  if (st.backoff_until && Date.parse(st.backoff_until) > now) return 'backing off';
  if (src.markets) return src.markets.some((m) => { const s = settleOf(src, cal, m, now); return s.open || s.at > 0; }) ? '' : 'market closed';
  const market = Object.keys(cal.markets).find((m) => cal.markets[m].source === sourceId);
  const ms = market ? F.marketState(cal, market, now) : { state: 'OPEN' };
  const lastOk = st.last_ok_at ? Date.parse(st.last_ok_at) : 0;
  if (src.slots) {
    const w = sgtWall(now);
    if (src.tradingDaysOnly || cal.markets[market].kind === 'exchange') {
      const today = F.marketState(cal, market, sgtSlotMs(w.date, '12:00'));
      if (today.why === 'holiday' || today.why === 'weekend') return 'not a trading day';
    }
    const passed = src.slots.filter((s) => hm(s) <= w.min).map((s) => sgtSlotMs(w.date, s));
    if (!passed.length || lastOk >= Math.max(...passed)) return 'not due';
    if (src.mode === 'eod' && lastOk >= Math.min(...passed)) return 'not due';     // the day's close is in: the later slot was a retry
    return '';
  }
  if (src.everyHours) return now - lastOk >= src.everyHours * HOUR ? '' : 'not due';
  if (src.whileOpen) {
    if (ms.state === 'OPEN') return '';
    // After the close, until one run has fetched the closing price (its delay + 5 min after the close).
    if (ms.why === 'after the close') {
      const closeMin = Math.max(...((cal.markets[market].half || {})[ms.session] || cal.markets[market].sessions).map((s) => hm(s[1])));
      const close = closeTimeMs(cal, market, ms.session, closeMin);
      return close && lastOk < close + (F.srcDelayMin(src, market) + 5) * MIN ? '' : 'not due';
    }
    return 'market closed';
  }
  return '';
}
// A source for several markets (Yahoo: SG and MY), one market: { open } while it trades (every run); in its lunch break or
// after its close, { at }: the instant its prices are final for that break (the session's last end + the delay + 5 min, as
// the last trades arrive late); { at: 0 } when it is shut (before the open, a holiday, a weekend).
function settleOf(src, cal, market, now) {
  const m = cal.markets[market], ms = m ? F.marketState(cal, market, now) : null;
  if (!ms) return { at: 0 };
  if (ms.state === 'OPEN') return { open: true, session: ms.session };
  if (ms.state !== 'LUNCH' && ms.why !== 'after the close') return { at: 0 };
  const ends = ((m.half || {})[ms.session] || m.sessions || []).map((s) => closeTimeMs(cal, market, ms.session, hm(s[1]))).filter((t) => t && t <= now);
  return ends.length ? { at: Math.max(...ends) + (F.srcDelayMin(src, market) + 5) * MIN, session: ms.session } : { at: 0 };
}
const msOf = (v) => (v ? Date.parse(v instanceof Date ? v.toISOString() : v) : 0);
// A stored price is final for that break: fetched at or after it settled, or the session's close from an end-of-day source.
function settled(p, cal, market, at, session) {
  if (!p) return false;
  if ((cal.sources[p.source] || {}).eod && dayIn((cal.markets[market] || {}).tz || SGT, msOf(p.as_of)) >= session) return true;
  return msOf(p.fetched_at) >= at;
}
// One row needs this source this run: its market is open, or in a break with the row's price not final yet. So the pass
// after a close goes on run after run (a capped, failed or backed-off call included) until each row has its final price,
// per market and per row (`stored`: the prices table by market/symbol).
function needsFetch(src, cal, now, stored, row) {
  const s = settleOf(src, cal, row.market, now);
  return !!s.open || (s.at > 0 && !settled(stored.get(`${row.market}/${row.symbol}`), cal, row.market, s.at, s.session));
}
function dueMarkets(src, cal, now, stored, rows) {
  return (src.markets || []).filter((m) => rows.some((x) => x.market === m && needsFetch(src, cal, now, stored, x)));
}
function closeTimeMs(cal, market, date, closeMin) {
  // the close, as an instant: search the day's minutes in the market's zone (DST-safe)
  const tz = cal.markets[market].tz;
  for (let off = -14; off <= 14; off++) {
    const t = Date.parse(`${date}T00:00:00Z`) + closeMin * MIN - off * HOUR;
    const p = {}; new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).forEach((x) => { p[x.type] = x.value; });
    if (`${p.year}-${p.month}-${p.day}` === date && (Number(p.hour) % 24) * 60 + Number(p.minute) === closeMin) return t;
  }
  return 0;
}

// Budgets: at most `budgetShare` (90%) of each free limit, counted per UTC day and month in inv_sync_status.
function budgetLeft(budgetId, src, status, now, share) {
  const st = status.get(budgetId) || {};
  const day = iso(now).slice(0, 10), month = day.slice(0, 7) + '-01';
  const usedDay = st.calls_day && String(st.calls_day).slice(0, 10) === day ? st.calls_count : 0;
  const usedMonth = st.month_start && String(st.month_start).slice(0, 10) === month ? st.month_count : 0;
  let left = Infinity;
  if (src.perDay) left = Math.min(left, Math.floor(src.perDay * share) - usedDay);
  if (src.perMonth) left = Math.min(left, Math.floor(src.perMonth * share) - usedMonth);
  if (src.perMinute) left = Math.min(left, Math.floor(src.perMinute * share));
  return { left, day, month, usedDay, usedMonth };
}

// ---------------------------------------------------------------- checks on a quote
function check(q, row, prevStored, now, job) {
  if (!q.price || Number(q.price) <= 0) return { bad: 'bad data' };
  if (q.prev_close != null && Number(q.prev_close) <= 0) q.prev_close = null;
  if (!isFinite(q.as_of) || q.as_of > now + 5 * MIN) return { bad: 'bad time' };
  // The expected currency: the holding's for a stock, the pair's second currency for FX.
  if (row.market !== 'SG' && q.currency !== row.currency) return { bad: 'currency' };
  // A drop to about 1/2, 1/3 or 2/3 of the last stored price: kept, but marked suspect (a split or a bad quote).
  let status = 'ok';
  if (prevStored && Number(prevStored.price) > 0) {
    const r = Number(q.price) / Number(prevStored.price), tol = Number(job.suspectTolerance || 0.03);
    if ((job.suspectRatios || []).some((x) => Math.abs(r - Number(x)) <= tol)) status = 'suspect';
  }
  return { status };
}

// ---------------------------------------------------------------- daily bars (006) from the calls already made
// Completed bars only: Marketstack's end-of-day bars and Coinbase's daily candles as given; a stock's day (Finnhub, EODHD)
// once its session has closed. A bar the database would refuse (outside its own range, not positive) is skipped.
function barsOf(q, row, cal, now) {
  if (q.bars) return q.bars;
  if (!q.day) return [];
  const s = F.marketState(cal, row.market, now);
  // P8 (signals review F9): only a quote of that session itself; after a closure the calendar doesn't know, a stale quote
  // would be stored as a duplicate bar for the new day
  const qd = q.as_of != null ? F.priceDate(cal, row.market, new Date(Number(q.as_of) || Date.parse(q.as_of)).toISOString()) : null;
  return s.state === 'CLOSED' && s.why === 'after the close' && qd === s.session ? [{ d: s.session, ...q.day }] : [];
}
// cal: data/invest-markets.json, for gold's closed days. Gold trades Sun-Fri and EODHD's FOREX bars are UTC days, so a weekend
// or closed-day stub (25 Dec) is not a trading day's bar (F.barDayOk).
function goodBar(b, cal) {
  const v = [b.open, b.high, b.low, b.close].map(Number);
  return v.every((x) => isFinite(x) && x > 0) && v[2] <= Math.min(v[0], v[3]) && v[1] >= Math.max(v[0], v[3]) && (b.volume == null || Number(b.volume) >= 0) && /^\d{4}-\d\d-\d\d$/.test(b.bar_date)
    && F.barDayOk(cal, b.market, b.bar_date);
}

// ---------------------------------------------------------------- the database (pg or PGlite: query(text, params) -> { rows })
const SQL = {
  owner: 'select user_id from public.inv_owner limit 1',
  holdings: `select user_id, market, symbol, quote_code, shares::text as shares, unit, avg_cost::text as avg_cost, currency, account
             from public.inv_holdings order by market, symbol, account`,
  prices: `select market, symbol, price::text as price, prev_close::text as prev_close, currency, unit, as_of, fetched_at, source, delayed_by, status from public.inv_prices`,
  status: `select source, last_ok_at, last_error_at, last_error, fail_count, backoff_until, calls_day::text as calls_day, calls_count,
            month_start::text as month_start, month_count from public.inv_sync_status`,
  upsertPrices: `insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, fetched_at, source, delayed_by, status)
    select x.market, x.symbol, x.price, x.prev_close, x.currency, x.unit, x.as_of, x.fetched_at, x.source, x.delayed_by, x.status
    from jsonb_to_recordset($1::jsonb) as x(market text, symbol text, price numeric, prev_close numeric, currency text, unit text,
      as_of timestamptz, fetched_at timestamptz, source text, delayed_by integer, status text)
    on conflict (market, symbol) do update set price = excluded.price, prev_close = excluded.prev_close, currency = excluded.currency,
      unit = excluded.unit, as_of = excluded.as_of, fetched_at = excluded.fetched_at, source = excluded.source,
      delayed_by = excluded.delayed_by, status = excluded.status
    where public.inv_prices.as_of <= excluded.as_of`,
  upsertStatus: `insert into public.inv_sync_status (source, last_ok_at, last_error_at, last_error, fail_count, backoff_until, calls_day, calls_count, month_start, month_count, updated_at)
    select x.source, x.last_ok_at, x.last_error_at, x.last_error, x.fail_count, x.backoff_until, x.calls_day, x.calls_count, x.month_start, x.month_count, x.updated_at
    from jsonb_to_recordset($1::jsonb) as x(source text, last_ok_at timestamptz, last_error_at timestamptz, last_error text, fail_count integer,
      backoff_until timestamptz, calls_day date, calls_count integer, month_start date, month_count integer, updated_at timestamptz)
    on conflict (source) do update set last_ok_at = excluded.last_ok_at, last_error_at = excluded.last_error_at, last_error = excluded.last_error,
      fail_count = excluded.fail_count, backoff_until = excluded.backoff_until, updated_at = excluded.updated_at,
      -- the call counters are ADDED to, never overwritten: inv-price-now (009) takes calls from the same rows at any time.
      -- calls_count / month_count carry this run's calls; a new UTC day or month starts again from them.
      calls_count = case when excluded.calls_count = 0 then public.inv_sync_status.calls_count
        when public.inv_sync_status.calls_day = excluded.calls_day then public.inv_sync_status.calls_count + excluded.calls_count else excluded.calls_count end,
      calls_day = case when excluded.calls_count = 0 then public.inv_sync_status.calls_day else excluded.calls_day end,
      month_count = case when excluded.month_count = 0 then public.inv_sync_status.month_count
        when public.inv_sync_status.month_start = excluded.month_start then public.inv_sync_status.month_count + excluded.month_count else excluded.month_count end,
      month_start = case when excluded.month_count = 0 then public.inv_sync_status.month_start else excluded.month_start end`,
  upsertBars: `insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, volume, currency, unit, source, fetched_at)
    select x.market, x.symbol, x.bar_date, x.open, x.high, x.low, x.close, x.volume, x.currency, x.unit, x.source, x.fetched_at
    from jsonb_to_recordset($1::jsonb) as x(market text, symbol text, bar_date date, open numeric, high numeric, low numeric, close numeric, volume numeric,
      currency text, unit text, source text, fetched_at timestamptz)
    on conflict (market, symbol, bar_date) do update set open = excluded.open, high = excluded.high, low = excluded.low, close = excluded.close,
      volume = excluded.volume, currency = excluded.currency, unit = excluded.unit, source = excluded.source, fetched_at = excluded.fetched_at`,
  snapshotsDone: 'select snap_date::text as snap_date, market, currency from public.inv_snapshots where snap_date >= $1::date',
  insertSnapshots: `insert into public.inv_snapshots (user_id, snap_date, market, currency, value_minor, cost_minor, pnl_minor, prev_value_minor,
      day_change_minor, day_return, minor_digits, holdings_count, left_out_count, stale_count, lines, figures_version)
    select x.user_id, x.snap_date, x.market, x.currency, x.value_minor, x.cost_minor, x.pnl_minor, x.prev_value_minor, x.day_change_minor,
      x.day_return, 2, x.holdings_count, x.left_out_count, x.stale_count, x.lines, x.figures_version
    from jsonb_to_recordset($1::jsonb) as x(user_id uuid, snap_date date, market text, currency text, value_minor bigint, cost_minor bigint,
      pnl_minor bigint, prev_value_minor bigint, day_change_minor bigint, day_return numeric, holdings_count integer, left_out_count integer,
      stale_count integer, lines jsonb, figures_version text)
    on conflict (user_id, snap_date, market, currency) do nothing`,
};
async function tx(db, fn) {
  await db.query('begin');
  try { const r = await fn(); await db.query('commit'); return r; } catch (e) { try { await db.query('rollback'); } catch { /* gone */ } throw e; }
}

// ---------------------------------------------------------------- snapshots: one row per block, after each close
function snapshotsDue(cal, holdings, now) {
  const out = [];
  for (const market of new Set(holdings.filter((h) => Number(h.shares) > 0).map((h) => h.market))) {
    const m = cal.markets[market]; if (!m) continue;
    if (m.kind === 'exchange') {
      const s = F.marketState(cal, market, now);
      if (s.state === 'CLOSED' && (s.why === 'before the open' || (s.why === 'after the close' && now >= settleMs(cal, market, s.session)))) out.push({ market, date: s.session });
    } else if (m.kind === 'always') {
      const t = new Date(now); if (t.getUTCHours() === 23 && t.getUTCMinutes() >= 40) out.push({ market, date: iso(now).slice(0, 10) });
    } else {
      const s = F.marketState(cal, market, now), p = {}; new Intl.DateTimeFormat('en-US', { timeZone: m.tz, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now)).forEach((x) => { p[x.type] = x.value; });
      const min = (Number(p.hour) % 24) * 60 + Number(p.minute);
      if (s.state === 'OPEN' && !['Sat', 'Sun'].includes(p.weekday) && min >= hm('16:30') && min < hm(m.dayRoll || '17:00')) out.push({ market, date: `${p.year}-${p.month}-${p.day}` });
    }
  }
  return out;
}
// A market a source for several markets prices near-live (Yahoo: SG and MY): its day's snapshot waits for that source's
// after-close run (the close + its delay + 5 min), so it holds the day's close, never a delayed mid-session trade.
function settleMs(cal, market, session) {
  const waits = Object.values(cal.sources || {}).filter((x) => x && Array.isArray(x.markets) && x.markets.includes(market)).map((x) => (F.srcDelayMin(x, market) + 5) * MIN);
  if (!waits.length) return 0;
  const m = cal.markets[market], ss = (m.half || {})[session] || m.sessions;
  return closeTimeMs(cal, market, session, Math.max(...ss.map((x) => hm(x[1])))) + Math.max(...waits);
}
function buildSnapshots(cal, ownerId, holdings, prices, wanted, done, now) {
  const rows = [];
  const priceOf = new Map(prices.map((p) => [`${p.market}/${p.symbol}`, p]));
  for (const { market, date } of wanted) {
    const mine = holdings.filter((h) => h.market === market && Number(h.shares) > 0);
    const lines = mine.map((h) => {
      const p = priceOf.get(`${h.market}/${h.symbol}`) || null;
      const price = p ? { ...p, as_of: iso(Date.parse(p.as_of)), price_date: F.priceDate(cal, market, p.as_of) } : null;
      return { h, p: price, l: F.line(h, price, { state: 'CLOSED' }) };
    });
    // Only once the session's own prices are in (SG's end-of-day prices come after the close).
    if (!lines.some((x) => x.p && x.p.price_date === date)) continue;
    // A market a near-live source prices (Yahoo: SG, MY): only once each held row's price from that source for this session
    // is final (fetched at or after close + delay + 5 min; an end-of-day source's close always is). A delayed mid-session
    // trade (a failed, capped or backed-off call after the close) never becomes the day's row, which is never rewritten; the
    // next run tries again.
    const settle = settleMs(cal, market, date), tz = (cal.markets[market] || {}).tz || SGT;
    const nearLive = (id) => ((cal.sources[id] || {}).markets || []).includes(market);
    if (settle && mine.some((h) => { const p = priceOf.get(`${h.market}/${h.symbol}`); return p && nearLive(p.source) && dayIn(tz, msOf(p.as_of)) === date && msOf(p.fetched_at) < settle; })) continue;
    const groups = new Map();
    for (const x of lines) { const k = `${x.h.market}/${x.h.currency}`; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(x); }
    for (const [k, xs] of groups) {
      const currency = k.split('/')[1];
      if (done.has(`${date}/${market}/${currency}`)) continue;
      const b = F.block(xs.map((x) => x.l), { oneDay: true });   // the day change is one price date's, as on the page (the Accountant, 16 Dec)
      rows.push({ user_id: ownerId, snap_date: date, market, currency, value_minor: b.value, cost_minor: b.cost, pnl_minor: b.pnl,
        prev_value_minor: b.prevValue, day_change_minor: b.dayChange, day_return: F.ratioText(b.dayReturn, 12),
        holdings_count: b.count + b.leftOut.count, left_out_count: b.leftOut.count,
        stale_count: xs.filter((x) => x.l.status === 'OK' && x.p && x.p.price_date !== date).length,
        lines: xs.map((x) => ({ symbol: x.h.symbol, account: x.h.account || '', shares: x.h.shares, avg_cost: x.h.avg_cost, unit: x.h.unit,
          price: x.p ? x.p.price : null, prev_close: x.p ? x.p.prev_close : null, status: x.l.status, reason: x.l.reason, value: x.l.value, cost: x.l.cost })),
        figures_version: F.VERSION });
    }
  }
  return rows;
}

// ---------------------------------------------------------------- one run
// opt: { db, fetch, env, now (ms), cal, log }. Returns counts. Throws only for a missing DB secret (the caller exits 1).
// ---------------------------------------------------------------- MY: a typed name -> its Bursa number (008)
// EODHD prices Bursa by number (MAXIS -> 6012.KLSE), so a holding without a number used to ask for MAXIS.KLSE and get
// nothing. With 008 run: the Bursa list (EODHD exchange-symbol-list/KLSE, 1 call) fills inv_symbol_dir when empty and
// again on Sundays when a week old; each MY holding without a number is matched in order: the owner's alias, a number
// typed as the symbol, ONE list match (the code, or the name's first word: MAXIS -> Maxis Berhad). One match is priced
// (state auto, for the owner to confirm in the form); several or none: needs_code with candidates, and NO price call.
const DIR_SQL = {
  has: `select to_regclass('public.inv_symbol_dir') is not null and to_regclass('public.inv_symbol_alias') is not null
          and to_regclass('public.inv_symbol_status') is not null as ok`,
  info: `select count(*)::int as n, max(fetched_at) as at from public.inv_symbol_dir where market = 'MY'`,
  put: `insert into public.inv_symbol_dir (market, code, name, isin, currency, type, source, fetched_at)
    select 'MY', x.code, x.name, x.isin, x.currency, x.type, 'SRC_MY', x.fetched_at
    from jsonb_to_recordset($1::jsonb) as x(code text, name text, isin text, currency text, type text, fetched_at timestamptz)
    on conflict (market, code) do update set name = excluded.name, isin = excluded.isin, currency = excluded.currency, type = excluded.type,
      source = excluded.source, fetched_at = excluded.fetched_at`,
  prune: `delete from public.inv_symbol_dir where market = 'MY' and fetched_at < $1::timestamptz and coalesce(type, '') <> 'INDEX'`,
  // FBM KLCI's EODHD index code: found once in EODHD's own index list (exchange-symbol-list/INDX, 1 call), never guessed
  klci: `select code from public.inv_symbol_dir where market = 'MY' and type = 'INDEX' and name ilike '%KLCI%' order by fetched_at desc limit 1`,
  putIndex: `insert into public.inv_symbol_dir (market, code, name, type, source, fetched_at) values ('MY', $1, $2, 'INDEX', 'SRC_MY', $3::timestamptz)
    on conflict (market, code) do update set name = excluded.name, type = excluded.type, fetched_at = excluded.fetched_at`,
  aliases: `select alias, code from public.inv_symbol_alias where user_id = $1 and market = 'MY'`,
  byName: `select code, name from public.inv_symbol_dir where market = 'MY' and name ilike $1 || '%' order by length(name), code limit 11`,
  find: `select code, name from public.inv_symbol_dir where market = 'MY'
           and (upper(code) = $1 or upper(split_part(regexp_replace(name, '[^A-Za-z0-9 ]', ' ', 'g'), ' ', 1)) = $1)
         order by length(name), code limit 11`,
  state: `insert into public.inv_symbol_status (user_id, market, symbol, state, code, candidates, reason, checked_at)
    select $1, 'MY', x.symbol, x.state, x.code, x.candidates, x.reason, $2::timestamptz
    from jsonb_to_recordset($3::jsonb) as x(symbol text, state text, code text, candidates jsonb, reason text)
    on conflict (user_id, market, symbol) do update set state = excluded.state, code = excluded.code, candidates = excluded.candidates,
      reason = excluded.reason, checked_at = excluded.checked_at`,
  stateSG: `insert into public.inv_symbol_status (user_id, market, symbol, state, code, candidates, reason, checked_at)
    select $1, 'SG', x.symbol, x.state, x.code, x.candidates, x.reason, $2::timestamptz
    from jsonb_to_recordset($3::jsonb) as x(symbol text, state text, code text, candidates jsonb, reason text)
    on conflict (user_id, market, symbol) do update set state = excluded.state, code = excluded.code, candidates = excluded.candidates,
      reason = excluded.reason, checked_at = excluded.checked_at`,
};
// the one KLCI row in EODHD's index list (FTSE Bursa Malaysia KLCI); none or several: KLCI waits, nothing is guessed
function klciRow(list) {
  const hits = (Array.isArray(list) ? list : []).filter((r) => r && /\bKLCI\b/i.test(String(r.Name || '')) && !/(ETF|futures|total return|net return|\bTR\b)/i.test(String(r.Name || '')) && /^[A-Za-z0-9^_.-]{1,30}$/.test(String(r.Code || '')));
  return hits.length === 1 ? { code: String(hits[0].Code).replace(/\.INDX$/i, '') + '.INDX', name: String(hits[0].Name).slice(0, 200) } : null;
}
const DIR_OK = (r) => r && /^[A-Za-z0-9.^=/_:-]{1,40}$/.test(String(r.Code || '')) && r.Name && String(r.Name).length <= 200;
function dirRows(list, now) {
  return (Array.isArray(list) ? list : []).filter(DIR_OK).map((r) => ({ code: String(r.Code), name: String(r.Name).trim().slice(0, 200),
    isin: /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(String(r.Isin || '')) ? String(r.Isin) : null,
    currency: /^[A-Z]{3,5}$/.test(String(r.Currency || '')) ? String(r.Currency) : null,
    type: r.Type ? String(r.Type).slice(0, 40) : null, fetched_at: iso(now) })).filter((r) => r.name.length >= 1);
}
// the directory needs a call: empty, or a week old on a Sunday (SGT; Bursa is shut, the day's EODHD calls are free)
function dirDue(info, now, lastTry) {
  if (!info || !info.n) return !lastTry || now - lastTry > 20 * HOUR;     // empty: once a day at most, so a short answer is not asked again every run
  const wd = new Date(now + 8 * HOUR).getUTCDay(), at = info.at ? Date.parse(info.at instanceof Date ? info.at.toISOString() : info.at) : 0;
  return wd === 0 && now - at > 6 * DAY;
}
// the state of one MY symbol without a number
function matchMy(symbol, aliases, found, seeded) {
  const s = String(symbol).toUpperCase();
  if (aliases.has(s)) return { state: 'ok', code: aliases.get(s), reason: null, candidates: null };
  if (/^\d{4}[A-Z0-9]{0,2}$/.test(s)) return { state: 'ok', code: s, reason: null, candidates: null };
  if (!found.length && seeded && seeded.length) found = seeded;      // a known short name (MAYBANK -> Malayan Banking), from the list
  if (found.length === 1) return { state: 'auto', code: found[0].code, reason: ('matched ' + found[0].name + ': confirm').slice(0, 120), candidates: null };
  if (found.length > 1) return { state: 'needs_code', code: null, reason: 'several Bursa matches: pick one', candidates: found.slice(0, 10).map((f) => ({ code: f.code, name: f.name })) };
  return { state: 'needs_code', code: null, reason: 'not in the Bursa list by this name: pick it in the form', candidates: null };
}

// ---------------------------------------------------------------- MY and SG: no cap on stocks, a rotation within the free calls
// MY (EODHD, 18 a day after the cap): KLCI and gold's later slots come first, and until 17:00 SGT 2 calls stay for "price at
// once" on add. The midday run spends only what the 17:10 close won't need (the biggest holdings first); the close prices as
// many as remain, held stocks first, then the oldest prices. SG (Marketstack, 90 a month after the cap): an even share of
// what is left this month per remaining weekday, oldest price first (ES3, the STI card, is one of them).
// the weekday before a date ('YYYY-MM-DD'): Monday's is Friday
function prevWeekday(date) { let t = Date.parse(date + 'T12:00:00Z') - DAY; while ([0, 6].includes(new Date(t).getUTCDay())) t -= DAY; return new Date(t).toISOString().slice(0, 10); }
// gold's daily bar from EODHD: SGT Tuesday to Saturday (a bar for each New York trading day, Monday to Friday)
function goldBarDay(now) { const wd = new Date(now + 8 * HOUR).getUTCDay(); return wd >= 2 && wd <= 6; }
function rotateRequests(id, src, reqs, ctx) {
  if (!src.rotate) return { reqs, note: null };
  const { cal, now, stored, value, b } = ctx, wall = sgtWall(now);
  const bench = reqs.filter((r) => r.rows.some((x) => x.benchmark) && src.rotate === 'day'), stocks = reqs.filter((r) => !bench.includes(r));
  const age = (r) => Math.min(...r.rows.map((x) => { const p = stored.get(`${x.market}/${x.symbol}`); return p && p.as_of ? Date.parse(p.as_of instanceof Date ? p.as_of.toISOString() : p.as_of) : 0; }));
  const val = (r) => Math.max(...r.rows.map((x) => value.get(`${x.market}/${x.symbol}`) || 0));
  let take;
  if (src.rotate === 'day') {
    // gold's EODHD calls still to come today: its one daily bar (gold-api.com prices it, keyless), if not fetched yet
    const gs = cal.sources.SRC_GOLD, gb = gs && gs.bar, gst = ctx.status && ctx.status.get('_bar_gold'), t = (v) => (v ? Date.parse(v instanceof Date ? v.toISOString() : v) : 0), gOk = gst ? Math.max(t(gst.last_ok_at), t(gst.last_error_at)) : 0;
    const gold = gb && gb.budget === src.budget ? (gb.slots || []).filter((x) => sgtSlotMs(wall.date, x) > gOk && goldBarDay(now)).length : 0;
    const reserve = wall.min < hm('17:00') ? (src.addReserve || 0) : 0, avail = b.left - gold - bench.length - reserve;
    const close = wall.min >= hm('17:00');
    take = Math.max(0, close ? avail : avail - stocks.length);
    stocks.sort(close ? (x, y) => (val(y) > 0) - (val(x) > 0) || age(x) - age(y) : (x, y) => val(y) - val(x) || age(x) - age(y));
  } else {
    const d = new Date(now + 8 * 3600000); let days = 0;
    for (let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); new Date(t).getUTCMonth() === d.getUTCMonth(); t += 864e5) { const w = new Date(t).getUTCDay(); if (w > 0 && w < 6) days++; }
    take = Math.max(0, Math.min(b.left, Math.max(1, Math.floor(b.left / Math.max(1, days)))));
    stocks.sort((x, y) => age(x) - age(y));
  }
  const picked = stocks.slice(0, take);
  return { reqs: bench.concat(picked), note: `${picked.length} of ${stocks.length}` };
}

// 'reserved' (counted now), 'refused' (a cap would be passed), or 'old' (009 not run yet: the job counts at the end)
async function reserve(db, budgetId, n, src, share, now) {
  const cap = (lim) => (lim ? Math.floor(lim * share) : null);
  try {
    const r = await db.query('select public.inv_take_calls($1, $2, $3, $4, $5) as v', [budgetId, n, cap(src.perDay), cap(src.perMonth), iso(now)]);
    return Number(r.rows[0].v) < 0 ? 'refused' : 'reserved';
  } catch (e) {
    if (e && (e.code === '42883' || /inv_take_calls.*does not exist/.test(String(e.message)))) return 'old';
    throw e;
  }
}
async function run(opt) {
  const { db, cal, env } = opt;
  const now = opt.now || Date.now(), log = opt.log || (() => {}), job = cal.job || {};
  const fetchFn = opt.fetch || fetch;
  // the polite pause between one source's requests (Yahoo: src.gapMs); a stand-in fetch (the tests) has no server to spare
  const sleep = opt.sleep || (opt.fetch ? async () => {} : (ms) => new Promise((r) => setTimeout(r, ms)));
  const counts = { written: 0, keptNewer: 0, rejected: 0, snapshots: 0, bars: 0, barsRejected: 0, sources: {}, markets: {} };

  const owner = (await db.query(SQL.owner)).rows[0];
  if (!owner) { log('No owner set yet (004 not run): nothing to do.'); await heartbeat(db, now, 'no owner'); return counts; }
  const holdings = (await db.query(SQL.holdings)).rows;
  // the watchlist (007) is priced like a holding with nothing held; the snapshots use the holdings only
  const watch = (await db.query(`select to_regclass('public.inv_watchlist') is not null as ok`)).rows[0].ok
    ? (await db.query(`select market, symbol, quote_code from public.inv_watchlist`)).rows.filter((w) => !holdings.some((h) => h.market === w.market && h.symbol === w.symbol))
      .map((w) => ({ market: w.market, symbol: w.symbol, quote_code: w.quote_code, shares: '0', unit: w.market === 'GOLD' ? 'oz' : 'unit', avg_cost: null,
        currency: w.market === 'FX' ? String(w.symbol).slice(3) : (cal.markets[w.market] || {}).currency || 'USD', account: '' }))
    : [];
  const toPrice = holdings.concat(watch);
  const stored = new Map((await db.query(SQL.prices)).rows.map((p) => [`${p.market}/${p.symbol}`, p]));
  const status = new Map((await db.query(SQL.status)).rows.map((s) => [s.source, s]));
  const approxCurrency = cal.defaults && cal.defaults.approxCurrency;

  const priceRows = [], statusRows = new Map(), barRows = [], taken = new Map();   // taken: calls made this run, per budget
  const touch = (id, patch) => {
    const base = statusRows.get(id) || { ...(status.get(id) || {}), source: id, fail_count: (status.get(id) || {}).fail_count || 0 };
    const merged = { ...base, ...patch, updated_at: iso(now) };
    // jsonb_to_recordset wants plain values
    for (const k of ['last_ok_at', 'last_error_at', 'backoff_until', 'updated_at']) if (merged[k] instanceof Date) merged[k] = merged[k].toISOString();
    for (const k of ['calls_day', 'month_start']) if (merged[k] instanceof Date) merged[k] = merged[k].toISOString().slice(0, 10);
    statusRows.set(id, merged);
  };

  // MY names without a Bursa number (008): look them up, and price only what has a number
  let priced = toPrice, calRun = cal;
  if ((await db.query(DIR_SQL.has)).rows[0].ok) {
    const my = cal.sources.SRC_MY, key = my && my.key ? env[my.key] : '', budgetId = (my && my.budget) || 'SRC_MY';
    const info = (await db.query(DIR_SQL.info)).rows[0];
    const tried = (statusRows.get('_dir_my') || status.get('_dir_my') || {}).last_ok_at || (statusRows.get('_dir_my') || status.get('_dir_my') || {}).last_error_at;
    if (my && key && dirDue(info, now, tried ? Date.parse(tried instanceof Date ? tried.toISOString() : tried) : 0)) {
      touch('_dir_my', { last_error_at: iso(now) });
      const b = budgetLeft(budgetId, my, statusRows.has(budgetId) ? statusRows : status, now, Number(job.budgetShare) || 0.9);
      const rsv = b.left >= 1 ? await reserve(db, budgetId, 1, my, Number(job.budgetShare) || 0.9, now) : 'refused';
      if (rsv === 'refused') counts.directory = 'budget';
      else {
        try {
          const list = await getJson(fetchFn, `https://eodhd.com/api/exchange-symbol-list/KLSE?api_token=${encodeURIComponent(key)}&fmt=json`, job);
          const rows = dirRows(list, now);
          if (rows.length >= 50) {                       // a short or empty answer never replaces the list
            await tx(db, async () => { await db.query(DIR_SQL.put, [JSON.stringify(rows)]); await db.query(DIR_SQL.prune, [iso(now)]); });
            counts.directory = `ok ${rows.length}`; touch('_dir_my', { last_ok_at: iso(now), last_error: null });
          } else { counts.directory = 'too short: kept'; touch('_dir_my', { last_error: 'too short' }); }
        } catch (e) { counts.directory = category(e); }
        const bs = budgetLeft(budgetId, my, statusRows.has(budgetId) ? statusRows : status, now, 1);
        touch(budgetId, { calls_day: bs.day, calls_count: bs.usedDay + 1, month_start: bs.month, month_count: bs.usedMonth + 1 });
        if (rsv !== 'reserved') taken.set(budgetId, (taken.get(budgetId) || 0) + 1);
        // KLCI's index code, once: with the list, while the index list has not given it yet (1 more call)
        const klciBench = ((cal.benchmarks || {}).MY || []).find((x) => x.symbol === 'KLCI');
        if (klciBench && !klciBench.code && !(await db.query(DIR_SQL.klci)).rows.length) {
          const b2 = budgetLeft(budgetId, my, statusRows.has(budgetId) ? statusRows : status, now, Number(job.budgetShare) || 0.9);
          const r2 = b2.left >= 1 ? await reserve(db, budgetId, 1, my, Number(job.budgetShare) || 0.9, now) : 'refused';
          if (r2 === 'refused') counts.klci = 'budget';
          else {
            try {
              const k = klciRow(await getJson(fetchFn, `https://eodhd.com/api/exchange-symbol-list/INDX?api_token=${encodeURIComponent(key)}&fmt=json`, job));
              if (k) { await db.query(DIR_SQL.putIndex, [k.code, k.name, iso(now)]); counts.klci = 'found'; } else counts.klci = 'not found: KLCI waits';
            } catch (e) { counts.klci = category(e); }
            const bs2 = budgetLeft(budgetId, my, statusRows.has(budgetId) ? statusRows : status, now, 1);
            touch(budgetId, { calls_day: bs2.day, calls_count: bs2.usedDay + 1, month_start: bs2.month, month_count: bs2.usedMonth + 1 });
            if (r2 !== 'reserved') taken.set(budgetId, (taken.get(budgetId) || 0) + 1);
          }
        }
      }
    }
    // KLCI priced with the code the index list gave (data/invest-markets.json can also set it)
    const kc = (await db.query(DIR_SQL.klci)).rows[0];
    if (kc && cal.benchmarks && cal.benchmarks.MY) calRun = { ...cal, benchmarks: { ...cal.benchmarks, MY: cal.benchmarks.MY.map((x) => (x.symbol === 'KLCI' && !x.code ? { ...x, code: kc.code } : x)) } };
    const need = toPrice.filter((h) => h.market === 'MY' && !h.quote_code);
    if (need.length) {
      const aliases = new Map((await db.query(DIR_SQL.aliases, [owner.user_id])).rows.map((a) => [String(a.alias).toUpperCase(), a.code]));
      const states = [], code = new Map();
      for (const h of need) {
        const S = String(h.symbol).toUpperCase(), seed = (cal.bursaShortNames || {})[S];
        const found = aliases.has(S) ? [] : (await db.query(DIR_SQL.find, [S])).rows;
        const m = matchMy(h.symbol, aliases, found, !found.length && typeof seed === 'string' ? (await db.query(DIR_SQL.byName, [seed])).rows : null);
        states.push({ symbol: h.symbol, state: m.state, code: m.code, candidates: m.candidates ? JSON.stringify(m.candidates) : null, reason: m.reason });
        if (m.code) code.set(h.symbol, m.code);
      }
      const seen = new Set();
      const uniq = states.filter((x) => (seen.has(x.symbol) ? false : seen.add(x.symbol)));
      await db.query(DIR_SQL.state, [owner.user_id, iso(now), JSON.stringify(uniq.map((x) => ({ ...x, candidates: x.candidates ? JSON.parse(x.candidates) : null })))]);
      counts.codes = uniq.reduce((o, x) => { o[x.state] = (o[x.state] || 0) + 1; return o; }, {});
      priced = toPrice.filter((h) => !(h.market === 'MY' && !h.quote_code && !code.has(h.symbol))).map((h) => (h.market === 'MY' && !h.quote_code ? { ...h, quote_code: code.get(h.symbol) } : h));
    }
  }

  // SG names without an SGX code (the owner's bug, 16 Dec: "DBS" went out as DBS.XSES and got nothing): the built-in list
  // (assets/invest-sgx.js) gives the code, kept "auto" to confirm; an unknown name is never sent (it would spend one of
  // Marketstack's 100 calls a month): its state (008 inv_symbol_status) says to type the SGX code (e.g. D05 for DBS)
  {
    const sgStates = [], sgNeed = [];
    priced = priced.filter((h) => {
      if (h.market !== 'SG' || h.quote_code) return true;
      const r = SGX.sgCode(h.symbol, null);
      if (r.state !== 'ok') sgStates.push({ symbol: h.symbol, state: r.state === 'auto' ? 'auto' : 'unknown', code: r.code, candidates: null, reason: r.reason });
      if (!r.code) sgNeed.push(h.symbol);
      return !!r.code;
    }).map((h) => (h.market === 'SG' && !h.quote_code ? { ...h, quote_code: SGX.sgCode(h.symbol, null).code } : h));
    if (sgStates.length && (await db.query(DIR_SQL.has)).rows[0].ok) {
      const seen = new Set(), uniq = sgStates.filter((x) => (seen.has(x.symbol) ? false : seen.add(x.symbol)));
      await db.query(DIR_SQL.stateSG, [owner.user_id, iso(now), JSON.stringify(uniq)]);
    }
    if (sgNeed.length) counts.sgNeedsCode = new Set(sgNeed).size;   // the page reads each one's state: "type its SGX code"
  }

  // gold: priced by gold-api.com each run; EODHD gives its one daily bar a day (Tue-Sat after the slot, status row
  // '_bar_gold'), for the previous close and the charts. The previous close: the last bar before the current trade date.
  const gsrc = cal.sources.SRC_GOLD, gbar = gsrc && gsrc.bar, goldDay = F.priceDate(cal, 'GOLD', iso(now));
  // the base is the bar of the trading day before the price's own trade date, never an older one: until that bar is in
  // (it closes 00:00 UTC; fetched after 08:30 SGT) gold has no previous close, and the page says it waits for today's base
  let goldBase = prevWeekday(goldDay);
  while (((cal.markets.GOLD || {}).closed || {})[goldBase]) goldBase = prevWeekday(goldBase);   // after a gold holiday: the day before it
  let goldPrev = null;
  // the base bar already stored (an earlier run, the back-fill)? Then no call is needed today
  const storedBase = async () => { try { const g = (await db.query(`select close::text as c from public.inv_price_daily where market = 'GOLD' and symbol = 'XAU' and bar_date = $1::date`, [goldBase])).rows[0]; return g ? num(g.c) : null; } catch (e) { return null; } };
  if (gbar && gsrc.kind === 'goldapi') {
    const bkey = gbar.key ? env[gbar.key] || '' : '', bst = statusRows.get('_bar_gold') || status.get('_bar_gold') || {}, w = sgtWall(now);
    const ms = (v) => (v ? Date.parse(v instanceof Date ? v.toISOString() : v) : 0), slot = sgtSlotMs(w.date, gbar.slots[0]), lastTry = Math.max(ms(bst.last_ok_at), ms(bst.last_error_at));
    // Data fix 9 (2026-12-29): EODHD publishes the day's FOREX bar 2-3 h after 00:00 UTC, often after the 08:30 slot. The slot
    // counts as done only once goldBase's bar is in; until then it is tried again, at most every retryMin (60), until
    // retryUntil (12:00 SGT): 1-3 more calls a day, inside the EODHD budget.
    const retryUntil = gbar.retryUntil || '12:00', retryMin = Number(gbar.retryMin) || 60;
    const retry = lastTry >= slot && w.min < hm(retryUntil) && now - lastTry >= retryMin * MIN && !(await storedBase());
    if (bkey && goldBarDay(now) && now >= slot && (lastTry < slot || retry)) {
      const share = Number(job.budgetShare) || 0.9, bb = budgetLeft(gbar.budget, gbar, statusRows.has(gbar.budget) ? statusRows : status, now, share);
      const r = bb.left >= 1 ? await reserve(db, gbar.budget, 1, gbar, share, now) : 'refused';
      if (r === 'refused') counts.goldBar = 'budget';
      else {
        const gctx = { fetch: fetchFn, job, now, calls: 0, noData: 0 };
        let q = [];
        try { q = await SOURCES.eodhdEod([{ code: gbar.format, rows: [] }], bkey, gctx, gbar, 'GOLD'); } catch (e) { counts.goldBar = category(e); }
        const used = gctx.calls || 0, bs = budgetLeft(gbar.budget, gbar, statusRows.has(gbar.budget) ? statusRows : status, now, 1);
        touch(gbar.budget, { calls_day: bs.day, calls_count: bs.usedDay + used, month_start: bs.month, month_count: bs.usedMonth + used });
        if (r !== 'reserved') taken.set(gbar.budget, (taken.get(gbar.budget) || 0) + used);
        const bars = ((q[0] && q[0].bars) || []).filter((x) => num(x.c) && x.d < goldDay);
        for (const x of bars) barRows.push({ market: 'GOLD', symbol: 'XAU', bar_date: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v == null ? null : x.v,
          currency: 'USD', unit: 'oz', source: 'SRC_GOLD', fetched_at: iso(now) });
        const b = bars.filter((x) => x.d === goldBase)[0];
        if (b) { goldPrev = num(b.c); counts.goldBar = `ok ${bars.length}`; touch('_bar_gold', { last_ok_at: iso(now), last_error: null }); }
        else if (bars.length) { counts.goldBar = `partial: ${bars.length} bars, no ${goldBase} bar yet`; /* CR S2: never a leading "ok" without the base bar */ touch('_bar_gold', { last_error: `no ${goldBase} bar yet`, last_error_at: iso(now) }); }   // fix 9: tried again later
        else { if (!counts.goldBar) counts.goldBar = 'no data'; touch('_bar_gold', { last_error: counts.goldBar === 'no data' ? 'no data 1' : counts.goldBar, last_error_at: iso(now) }); }
      }
    }
    if (!goldPrev) goldPrev = await storedBase();
  }

  // the notice's tally (T2): benchmark rows of the listed markets, each told by its market's main source
  const BENCH = new Set(NOTICE_MARKETS.flatMap(([m]) => ((calRun.benchmarks || {})[m] || []).map((b) => `${m}/${b.symbol}`)));
  const isBench = (x) => !!x.benchmark || BENCH.has(`${x.market}/${x.symbol}`);
  const benchOf = (id, reqs) => reqs.flatMap((r) => r.rows).filter((x) => isBench(x) && NOTICE_MARKETS.some(([m]) => m === x.market) && noticeSource(cal, x.market) === id);
  const tally = (x) => (counts.markets[x.market] ||= { due: 0, priced: 0, frozen: 0, error: false, why: null });
  const notAsked = (rows, why) => { for (const x of rows) { const t = tally(x); if (!t.why) t.why = why; } };
  const dueUnpriced = (rows) => { for (const x of rows) tally(x).due++; };

  for (const [id, src] of Object.entries(cal.sources)) {
    if (id.startsWith('_')) continue;
    let reqs = requestsFor(id, src, calRun, priced, approxCurrency, now);
    if (!reqs.length) { counts.sources[id] = 'nothing held'; continue; }
    const why = due(id, src, cal, status, now);
    if (why) { counts.sources[id] = why; notAsked(benchOf(id, reqs), why); continue; }
    if (src.markets) {
      // a source for several markets (Yahoo): only the rows that need it this run (needsFetch); benchmarks first (so a
      // long holdings list never pushes one out, T2), then the oldest prices, at most maxPerRun (the rest come next runs)
      const all = benchOf(id, reqs);
      const age = (r) => Math.min(...r.rows.map((x) => { const p = stored.get(`${x.market}/${x.symbol}`); return p && p.as_of ? msOf(p.as_of) : 0; }));
      const bench = (r) => (r.rows.some(isBench) ? 1 : 0);
      reqs = reqs.filter((r) => r.rows.some((x) => needsFetch(src, cal, now, stored, x))).sort((x, y) => bench(y) - bench(x) || age(x) - age(y)).slice(0, src.maxPerRun || Infinity);
      for (const x of all) {
        if (reqs.some((r) => r.rows.includes(x))) continue;
        if (needsFetch(src, cal, now, stored, x)) dueUnpriced([x]);
        else { const st = settleOf(src, cal, x.market, now); notAsked([x], st.open || st.at > 0 ? 'not due' : 'closed'); }
      }
      if (!reqs.length) { counts.sources[id] = 'not due'; continue; }
    }
    const benchDue = benchOf(id, reqs);
    const key = src.key ? env[src.key] : '';
    if (src.key && !key) { counts.sources[id] = 'no key'; notAsked(benchDue, 'no key'); touch(id, { last_error_at: iso(now), last_error: 'no key' }); continue; }
    const budgetId = src.budget || id;
    const b = budgetLeft(budgetId, src, statusRows.has(budgetId) ? statusRows : status, now, Number(job.budgetShare) || 0.9);
    if (src.rotate) {
      const value = new Map(holdings.map((h) => { const p = stored.get(`${h.market}/${h.symbol}`); return [`${h.market}/${h.symbol}`, p ? Number(h.shares) * Number(p.price) : Number(h.shares) * Number(h.avg_cost || 0)]; }));
      const rot = rotateRequests(id, src, reqs, { cal, now, stored, value, b, status: new Map([...status, ...statusRows]) });
      reqs = rot.reqs; (counts.rotation = counts.rotation || {})[id] = rot.note;
      dueUnpriced(benchDue.filter((x) => !reqs.some((r) => r.rows.includes(x))));   // due, left for a later run: no data
      if (!reqs.length) { counts.sources[id] = 'budget'; continue; }
    }
    let needed = reqs.length * (src.kind === 'coinbase' ? 2 : 1);
    // Short of budget (Finnhub: 54 calls a run): the benchmarks go first and the list is trimmed to what is left, instead of
    // the whole source being skipped (CR 2026-12-28: 54+ US holdings left SPY unasked, so the public line said "US no data",
    // a holdings-count signal). The others go oldest stored price first (none stored: first), as Yahoo's batch does, so the
    // ones left out this run keep their stored prices and are the first asked in the next run (CR 2026-12-29: the same 53
    // were asked every run and the rest never).
    const per = src.kind === 'coinbase' ? 2 : 1;
    if (!src.rotate && b.left < needed && b.left >= per) {
      const age = (r) => Math.min(...r.rows.map((x) => { const p = stored.get(`${x.market}/${x.symbol}`); return p && p.as_of ? msOf(p.as_of) : 0; }));
      const isB = (r) => r.rows.some((x) => x.benchmark), ordered = reqs.filter(isB).concat(reqs.filter((r) => !isB(r)).sort((x, y) => age(x) - age(y)));
      reqs = ordered.slice(0, Math.floor(b.left / per));
      dueUnpriced(benchOf(id, ordered.slice(reqs.length)));   // a benchmark that still didn't fit: due, no data
      (counts.trimmed = counts.trimmed || {})[id] = ordered.length - reqs.length;
      needed = reqs.length * per;
    }
    const sent = benchOf(id, reqs);
    if (b.left < needed) { counts.sources[id] = 'budget'; dueUnpriced(sent); continue; }
    // Reserve the calls in the database before making them (009: inv_take_calls, against the same 90% caps), so this
    // run and inv-price-now together never pass a free limit. Before 009 is run: the old count at the end, as before.
    const share = Number(job.budgetShare) || 0.9, rsv = await reserve(db, budgetId, needed, src, share, now);
    if (rsv === 'refused') { counts.sources[id] = 'budget'; dueUnpriced(sent); continue; }
    const market = Object.keys(cal.markets).find((m) => cal.markets[m].source === id);
    const ctx = { fetch: fetchFn, job, now, calls: 0, noData: 0, goldPrev, sleep, cal };
    try {
      let quotes = src.mode === 'eod' && src.kind === 'eodhd' ? await SOURCES.eodhdEod(reqs, key, ctx, src, market) : await SOURCES[src.kind](reqs, key, ctx, src, market);
      const same = (r, q) => r.code === q.code || r.code.toUpperCase() === String(q.code).toUpperCase();
      const usable = (r) => quotes.some((q) => same(r, q) && !check({ ...q }, r.rows[0], null, now, job).bad);
      if (src.kind === 'eodhd' && src.mode !== 'eod') {
        const na = reqs.filter((r) => !usable(r));         // the codes the live feed gave nothing usable for ("NA")
        if (na.length) {
          // one end-of-day call each, from the same budget (reserved like the live calls; the counts below include them)
          const b2 = budgetLeft(budgetId, src, statusRows.has(budgetId) ? statusRows : status, now, share);
          const r2 = b2.left - needed >= na.length ? await reserve(db, budgetId, na.length, src, share, now) : 'refused';
          if (r2 !== 'refused') {
            const eod = await SOURCES.eodhdEod(na, key, ctx, src, market);
            quotes = quotes.filter((q) => !na.some((r) => same(r, q))).concat(eod);
            counts.eod = (counts.eod || 0) + eod.length;
          } else counts.eodBudget = (counts.eodBudget || 0) + na.length;
        }
      }
      let good = 0;
      const frozen = new Set(), frozenSince = [];
      for (const q of quotes) {
        const req = reqs.find((r) => r.code === q.code || r.code.toUpperCase() === String(q.code).toUpperCase());
        if (!req) { counts.rejected++; continue; }
        for (const row of req.rows) {
          const prev = stored.get(`${row.market}/${row.symbol}`);
          const c = check(q, row, prev, now, job);
          if (c.bad) { counts.rejected++; continue; }
          // a feed that repeats its last price with a fresh time (gold-api.com on a holiday): the price never gets a newer
          // time than when it last moved; once that is frozenMin old, it is no new data (the base may still be filled in)
          let asOf = q.as_of;
          if (src.frozenMin && prev && prev.source === id && Number(prev.price) === Number(q.price) && msOf(prev.as_of)) {
            asOf = Math.min(q.as_of, msOf(prev.as_of));
            if (now - asOf >= src.frozenMin * MIN) { frozen.add(`${row.market}/${row.symbol}`); frozenSince.push(asOf); }
          }
          for (const b of barsOf(q, row, cal, now)) barRows.push({ market: row.market, symbol: row.symbol, bar_date: b.d, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v == null ? null : b.v,
            currency: q.currency, unit: src.priceUnit || (row.unit === 'g' ? 'oz' : row.unit) || 'unit', source: id, fetched_at: iso(now) });
          priceRows.push({ market: row.market, symbol: row.symbol, price: q.price, prev_close: q.prev_close, currency: q.currency,
            unit: src.priceUnit || (row.unit === 'g' ? 'oz' : row.unit) || 'unit', as_of: iso(asOf), fetched_at: iso(now), source: id,
            delayed_by: F.srcDelayMin(src, row.market), status: c.status });
          if (!frozen.has(`${row.market}/${row.symbol}`)) good++;
        }
      }
      // every request that ends with no stored price is "no data", whatever the reason (an "NA" quote, a filtered row, a
      // refused check): said in the run and kept as the source's last_error. None priced at all is not "ok".
      const missing = reqs.filter((r) => !r.rows.some((row) => priceRows.some((x) => x.market === row.market && x.symbol === row.symbol) && !frozen.has(`${row.market}/${row.symbol}`))).length;
      const unchanged = frozenSince.length ? ` (price unchanged since ${new Date(Math.min(...frozenSince)).toISOString().slice(0, 16).replace('T', ' ')} UTC)` : '';
      // end of day: a bar from before today's session means the day's data is not out yet; the prices kept are still
      // right (the last close), but the source is not done for the day, so its retry slot runs
      const day = src.mode === 'eod' && market ? (F.marketState(cal, market, now) || {}).session : null;
      const notOut = day ? quotes.filter((q) => q.as_of && new Date(q.as_of + 8 * HOUR).toISOString().slice(0, 10) < day).length : 0;
      counts.sources[id] = `ok ${good}` + (missing ? `, no data ${missing}${unchanged}` : '') + (notOut ? `, not out yet ${notOut}` : '');
      for (const x of sent) {
        const t = tally(x), k = `${x.market}/${x.symbol}`;
        t.due++;
        if (frozen.has(k)) t.frozen++;
        else if (priceRows.some((p) => p.source === id && p.market === x.market && p.symbol === x.symbol)) t.priced++;
      }
      // Marketstack with no bar for a code: the symbol is not covered (on the free plan) or the code is wrong; said plainly
      // Yahoo: its errors say "Yahoo: ...", with the cause when it stopped the batch part way ("Yahoo: HTTP 429, no data 2")
      const noData = src.kind === 'marketstack' ? `no data ${missing}: Marketstack not covered`
        : src.kind === 'yahoo' ? 'Yahoo: ' + (ctx.stopped ? category(ctx.stopped) + ', ' : '') + `no data ${missing}` : `no data ${missing}` + (unchanged ? ': price unchanged' : '');   // the status keeps 40 characters
      if (notOut && !missing) touch(id, { last_error: `end of day not out yet ${notOut}`, last_error_at: iso(now), fail_count: 0, backoff_until: null });
      else if (!missing) touch(id, { last_ok_at: iso(now), last_error: null, fail_count: 0, backoff_until: null });
      else if (good) touch(id, { last_ok_at: iso(now), last_error: noData, last_error_at: iso(now), fail_count: 0, backoff_until: null });
      else touch(id, { last_error: noData, last_error_at: iso(now), fail_count: ((statusRows.get(id) || status.get(id) || {}).fail_count || 0) + 1, backoff_until: null });
    } catch (e) {
      for (const x of sent) { const t = tally(x); t.due++; t.error = true; }
      const cat = (src.kind === 'yahoo' ? 'Yahoo: ' : '') + category(e);
      const fails = ((statusRows.get(id) || status.get(id) || {}).fail_count || 0) + 1;
      const wait = Math.min((job.backoffBaseMin || 5) * 2 ** (fails - 1), job.backoffMaxMin || 120) * MIN;
      const backoff = /429|5xx|timeout|network/.test(cat) ? iso(now + wait) : null;
      counts.sources[id] = cat;
      touch(id, { last_error_at: iso(now), last_error: cat, fail_count: fails, backoff_until: backoff });
    }
    // calls are counted whether the source answered or not
    const used = ctx.calls || 0;
    const bs = budgetLeft(budgetId, src, statusRows.has(budgetId) ? statusRows : status, now, 1);
    touch(budgetId, { calls_day: bs.day, calls_count: bs.usedDay + used, month_start: bs.month, month_count: bs.usedMonth + used });
    if (rsv !== 'reserved') taken.set(budgetId, (taken.get(budgetId) || 0) + used);   // reserved calls are counted already
  }

  // Two sources can price one row in a run (Yahoo and SG's 17:40 Marketstack call): the newer quote only (one write per
  // row; on a tie the source listed first, the official close), and an older one never replaces a newer stored one.
  const newest = new Map();
  for (const p of priceRows) { const k = `${p.market}/${p.symbol}`, o = newest.get(k); if (!o || Date.parse(p.as_of) > Date.parse(o.as_of)) newest.set(k, p); }
  const writeRows = [...newest.values()];
  await tx(db, async () => {
    if (priceRows.length) {
      const r = await db.query(SQL.upsertPrices, [JSON.stringify(writeRows)]);
      const n = r.affectedRows ?? r.rowCount ?? priceRows.length;
      counts.written = n; counts.keptNewer = priceRows.length - n;
    }
    // the cards' 1D line (011): one sample per priced symbol per run, kept 48 hours
    if (priceRows.length && (await db.query(`select to_regclass('public.inv_price_ticks') is not null as ok`)).rows[0].ok) {
      await db.query(`insert into public.inv_price_ticks (market, symbol, ts, price) select x.market, x.symbol, x.ts, x.price
        from jsonb_to_recordset($1::jsonb) as x(market text, symbol text, ts timestamptz, price numeric) on conflict do nothing`,
        [JSON.stringify(writeRows.map((r) => ({ market: r.market, symbol: r.symbol, ts: r.as_of, price: r.price })))]);
      await db.query(`delete from public.inv_price_ticks where ts < $1::timestamptz`, [iso(now - 48 * HOUR)]);
      counts.ticks = writeRows.length;
    }
    const okBars = barRows.filter((b) => goodBar(b, cal));
    counts.barsRejected = barRows.length - okBars.length;
    if (okBars.length) { const r = await db.query(SQL.upsertBars, [JSON.stringify(okBars)]); counts.bars = r.affectedRows ?? r.rowCount ?? okBars.length; }
    touch('_job', { last_ok_at: iso(now), last_error: null, fail_count: 0 });
    // the totals above steer this run; the database is sent only this run's calls, to add (SQL.upsertStatus)
    const day = iso(now).slice(0, 10), month = day.slice(0, 7) + '-01';
    await db.query(SQL.upsertStatus, [JSON.stringify([...statusRows.values()].map((s) => {
      const o = statusOut(s), n = taken.get(s.source) || 0;
      return Object.assign(o, { calls_count: n, month_count: n, calls_day: n ? day : o.calls_day, month_start: n ? month : o.month_start });
    }))]);
  });

  // The daily back-fill top-up (opt.backfill, the scheduled job): once a day, anything under 220 daily bars (a new holding, a
  // watch row, a scanned coin) fills by itself, so no owner click is needed. At most 3 EODHD and 2 Marketstack calls a day:
  // the prices keep their budget. Status row '_backfill'; counts only in the log.
  if (opt.backfill) {
    const bst = status.get('_backfill') || {}, day = sgtWall(now).date, t = (v) => (v ? Date.parse(v instanceof Date ? v.toISOString() : v) : 0), tried = Math.max(t(bst.last_ok_at), t(bst.last_error_at)), last = tried ? sgtWall(tried).date : '';   // once a day, ok or not
    if (last !== day && sgtWall(now).min >= hm('06:00')) {
      let fail = null;
      try {
        const BF = require('./backfill.js');
        const r = await BF.run({ db, cal, env, fetch: fetchFn, now, caps: { EODHD: 3, SRC_SG: 2 } });
        counts.backfill = `bars ${r.bars}, instruments ${r.instruments}, over budget ${r.budget}`;
      } catch (e) { fail = category(e); counts.backfill = 'top-up: ' + fail; }
      // a failed top-up says so in its status row (never a clean last_ok_at)
      await db.query(SQL.upsertStatus, [JSON.stringify([statusOut(fail ? { source: '_backfill', last_ok_at: bst.last_ok_at || null, last_error: 'top-up: ' + fail, last_error_at: iso(now), updated_at: iso(now) }
        : { source: '_backfill', last_ok_at: iso(now), last_error: null, updated_at: iso(now) })])]);
    }
  }

  // Daily snapshots with the page's own figures.
  const wanted = snapshotsDue(cal, holdings, now);
  if (wanted.length) {
    const prices = (await db.query(SQL.prices)).rows.map((p) => ({ ...p, as_of: p.as_of instanceof Date ? p.as_of.toISOString() : p.as_of }));
    const done = new Set((await db.query(SQL.snapshotsDone, [iso(now - 8 * DAY).slice(0, 10)])).rows.map((r) => `${String(r.snap_date).slice(0, 10)}/${r.market}/${r.currency}`));
    const rows = buildSnapshots(cal, owner.user_id, holdings, prices, wanted, done, now);
    if (rows.length) { const r = await db.query(SQL.insertSnapshots, [JSON.stringify(rows)]); counts.snapshots = r.affectedRows ?? r.rowCount ?? rows.length; }
  }

  // the notice's age: the newest benchmark price (stored, or written this run), never a holding's
  let newestAt = 0;
  for (const k of BENCH) { const p = stored.get(k); if (p && p.as_of) newestAt = Math.max(newestAt, msOf(p.as_of)); }
  for (const p of priceRows) if (BENCH.has(`${p.market}/${p.symbol}`)) newestAt = Math.max(newestAt, Date.parse(p.as_of));
  counts.newestMin = newestAt ? Math.max(0, Math.floor((now - newestAt) / MIN)) : null;
  // the log line and the run's notice say the same words; the per-source detail stays in inv_sync_status (owner only)
  counts.notice = notice(counts);
  log(counts.notice.words);
  log(`::${counts.notice.level} title=Prices::${counts.notice.words}`);
  return counts;
}
const STATUS_COLS = ['source', 'last_ok_at', 'last_error_at', 'last_error', 'fail_count', 'backoff_until', 'calls_day', 'calls_count', 'month_start', 'month_count', 'updated_at'];
function statusOut(s) {
  const o = {};
  for (const k of STATUS_COLS) { let v = s[k]; if (v instanceof Date) v = v.toISOString(); o[k] = v === undefined ? null : v; }
  o.fail_count = o.fail_count || 0; o.calls_count = o.calls_count || 0; o.month_count = o.month_count || 0;
  if (o.last_error) o.last_error = String(o.last_error).slice(0, 40);
  return o;
}
async function heartbeat(db, now, note) {
  await db.query(SQL.upsertStatus, [JSON.stringify([statusOut({ source: '_job', last_ok_at: iso(now), last_error: note || null, updated_at: iso(now) })])]);
}
// The run's public line: the notice's benchmark words only (T2). Before, it listed per-source counts and lines such as
// "SRC_FX nothing held", which any GitHub account could read.
function summary(c) { return notice(c).words; }

module.exports = { prevWeekday, yahooQuote, prevSession, run, due, dueMarkets, needsFetch, budgetLeft, requestsFor, check, category, snapshotsDue, buildSnapshots, summary, notice, barsOf, goodBar, getJson, reserve, SQL, SOURCES };

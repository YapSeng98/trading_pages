// @ts-nocheck  (plain JavaScript in a .ts file: Supabase runs it as is; nothing to type-check)
// Investment Office · Edge Function `inv-price-now`: ONE price, seconds after the owner adds a stock.
// Design: .claude/team/review/invest-price-on-add.md (option A). One file, no installs: paste it into
// Supabase Dashboard -> Edge Functions -> Deploy a new function -> Via Editor, name `inv-price-now`, Verify JWT ON.
//
// What it does, for a POST { market, symbol } from invest.html with the owner's sign-in token:
//   1. checks the caller is signed in (auth), is the office owner (inv_owner) and holds or watches the symbol;
//   2. at most 20 calls an hour per owner (009: inv_price_now_allow), so nobody can spend the free calls;
//   3. if a price for it was fetched in the last 10 minutes, returns that (no call);
//   4. takes the calls from the SAME counters and caps as the GitHub price job (009: inv_take_calls, 90% of each free
//      limit, EODHD's one daily budget shared by MY and gold). None left: answers "next update 12:35", never an error;
//   5. fetches one quote (Finnhub, EODHD, Marketstack, Coinbase, Frankfurter), checks it as the job does, stores it in
//      inv_prices in one statement, never over a newer one (009: inv_store_price), and returns what is stored, so the
//      page shows the price and the PnL at once. When EODHD's live feed answers "NA" (it does for some Bursa codes), one
//      end-of-day call takes its place, from the same budget, and the answer says end of day.
// Keys: Supabase function secrets INV_SRC_FINNHUB_KEY, INV_SRC_EODHD_KEY, INV_SRC_MARKETSTACK_KEY (never in the page).
// Supabase gives SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY itself. Optional: INV_SITE_ORIGIN (CORS).
// Logs counts and outcomes only: never a symbol, key, token or price. Needs migration 009 (and 001, 002).
// The source settings below mirror data/invest-markets.json; scripts/invest/test/price-now.test.mjs checks they agree.
// Tests run this file in Node with Supabase and the sources mocked: the Deno part is the last line only.

export const CAL = {
  budgetShare: 0.9, suspectRatios: [0.5, 0.333333, 0.666667], suspectTolerance: 0.03,
  markets: {
    US: { source: 'SRC_US', currency: 'USD', kind: 'exchange' }, SG: { source: 'SRC_SG', currency: 'SGD', kind: 'exchange' },
    MY: { source: 'SRC_MY', currency: 'MYR', kind: 'exchange' }, CRYPTO: { source: 'SRC_CRYPTO', currency: 'USD', kind: 'always' },
    GOLD: { source: 'SRC_GOLD', currency: 'USD', kind: 'weekly' }, FX: { source: 'SRC_FX', currency: null, kind: 'weekly' },
  },
  sources: {
    SRC_US: { kind: 'finnhub', key: 'INV_SRC_FINNHUB_KEY', format: '{symbol}', delayMin: 15, perMinute: 60, every: 'run' },
    SRC_MY: { kind: 'eodhd', key: 'INV_SRC_EODHD_KEY', format: '{code}.KLSE', delayMin: 0, perDay: 20, budget: 'EODHD', slots: ['20:45', '21:45'], mode: 'eod' },   // Bursa: end of day (live is empty on the free plan)
    SRC_SG: { kind: 'marketstack', key: 'INV_SRC_MARKETSTACK_KEY', format: '{code}.XSES', delayMin: 0, perMonth: 100, slots: ['17:40'], tradingDaysOnly: true },
    SRC_CRYPTO: { kind: 'coinbase', format: '{symbol}-{currency}', delayMin: 0, every: 'run' },
    SRC_GOLD: { kind: 'goldapi', key: null, format: 'XAU', delayMin: 0, priceUnit: 'oz' },   // gold-api.com: keyless, no shared budget
    SRC_FX: { kind: 'frankfurter', format: '{symbol}', delayMin: 0, everyHours: 6 },
  },
};
const HOURLY_CAP = 20, FRESH_MS = 10 * 60000, DAY = 86400000, SYMBOL_RE = /^[A-Z0-9][A-Z0-9./_-]{0,19}$/;
const SITE = 'https://yapseng98.github.io';

// ---------------------------------------------------------------- small helpers
const num = (v) => (v == null || v === '' || v === 'NA' || !isFinite(Number(v)) ? null : String(v));
const sgtParts = (ms) => { const d = new Date(ms + 8 * 3600000); return { date: d.toISOString().slice(0, 10), min: d.getUTCHours() * 60 + d.getUTCMinutes(), wd: d.getUTCDay() }; };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
class Answer { constructor(status, body) { this.status = status; this.body = body; } }
const say = (status, body) => { throw new Answer(status, body); };

// When the price job next prices this market (SGT), after `from`: its next slot; on an exchange's weekday only.
export function nextUpdate(src, market, from, ref = from) {   // ref: "today" for the day label (the caller's now)
  if (!src.slots) return null;
  const weekdaysOnly = CAL.markets[market].kind === 'exchange';
  for (let k = 0; k < 8; k++) {
    const day = sgtParts(from + k * DAY);
    if (weekdaysOnly && (day.wd === 0 || day.wd === 6)) continue;
    for (const s of src.slots) {
      const [h, m] = s.split(':').map(Number), at = Date.parse(`${day.date}T${s}:00+08:00`);
      if (at > from) return { at, time: s, day: day.date === sgtParts(ref).date ? null : WD[day.wd], h, m };
    }
  }
  return null;
}
// the code a source is asked for, as the job does (sync-core.js codeFor), with the owner's confirmed MY alias if any
// SGX names -> codes: a copy of assets/invest-sgx.js (this file is pasted alone: no imports); a test checks they agree
export const SGX_NAMES = {"DBS GROUP HOLDINGS":"D05","DBS":"D05","DBS GROUP":"D05","DBS BANK":"D05","OVERSEA CHINESE BANKING CORPORATION":"O39","OCBC":"O39","OCBC BANK":"O39","UNITED OVERSEAS BANK":"U11","UOB":"U11","UOB BANK":"U11","SINGAPORE TELECOMMUNICATIONS":"Z74","SINGTEL":"Z74","SINGAPORE AIRLINES":"C6L","SIA":"C6L","SINGAPORE EXCHANGE":"S68","SGX":"S68","ST ENGINEERING":"S63","STE":"S63","ST ENGG":"S63","WILMAR INTERNATIONAL":"F34","WILMAR":"F34","GENTING SINGAPORE":"G13","GENTING SG":"G13","KEPPEL":"BN4","KEPPEL CORP":"BN4","SEMBCORP INDUSTRIES":"U96","SEMBCORP":"U96","CAPITALAND INVESTMENT":"9CI","CLI":"9CI","CAPITALAND INTEGRATED COMMERCIAL TRUST":"C38U","CICT":"C38U","CAPITALAND INTEGRATED":"C38U","CAPITALAND ASCENDAS REIT":"A17U","CLAR":"A17U","ASCENDAS REIT":"A17U","MAPLETREE LOGISTICS TRUST":"M44U","MLT":"M44U","MAPLETREE LOGISTICS":"M44U","YANGZIJIANG SHIPBUILDING":"BS6","YANGZIJIANG":"BS6","YZJ":"BS6","THAI BEVERAGE":"Y92","THAIBEV":"Y92","VENTURE CORPORATION":"V03","VENTURE":"V03","VENTURE CORP":"V03","CITY DEVELOPMENTS":"C09","CDL":"C09","CITY DEV":"C09","UOL GROUP":"U14","UOL":"U14","SPDR STRAITS TIMES INDEX ETF":"ES3","STI ETF":"ES3","SPDR STI":"ES3","SPDR STI ETF":"ES3","NIKKO AM SINGAPORE STI ETF":"G3B","NIKKO STI":"G3B","NIKKO STI ETF":"G3B","NIKKO AM STI ETF":"G3B"};
export const SGX_CODES = ["D05","O39","U11","Z74","C6L","S68","S63","F34","G13","BN4","U96","9CI","C38U","A17U","M44U","BS6","Y92","V03","C09","U14","ES3","G3B"];
export function sgxCode(symbol) {
  const s = String(symbol || '').trim().toUpperCase().replace(/\.XSES$|\.SI$/, ''), n = s.replace(/[.,&'()_-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (SGX_CODES.includes(s)) return s;
  if (SGX_NAMES[n]) return SGX_NAMES[n];
  return /^[A-Z0-9]{2,5}$/.test(s) ? s : null;   // a code-shaped word may be a code (OXMU); a longer word is a name
}
const codeFor = (src, h) => src.format.replace('{symbol}', h.symbol).replace('{code}', h.quote_code || h.symbol).replace('{currency}', h.currency);

// ---------------------------------------------------------------- one quote from a source (as sync-core.js SOURCES)
async function getJson(fetchFn, url) {
  let last = 'network';
  for (let attempt = 0; attempt < 2; attempt++) {
    const ac = new AbortController(), timer = setTimeout(() => ac.abort(), 8000);
    try {
      const r = await fetchFn(url, { signal: ac.signal, headers: { accept: 'application/json' } });
      if (!r.ok) { last = r.status >= 500 ? 'HTTP 5xx' : `HTTP ${r.status}`; if (r.status >= 500) continue; break; }
      try { return await r.json(); } catch { last = 'bad data'; break; }
    } catch (e) { last = e && e.name === 'AbortError' ? 'timeout' : 'network'; } finally { clearTimeout(timer); }
  }
  throw new Error(last);
}
export const CALLS = { finnhub: 1, eodhd: 1, marketstack: 1, coinbase: 2, frankfurter: 1, goldapi: 1 };
export async function quote(kind, code, key, market, now, fetchFn, prev) {
  if (kind === 'finnhub') {
    const j = await getJson(fetchFn, `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(code)}&token=${encodeURIComponent(key)}`);
    return j && Number(j.c) && Number(j.t) ? { price: num(j.c), prev_close: num(j.pc), as_of: Number(j.t) * 1000, currency: 'USD' } : null;
  }
  if (kind === 'eodhd') {
    const j = await getJson(fetchFn, `https://eodhd.com/api/real-time/${encodeURIComponent(code)}?api_token=${encodeURIComponent(key)}&fmt=json`);
    const x = Array.isArray(j) ? j[0] : j;
    return x && num(x.close) && Number(x.timestamp) ? { price: num(x.close), prev_close: num(x.previousClose), as_of: Number(x.timestamp) * 1000, currency: market === 'MY' ? 'MYR' : 'USD' } : null;
  }
  if (kind === 'goldapi') {          // gold-api.com: spot gold in US$ per oz; no previous close here (the stored row's is kept)
    const j = await getJson(fetchFn, 'https://api.gold-api.com/price/XAU'), at = j ? Date.parse(j.updatedAt) : NaN;
    return j && num(j.price) && isFinite(at) ? { price: num(j.price), prev_close: prev || null, as_of: Math.min(at, now), currency: 'USD' } : null;
  }
  if (kind === 'marketstack') {
    const j = await getJson(fetchFn, `https://api.marketstack.com/v2/eod?access_key=${encodeURIComponent(key)}&symbols=${encodeURIComponent(code)}&limit=2`);
    const bars = (j && Array.isArray(j.data) ? j.data : []).filter((b) => num(b.close) && b.date).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
    return bars.length ? { price: num(bars[0].close), prev_close: bars[1] ? num(bars[1].close) : null, as_of: Date.parse(bars[0].date), currency: bars[0].price_currency || bars[0].currency || 'SGD' } : null;
  }
  if (kind === 'coinbase') {
    const base = `https://api.exchange.coinbase.com/products/${encodeURIComponent(code)}`;
    const t = await getJson(fetchFn, `${base}/ticker`), c = await getJson(fetchFn, `${base}/candles?granularity=86400`);
    if (!t || !num(t.price) || !t.time) return null;
    const today = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z') / 1000;
    const candle = Array.isArray(c) ? c.find((x) => Array.isArray(x) && Number(x[0]) === today) : null;
    return { price: num(t.price), prev_close: candle ? num(candle[3]) : null, as_of: Date.parse(t.time), currency: code.split('-')[1] || 'USD' };
  }
  if (kind === 'frankfurter') {
    const pair = /^([A-Z]{3})([A-Z]{3})$/.exec(code); if (!pair) return null;
    const j = await getJson(fetchFn, `https://api.frankfurter.dev/v1/${new Date(now - 10 * DAY).toISOString().slice(0, 10)}..?base=${pair[1]}&symbols=${pair[2]}`);
    const days = Object.keys((j && j.rates) || {}).sort(), last = days[days.length - 1], prev = days[days.length - 2];
    return last && num(j.rates[last][pair[2]]) ? { price: num(j.rates[last][pair[2]]), prev_close: prev ? num(j.rates[prev][pair[2]]) : null, as_of: Math.min(Date.parse(`${last}T15:00:00Z`), now), currency: pair[2] } : null;
  }
  return null;
}
// EODHD end of day: the last completed bar, for a code whose live quote came back "NA" (as sync-core.js eodhdEod). Its time
// is the session's close (MY 17:00 MYT, gold 17:00 New York), so the page says "last close <day>".
export async function eodQuote(code, key, market, now, fetchFn) {
  const j = await getJson(fetchFn, `https://eodhd.com/api/eod/${encodeURIComponent(code)}?api_token=${encodeURIComponent(key)}&fmt=json&from=${new Date(now - 12 * DAY).toISOString().slice(0, 10)}`);
  const bars = (Array.isArray(j) ? j : []).filter((b) => b && num(b.close) && /^\d{4}-\d\d-\d\d$/.test(String(b.date))).sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = bars[bars.length - 1], prev = bars[bars.length - 2];
  return last ? { price: num(last.close), prev_close: prev ? num(prev.close) : null, as_of: Math.min(Date.parse(last.date + (market === 'MY' ? 'T09:00:00Z' : 'T22:00:00Z')), now), currency: market === 'MY' ? 'MYR' : 'USD', eod: true } : null;
}
// the job's checks on a quote (sync-core.js check)
export function check(q, row, stored, now) {
  if (!q || !q.price || Number(q.price) <= 0) return { bad: 'bad data' };
  if (q.prev_close != null && Number(q.prev_close) <= 0) q.prev_close = null;
  if (!isFinite(q.as_of) || q.as_of > now + 5 * 60000) return { bad: 'bad time' };
  if (row.market !== 'SG' && q.currency !== row.currency) return { bad: 'currency' };
  let status = 'ok';
  if (stored && Number(stored.price) > 0) {
    const r = Number(q.price) / Number(stored.price);
    if (CAL.suspectRatios.some((x) => Math.abs(r - x) <= CAL.suspectTolerance)) status = 'suspect';
  }
  return { status };
}

// ---------------------------------------------------------------- the request
// deps: { env(name), fetch (sources), rest(path, init) -> Response (Supabase, service role added here), now() }
export async function handle(req, deps) {
  const origin = req.headers.get('origin') || '', allowed = (deps.env('INV_SITE_ORIGIN') || SITE).replace(/\/+$/, '');
  const cors = origin === allowed ? { 'access-control-allow-origin': allowed, 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' } : { vary: 'Origin' };
  const out = (status, body) => new Response(body == null ? null : JSON.stringify(body), { status, headers: { ...cors, ...(body == null ? {} : { 'content-type': 'application/json' }) } });
  if (req.method === 'OPTIONS') return out(204, null);
  if (req.method !== 'POST') return out(405, { ok: false, reason: 'method' });
  let outcome = 'error', market = '';
  try {
    const now = deps.now();
    const url = (deps.env('SUPABASE_URL') || '').replace(/\/+$/, ''), service = deps.env('SUPABASE_SERVICE_ROLE_KEY') || '', anon = deps.env('SUPABASE_ANON_KEY') || service;
    const rest = async (path, init = {}) => {
      const r = await deps.rest(url + path, { ...init, headers: { apikey: service, authorization: `Bearer ${service}`, 'content-type': 'application/json', ...(init.headers || {}) } });
      const t = await r.text(); let j = null; try { j = t ? JSON.parse(t) : null; } catch { j = null; }
      return { ok: r.ok, status: r.status, json: j };
    };
    const q = (v) => encodeURIComponent(v);
    // who is asking
    const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) say(401, { ok: false, reason: 'auth', message: 'Sign in first.' });
    const u = await deps.rest(url + '/auth/v1/user', { headers: { apikey: anon, authorization: `Bearer ${token}` } });
    const user = u.ok ? await u.json() : null;
    if (!user || !user.id) say(401, { ok: false, reason: 'auth', message: 'Sign in again.' });
    // what for
    let body = null; try { body = await req.json(); } catch { body = null; }
    market = body && typeof body.market === 'string' ? body.market : '';
    const symbol = body && typeof body.symbol === 'string' ? body.symbol.trim().toUpperCase() : '';
    if (!CAL.markets[market] || !SYMBOL_RE.test(symbol)) say(400, { ok: false, reason: 'input', message: 'Unknown market or symbol.' });
    // the office owner, and a symbol they hold or watch (never someone else's spend)
    const own = await rest(`/rest/v1/inv_owner?select=user_id&user_id=eq.${q(user.id)}`);
    if (!own.ok || !Array.isArray(own.json) || !own.json.length) say(403, { ok: false, reason: 'owner', message: 'Only the office owner can fetch prices.' });
    const mk = CAL.markets[market], src = CAL.sources[mk.source];
    let row = null;
    const h = await rest(`/rest/v1/inv_holdings?select=market,symbol,quote_code,currency,unit&user_id=eq.${q(user.id)}&market=eq.${q(market)}&symbol=eq.${q(symbol)}&limit=1`);
    if (h.ok && Array.isArray(h.json) && h.json.length) row = h.json[0];
    if (!row) {
      const w = await rest(`/rest/v1/inv_watchlist?select=market,symbol,quote_code&user_id=eq.${q(user.id)}&market=eq.${q(market)}&symbol=eq.${q(symbol)}&limit=1`);
      if (w.ok && Array.isArray(w.json) && w.json.length) row = { ...w.json[0], currency: market === 'FX' ? symbol.slice(3) : mk.currency, unit: market === 'GOLD' ? 'oz' : 'unit' };   // 007 may not be run: then no watchlist
    }
    if (!row) say(403, { ok: false, reason: 'not held', message: 'Add it to your holdings first.' });
    if (market === 'MY' && !row.quote_code) {                                      // 008's confirmed name, if 008 is run
      const a = await rest(`/rest/v1/inv_symbol_alias?select=code&user_id=eq.${q(user.id)}&market=eq.MY&alias=eq.${q(symbol)}&limit=1`);
      if (a.ok && Array.isArray(a.json) && a.json.length) row.quote_code = a.json[0].code;
    }
    if (market === 'SG' && !row.quote_code) {                                      // a name: its SGX code from the list, or no call at all
      const code = sgxCode(row.symbol);
      if (!code) { outcome = 'needs SGX code'; say(200, { ok: false, reason: 'no price', message: 'No price for this name: type its SGX code in "Exchange code" (e.g. D05 for DBS).' }); }
      row.quote_code = code;
    }
    // at most HOURLY_CAP an hour
    const allow = await rest('/rest/v1/rpc/inv_price_now_allow', { method: 'POST', body: JSON.stringify({ p_user: user.id, p_cap: HOURLY_CAP }) });
    if (!allow.ok) say(503, { ok: false, reason: 'setup', message: 'The price service is not set up yet: the next price run will update it.' });
    if (allow.json !== true) { outcome = 'hourly limit'; say(200, { ok: false, reason: 'rate', message: 'Many prices asked this hour: the next price run will update it.' }); }
    // a price fetched in the last 10 minutes: no call needed
    const sp = await rest(`/rest/v1/inv_prices?select=market,symbol,price,prev_close,currency,unit,as_of,fetched_at,source,delayed_by,status&market=eq.${q(market)}&symbol=eq.${q(symbol)}&limit=1`);
    const stored = sp.ok && Array.isArray(sp.json) && sp.json.length ? sp.json[0] : null;
    if (stored && Date.parse(stored.fetched_at) > now - FRESH_MS) { outcome = 'fresh'; say(200, { ok: true, price: stored, fresh: true }); }
    // the key, then the calls from the shared free limits
    const key = src.key ? deps.env(src.key) || '' : '';
    if (src.key && !key) { outcome = 'no key'; say(200, { ok: false, reason: 'no key', message: 'The price source key is not set in Supabase yet: prices come with the price job.' }); }
    const n = CALLS[src.kind] || 1, budget = src.budget || mk.source;
    const cap = (lim) => (lim ? Math.floor(lim * CAL.budgetShare) : null);
    const take = await rest('/rest/v1/rpc/inv_take_calls', { method: 'POST', body: JSON.stringify({ p_source: budget, p_n: n, p_day_cap: cap(src.perDay), p_month_cap: cap(src.perMonth) }) });
    if (!take.ok) say(503, { ok: false, reason: 'setup', message: 'The price service is not set up yet: the next price run will update it.' });
    if (Number(take.json) < 0) {
      outcome = 'free limit';
      // a day's calls used up: the job can't price it before the next UTC day (08:00 SGT) either; a month's: the 1st
      const reset = src.perMonth && !src.perDay ? Date.parse(new Date(Date.UTC(new Date(now).getUTCFullYear(), new Date(now).getUTCMonth() + 1, 1)).toISOString()) : Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z') + DAY;
      const nx = nextUpdate(src, market, Math.max(now, reset), now);
      const when = nx ? (nx.day ? nx.day + ' ' : '') + nx.time + ' SGT' : 'with the next price run';
      say(200, { ok: false, reason: 'budget', next: nx ? nx.time : null, nextDay: nx ? nx.day : null, nextAt: nx ? new Date(nx.at).toISOString() : null,
        message: `The free price calls are used up for now: next update ${when}.` });
    }
    // one quote, checked and stored
    let qt = null;
    try { qt = src.mode === 'eod' ? await eodQuote(codeFor(src, row), key, market, now, deps.fetch) : await quote(src.kind, row.quote_code && src.kind === 'frankfurter' ? row.quote_code : codeFor(src, row), key, market, now, deps.fetch, stored ? stored.prev_close : null); }
    catch (e) { outcome = 'source ' + (e && e.message ? e.message : 'error'); say(200, { ok: false, reason: 'source', message: 'The price source did not answer: the next price run will try again.' }); }
    let c = check(qt, row, stored, now);
    if (c.bad && src.kind === 'eodhd' && src.mode !== 'eod') {
      // EODHD's live feed answered "NA": one end-of-day call, from the same shared budget
      const t2 = await rest('/rest/v1/rpc/inv_take_calls', { method: 'POST', body: JSON.stringify({ p_source: budget, p_n: 1, p_day_cap: cap(src.perDay), p_month_cap: cap(src.perMonth) }) });
      if (t2.ok && Number(t2.json) >= 0) {
        try { qt = await eodQuote(codeFor(src, row), key, market, now, deps.fetch); } catch (e) { qt = null; }
        c = check(qt, row, stored, now);
        if (c.bad) { outcome = 'no data (live and end of day)'; say(200, { ok: false, reason: 'no price', message: market === 'MY' && !row.quote_code ? 'No price for this name: type its Bursa number in "Exchange code" (e.g. 1155 for MAYBANK).' : 'EODHD has no live or end-of-day price for this code yet: the next price run will try again.' }); }
      } else { outcome = 'free limit (end of day)'; say(200, { ok: false, reason: 'budget', message: 'The live price was not available and the free calls are used up for now: the next price run will try again.' }); }
    }
    if (c.bad) { outcome = c.bad; say(200, { ok: false, reason: 'no price', message: market === 'MY' && !row.quote_code ? 'No price for this name: type its Bursa number in "Exchange code" (e.g. 1155 for MAYBANK).' : src.mode === 'eod' ? 'EODHD has no end-of-day price for this code yet: the next price run will try again.' : market === 'SG' ? 'No price for this code from the source yet: check its SGX code in "Exchange code" (e.g. D05 for DBS).' : 'No price for this symbol from the source yet.' }); }
    const price = { market, symbol, price: qt.price, prev_close: qt.prev_close, currency: qt.currency, unit: src.priceUnit || (row.unit === 'g' ? 'oz' : row.unit) || 'unit',
      as_of: new Date(qt.as_of).toISOString(), fetched_at: new Date(now).toISOString(), source: mk.source, delayed_by: src.delayMin || 0, status: c.status };
    // stored in one statement, never over a newer price (009: inv_store_price); it returns what is stored now
    const w = await rest('/rest/v1/rpc/inv_store_price', { method: 'POST', body: JSON.stringify({ p_row: price }) });
    if (!w.ok || !w.json || !w.json.as_of) say(503, { ok: false, reason: 'store', message: 'The price could not be stored: the next price run will update it.' });
    const kept = Date.parse(w.json.as_of) > qt.as_of;
    outcome = (kept ? 'kept newer' : 'ok') + (qt.eod ? ' (end of day)' : '');
    return out(200, Object.assign({ ok: true, price: w.json }, kept ? { kept: true } : {}, qt.eod && !kept ? { eod: true } : {}));
  } catch (e) {
    if (e instanceof Answer) { if (e.status >= 400) outcome = e.body.reason; return out(e.status, e.body); }
    return out(500, { ok: false, reason: 'error', message: 'Something went wrong: the next price run will update it.' });
  } finally {
    try { console.log(JSON.stringify({ fn: 'inv-price-now', market, outcome })); } catch { /* no log */ }   // counts and outcomes only
  }
}

// ---------------------------------------------------------------- Deno (Supabase); tests import handle() instead
if (typeof Deno !== 'undefined') Deno.serve((req) => handle(req, { env: (k) => Deno.env.get(k), fetch: (u, o) => fetch(u, o), rest: (u, o) => fetch(u, o), now: () => Date.now() }));

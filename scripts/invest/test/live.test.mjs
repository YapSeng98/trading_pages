// The live layer (assets/invest-live.js): live display prices for coins (Binance) and gold (gold-api.com), never stored.
// No network and no browser: a fake socket, fetch, clock and page visibility. Made-up prices only.
//   node --test scripts/invest/test/live.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const require = createRequire(import.meta.url);
const L = require(path.join(ROOT, 'assets', 'invest-live.js'));
const F = require(path.join(ROOT, 'assets', 'invest-figures.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const OPEN = Date.parse('2026-12-16T14:00:00+08:00');     // Wed 01:00 New York: gold trades
const SHUT = Date.parse('2026-12-19T14:00:00+08:00');     // Sat: gold is shut

function world(start, answers = {}) {
  const w = { t: start, timers: [], urls: [], socks: [], changes: 0, vis: 'visible', listeners: {} };
  w.now = () => w.t;
  w.setTimeout = (fn, ms) => { const h = { at: w.t + (ms || 0), fn }; w.timers.push(h); return h; };
  w.clearTimeout = (h) => { w.timers = w.timers.filter((x) => x !== h); };
  w.fetch = (url, o) => { w.urls.push([(o && o.method) || 'GET', url]); const a = answers.fetch ? answers.fetch(url) : null;
    return a ? Promise.resolve({ ok: true, json: () => Promise.resolve(a) }) : Promise.resolve({ ok: false, json: () => Promise.resolve(null) }); };
  w.WebSocket = class { constructor(url) { this.url = url; this.readyState = 0; w.socks.push(this); w.urls.push(['WS', url]); } close() { this.readyState = 3; this.closed = true; if (this.onclose) this.onclose(); } };
  w.doc = { get visibilityState() { return w.vis; }, addEventListener: (e, f) => { w.listeners[e] = f; }, removeEventListener: () => {} };
  w.open = (s) => { s.readyState = 1; s.onopen(); };
  w.msg = (s, sym, c) => s.onmessage({ data: JSON.stringify({ stream: sym.toLowerCase() + '@miniTicker', data: { e: '24hrMiniTicker', s: sym, c } }) });
  w.flush = () => new Promise((r) => setImmediate(r));
  w.advance = async (ms) => { const end = w.t + ms; for (;;) { w.timers.sort((a, b) => a.at - b.at); const h = w.timers[0]; if (!h || h.at > end) break; w.timers.shift(); w.t = h.at; h.fn(); await w.flush(); } w.t = end; await w.flush(); };
  w.live = L.create({ cal: CAL, figures: F, fetch: w.fetch, WebSocket: w.WebSocket, doc: w.doc, now: w.now, setTimeout: w.setTimeout, clearTimeout: w.clearTimeout, onChange: () => { w.changes++; } });
  return w;
}
const HOLD = [{ market: 'CRYPTO', symbol: 'BTC' }, { market: 'CRYPTO', symbol: 'ETH' }, { market: 'GOLD', symbol: 'XAU-OZ' }, { market: 'US', symbol: 'AAPL' }];
const STORED = [
  { market: 'CRYPTO', symbol: 'BTC', price: '90000.00', prev_close: '89000.00', currency: 'USD', unit: 'unit', as_of: '2026-12-16T05:30:00Z', source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' },
  { market: 'GOLD', symbol: 'XAU-OZ', price: '3990.00', prev_close: '3980.00', currency: 'USD', unit: 'oz', as_of: '2026-12-16T00:30:00Z', source: 'SRC_GOLD', delayed_by: 0, status: 'ok' },
  { market: 'US', symbol: 'AAPL', price: '230.00', prev_close: '229.00', currency: 'USD', unit: 'unit', as_of: '2026-12-15T21:00:00Z', source: 'SRC_US', delayed_by: 15, status: 'ok' }];

test('LV-1: one socket for every coin held or watched, gold from gold-api.com each minute while it trades; nothing else is asked, nothing is written', async () => {
  const w = world(OPEN, { fetch: (u) => (u.includes('gold-api') ? { price: 4012.5, updatedAt: new Date(OPEN - 20000).toISOString() } : null) });
  w.live.follow(HOLD.concat([{ market: 'CRYPTO', symbol: 'BTC' }, { market: 'CRYPTO', symbol: 'SOL-USD' }]));
  await w.flush();
  assert.equal(w.socks.length, 1, 'one socket');
  assert.equal(w.socks[0].url, 'wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker/ethusdt@miniTicker/solusdt@miniTicker');
  await w.advance(60000);
  const gold = w.urls.filter(([, u]) => u.includes('gold-api'));
  assert.equal(gold.length, 2, 'gold at once, then a minute later');
  assert.ok(w.urls.every(([m, u]) => (m === 'GET' || m === 'WS') && /^(wss:\/\/data-stream\.binance\.vision|https:\/\/data-api\.binance\.vision|https:\/\/api\.gold-api\.com)\//.test(u)), 'only the three public hosts, GET only: ' + JSON.stringify(w.urls));
  assert.ok(!w.urls.some(([, u]) => /supabase/.test(u)), 'never Supabase');
  w.live.stop();
});

const KL = (day, open) => [[Date.parse(day + 'T00:00:00Z'), open, '0', '0', '0', '0', Date.parse(day + 'T23:59:59Z')]];   // Binance's daily kline: open time, open, ...
test('LV-2: a live tick replaces the stored price for display: value and PnL from it, the base from the same source (Binance\'s daily open), the stored rows untouched', async () => {
  const w = world(OPEN, { fetch: (u) => (u.includes('gold-api') ? { price: 4012.5, updatedAt: new Date(OPEN - 20000).toISOString() } : u.includes('klines') && u.includes('BTCUSDT') ? KL('2026-12-16', '89500.00') : null) });
  w.live.follow(HOLD); await w.flush();
  const s = w.socks[0]; w.open(s);
  w.msg(s, 'BTCUSDT', '97123.45000000'); w.msg(s, 'XRPUSDT', '2.5');     // a coin not followed is ignored
  await w.flush();
  const before = JSON.stringify(STORED), rows = w.live.overlay(STORED, HOLD);
  assert.equal(JSON.stringify(STORED), before, 'the stored rows are not changed');
  const btc = rows.find((r) => r.symbol === 'BTC'), gold = rows.find((r) => r.market === 'GOLD'), aapl = rows.find((r) => r.symbol === 'AAPL');
  assert.deepEqual([btc.price, btc.prev_close, btc.base_wait, btc.live, btc.as_of, btc.delayed_by, btc.stored.price, btc.stored.prev_close], ['97123.45', '89500', false, true, new Date(OPEN).toISOString(), 0, '90000.00', '89000.00'], 'the base: Binance\'s 00:00 UTC open, not Coinbase\'s stored one');
  assert.deepEqual([gold.price, gold.live, gold.unit, gold.live_source], ['4012.5', true, 'oz', 'gold-api.com']);
  assert.equal(aapl, STORED[2], 'stocks are not live here: the stored row as it is');
  assert.equal(rows.some((r) => r.symbol === 'ETH'), false, 'ETH has no stored row and no tick yet: nothing made up');
  // the page's own figures from the live price: 0.12345678 BTC x 97,123.45 = 11,990.55
  const l = F.line({ symbol: 'BTC', market: 'CRYPTO', currency: 'USD', shares: '0.12345678', avg_cost: '60000', unit: 'unit' }, btc, { state: 'OPEN' });
  assert.deepEqual([l.value, l.pnl, l.dayChg], [1199055, 458314, 94117], 'value 11,990.55, PnL 4,583.14, day +941.17 against Binance\'s open (0.12345678 x 89,500 = 11,049.38)');
  assert.equal(L.baseWords(btc, CAL, F), 'since 08:00 SGT (Binance daily open)');
  assert.deepEqual([gold.prev_close, L.baseWords(gold, CAL, F)], ['3980.00', 'since 08:00 SGT'], 'gold: the stored base belongs to the same trade date (Wed 16th), so it is kept: Tue 15th\'s UTC bar closed at 08:00 SGT Wed');
  assert.equal(L.label(btc), 'Live · 14:00:00 SGT · Binance (USDT ≈ US$)');
  assert.equal(L.label(btc, 'zh'), '实时 · 14:00:00 SGT · Binance (USDT ≈ US$)');
  assert.equal(L.label(aapl), null, 'a stored price keeps the page\'s own words');
  w.msg(s, 'ETHUSDT', '3500.10');
  const eth = w.live.overlay(STORED, HOLD).find((r) => r.symbol === 'ETH');
  assert.deepEqual([eth.price, eth.prev_close, eth.currency, eth.live], ['3500.1', null, 'USD', true], 'a followed coin with no stored row: its live price, no day change');
  w.live.stop();
});

test('LV-3: no fresh tick (coins 2 min, gold 3 min) -> the stored price and its age, as before; gold is never live while it is shut', async () => {
  const w = world(OPEN);
  w.live.follow(HOLD); await w.flush();
  const s = w.socks[0]; w.open(s); w.msg(s, 'BTCUSDT', '97000');
  assert.equal(w.live.overlay(STORED).find((r) => r.symbol === 'BTC').live, true);
  await w.advance(121000);
  assert.equal(w.live.overlay(STORED).find((r) => r.symbol === 'BTC'), STORED[0], 'stale: the stored row');
  const shut = world(SHUT, { fetch: (u) => (u.includes('gold-api') ? { price: 4000, updatedAt: new Date(SHUT).toISOString() } : null) });
  shut.live.follow(HOLD); await shut.advance(120000);
  assert.equal(shut.urls.filter(([, u]) => u.includes('gold-api')).length, 0, 'no gold call at the weekend');
  assert.equal(shut.live.overlay(STORED).find((r) => r.market === 'GOLD'), STORED[1], 'the stored close');
  w.live.stop(); shut.live.stop();
});

test('LV-4: the socket drops -> Binance REST every 30 s until it is back; reconnects with a growing pause', async () => {
  const w = world(OPEN, { fetch: (u) => (u.includes('symbol=BTCUSDT') ? { symbol: 'BTCUSDT', price: '96000.12' } : u.includes('symbol=ETHUSDT') ? { symbol: 'ETHUSDT', price: '3400.50' } : null) });
  w.live.follow(HOLD.slice(0, 2)); await w.flush();
  const s = w.socks[0]; w.open(s); w.msg(s, 'BTCUSDT', '97000');
  s.close();                                                     // the socket goes
  await w.advance(1);
  assert.ok(w.urls.some(([, u]) => u === 'https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT'), 'REST at once');
  assert.equal(w.live.overlay(STORED).find((r) => r.symbol === 'BTC').price, '96000.12');
  await w.advance(3000);
  assert.equal(w.socks.length, 2, 'a new socket after 3 s');
  w.socks[1].close(); await w.advance(5999);
  assert.equal(w.socks.length, 2, 'then after 6 s, not sooner');
  await w.advance(1);
  assert.equal(w.socks.length, 3);
  assert.equal(w.live.state().coins, 'polling');
  w.open(w.socks[2]); w.msg(w.socks[2], 'BTCUSDT', '97100');
  const n = w.urls.length; await w.advance(60000);
  assert.equal(w.urls.filter(([, u], i) => i >= n && u.includes('data-api.binance')).length, 0, 'no REST while the socket streams');
  assert.equal(w.live.state().coins, 'stream');
  w.live.stop();
});

test('LV-5: light: at most one repaint a second; a hidden tab closes the socket and stops every timer, a visible one starts again', async () => {
  const w = world(OPEN, { fetch: (u) => (u.includes('gold-api') ? { price: 4012.5, updatedAt: new Date(OPEN).toISOString() } : null) });
  w.live.follow(HOLD); await w.flush();
  const s = w.socks[0]; w.open(s);
  for (let i = 0; i < 10; i++) { w.msg(s, 'BTCUSDT', String(97000 + i)); await w.advance(90); }
  await w.advance(1000);
  assert.ok(w.changes >= 1 && w.changes <= 2, `${w.changes} repaints for 10 ticks in about a second`);
  w.vis = 'hidden'; w.listeners.visibilitychange();
  assert.equal(s.closed, true, 'the socket closes while hidden');
  assert.equal(w.timers.length, 0, 'no timer left');
  const n = w.urls.length, c = w.changes; await w.advance(300000);
  assert.deepEqual([w.urls.length, w.changes], [n, c], 'nothing asked or repainted while hidden');
  w.vis = 'visible'; w.listeners.visibilitychange(); await w.flush();
  assert.equal(w.socks.length, 2, 'back: a new socket');
  assert.ok(w.urls.slice(n).some(([, u]) => u.includes('gold-api')), 'and gold again');
  w.live.stop();
  assert.equal(w.timers.length, 0, 'stop leaves nothing running');
});

test('LV-6: only coins and gold, priced in US$; a coin symbol that is not a coin pair is ignored; follow() with the same list changes nothing', async () => {
  assert.deepEqual(['BTC', 'eth', 'SOL-USD', 'BTCUSDT', 'DOGE/USD', 'B@D', ''].map(L.pairOf), ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BTCUSDT', 'DOGEUSDT', null, null]);
  const w = world(OPEN);
  w.live.follow([{ market: 'US', symbol: 'AAPL' }, { market: 'FX', symbol: 'USDSGD' }]); await w.flush();
  assert.deepEqual([w.socks.length, w.urls.length, w.live.state().coins, w.live.state().gold], [0, 0, 'off', 'off'], 'no coin, no gold: nothing opens');
  w.live.follow(HOLD); await w.flush(); w.live.follow(HOLD.slice().reverse()); await w.flush();
  assert.equal(w.socks.length, 1, 'the same list: the same socket');
  const s = w.socks[0]; w.open(s); w.msg(s, 'BTCUSDT', '97000');
  const sgd = { ...STORED[0], currency: 'SGD' };
  assert.equal(w.live.overlay([sgd])[0], sgd, 'a coin priced in another currency is left as stored (Binance is USDT)');
  w.live.stop();
});

test('LV-7: after the day turns, a base from the day before is never used: "waiting for today\'s base" until the new one is in (coins: Binance\'s new open; gold: a stored base for an older trade date)', async () => {
  const MID = Date.parse('2026-12-17T00:05:00Z');                 // 08:05 SGT Thu: the UTC day has turned; the job ran at 23:50 UTC
  let klineDay = '2026-12-16';
  const w = world(MID, { fetch: (u) => (u.includes('klines') ? KL(klineDay, klineDay === '2026-12-16' ? '89500.00' : '96900.00') : u.includes('gold-api') ? { price: 4015, updatedAt: new Date(MID).toISOString() } : null) });
  const stored = [{ ...STORED[0], as_of: '2026-12-16T23:50:00Z' }, { ...STORED[1], as_of: '2026-12-16T21:50:00Z' }];   // gold: stored on Wed 16th's trade date
  w.live.follow(HOLD); await w.flush();
  const s = w.socks[0]; w.open(s); w.msg(s, 'BTCUSDT', '97000'); await w.flush();
  let btc = w.live.overlay(stored).find((r) => r.symbol === 'BTC');
  assert.deepEqual([btc.live, btc.prev_close, btc.base_wait, L.baseWords(btc, CAL, F)], [true, null, true, 'waiting for today\'s base'], 'Binance still answers with Wed\'s kline: no base for Thu');
  klineDay = '2026-12-17'; await w.advance(61000); w.msg(s, 'BTCUSDT', '97001'); await w.flush();
  btc = w.live.overlay(stored).find((r) => r.symbol === 'BTC');
  assert.deepEqual([btc.prev_close, btc.base_wait], ['96900', false], 'Thu\'s open, asked again a minute later');
  // gold at 08:05 SGT Thu = 19:05 New York Wed: its trade date is Thu 17th; the stored base is for Wed 16th's trade date
  const gold = w.live.overlay(stored).find((r) => r.market === 'GOLD');
  assert.deepEqual([gold.live, gold.prev_close, gold.base_wait, L.baseWords(gold, CAL, F)], [true, null, true, 'waiting for today\'s base']);
  assert.equal(L.baseWords({ market: 'US', symbol: 'AAPL', as_of: '2026-12-15T21:00:00Z', prev_close: '229.00' }, CAL, F), 'vs Mon 14 Dec close', 'stocks: the session before the price\'s own');
  assert.equal(L.baseWords({ market: 'FX', symbol: 'USDSGD', as_of: '2026-12-14T15:00:00Z', prev_close: '1.35' }, CAL, F), 'vs Fri 11 Dec reference rate', 'Monday\'s rate against Friday\'s');
  w.live.stop();
});

test('LV-8 (M1b): gold is never "Live" on its holidays (25 Dec, 1 Jan) or while its price is frozen: gold-api.com repeats a price with a fresh time; the day change says "since 08:00 SGT", or "since <day> close" after a weekend or holiday', async () => {
  const frozenAt = (t0) => (u) => (u.includes('gold-api') ? { price: 3636.99, updatedAt: new Date(t0).toISOString() } : null);
  // holidays: no gold call, the stored price stays (the Analyst's 25 Dec case, and 1 Jan)
  for (const day of ['2026-12-25T14:00:00+08:00', '2027-01-01T10:00:00+08:00']) {
    const t = Date.parse(day), h = world(t, { fetch: (u) => frozenAt(h.t)(u) });
    h.live.follow(HOLD); await h.advance(180000);
    assert.equal(h.urls.filter(([, u]) => u.includes('gold-api')).length, 0, day + ': no gold call on a gold holiday');
    assert.equal(h.live.overlay(STORED).find((r) => r.market === 'GOLD'), STORED[1], day + ': the stored price, not Live');
    assert.equal(h.live.state().gold, 'closed', day);
    h.live.stop();
  }
  // an open day, but the feed is frozen: Live while it is new, then the stored price once it hasn't moved for 20 min
  const f = world(OPEN, { fetch: (u) => frozenAt(f.t)(u) });
  f.live.follow(HOLD); await f.advance(61000);
  assert.equal(f.live.overlay(STORED).find((r) => r.market === 'GOLD').live, true, 'a new price is Live at first');
  await f.advance(20 * 60000);
  assert.equal(f.live.overlay(STORED).find((r) => r.market === 'GOLD'), STORED[1], '20 min without a move: not Live, the stored price and its age');
  f.live.stop();
  // first load: the live price equals the stored one, and the job kept the time it last moved (30 min ago): not Live at once
  const same = [STORED[0], { ...STORED[1], price: '3636.99', as_of: new Date(OPEN - 30 * 60000).toISOString() }, STORED[2]];
  const g = world(OPEN, { fetch: (u) => frozenAt(g.t)(u) });
  g.live.follow(HOLD); await g.advance(61000);
  assert.equal(g.live.overlay(same).find((r) => r.market === 'GOLD'), same[1], 'the same price the job stored 30 min ago: not Live');
  g.live.stop();
  // a moving price stays Live
  let k = 0; const m = world(OPEN, { fetch: (u) => (u.includes('gold-api') ? { price: 4012.5 + (k++) / 10, updatedAt: new Date(m.t).toISOString() } : null) });
  m.live.follow(HOLD); await m.advance(25 * 60000);
  assert.equal(m.live.overlay(STORED).find((r) => r.market === 'GOLD').live, true, 'moving: Live after 25 min');
  m.live.stop();
  // the day change's words (a UTC-day bar: 00:00 UTC = 08:00 SGT; Monday's base is Friday's, after a holiday the day before it)
  const gw = (asOf, lang) => L.baseWords({ market: 'GOLD', symbol: 'XAU', as_of: asOf, prev_close: '3990.00' }, CAL, F, lang);
  assert.equal(gw('2026-12-15T05:00:00Z'), 'since 08:00 SGT', 'Tue 15 Dec (base Mon 14)');
  assert.equal(gw('2026-12-14T05:00:00Z'), 'since Fri 11 Dec close', 'Mon 14 Dec: since Friday\'s close');
  assert.equal(gw('2026-12-28T05:00:00Z'), 'since Thu 24 Dec close', 'Mon 28 Dec: Fri 25 Dec was a gold holiday');
  assert.equal(gw('2027-01-04T05:00:00Z'), 'since Thu 31 Dec close', 'Mon 4 Jan 2027: after New Year\'s Day');
  assert.equal(gw('2026-12-15T05:00:00Z', 'zh'), '自 08:00 SGT');
  assert.match(gw('2026-12-28T05:00:00Z', 'zh'), /^自 .*24.* 收盘$/);
  assert.equal(CAL.markets.GOLD.dayNote, 'since 08:00 SGT (Mon: since Fri close)', 'the config\'s note says the same');
});

test('DF-3 (data fix 3): FX\'s base is the ECB rate of the TARGET day before: 28 Dec -> Thu 24 Dec (not the 25 Dec holiday), 4 Jan -> Thu 31 Dec, 30 Mar 2027 -> Thu 25 Mar (Good Friday, Easter Monday)', () => {
  const fx = (as_of) => L.baseWords({ market: 'FX', symbol: 'USDSGD', as_of, prev_close: '1.3000' }, CAL, F);
  assert.equal(fx('2026-12-28T15:00:00Z'), 'vs Thu 24 Dec reference rate');
  assert.equal(fx('2027-01-04T15:00:00Z'), 'vs Thu 31 Dec reference rate');
  assert.equal(fx('2027-03-30T14:00:00Z'), 'vs Thu 25 Mar reference rate');
  assert.equal(fx('2026-12-23T15:00:00Z'), 'vs Tue 22 Dec reference rate', 'an ordinary weekday is unchanged');
  assert.equal(L.baseWords({ market: 'FX', symbol: 'USDSGD', as_of: '2026-12-28T15:00:00Z', prev_close: '1.3000' }, CAL, F, 'zh'), '对比 12月24日周四 参考汇率'.replace('12月24日周四', new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date('2026-12-24T12:00:00Z'))));
});

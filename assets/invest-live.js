/* Investment Office live layer: live browser prices for gold (XAUUSD) and every coin the owner holds or watches,
   for DISPLAY ONLY. Nothing here is stored: the price job's rows in inv_prices stay the record and the snapshots' source,
   and this file never calls Supabase.
   Sources (free, keyless, CORS-open; the Trading Hub uses the same: assets/hub-live.js, assets/market-page.js):
   - coins: Binance spot, one combined socket (wss://data-stream.binance.vision, <coin>usdt@miniTicker, about one tick a
     second); while the socket is down, its REST ticker (data-api.binance.vision) every 30 s. Binance quotes in USDT:
     shown as US$ with the note "USDT ≈ US$".
   - gold: api.gold-api.com/price/XAU once a minute (US$ per troy oz), only while gold trades.
   A live price replaces the stored one only while it is fresh (coins 2 min, gold 3 min) and, for gold, while it moves:
   gold-api.com repeats its last price with a fresh time when the market is shut (25 Dec 2026), so a gold price that
   hasn't changed for SRC_GOLD.frozenMin (20 min), or that equals a stored price already that old, is not Live; the page
   shows the job's stored price with its age, as before. The previous close stays the job's, so the day change keeps its basis.
   Light: one socket, repaints at most once a second, nothing while the tab is hidden (the socket closes, timers stop).
   No DOM is built here; the page asks overlay() for its price rows and label() for the words.
   Usage: const live = InvestLive.create({ cal, onChange }); live.follow([{ market, symbol }, ...]); rows = live.overlay(prices) */
(function (root, factory) {
  // the ECB's TARGET calendar comes from invest-feed.js (loaded before this file on the page), for FX's base day
  var Feed = typeof module === 'object' && module.exports ? require('./invest-feed.js') : root.InvestFeed;
  var L = factory(Feed);
  if (typeof module === 'object' && module.exports) module.exports = L;
  else root.InvestLive = L;
})(typeof self !== 'undefined' ? self : this, function (Feed) {
  'use strict';

  var WS_URL = 'wss://data-stream.binance.vision/stream?streams=';
  var REST_URL = 'https://data-api.binance.vision/api/v3/ticker/price?symbol=';
  var KLINE_URL = 'https://data-api.binance.vision/api/v3/klines?interval=1d&limit=1&symbol=';
  var GOLD_URL = 'https://api.gold-api.com/price/XAU';
  var COIN_FRESH = 120000, GOLD_FRESH = 180000, GOLD_EVERY = 60000, POLL_EVERY = 30000, POLL_AFTER = 30000, REPAINT = 1000;
  var NAMES = { binance: 'Binance (USDT ≈ US$)', goldapi: 'gold-api.com' };

  // the Binance pair for a coin symbol as the office stores it (BTC, ETH; also BTC-USD, BTCUSD or BTCUSDT); null if not one
  function pairOf(symbol) {
    var s = String(symbol || '').toUpperCase().replace(/[-/ ]?USDT?$/, '');
    return /^[A-Z0-9]{2,10}$/.test(s) ? s + 'USDT' : null;
  }
  var num = function (v) { var x = typeof v === 'number' ? v : parseFloat(v); return isFinite(x) && x > 0 ? x : null; };
  // the price as text with the digits the source sent (never more than 8 decimals), so the figure module works exact decimals
  function priceText(v) {
    var s = typeof v === 'string' ? v.trim() : String(v);
    if (!/^\d+(\.\d+)?$/.test(s)) return null;
    var m = /^(\d+)(?:\.(\d{1,8})\d*)?$/.exec(s), f = (m[2] || '').replace(/0+$/, '');
    return m[1].replace(/^0+(?=\d)/, '') + (f ? '.' + f : '');
  }

  function create(opt) {
    opt = opt || {};
    var g = typeof self !== 'undefined' ? self : {};
    var fetchFn = opt.fetch || (g.fetch && g.fetch.bind(g)), WSock = opt.WebSocket || g.WebSocket, doc = opt.doc || g.document || null;
    var now = opt.now || function () { return Date.now(); };
    var T = { set: opt.setTimeout || function (f, ms) { return setTimeout(f, ms); }, clear: opt.clearTimeout || function (h) { clearTimeout(h); } };   // never as T's methods: browsers refuse that
    var cal = opt.cal || null, F = opt.figures || g.InvestFigures || null;
    var GOLD_FROZEN = ((cal && cal.sources && cal.sources.SRC_GOLD && Number(cal.sources.SRC_GOLD.frozenMin)) || 20) * 60000;
    var ticks = {};                       // 'CRYPTO/BTCUSDT' or 'GOLD/XAU' -> { price (text), at (ms), src, moved (ms: when the price last changed) }
    var opens = {}, openAsk = {};         // 'BTCUSDT' -> { open (text), day (UTC date) }: the live day change's base, from Binance itself
    var coins = [], gold = false, ws = null, wsAt = 0, wsBack = 0, wsTimer = null, pollTimer = null, goldTimer = null, paintTimer = null, lastPaint = 0;
    var stopped = false, hidden = false;

    function visible() { return !doc || doc.visibilityState !== 'hidden'; }
    function changed() {                                   // repaint at most once a second, never while hidden
      if (!opt.onChange || hidden || paintTimer) return;
      var wait = Math.max(0, lastPaint + (opt.repaintMs || REPAINT) - now());
      paintTimer = T.set(function () { paintTimer = null; if (hidden || stopped) return; lastPaint = now(); try { opt.onChange(); } catch (e) { /* the page's own error */ } }, wait);
    }
    function tick(key, price, at, src) {
      var p = priceText(price); if (!p || !num(p)) return;
      var old = ticks[key];
      if (old && old.price === p) { var was = old.at; old.at = at; if (at - was >= 15000 || at - lastPaint >= 15000) changed(); return; }   // same price: kept fresh (not moved), the label's time every 15 s
      ticks[key] = { price: p, at: at, src: src, moved: at }; changed();
    }

    // ---------------------------------------------------------------- coins: one socket, REST while it is down
    function streamOn() { return !!ws && ws.readyState === 1 && now() - wsAt < 90000; }
    function connect() {
      if (stopped || hidden || ws || !coins.length || !WSock) return;
      var sock; try { sock = new WSock(WS_URL + coins.map(function (c) { return c.toLowerCase() + '@miniTicker'; }).join('/')); } catch (e) { schedulePoll(0); return; }
      ws = sock;
      sock.onopen = function () { wsBack = 0; wsAt = now(); };
      sock.onmessage = function (m) {
        var d; try { d = JSON.parse(m.data); d = d && d.data ? d.data : d; } catch (e) { return; }
        if (!d || typeof d.s !== 'string' || coins.indexOf(d.s.toUpperCase()) < 0) return;
        wsAt = now(); tick('CRYPTO/' + d.s.toUpperCase(), d.c, now(), 'binance'); needOpen(d.s.toUpperCase());
      };
      sock.onerror = function () { try { sock.close(); } catch (e) { /* closed */ } };
      sock.onclose = function () {
        if (ws !== sock) return; ws = null;
        if (stopped || hidden) return;
        wsBack = Math.min(wsBack + 1, 6); wsTimer = T.set(function () { wsTimer = null; connect(); }, 3000 * wsBack);
        if (pollTimer) { T.clear(pollTimer); pollTimer = null; }
        schedulePoll(0);                                   // the REST price at once, then every 30 s while the socket is down
      };
      schedulePoll(POLL_AFTER);                            // a socket that opens but stays silent: REST after 30 s
    }
    function schedulePoll(delay) {                         // REST only while the socket is down or silent
      if (pollTimer || stopped || hidden || !coins.length) return;
      pollTimer = T.set(function () {
        pollTimer = null; if (stopped || hidden) return;
        if (!streamOn()) pollOnce();
        schedulePoll(POLL_EVERY);
      }, delay);
    }
    // the coin's daily open (Binance's UTC daily kline): the base of its live day change, so the change never mixes Binance
    // USDT with Coinbase's US$ open; asked again when the UTC day turns (at most once a minute per coin)
    function utcDay(ms) { return new Date(ms).toISOString().slice(0, 10); }
    function needOpen(c) {
      var day = utcDay(now()); if ((opens[c] && opens[c].day === day) || !fetchFn || hidden || stopped) return;
      if (openAsk[c] && now() - openAsk[c] < 60000) return; openAsk[c] = now();
      fetchFn(KLINE_URL + c, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (k) {
        var x = Array.isArray(k) && Array.isArray(k[0]) ? k[0] : null, o = x && priceText(x[1]);
        if (x && o && num(o)) { opens[c] = { open: o, day: utcDay(Number(x[0])) }; changed(); }
      }).catch(function () { /* no base: the live price shows with no day change */ });
    }
    function pollOnce() {
      if (!fetchFn) return;
      coins.forEach(function (c) {
        fetchFn(REST_URL + c, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
          if (d && d.symbol === c) { tick('CRYPTO/' + c, d.price, now(), 'binance'); needOpen(c); }
        }).catch(function () { /* the stored price stays */ });
      });
    }

    // ---------------------------------------------------------------- gold: once a minute, while it trades
    function goldOpen() { try { return !F || !cal ? true : F.marketState(cal, 'GOLD', now()).state === 'OPEN'; } catch (e) { return true; } }
    function goldOnce() {
      if (!fetchFn || stopped || hidden || !gold) return;
      if (goldOpen()) {
        fetchFn(GOLD_URL, { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
          if (!d || !num(d.price)) return;
          var at = Date.parse(d.updatedAt); if (!isFinite(at) || at > now() + 60000) at = now();
          if (now() - at <= GOLD_FRESH) tick('GOLD/XAU', d.price, at, 'goldapi');
        }).catch(function () { /* the stored price stays */ });
      }
      goldTimer = T.set(function () { goldTimer = null; goldOnce(); }, GOLD_EVERY);
    }

    function halt() {
      [wsTimer, pollTimer, goldTimer, paintTimer].forEach(function (t) { if (t) T.clear(t); });
      wsTimer = pollTimer = goldTimer = paintTimer = null;
      if (ws) { var s = ws; ws = null; try { s.close(); } catch (e) { /* closed */ } }
    }
    function run() { if (stopped || hidden) return; if (coins.length) connect(); if (gold && !goldTimer) goldOnce(); }
    function onVis() { var h = !visible(); if (h === hidden) return; hidden = h; if (hidden) halt(); else { run(); changed(); } }
    if (doc && doc.addEventListener) doc.addEventListener('visibilitychange', onVis);
    hidden = !visible();

    return {
      // the instruments to follow: [{ market, symbol }] (holdings and the watchlist); only coins and gold are live
      follow: function (list) {
        var c = [], gd = false;
        (list || []).forEach(function (x) {
          if (!x) return;
          if (x.market === 'CRYPTO') { var p = pairOf(x.symbol); if (p && c.indexOf(p) < 0) c.push(p); }
          if (x.market === 'GOLD') gd = true;
        });
        c.sort();
        var same = c.join() === coins.join() && gd === gold;
        if (same) return this;
        halt(); coins = c; gold = gd; run();
        return this;
      },
      // the stored rows with a fresh live price in place of the stored one (a new object; the input is never changed);
      // a followed symbol with no stored row gets one (no previous close: no day change)
      overlay: function (prices, list) {
        var t = now(), out = (prices || []).map(function (p) { return live(p, t) || p; });
        (list || []).forEach(function (x) {
          if (!x || (x.market !== 'CRYPTO' && x.market !== 'GOLD')) return;
          if (out.some(function (p) { return p.market === x.market && p.symbol === x.symbol; })) return;
          var r = live({ market: x.market, symbol: x.symbol, price: null, prev_close: null, currency: 'USD', unit: x.market === 'GOLD' ? 'oz' : 'unit', status: 'ok' }, t);
          if (r) out.push(r);
        });
        return out;
      },
      price: function (market, symbol) { var k = keyOf(market, symbol), x = k && ticks[k]; return x && fresh(x, market, now()) ? { price: x.price, at: x.at, source: NAMES[x.src] } : null; },
      state: function () { return { coins: !coins.length ? 'off' : streamOn() ? 'stream' : 'polling', gold: !gold ? 'off' : goldOpen() ? 'on' : 'closed', hidden: hidden }; },
      stop: function () { stopped = true; halt(); if (doc && doc.removeEventListener) doc.removeEventListener('visibilitychange', onVis); },
    };

    function keyOf(market, symbol) { return market === 'CRYPTO' ? (pairOf(symbol) ? 'CRYPTO/' + pairOf(symbol) : null) : market === 'GOLD' ? 'GOLD/XAU' : null; }
    function fresh(x, market, t) { return t - x.at <= (market === 'GOLD' ? GOLD_FRESH : COIN_FRESH) && (market !== 'GOLD' || (goldOpen() && t - x.moved < GOLD_FROZEN)); }
    function live(p, t) {
      if (!p || (p.market !== 'CRYPTO' && p.market !== 'GOLD')) return null;
      if (p.market === 'CRYPTO' && coins.indexOf(pairOf(p.symbol)) < 0) return null;
      if (p.market === 'GOLD' && !gold) return null;
      if (p.market === 'GOLD' && p.unit && p.unit !== 'oz') return null;      // gold-api is US$ per troy oz
      if (p.currency && p.currency !== 'USD') return null;
      var k = keyOf(p.market, p.symbol), x = k && ticks[k];
      if (!x || !fresh(x, p.market, t)) return null;
      // gold: the same price the job stored, and the job's time for it (when it last moved) already frozenMin old: not live
      if (p.market === 'GOLD' && p.price != null && p.as_of && Number(p.price) === Number(x.price) && t - Date.parse(p.as_of) >= GOLD_FROZEN) return null;
      var r = {}; for (var f in p) r[f] = p[f];
      r.price = x.price; r.as_of = new Date(x.at).toISOString(); r.delayed_by = 0; r.status = 'ok';
      r.live = true; r.live_source = NAMES[x.src]; r.stored = { price: p.price, as_of: p.as_of, source: p.source, prev_close: p.prev_close };
      // the day change's base must belong to the live price's own day; otherwise none ("waiting for today's base")
      if (p.market === 'CRYPTO') {                 // Binance's own daily open (00:00 UTC = 08:00 SGT), never Coinbase's
        var o = opens[pairOf(p.symbol)];
        r.prev_close = o && o.day === new Date(x.at).toISOString().slice(0, 10) ? o.open : null; r.base = 'binance-open';
      } else {                                     // gold: the job's base is for its stored price's trade date; a new day waits
        var same = F && cal && p.as_of ? F.priceDate(cal, 'GOLD', p.as_of) === F.priceDate(cal, 'GOLD', r.as_of) : false;
        r.prev_close = same ? p.prev_close : null; r.base = 'bar';
      }
      r.base_wait = r.prev_close == null;
      return r;
    }
  }

  // The words for a price row: "Live · 14:20:05" (SGT) for a live one, with its source; null for a stored one (the page
  // keeps its own words: "as of 14:00 SGT", "last close Thu 10 Dec").
  function label(row, lang) {
    if (!row || !row.live) return null;
    var at = Date.parse(row.as_of), t = isFinite(at) ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(at)) : '';
    return lang === 'zh' ? '实时 · ' + t + ' SGT · ' + (row.live_source || '') : 'Live · ' + t + ' SGT · ' + (row.live_source || '');
  }

  // The day change's base in words, for any price row (live or stored): "since 08:00 SGT (Binance daily open)", "vs Tue 15 Dec
  // close", "vs Tue 15 Dec reference rate" for FX; gold: "since 08:00 SGT" (its base is the close of the bar of the trading day
  // before, a UTC day: 00:00 UTC = 08:00 SGT), and after a weekend or a gold holiday "since Fri 18 Dec close" (that bar ends after
  // the market shut); or "waiting for today's base". cal: data/invest-markets.json; F: InvestFigures. The base date is the
  // trading day before the price's own date.
  function baseWords(row, cal, F, lang) {
    var zh = lang === 'zh';
    if (!row || !row.as_of) return '';
    if (row.prev_close == null || row.prev_close === '') return row.base_wait ? (zh ? '等待今日基准' : 'waiting for today\'s base') : '';
    var m = row.market, mk = cal && cal.markets && cal.markets[m];
    if (m === 'CRYPTO') return row.live ? (zh ? '自 08:00 SGT（币安日开盘）' : 'since 08:00 SGT (Binance daily open)') : (zh ? '自 08:00 SGT（Coinbase 日开盘）' : 'since 08:00 SGT (Coinbase daily open)');
    var d = F && cal ? F.priceDate(cal, m, row.as_of) : null; if (!d) return '';
    var t = Date.parse(d + 'T12:00:00Z') - 864e5;
    // FX: the reference rate before is the ECB's previous TARGET day, so after 25-26 Dec or 1 Jan it is 24 Dec or 31 Dec, never
    // the holiday itself (data investigation 2026-12-28, fix 3: "vs Fri 25 Dec reference rate" on 28 Dec was wrong)
    var fxDay = function (x, wd) { return Feed && Feed.targetDay ? Feed.targetDay(x) : wd !== 0 && wd !== 6; };
    for (var i = 0; i < 15; i++) { var x = new Date(t).toISOString().slice(0, 10), wd = new Date(t).getUTCDay(); if (m === 'FX' ? fxDay(x, wd) : wd !== 0 && wd !== 6 && !(mk && mk.closed && mk.closed[x])) break; t -= 864e5; }
    var day = new Intl.DateTimeFormat(zh ? 'zh-CN' : 'en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(t));
    if (m === 'GOLD') return Date.parse(d + 'T12:00:00Z') - t === 864e5 ? (zh ? '自 08:00 SGT' : 'since 08:00 SGT') : (zh ? '自 ' + day + ' 收盘' : 'since ' + day + ' close');
    if (m === 'FX') return zh ? '对比 ' + day + ' 参考汇率' : 'vs ' + day + ' reference rate';
    return zh ? '对比 ' + day + ' 收盘' : 'vs ' + day + ' close';
  }

  return { create: create, label: label, baseWords: baseWords, pairOf: pairOf, URLS: { ws: WS_URL, rest: REST_URL, kline: KLINE_URL, gold: GOLD_URL }, NAMES: NAMES };
});

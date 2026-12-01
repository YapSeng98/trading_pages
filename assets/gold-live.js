// One live gold price for the daily, news, risk and home pages, worked out the way report.html does it:
// - ticks: Binance PAXG/USDT over a WebSocket (every trade and best-quote change), which trades about $10-15 above
//   spot gold;
// - the gap to spot: spot's last ~20 finished one-minute closes (Dukascopy, bid, through assets/xau-feed.js) matched
//   minute by minute with PAXG's one-minute closes, middle value taken; measured again every 15 minutes;
// - fallback, when the spot minutes cannot be read: the gap at the state file's last spot close (that 15-minute candle's
//   spot close against PAXG's close of the same 15 minutes); api.gold-api.com only where it agrees with that gap within
//   $6, or, with no state file, where PAXG's premium normally lies (it stood $45 above spot on 2026-12-01, and its gap
//   used to be taken whenever it was under $80);
// - while gold is shut (Friday 17:00 to Sunday 18:00 New York) PAXG keeps trading: the price is then spot's last close.
// Pages listen with GoldLive.on(function (p) { p.price, p.at, p.how ("spot" | "state" | "gold-api" | "closed"), p.closed }).
(function () {
  "use strict";
  if (window.GoldLive) return;
  // Inside the gold page (report.html shows daily, news and risk in frames) the page already has the live price: read
  // it every 2 seconds instead of opening another price stream and calibrating again.
  var host = null; try { if (window.parent !== window && window.parent.location.origin === location.origin && window.parent.MarketLive) host = window.parent.MarketLive; } catch (e) { host = null; }
  if (host) {
    var hs = [], hl = null;
    var pull = function () { var p = null; try { p = host.now(); } catch (e) {} if (!p || (hl && p.price === hl.price && p.how === hl.how)) return; hl = p; hs.forEach(function (f) { try { f(p); } catch (e) {} }); };
    window.GoldLive = { on: function (f) { hs.push(f); if (hl) try { f(hl); } catch (e) {} }, now: function () { return hl; } };
    pull(); setInterval(pull, 2000);
    return;
  }
  var BIN1M = "https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=1m&limit=30";
  var WSURL = "wss://data-stream.binance.vision/stream?streams=paxgusdt@aggTrade/paxgusdt@bookTicker";
  var S = { raw: null, gap: null, gapAt: 0, spot: null, spotAt: 0, last: null, closedPx: null }, subs = [], emitT = null, ws = null, back = 0;
  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function feed() { return window.XauFeed || null; }
  function shut() { var F = feed(); return F ? F.closed(Date.now() / 1000) : false; }
  function current() {
    if (shut()) { var c = num(S.closedPx) !== null ? S.closedPx : S.spot; return c === null ? null : { price: c, at: Date.now(), how: "closed", closed: true }; }
    if (num(S.raw) !== null && num(S.gap) !== null && Date.now() - S.gapAt < 40 * 60000) return { price: Math.round((S.raw + S.gap) * 100) / 100, at: Date.now(), how: S.gapHow, closed: false };
    if (num(S.spot) !== null && S.spotOk) return { price: S.spot, at: S.spotAt, how: "gold-api", closed: false };   // only a quote that agreed with PAXG
    return null;
  }
  function emit() {
    if (emitT) return;
    emitT = setTimeout(function () { emitT = null; var p = current(); if (!p) return; S.last = p; subs.forEach(function (f) { try { f(p); } catch (e) {} }); }, 1000);   // at most once a second
  }
  function goldApi() {
    return fetch("https://api.gold-api.com/price/XAU", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      if (d && num(d.price) !== null && d.price > 0) { S.spot = d.price; S.spotAt = Date.now(); }
    }).catch(function () {});
  }
  // the gap at the state file's last spot close: that 15-minute candle's spot close (priceTime is its close) against
  // PAXG's close of the same 15 minutes on Binance; also the last spot close while the minutes cannot be read
  function anchor() {
    if (S.anchor && Date.now() - S.anchor.at < 8 * 3600000) return Promise.resolve(S.anchor);
    return fetch("data/xau-state.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (st) {
      if (!st || num(st.price) === null) return null;
      var m = String(st.priceTime || "").match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); if (!m) return null;
      var end = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]);
      if (num(S.closedPx) === null) S.closedPx = st.price;
      if (Date.now() - end > 8 * 3600000) return null;
      return fetch("https://data-api.binance.vision/api/v3/klines?symbol=PAXGUSDT&interval=15m&startTime=" + (end - 900000) + "&limit=1", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (k) {
        if (!k || !k[0] || k[0][0] !== end - 900000) return null;
        var g = st.price - parseFloat(k[0][4]); if (!isFinite(g) || Math.abs(g) > 80) return null;
        S.anchor = { gap: g, at: end }; return S.anchor;
      });
    }).catch(function () { return null; });
  }
  function tickOnce() { return fetch("https://data-api.binance.vision/api/v3/ticker/price?symbol=PAXGUSDT", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) { var p = d && parseFloat(d.price); if (isFinite(p) && p > 0) S.raw = p; }).catch(function () {}); }
  // the gap, from matched minutes; when spot minutes are not available, from gold-api (rough)
  function calibrate() {
    var F = feed();
    var spotMin = F && F.minutes ? F.minutes(20).catch(function () { return null; }) : Promise.resolve(null);
    return Promise.all([spotMin, fetch(BIN1M, { cache: "no-store" }).then(function (r) { return r.json(); }).catch(function () { return null; })]).then(function (r) {
      var rows = r[0], k = r[1];
      if (rows && rows.length) S.closedPx = rows[rows.length - 1][4];
      if (rows && rows.length >= 5 && k && k.length) {
        var px = {}, now = Date.now(); k.forEach(function (x) { if (x[6] < now) px[Math.round(x[0] / 1000)] = parseFloat(x[4]); });
        var d = rows.filter(function (q) { return isFinite(px[q[0]]); }).map(function (q) { return q[4] - px[q[0]]; }).sort(function (a, b) { return a - b; });
        if (d.length >= 5 && Math.abs(d[Math.floor(d.length / 2)]) < 80) { S.gap = d[Math.floor(d.length / 2)]; S.gapAt = Date.now(); S.gapHow = "spot"; return; }
      }
      return Promise.all([anchor(), goldApi(), tickOnce()]).then(function (r) {
        var a = r[0], api = num(S.spot) !== null && num(S.raw) !== null ? S.spot - S.raw : null;
        S.spotOk = api !== null && Math.abs(api) < 80 && (a ? Math.abs(api - a.gap) <= 6 : api >= -40 && api <= 15);
        if (S.spotOk) { S.gap = api; S.gapAt = Date.now(); S.gapHow = "gold-api"; }
        else if (a) { S.gap = a.gap; S.gapAt = Date.now(); S.gapHow = "state"; }
      });
    }).then(emit);
  }
  function connect() {
    if (!("WebSocket" in window) || ws) return;
    var w; try { w = new WebSocket(WSURL); } catch (e) { return; }
    ws = w;
    w.onopen = function () { back = 0; };
    w.onmessage = function (m) {
      var d; try { d = JSON.parse(m.data).data; } catch (e) { return; }
      var p = d && d.p ? parseFloat(d.p) : d && d.b && d.a ? (parseFloat(d.b) + parseFloat(d.a)) / 2 : NaN;
      if (!isFinite(p) || p <= 0 || p === S.raw) return;
      S.raw = p; if (!shut()) emit();
    };
    w.onerror = function () { try { w.close(); } catch (e) {} };
    w.onclose = function () { if (ws === w) ws = null; back = Math.min(back + 1, 6); setTimeout(connect, 3000 * back); };
  }
  window.GoldLive = {
    on: function (f) { subs.push(f); if (S.last) try { f(S.last); } catch (e) {} },
    now: function () { return current(); }
  };
  tickOnce().then(calibrate);                                                   // nothing is shown before a checked gap: gold-api's raw quote was once $45 off
  connect();
  setInterval(function () { if (document.visibilityState === "visible") calibrate(); }, 15 * 60000);
  setInterval(function () { if (document.visibilityState === "visible" && !(ws && ws.readyState === 1)) tickOnce().then(emit); }, 30000);   // no socket: poll
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && Date.now() - S.gapAt > 15 * 60000) calibrate(); });
})();

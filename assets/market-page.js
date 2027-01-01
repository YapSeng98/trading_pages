// The page script of report.html (gold) and btc.html (Bitcoin). Everything that differs between the two comes from
// window.MARKET, set in the page before this file loads; the defaults are gold's.
(function(){
  "use strict";
  var EN = window.LANG === "en", tx = function (zh, en) { return EN ? en : zh; };    // the page's language (assets/i18n.js)
  var M = Object.assign({
    id: "xau", ls: "xau4h.", sym: "XAUUSD", name: tx("黄金", "Gold"), contract: 100, unit: tx("盎司", "oz"), weekend: true, calibrate: true,
    unitShort: tx("盎司", "oz"), moveWord: tx("金价", "gold"), moves: [1, 10], pxDec: 2,                // the lot table: what 0.01 lot makes on these moves
    spotUrl: "https://api.gold-api.com/price/XAU", tick: "PAXGUSDT", ws: "paxgusdt",
    state: "data/xau-state.json", signals: "data/xau-signals.json", news: "data/news.json", scenarios: "data/xau-scenarios.json",
    srcSpot: tx("数据：现货金 XAU/USD", "Data: spot gold XAU/USD"), srcBackup: tx("备用数据：PAXG 代币", "Backup data: PAXG token"),
    basisSpot: tx("现货金 XAU/USD，Dukascopy 买价，纽约 17:00 换日", "spot gold XAU/USD, Dukascopy bid, day rolls at 17:00 New York"), basisBackup: tx("PAXG 代币行情校准到现货（备用数据源）", "PAXG token prices matched to spot (backup feed)"),
    calEmpty: tx("本周剩下的时间里，日历上没有会明显影响金价的美国数据。", "For the rest of this week the calendar has no US release likely to move gold."), newsWord: tx("影响金价的消息", "news moving gold"), overlapTip: tx("伦敦与纽约重叠：通常是黄金波动最大的时段", "London and New York overlap: usually gold's busiest hours"),
    closedText: tx("黄金休市中，开盘后再看", "Gold market closed; look again after the open"),
    askIntro: "I trade XAUUSD (spot gold) on MT5 and live in Singapore.",
    askReplay: "A replay on 2011-2026 spot gold found an edge only when all five agree; buying dips, tight stops and trading against the big three lost money.",
    liveData: "spot XAU/USD, broker-style candles, day starts 17:00 New York", liveDataBackup: "backup feed: PAXG token moved onto spot, may differ from spot",
    // each market has its own chime, so an alert can be told apart by ear: gold rises in three notes
    chime: { wave: "triangle", notes: [[0, 784], [0.2, 1046], [0.4, 1318]] },
    gloss: {}
  }, window.MARKET || {});
  var Feed = M.feed || window.XauFeed;
  var P = XauPlan, fmt = P.fmt, num = P.num;
  var NS = "http://www.w3.org/2000/svg";
  var CHART_BARS = { W: 0, D: 120, "4H": 120, "1H": 120, "15M": 96 };
  var CHART_TFS = ["D", "4H", "1H", "15M"];
  var ZONE_TFS = { D: ["D", "W"], "4H": ["4H", "D"], "1H": ["1H", "4H"], "15M": ["1H", "4H"] };
  var FIELDS = ["entry", "stop", "tp1", "tp2"];
  var FIELD_ZH = EN ? { entry: "entry", stop: "stop", tp1: "target 1", tp2: "target 2" } : { entry: "入场价", stop: "止损价", tp1: "目标 1", tp2: "目标 2" };
  var NEWS_MANUAL = { id: "news", label: tx("避开重大数据", "Stay clear of big releases"), detail: tx("数据公布前 30 分钟不开新仓，公布后等 15–30 分钟再进", "No new trade in the 30 minutes before a release; wait 15–30 minutes after it") };
  var STREAK = { id: "streak", label: tx("今天没有连亏两单", "Not two losses in a row today"), detail: tx("连亏两单就停手，不做报复性交易", "Two losses in a row and stop; no revenge trades") };
  // sessions run on each market's own clock, so daylight saving is handled by the time zone
  var MKTS = [
    { zh: tx("亚洲盘", "Asia"), tz: "Asia/Tokyo", open: 9, close: 17 },
    { zh: tx("伦敦盘", "London"), tz: "Europe/London", open: 8, close: 17 },
    { zh: tx("纽约盘", "New York"), tz: "America/New_York", open: 8, close: 17 }
  ];
  var GLOSS = EN ? {
    score: ["Score", "The five timeframes' directions added up with weights: weekly and daily 3 points each, 4-hour 2, 1-hour and 15-min 1 each. Up counts plus, down minus, from −10 to +10. The nearer the ends, the more the timeframes agree."],
    structure: ["Direction (structure)", "Price making higher highs and higher lows is up; lower highs and lower lows is down. Every timeframe's direction on this page follows that rule."],
    bos: ["Breaks: BOS and CHoCH", "A BOS breaks another prior high or low in the same direction: the trend goes on. A CHoCH is the first break the other way: the first sign it may turn. This is how each timeframe's direction flips here: an up structure is higher highs (HH) and higher lows (HL); a close below the latest HL, making the first lower low (LL), turns it down. A down structure is LH and LL; a close above the latest LH, making an HH, turns it up."],
    fvg: ["Gap (FVG)", "Price moved so fast that three candles left a stretch with no overlap. Price often reacts on coming back to it, and it is often used as an entry zone; in the replay it added no edge, so it is reference only here."],
    zone: ["Premium and discount", "Take the latest swing from low to high as a range: the upper half is premium (dear), the lower half discount (cheap). The usual advice is buy cheap, sell dear; but in the gold replay, entering with the trend in the dear half did better, so this page does not make it an entry condition."],
    atr: ["Average range (ATR)", "How many dollars each recent candle moved on average. A stop much closer than that can be hit by normal movement. In the replay, stops beyond 3 × the 1-hour ATR showed an edge; 1.5 × or less did not."],
    r: ["R: the risk multiple", "The stop distance is 1R. A 2R target means making twice what you could lose. At 2:1, winning more than a third of the time is enough not to lose. This rule wins only about four times in ten; it relies on winners running far."],
    trail: ["Trailing stop", "Once price moves your way, move the stop the same way, never back. This page's way: keep the stop 2R behind the best price since entry, moving it once a day. The further it runs, the more profit is locked in."],
    lots: ["How lots work", "One lot of gold is usually 100 oz: each $1 move makes or loses $100 on 1 lot, $1 on 0.01 lot. Lots = money you accept to lose ÷ (stop distance × 100)."],
    basis: ["Where the data comes from", "Candles are spot gold (XAU/USD) from Dukascopy's public chart data, with the day rolling at 17:00 New York like most MT5 daily charts. The ticking price is the PAXG token's trade stream on Binance, matched to spot by their live difference. When the spot feed cannot be reached, the whole page switches to PAXG and says so at the top: levels may then differ from your platform by a few dollars."],
    rsi: ["Strength (RSI)", "A momentum reading from 0 to 100. Above 70 is hot, below 30 cold, around 50 balanced."],
    ema: ["Moving averages (EMA)", "The average price of the last 20, 50 and 200 candles. Price above all three, stacked top to bottom, is a bullish stack; the reverse is bearish."],
    liq: ["Liquidity: equal highs and lows", "Several highs or lows at almost the same price usually have many stop orders sitting there. Price often sweeps them first, then turns."]
  } : {
    score: ["综合评分", "把五个周期的方向加权相加：周线、日线各 3 分，4 小时 2 分，1 小时和 15 分钟各 1 分。向上记正、向下记负，范围 −10 到 +10。越靠两端，各周期方向越一致。"],
    structure: ["方向（结构）", "价格不断创出更高的高点和低点，就是向上；不断创出更低的高点和低点，就是向下。本页每个周期的方向都按这条规则判断。"],
    bos: ["突破：BOS 与 CHoCH", "BOS 是顺着原方向又破了一个前高或前低，说明趋势延续。CHoCH 是第一次朝反方向突破，是可能转向的第一个信号。本页每个周期的「方向」就是这样翻转的：向上的结构是更高的高点（HH）和更高的低点（HL），收盘跌破最近的 HL、走出第一个更低的低点（LL），就转向下；向下的结构是 LH 和 LL，收盘站上最近的 LH、走出 HH，就转向上。"],
    fvg: ["缺口（FVG）", "价格走得太急，三根 K 线中间留下一段没有成交重叠的空档。价格回到这里时常有反应，常被用来当入场区；回放里它没有带来额外优势，这里只作参考。"],
    zone: ["偏贵区和偏便宜区", "把最近一段行情从低点到高点当成一个区间：上半部算偏贵（溢价），下半部算偏便宜（折价）。常见的说法是买在偏便宜、卖在偏贵；但在黄金的回放里，顺势时在偏贵的一半进场反而更好，所以这页不把它当入场条件。"],
    atr: ["平均波幅（ATR）", "最近每根 K 线平均波动多少美元。止损如果比它近很多，正常的波动就可能把你扫出去。回放里，止损放在 3 倍 1 小时波幅之外才显出优势，1.5 倍以内没有。"],
    r: ["R：风险倍数", "把止损距离当成 1R。目标 2R 的意思是：赚到的会是可能亏掉的 2 倍。赚赔比有 2:1，胜率只要超过三分之一就不亏。这套规则的胜率只有四成左右，靠的是赢的单子走得远。"],
    trail: ["跟踪止损", "价格朝你的方向走了以后，把止损跟着往有利方向挪，但绝不往回挪。这页的做法：止损保持在「入场以来最好的价格」后面 2R 的位置，每天挪一次就够。走得越远，锁住的利润越多。"],
    lots: ["手数怎么算", "黄金 1 手通常是 100 盎司：价格每动 1 美元，1 手赚或亏 100 美元，0.01 手就是 1 美元。手数 = 愿意亏的钱 ÷（止损距离 × 100）。"],
    basis: ["数据从哪来", "K 线是现货金（XAU/USD），来自 Dukascopy 的公开图表数据，按纽约 17:00 换日，和多数 MT5 平台的日线一致。跳动的现价用 Binance 上 PAXG 代币的成交推送，再按它和现货的实时差值校准。现货数据连不上时，整页会改用 PAXG 行情并在上方提示：那时价位可能和你的平台差几美元。"],
    rsi: ["强弱（RSI）", "0 到 100 的动能读数。70 以上偏热，30 以下偏冷，50 上下代表多空大致均衡。"],
    ema: ["均线（EMA）", "最近 20、50、200 根 K 线的平均价。价格和三条线从上到下依次排开叫多头排列，反过来叫空头排列。"],
    liq: ["流动性：等高和等低", "几个高点或低点几乎一样高，那里通常堆着很多止损单。价格常常先去扫一下那里，再反向走。"]
  };

  Object.keys(M.gloss).forEach(function (k) { GLOSS[k] = M.gloss[k]; });
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(M.ls + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(M.ls + k, JSON.stringify(v)); } catch (e) {} }
  };
  var S = {
    E: null, feed: null, live: null, raw: null, spot: null, spotAt: 0, gap: 0, gapOk: false, busy: false, pos: LS.get("pos", null), posForm: null, srv: null, lastRun: 0, lastTry: 0, lastQ: 0, lastShown: null, proof: null, rec: null, mins: [], tHi: null, tLo: null,
    tf: LS.get("tf", "4H"), cmode: LS.get("cmode", "simple"), tab: LS.get("tab", "levels"),
    plan: LS.get("plan", null) || { side: "long", entry: null, stop: null, tp1: null, tp2: null, note: "" },
    acct: LS.get("acct", null) || { balance: null, riskPct: 0.5, contract: M.contract, lotStep: 0.01, spread: 0 },
    manual: LS.get("manual", {}), saved: LS.get("saved", []), armed: null, openLevel: null, daily: [], hadPlan: LS.get("plan", null) !== null,
    events: [], hasAi: false, vLevel: null, overLadder: false
  };
  if (CHART_TFS.indexOf(S.tf) < 0) S.tf = "4H";
  // A plan left over from the first version was made with token prices and rules the replay did not support.
  // Move it to the saved list once, so the chart is not showing its lines next to a different answer.
  if (LS.get("ver", 1) < 2) {
    LS.set("ver", 2);
    if (typeof S.plan.entry === "number" && typeof S.plan.stop === "number") {
      S.saved.unshift({ side: S.plan.side, entry: S.plan.entry, stop: S.plan.stop, tp1: S.plan.tp1, tp2: S.plan.tp2, note: tx("旧版页面留下的方案", "Plan left by the old page") + (S.plan.note ? tx("：", ": ") + S.plan.note : ""), lots: null, when: tx("升级前", "before the update"), basis: tx("旧版（PAXG 报价、旧规则）", "old (PAXG prices, old rule)"), status: tx("已取消", "cancelled") });
      S.saved = S.saved.slice(0, 20); LS.set("saved", S.saved);
    }
    S.plan = { side: "long", entry: null, stop: null, tp1: null, tp2: null, note: "" }; LS.set("plan", S.plan);
  }

  function $(id) { return document.getElementById(id); }
  function all(sel) { return [].slice.call(document.querySelectorAll(sel)); }
  function clear(e) { while (e.firstChild) e.removeChild(e.firstChild); return e; }
  function h(tag, attrs, kids) {
    var e = document.createElement(tag), k;
    for (k in (attrs || {})) {
      var v = attrs[k]; if (v === null || v === undefined || v === false) continue;
      if (k === "class") e.className = v; else if (k === "text") e.textContent = v;
      else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), v); else e.setAttribute(k, v === true ? "" : v);
    }
    (kids || []).forEach(function (c) { if (c === null || c === undefined || c === false) return; e.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return e;
  }
  function sv(name, attrs, parent) { var e = document.createElementNS(NS, name); for (var a in attrs) e.setAttribute(a, attrs[a]); if (parent) parent.appendChild(e); return e; }
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(function () { t.classList.remove("show"); }, 1800); }
  function mark(ok) { return h("span", { class: "ck " + (ok === true ? "ok" : ok === false ? "no" : "na"), text: ok === true ? "✓" : ok === false ? "✕" : "–", "aria-label": ok === true ? tx("满足", "met") : ok === false ? tx("不满足", "not met") : tx("暂不适用", "not applicable yet") }); }

  // ---------- price basis ----------
  // Everything the engine returns is already a spot price. Only the tick stream is PAXG: each tick is moved onto
  // spot by the gap between the two (S.gap), which is measured again whenever a fresh spot quote arrives.
  function sh(p) { return num(p); }
  function unsh(p) { return num(p); }
  // Shut at the weekend, and on a holiday once the spot feed has had no candle for 45 minutes (2027-01-01: on New Year's
  // Day the page went on naming closing times for candles that were not being made).
  function quietNow() {
    if (!Feed.holiday || !S.feed || S.feed.source !== "spot" || !Feed.holiday(Date.now() / 1000)) return false;
    var k = S.feed.K["15M"], l = k && k[k.length - 1]; return !!l && Date.now() - l[0] > 3600000;
  }
  function marketOpen() { return !Feed.closed(Date.now() / 1000) && !quietNow(); }
  // a verdict tag the data file wrote in Chinese, restated in English (as daily-live.js does)
  function tagEn(t) { return !EN ? t : String(t || "").replace("休市中 · ", "Market closed · ").replace("仅观察 · ", "Watch only · ").replace("可以顺势做空", "Go short with the trend").replace("可以顺势做多", "Go long with the trend")
    .replace("等小周期转多", "Waiting for the small timeframes to turn up").replace("等小周期转空", "Waiting for the small timeframes to turn down").replace(/回调中 · 大方向向上/, "Pullback · big trend up").replace(/反弹中 · 大方向向下/, "Bounce · big trend down").replace("先观望", "Wait"); }
  // When gold opens again: the first quarter-hour Feed.closed lets through (Sunday 18:00 New York, which is Monday
  // 07:00 SGT in winter and 06:00 SGT in summer), as words: "周一 07:00 SGT（还有 15 小时 10 分）".
  function nextOpen() { if (quietNow()) return Feed.reopen(Date.now() / 1000) * 1000; var t = Math.ceil(Date.now() / 900000) * 900; for (var i = 0; i < 700 && Feed.closed(t); i++) t += 900; return t * 1000; }
  function openWords() {
    var t = nextOpen(), wd = new Date(t + 8 * 3600000).getUTCDay();
    return EN ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][wd] + " " + sgt(t, "t") + " SGT (in " + left(t - Date.now()) + ")"
      : ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][wd] + " " + sgt(t, "t") + " SGT（还有 " + left(t - Date.now()) + "）";
  }
  function basisName() { return S.feed && S.feed.source === "paxg" ? M.basisBackup : M.basisSpot; }
  function calibrate() {
    if (!M.calibrate) { S.gap = 0; S.gapOk = true; setLive(); return; }
    if (S.basisAt && Date.now() - S.basisAt < 20 * 60000) return;              // the minute-by-minute calibration below is better
    if (num(S.raw) === null || !marketOpen()) return;
    // Until that is in: gold-api's quote, but only when it agrees within $6 with the gap measured at the state file's
    // last spot close (S.anchor), or, without that, when it lies where PAXG's premium normally does (from PAXG $15 below
    // spot to $40 above; it was $10-15 above in October and $5 below on 2026-12-01). On 2026-12-01 gold-api stood $45 above spot, and taking its gap put the page's price $45 too high.
    var api = num(S.spot) !== null && Date.now() - S.spotAt <= 3 * 60000 ? S.spot - S.raw : null, a = S.anchor && Date.now() - S.anchor.at < 8 * 3600000 ? S.anchor.gap : null, g = null;
    if (api !== null && Math.abs(api) <= 80 && (a !== null ? Math.abs(api - a) <= 6 : api >= -40 && api <= 15)) { g = api; S.gapSrc = "api"; }
    else if (a !== null) { g = a; S.gapSrc = "state"; }
    if (g === null) return;
    S.gap = Math.round(g * 100) / 100; S.gapOk = true; setLive();
  }
  // the gap at the state file's last spot close: that 15-minute candle's spot close against PAXG's close of the same
  // 15 minutes on Binance (the file's priceTime is the candle's close)
  function anchorGap(st) {
    if (!M.calibrate || !st || num(st.price) === null) return;
    var m = String(st.priceTime || "").match(/(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/); if (!m) return;
    var end = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]); if (Date.now() - end > 8 * 3600000) return;
    fetch("https://data-api.binance.vision/api/v3/klines?symbol=" + M.tick + "&interval=15m&startTime=" + (end - 900000) + "&limit=1", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (k) {
      if (!k || !k[0] || k[0][0] !== end - 900000) return;
      var g = st.price - parseFloat(k[0][4]); if (!isFinite(g) || Math.abs(g) > 80) return;
      S.anchor = { gap: g, at: end }; calibrate(); if (S.E) paintLive();
    }).catch(function () {});
  }
  // The gap between PAXG and spot, measured properly: the last ~20 finished one-minute closes of spot (Dukascopy, bid)
  // matched minute by minute with PAXG's one-minute closes on Binance, and the middle value taken. api.gold-api.com
  // moves only every 30 seconds and was found up to $2 off spot (2026-10-23), so it is only the fallback.
  function minuteBasis(rows) {
    if (!rows || rows.length < 5) return Promise.resolve(null);
    return fetch(BIN1M, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (k) {
      var px = {}, now = Date.now(); (k || []).forEach(function (x) { if (x[6] < now) px[Math.round(x[0] / 1000)] = parseFloat(x[4]); });
      var d = rows.filter(function (r) { return isFinite(px[r[0]]); }).map(function (r) { return r[4] - px[r[0]]; }).sort(function (a, b) { return a - b; });
      return d.length >= 5 ? { gap: d[Math.floor(d.length / 2)], n: d.length, spread: d[d.length - 1] - d[0] } : null;
    }).catch(function () { return null; });
  }
  var BIN1M = "https://data-api.binance.vision/api/v3/klines?symbol=" + M.tick + "&interval=1m&limit=30";
  // The live price: a calibrated tick while the market is open, else the close of the last finished candle.
  function setLive() {
    if (!S.E) return;
    var tick = marketOpen() && S.gapOk && num(S.raw) !== null;
    if (tick) S.live = Math.round((S.raw + S.gap) * 100) / 100;
    else if (num(S.live) === null || !marketOpen()) S.live = S.feed ? S.feed.price : S.E.price;
    S.E.price = S.live;
    // the high and low of live ticks only: the last close, shown until the first tick, is not part of the candle still
    // forming (after Monday's gap it would draw a wick back to Friday's close)
    if (tick) { S.tHi = S.tHi === null ? S.live : Math.max(S.tHi, S.live); S.tLo = S.tLo === null ? S.live : Math.min(S.tLo, S.live); }
  }
  // The candle still forming on a timeframe: the finished quarter-hours inside it, then the finished minutes after
  // those, then the live price. The engine never sees it (the answer is judged on closed candles only); it is drawn
  // so the chart reaches "now".
  function formingBar(tf) {
    if (!S.feed || !marketOpen() || num(S.live) === null) return null;
    var start = Feed.bucket(Date.now() / 1000, tf), K15 = S.feed.K["15M"] || [], o = null, hi = -Infinity, lo = Infinity, upto = start;
    var take = function (op, h2, l2) { if (o === null) o = op; if (h2 > hi) hi = h2; if (l2 < lo) lo = l2; };
    for (var i = 0; i < K15.length; i++) { var k = K15[i]; if (k[0] >= start * 1000) { take(k[1], k[2], k[3]); upto = (k[6] + 1) / 1000; } }
    S.mins.forEach(function (m) { if (m[0] >= upto) take(m[1], m[2], m[3]); });
    if (o === null) { var T = S.feed.K[tf] || [], lastC = T.length ? T[T.length - 1][4] : S.live; o = lastC; }   // nothing finished inside it yet: it opens where the last one closed
    take(o, Math.max(o, S.live, S.tHi === null ? S.live : S.tHi), Math.min(o, S.live, S.tLo === null ? S.live : S.tLo));
    return [start, o, hi, lo, S.live];
  }
  function r1(v) { return v === null ? null : Math.round(v * 10) / 10; }

  // ---------- time ----------
  var DTF = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  function parts(ms) { var p = {}; DTF.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; }); if (p.hour === "24") p.hour = "00"; return p; }
  function sgt(ms, mode) {
    var p = parts(ms);
    if (mode === "d") return p.month + "/" + p.day;
    if (mode === "t") return p.hour + ":" + p.minute;
    if (mode === "s") return p.hour + ":" + p.minute + ":" + p.second;
    if (mode === "full") return p.year + "-" + ("0" + p.month).slice(-2) + "-" + ("0" + p.day).slice(-2) + " " + p.hour + ":" + p.minute + " SGT";
    return p.month + "/" + p.day + " " + p.hour + ":" + p.minute;
  }
  function left(ms) { var m = Math.max(0, Math.round(ms / 60000)); if (m < 60) return m + tx(" 分钟", " min"); var hr = Math.floor(m / 60); if (hr < 48) return hr + tx(" 小时 ", " h ") + (m % 60) + tx(" 分", " min"); return Math.floor(hr / 24) + tx(" 天 ", " d ") + (hr % 24) + tx(" 小时", " h"); }
  var TODAY = sgt(Date.now(), "full").slice(0, 10);
  if (S.manual._d !== TODAY) S.manual = { _d: TODAY };                        // the self-confirmed ticks are for today only
  function ago(ms) { var m = Math.round((Date.now() - ms) / 60000); if (!isFinite(m)) return ""; if (m < 1) return tx("刚刚", "just now"); if (m < 60) return m + tx(" 分钟前", " min ago"); var hr = Math.round(m / 60); return hr < 48 ? hr + tx(" 小时前", " h ago") : Math.round(hr / 24) + tx(" 天前", " days ago"); }

  // ---------- term explainers ----------
  var popFor = null;
  function closePop() { $("pop").hidden = true; if (popFor) popFor.setAttribute("aria-expanded", "false"); popFor = null; }
  document.addEventListener("click", function (ev) {
    var b = ev.target.closest ? ev.target.closest(".q") : null, pop = $("pop");
    if (!b) { if (!ev.target.closest || !ev.target.closest("#pop")) closePop(); return; }
    ev.preventDefault(); ev.stopPropagation();
    if (popFor === b) { closePop(); return; }
    closePop();
    var g = GLOSS[b.getAttribute("data-g")]; if (!g) return;
    clear(pop); pop.appendChild(h("b", { text: g[0] })); pop.appendChild(document.createTextNode(g[1]));
    pop.hidden = false; popFor = b; b.setAttribute("aria-expanded", "true");
    var r = b.getBoundingClientRect(), w = pop.offsetWidth, x = Math.max(16, Math.min(window.innerWidth - w - 16, r.left + r.width / 2 - w / 2));
    var below = r.bottom + 8 + pop.offsetHeight < window.innerHeight;
    pop.style.left = (x + window.scrollX) + "px"; pop.style.top = ((below ? r.bottom + 8 : r.top - pop.offsetHeight - 8) + window.scrollY) + "px";
  });

  // ---------- verdict ----------
  function drawGauge(sc) {
    var svg = clear($("gauge")), cx = 100, cy = 96, r = 78;
    var pt = function (score, rad) { var th = Math.PI - (score + 10) / 20 * Math.PI; return [cx + rad * Math.cos(th), cy - rad * Math.sin(th)]; };
    var arc = function (a, b, rad) { var p0 = pt(a, rad), p1 = pt(b, rad); return "M" + p0[0].toFixed(1) + " " + p0[1].toFixed(1) + " A" + rad + " " + rad + " 0 0 " + (b > a ? 1 : 0) + " " + p1[0].toFixed(1) + " " + p1[1].toFixed(1); };
    sv("path", { d: arc(-10, 10, r), fill: "none", stroke: "rgba(255,255,255,.11)", "stroke-width": 12, "stroke-linecap": "round" }, svg);
    if (sc !== 0) sv("path", { d: arc(0, sc, r), fill: "none", stroke: sc > 0 ? "var(--m-bull)" : "var(--m-bear)", "stroke-width": 12, "stroke-linecap": "round" }, svg);
    var z0 = pt(0, r - 9), z1 = pt(0, r + 9); sv("line", { x1: z0[0], y1: z0[1], x2: z1[0], y2: z1[1], stroke: "var(--dim)", "stroke-width": 1.5 }, svg);
    var n = pt(sc, r - 18); sv("line", { x1: cx, y1: cy, x2: n[0].toFixed(1), y2: n[1].toFixed(1), stroke: "var(--ink)", "stroke-width": 2.5, "stroke-linecap": "round" }, svg);
    sv("circle", { cx: cx, cy: cy, r: 6, fill: "var(--ink)", stroke: "var(--bg2)", "stroke-width": 3 }, svg);
    sv("text", { x: 14, y: 113, "text-anchor": "middle" }, svg).textContent = tx("空", "S");
    sv("text", { x: 186, y: 113, "text-anchor": "middle" }, svg).textContent = tx("多", "L");
    svg.setAttribute("aria-label", EN ? "Score " + sc + " on a −10 to +10 scale: " + P.scoreWord(sc) : "综合评分 " + sc + "，范围 −10 到 +10：" + P.scoreWord(sc));
  }
  function sysPlanNow(trail) { var R = P.regime(S.E); return R.dir ? P.systemPlan(S.E, R.dir, { trail: !!trail }) : null; }
  function toPlan() { var r = $("plan").getBoundingClientRect(); if (r.top > window.innerHeight - 200 || r.top < 0) $("plan").scrollIntoView({ behavior: "smooth", block: "start" }); }
  function caps(t) { return EN ? String(t || "").replace(/(^|[.?!] )a (?=(Weekly|Daily|4-hour|1-hour|15-min) close)/g, "$1A ") : t; }   // the plan's phrases start in lower case
  function renderVerdict() {
    var E = S.E, ov = E.overall || {}, V = P.verdict(E), box = $("verdict"), nw = newsCheck();
    // On the backup feed (PAXG) the structure can differ from spot. The server works the answer out on spot every few
    // hours: when the two disagree, the backup answer is shown as unconfirmed, not as a trade.
    var srv = S.srv && /现货/.test(S.srv.source || "") ? S.srv : null, backup = !!(S.feed && S.feed.source === "paxg");
    var agrees = !!(srv && srv.level === V.level && (V.level !== "go" || srv.side === V.side)), unconfirmed = backup && V.level !== "none" && !agrees;
    box.className = "verdict live-data " + (unconfirmed ? "wait" : V.level);
    $("v-tag").textContent = (V.closed ? tx("休市中 · ", "Market closed · ") : "") + (unconfirmed ? tx("备用数据 · 待确认", "Backup data · unconfirmed") : V.tag);
    $("v-title").textContent = unconfirmed ? (EN ? "The backup data says «" + V.tag + "»; spot has not confirmed it" : "备用数据显示「" + V.tag + "」，现货还没确认") : V.title; $("v-text").textContent = caps(V.text);
    var rs = clear($("v-reasons")), reasons = V.reasons.slice();
    reasons.push(V.closed ? { label: tx("时机", "Timing"), ok: false, text: M.closedText } : nw ? { label: tx("时机", "Timing"), ok: nw.ok, text: nw.detail } : { label: tx("时机", "Timing"), ok: null, text: tx("没读到日历：进场前自己看一眼有没有大数据", "Calendar not read: check yourself for big releases before entering") });
    reasons.forEach(function (r) { rs.appendChild(h("li", null, [h("div", { class: "rl" }, [mark(r.ok), r.label]), h("div", { class: "rt", text: r.text })])); });

    // what to do now, as steps: the first is the action, the rest is what to wait for and what follows
    var steps = V.next.slice(), hold = false, main = null, warns = [];
    if (V.level === "go" && V.patterns && V.patterns.against.length && !V.patterns.agree.length) warns.push(steps.splice(1, 1)[0]);   // a finished pattern against the signal
    if (V.closed) { steps.unshift(main = { lead: tx("现在休市，什么都不用做", "Market closed: nothing to do"), text: EN ? "It opens " + openWords() + ", possibly with a gap. Come back after the open for the answer." : openWords() + "开盘，可能跳空。开盘后再回来看一次结论。" }); hold = true; }
    else if (V.level === "go" && nw && nw.ok === false) { steps.unshift(main = { lead: tx("先等数据过去", "Let the release pass first"), text: nw.detail + tx("。数据前后价格乱跳，点差也会放大。", ". Around a release price jumps and spreads widen.") }); hold = true; }
    // A trade opened on a Friday is held over the weekend: Monday can open beyond the stop. The replay held through
    // weekends too, so this is already in its results; the page only says when the market shuts.
    if (V.level === "go" && !V.closed && M.weekend) {
      var nowS = Date.now() / 1000, off = Feed.serverOff(nowS), sd = new Date((nowS + off) * 1000);
      if (sd.getUTCDay() === 5) {
        var shut = Date.UTC(sd.getUTCFullYear(), sd.getUTCMonth(), sd.getUTCDate()) - off * 1000 + 24 * 3600000;   // Friday 17:00 New York = 24:00 broker time
        warns.push({ lead: tx("今天是周五", "It is Friday"), text: EN ? "Gold closes in " + left(shut - Date.now()) + " (Saturday " + sgt(shut, "t") + " SGT); a trade entered now is held over the weekend. Monday can open beyond the stop and lose more than 1R. The replay's trades were held over weekends too, so this risk is already in its results; trade the planned size, do not add." : "黄金 " + left(shut - Date.now()) + "后（周六 " + sgt(shut, "t") + " SGT）收市，进场的单会带过周末。周一开盘可能跳空越过止损，亏得比 1R 多。回放里的单子也都带着周末，这个风险已经算在结果里；按计划的手数做，别加码。" });
      }
    }
    // On the backup feed (PAXG) the structure can differ from spot: say so, compare with the server's last spot answer,
    // and offer no one-click plan unless the two agree.
    if (backup) {
      warns.unshift({ lead: tx("备用数据：这里的结论可能不准", "Backup data: this answer may be wrong"), text: EN ? "The spot feed cannot be reached, so this page uses the PAXG token's candles, whose structure sometimes differs from spot. " + (srv ? "The server's spot answer at " + srv.updated.slice(5, 16) + " was «" + tagEn(srv.tag) + "»" + (agrees ? ", the same as here." : ", different from here: go by spot and do not trade on this one.") : "Do not trade on this signal; wait for the spot feed to return.") : "现货数据暂时连不上，这一页改用 PAXG 代币的 K 线计算，它的结构有时和现货不一样。" + (srv ? "服务器 " + srv.updated.slice(5, 16) + " 用现货算的结论是「" + srv.tag + "」" + (agrees ? "，和这里一致。" : "，和这里不一样：以现货为准，先别按这里下单。") : "先别按这里的信号下单，等现货数据恢复。") });
      hold = true; if (!agrees) steps.forEach(function (x) { delete x.fill; });
    }
    if (S.pos) { steps.unshift(main = { lead: tx("你有一笔持仓在跟踪", "You have a position being tracked"), text: tx("怎么管理看这页的「我的持仓」：止损、目标、每天该挪到哪里、什么时候离场都写好了。", "See «My position» on this page for how to manage it: stop, target, where to move it each day and when to leave.") }); hold = true; }
    renderNow(V, main || steps[0], warns, hold, unconfirmed);
    renderKey(V, steps, unconfirmed || !!S.pos, !V.closed && V.level === "go" && hold);   // one trade at a time: a tracked position has its own card
    var ol = clear($("v-next")); $("v-next-wrap").hidden = !steps.length;
    steps.forEach(function (st, i) { ol.appendChild(h("li", { class: i === 0 ? "now" + (hold ? " hold" : "") : "" }, [h("div", null, [h("div", { class: "nl", text: st.lead }), h("div", { class: "nt", text: caps(st.text) })])])); });
    $("vf-steps").textContent = EN ? steps.length + (steps.length === 1 ? " step" : " steps") : steps.length + " 步";
    var wm = clear($("vf-why")); reasons.forEach(function (r) { wm.appendChild(h("span", { class: "vf-m" }, [mark(r.ok), r.label])); });
    var nl = V.lines.slice().sort(function (x, y) { return (x.dist === null ? 1e9 : x.dist) - (y.dist === null ? 1e9 : y.dist); })[0];
    var vl = clear($("vf-lines")); if (nl) { vl.appendChild(h("span", { text: (nl.dir === "up" ? "▲ " : "▼ ") + fmt(nl.price, 1) })); if (nl.dist !== null) vl.appendChild(h("span", { class: "vf-x", text: EN ? "$" + fmt(nl.dist, 1) + " away" : "差 " + fmt(nl.dist, 1) + " 美元" })); }
    $("v-other").hidden = !V.other; $("v-other").textContent = V.other || "";
    var lw = $("v-lines-wrap"), ll = clear($("v-lines")); lw.hidden = false;
    V.lines.forEach(function (l) { ll.appendChild(h("div", { class: "v-line " + l.dir }, [h("i", { text: l.dir === "up" ? "▲" : "▼" }), h("b", { text: fmt(l.price, 1) }), h("span", null, [l.text, l.dist !== null ? h("small", { text: EN ? "$" + fmt(l.dist, 1) + " from the price now" : "离现价 " + fmt(l.dist, 1) + " 美元" }) : null])])); });
    renderProofLine(V);
    renderOdds();

    var chips = clear($("v-chips")), now = Date.now(), ss = sessionState(now), pm = posState();
    if (S.pos) chips.appendChild(h("button", { type: "button", class: "chip " + (pm && pm.pnlR > 0 ? "bull" : pm && pm.pnlR < 0 ? "bear" : "gold"), style: "cursor:pointer", text: tx("持仓中", "Position on") + (pm && pm.pnlR !== null ? " " + sgn(pm.pnlR) + "R" : ""), onclick: function () { $("pos").scrollIntoView({ behavior: "smooth", block: "start" }); } }));
    if (ov.marketOpen !== false && ss.open.length) chips.appendChild(h("span", { class: "chip gold", text: ss.open.join(" + ") + (ss.overlap ? tx(" 重叠", " overlap") : "") }));
    var nx = S.events.filter(function (e) { return e.hi && e.ms > now; })[0];
    if (nx) chips.appendChild(h("span", { class: "chip neut", title: nx.name, text: EN ? "Next big release in " + left(nx.ms - now) : "下个大数据 " + left(nx.ms - now) + "后" }));

    // gauge and timeframe lights (the price itself is painted by paintLive)
    var sc = Math.max(-10, Math.min(10, P.votes(E).reduce(function (a, v) { return a + (v.v || 0) * v.w; }, 0)));
    drawGauge(sc);
    $("g-word").textContent = P.scoreWord(sc) + " " + (sc > 0 ? "+" : sc < 0 ? "−" : "") + Math.abs(sc);
    // the score written out from the five lights, and the candle it was worked out on: nothing here is typed in
    var vs = P.votes(E), signed = function (x) { return (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x); }, m15 = E.tfs["15M"];
    var lastClose = m15 && m15.barTime ? Date.parse(m15.barTime) + 900000 : null, nextQ = (Math.floor(Date.now() / 900000) + 1) * 900000;
    var gs = clear($("g-sub")); gs.appendChild(document.createTextNode(vs.map(function (v) { return P.TF_S[v.tf] + " " + signed((v.v || 0) * v.w); }).join(" · ") + " = " + signed(sc)));
    gs.appendChild(h("span", { class: "g-at", text: (isFinite(lastClose) ? (EN ? "From the candle that closed " + sgt(lastClose, "t") : "按 " + sgt(lastClose, "t") + " 收盘的 K 线计算") : tx("按最新收盘的 K 线计算", "From the latest closed candle")) + (marketOpen() ? (EN ? " · next at " + sgt(nextQ, "t") : " · " + sgt(nextQ, "t") + " 再算") : tx(" · 休市中", " · market closed")) + (S.feed && S.feed.source === "paxg" ? tx(" · 备用数据", " · backup data") : "") }));
    var tfl = clear($("tfl"));
    // The arrow is the structure trend the rule uses: it turns only when a candle closes beyond the last swing high or
    // low, so price can fall for days under an "up" arrow. When the smaller swings, the moving averages and RSI all run
    // against the arrow, the box says "回调" (pullback) or "反弹" (bounce) and the line under the boxes says where it would turn.
    var counters = [];
    vs.forEach(function (v) {
      var t = E.tfs[v.tf], since = t && num(t.since) !== null ? t.since : null, flip = v.v ? P.flipLevel(E, v.tf, -v.v) : null;
      var stack = t && t.ema ? t.ema.stack : null, rsi = t ? num(t.rsi) : null, opp = v.v > 0 ? "bearish" : "bullish", why = [];
      if (v.v && t && t.internal === opp) why.push(EN ? "internal structure " + (v.v > 0 ? "down" : "up") : "小级别" + (v.v > 0 ? "向下" : "向上"));
      if (v.v && stack === opp) why.push(EN ? (v.v > 0 ? "bearish" : "bullish") + " EMA stack" : "均线" + (v.v > 0 ? "空头" : "多头") + "排列");
      var against = !!(v.v && t && (t.internal === opp || (stack === opp && rsi !== null && (v.v > 0 ? rsi < 50 : rsi > 50))));
      if (against && rsi !== null) why.push("RSI " + Math.round(rsi));
      var dirWord = v.v === 1 ? tx("向上", "up") : v.v === -1 ? tx("向下", "down") : tx("不明", "unclear"), turnWord = v.v > 0 ? tx("向下", "down") : tx("向上", "up");
      var tip = EN ? P.TF_ZH[v.tf] + " structure " + dirWord + (since ? " since " + sgt(since) : "") + " (weight " + v.w + ")" +
        (t && t.lastEvent ? "; last " + (t.lastEvent.dir === "bull" ? "bullish" : "bearish") + (t.lastEvent.type === "CHoCH" ? " turn" : " break") + " at " + fmt(t.lastEvent.level, 1) : "") +
        (against ? "; but moving the other way lately (" + why.join(", ") + "), " + (v.v > 0 ? "pulling back" : "bouncing") : "") + (flip !== null ? "; turns " + turnWord + " only on a close " + (v.v > 0 ? "below " : "above ") + fmt(flip, 1) : "")
        : P.TF_ZH[v.tf] + " 大结构" + dirWord + (since ? "，自 " + sgt(since) + " 起" : "") + "（权重 " + v.w + "）" +
        (t && t.lastEvent ? "；上次" + (t.lastEvent.dir === "bull" ? "向上" : "向下") + (t.lastEvent.type === "CHoCH" ? "转折" : "突破") + "在 " + fmt(t.lastEvent.level, 1) : "") +
        (against ? "；但最近在反着走（" + why.join("，") + "），" + (v.v > 0 ? "回调中" : "反弹中") : "") + (flip !== null ? "；收盘" + (v.v > 0 ? "跌破 " : "站上 ") + fmt(flip, 1) + " 才转" + turnWord : "");
      if (against) counters.push({ tf: v.tf, v: v.v, flip: flip, why: why });
      var sinceTxt = !since ? "" : EN ? "since " + (Date.now() - since < 86400000 ? sgt(since, "t") : sgt(since, "d")) : Date.now() - since < 86400000 ? sgt(since, "t") + " 起" : sgt(since, "d") + " 起";
      tfl.appendChild(h("div", { class: "tfc " + (v.v === 1 ? "bull" : v.v === -1 ? "bear" : "") + (against ? " counter" : ""), title: tip, "aria-label": tip }, [h("div", { class: "n", text: P.TF_ZH[v.tf].replace(" ", "") }), h("div", { class: "a", text: v.v === 1 ? "▲" : v.v === -1 ? "▼" : "—" }), h("div", { class: "w", text: dirWord }), against ? h("div", { class: "c", text: v.v > 0 ? tx("回调中", "pullback") : tx("反弹中", "bounce") }) : null, h("div", { class: "s", text: sinceTxt })]));
    });
    var dl = $("v-dial"), dd = {}; vs.forEach(function (v) { dd[v.tf] = v.v; });
    if (dl && window.AlignDial) { S.dial = S.dial || AlignDial.mount(dl); S.dial.set({ dirs: dd, open: marketOpen() }); }
    // where each big timeframe would turn, always in view (the boxes' tooltips don't show on a phone)
    var tt = $("tfl-turn"), lp = num(S.live);
    if (!tt) { tt = h("p", { class: "tfl-note", id: "tfl-turn" }); $("tfl-note").parentNode.insertBefore(tt, $("tfl-note")); }
    var turns = vs.filter(function (v) { return v.v && (v.tf === "W" || v.tf === "D" || v.tf === "4H"); }).map(function (v) {
      var fl = P.flipLevel(E, v.tf, -v.v); if (fl === null) return null;
      return EN ? P.TF_ZH[v.tf] + (v.v > 0 ? "↑" : "↓") + ": a close " + (v.v > 0 ? "below " : "above ") + fmt(sh(fl), 1) + " turns it " + (v.v > 0 ? "down" : "up") + (lp !== null ? " (" + fmt(Math.abs(fl - lp), 1) + " away)" : "") : P.TF_ZH[v.tf] + (v.v > 0 ? "↑" : "↓") + "：收盘" + (v.v > 0 ? "跌破 " : "站上 ") + fmt(sh(fl), 1) + " 转" + (v.v > 0 ? "向下" : "向上") + (lp !== null ? "（差 " + fmt(Math.abs(fl - lp), 1) + "）" : "");
    }).filter(Boolean);
    tt.hidden = !turns.length; tt.textContent = tx("大周期转向的价位：", "Where the big timeframes turn: ") + turns.join(" · ") + tx("。", ".");
    var tn = $("tfl-note"); tn.hidden = !counters.length;
    tn.textContent = EN ? counters.map(function (c) { return P.TF_ZH[c.tf] + ": the structure is still " + (c.v > 0 ? "up" : "down") + ", but it has been " + (c.v > 0 ? "falling" : "rising") + " lately (" + c.why.join(", ") + ")" + (c.flip !== null ? "; it turns " + (c.v > 0 ? "down" : "up") + " only on a close " + (c.v > 0 ? "below " : "above ") + fmt(c.flip, 1) : ""); }).join("; ") + (counters.length ? ". The arrow changes only when a candle closes beyond a prior high or low, and that is what the rule reads." : "")
      : counters.map(function (c) { return P.TF_ZH[c.tf] + "：大结构还是" + (c.v > 0 ? "向上" : "向下") + "，但最近一直在" + (c.v > 0 ? "跌" : "涨") + "（" + c.why.join("，") + "）" + (c.flip !== null ? "，要收盘" + (c.v > 0 ? "跌破 " : "站上 ") + fmt(c.flip, 1) + " 才算转" + (c.v > 0 ? "向下" : "向上") : ""); }).join("；") + (counters.length ? "。箭头只在 K 线收盘突破前高或前低时才改变，规则看的就是它。" : "");

    $("closed").hidden = !V.closed;
    alertCheck(V, unconfirmed);
    S.vLevel = V.level; S.V = V; paintNeed(true); paintLive();
  }
  // ---------- the answer at a glance (owner, 2027-01-01: "improve the design", then "yes do it" to the answer card) ----------
  // In view: the answer, what to do, every caution, the trade's prices (or the prices it would have), the closes still
  // missing and the five trends. Folded: why, the steps, the levels. No number here is new: they are XauPlan's own.
  function renderNow(V, st, warns, hold, unconfirmed) {
    var box = clear($("v-now")), sig = V.signal, go = V.level === "go" && !hold && !unconfirmed, txt = st ? st.text : "";
    if (go && sig) {          // the prices are in the row below: here only how old the signal is and where price has gone since
      var m = num(sig.movedR);
      txt = EN ? "The signal came " + ago(sig.at) + (sig.price !== null ? " at " + fmt(sh(sig.price), 1) : "") + (m === null ? "." : Math.abs(m) < 0.25 ? "; price is about where it was." : m > 0 ? "; price has since run " + m.toFixed(1) + "R its way." : "; price has since come back " + (-m).toFixed(1) + "R.")
        : "信号 " + ago(sig.at) + "出现" + (sig.price !== null ? "，当时 " + fmt(sh(sig.price), 1) : "") + (m === null ? "。" : Math.abs(m) < 0.25 ? "，价格和当时差不多。" : m > 0 ? "，之后顺着走了 " + m.toFixed(1) + "R。" : "，之后往回走了 " + (-m).toFixed(1) + "R。");
    }
    if (st) box.appendChild(h("div", { class: "vn-a" }, [h("b", { text: st.lead }), txt ? h("span", { text: txt }) : null]));
    warns.forEach(function (w) { box.appendChild(h("div", { class: "vn-w" }, [h("b", { text: "⚠ " + w.lead }), h("span", { text: w.text })])); });
  }
  // The trade the rule gives now (go), or would give if it fired at the last close still needed (ready): entry, stop,
  // target and the visitor's own lots. Nothing when the big three disagree or the backup feed is not confirmed.
  function keyTrade(V) {
    var R = V.regime, k = V.plan; if (!k || !R.dir) return null;
    if (V.level === "go") return { now: true, side: k.side, entry: k.entry, stop: k.stop, tp1: k.tp1, dist: k.dist };
    var ps = R.lagging.map(function (tf) { return P.flipLevel(S.E, tf, R.dir); }); if (!ps.length || ps.some(function (p) { return num(p) === null; })) return null;
    var e = R.dir > 0 ? Math.max.apply(null, ps) : Math.min.apply(null, ps);
    return { now: false, side: k.side, entry: r1(e), stop: r1(e - R.dir * k.dist), tp1: r1(e + R.dir * P.SYS.targetR * k.dist), dist: k.dist };
  }
  function renderKey(V, steps, none, wait) {
    var box = clear($("v-key")), t = none ? null : keyTrade(V), obs = P.words().observe, can = steps.some(function (s) { return s.fill; }); box.hidden = !t; if (!t) return;
    var live = t.now && !V.closed, buy = t.side === "long", about = live ? "" : tx("约 ", "about ");
    box.className = "v-key " + (live && !wait && !obs ? "on " : "") + (buy ? "long" : "short");
    var cell = function (cls, k, v, s) { return h("div", { class: "vk-c " + cls }, [h("span", { class: "vk-k", text: k }), h("b", { text: v }), s && s.nodeType ? s : h("small", { text: s })]); };
    box.appendChild(h("div", { class: "vk-h" }, [h("b", { text: live ? (obs ? tx("规则的单（只记在纸上）", "The rule's trade, on paper only") : tx("现在这笔单", "The trade now")) : t.now ? tx("开盘后信号还在的话", "If the signal still holds at the open") : tx("如果信号出现", "If the signal fires") }),
      h("span", { text: obs ? tx("仅观察，不用真钱", "watch only, no real money") : live ? (wait ? tx("先看上面的提醒", "read the note above first") : tx("五个周期同向", "all five agree")) : tx("还不是信号，先别下单", "not a signal yet: do not enter") })]));
    var a = S.acct, bal = num(a.balance) > 0 && num(a.riskPct) > 0, sz = bal ? P.size({ side: t.side, entry: t.entry, stop: t.stop, tp1: t.tp1, balance: a.balance, riskPct: a.riskPct, contract: a.contract, lotStep: a.lotStep, spread: a.spread }) : null, small;
    var l1 = num(a.contract) ? 0.01 * a.contract * t.dist : null;            // before a balance is filled in: what the smallest usual size risks
    if (!bal) small = h("small", null, [l1 !== null ? (EN ? "0.01 lot loses " + P.usd(l1) + " at the stop " : "0.01 手到止损亏 " + P.usd(l1) + " ") : "", h("button", { type: "button", class: "vk-b", text: tx("填余额 →", "Add balance →"), onclick: function () { $("in-bal").scrollIntoView({ behavior: "smooth", block: "center" }); $("in-bal").focus({ preventScroll: true }); } })]);
    box.appendChild(h("div", { class: "vk-g" }, [
      cell("e", buy ? tx("买入", "Buy") : tx("卖出", "Sell"), about + fmt(sh(t.entry), 1), live ? tx("现价进场", "at the price now") : tx("估算，不是下单价", "an estimate, not an order")),
      cell("s", tx("止损", "Stop"), about + fmt(sh(t.stop), 1), EN ? "$" + fmt(t.dist, 0) + " from entry" : "离入场 " + fmt(t.dist, 0) + " 美元"),
      cell("t", tx("目标", "Target"), about + fmt(sh(t.tp1), 1), EN ? "3R · $" + fmt(P.SYS.targetR * t.dist, 0) + " from entry" : "3R · 离入场 " + fmt(P.SYS.targetR * t.dist, 0) + " 美元"),
      obs ? null : cell("l", tx("你的手数", "Your lots"), !bal ? "—" : sz.valid && sz.lots > 0 ? String(sz.lots) : tx("不做", "Skip"), !bal ? small : sz.valid && sz.lots > 0 ? (EN ? P.usd(sz.actualRisk) + " lost at the stop" : "到止损亏 " + P.usd(sz.actualRisk)) : tx("最小手数也超过你的风险", "even the smallest lot is over your risk"))
    ]));
    var g = S.bt && S.bt.rules && S.bt.rules.go3r, foot = h("div", { class: "vk-f" }, [h("span", { text: !g ? "" : EN ? "Past replay, not the odds of this one: " + Math.round(g.win) + "% won, winners " + sgn(g.avgWin, 1) + "R, losers " + sgn(g.avgLoss, 1) + "R on average. " + (obs ? "No proven edge here, so watch only." : "Most lose and the edge is not proven, so keep each one small.") : "过去的回放，不是这一笔的胜算：" + Math.round(g.win) + "% 赚，赢的平均 " + sgn(g.avgWin, 1) + "R，输的平均 " + sgn(g.avgLoss, 1) + "R。" + (obs ? "这里没有可靠的优势，只作观察。" : "多数会亏，优势也还没证实，所以每笔要小。") })]);
    if (!obs && t.now) box.appendChild(h("div", { class: "vk-x" }, [h("b", { text: tx("离场：", "Exit: ") }), tx("碰到止损或目标就结束，中途两个都不动。另一种做法（跟踪止损）在下面「一步一步怎么做」。", "it ends at the stop or the target; leave both where they are. The other way out, a trailing stop, is under «What to do, step by step».")]));
    if (can) foot.appendChild(h("button", { type: "button", class: "btn sm", text: live ? tx("填进计划 →", "Put it in the plan →") : tx("先填进计划看看 →", "Try it in the plan →"), onclick: function () {
      loadCandidate({ side: t.side, entry: t.entry, stop: t.stop, tp1: t.tp1, tp2: null }, live ? tx("目标 3R 方案", "3R target plan") : tx("信号出现时的方案（估算）", "the plan if it fires (estimate)")); toPlan(); } }));
    box.appendChild(foot);
  }
  // The closes still missing before all five agree, as a checklist that follows the live price. Same direction as the
  // steps: the big three's, or, when they disagree, the way whose furthest close is nearer.
  var needAt = 0;
  function paintNeed(force) {
    var box = $("v-need"), E = S.E; if (!box || !E || (!force && Date.now() - needAt < 1000)) return; needAt = Date.now();
    var V = S.V; if (!V) return;
    var R = V.regime, dir = R.dir || (V.lines.length ? (V.lines[0].dir === "up" ? 1 : -1) : 0), miss = dir && !R.full ? P.TF_ORDER.filter(function (tf) { return R.dirs[tf] !== dir; }) : [];
    clear(box); box.hidden = !miss.length; if (!miss.length) return;
    var open = marketOpen(), px = open && num(S.live) !== null ? S.live : E.price, buy = dir > 0;
    box.appendChild(h("div", { class: "vd-h", text: EN ? "Still needed for a " + (buy ? "buy" : "sell") + " signal: " + miss.length + (miss.length > 1 ? " closes" : " close") : "离" + (buy ? "买入" : "卖出") + "信号还差 " + miss.length + " 个收盘" }));
    miss.forEach(function (tf) {
      var lv = P.flipLevel(E, tf, dir), gap = lv === null ? null : (px - lv) * dir, ca = closeAt(tf);
      box.appendChild(h("div", { class: "vd-r" + (gap !== null && gap > 0 ? " past" : "") }, [h("i", { text: buy ? "▲" : "▼" }),
        h("span", { class: "vd-t" }, lv === null ? [EN ? P.TF_ZH[tf] + " to turn " + (buy ? "up" : "down") : P.TF_ZH[tf] + "转" + (buy ? "向上" : "向下")] : [EN ? P.TF_ZH[tf] + " close " + (buy ? "above " : "below ") : P.TF_ZH[tf] + "收盘" + (buy ? "站上 " : "跌破 "), h("b", { text: fmt(sh(lv), 1) })]),
        h("span", { class: "vd-g", text: gap === null ? "—" : gap > 0 ? tx("价格已到，等收盘", "price is there, wait for the close") : EN ? "$" + fmt(-gap, 1) + " to go" : "差 " + fmt(-gap, 1) + " 美元" }),
        h("span", { class: "vd-c", text: open ? (EN ? "closes " + ca.t : ca.t + " 收盘") : "" })]));
    });
  }
  all("[data-vf]").forEach(function (d) {            // which folds are open is remembered in this browser
    var k = d.getAttribute("data-vf"), st = LS.get("vfold", {}) || {}; if (st[k]) d.open = true;
    d.addEventListener("toggle", function () { var s2 = LS.get("vfold", {}) || {}; s2[k] = d.open; LS.set("vfold", s2); });
  });
  // The parts that move with every price tick: the number, and where it sits between support and resistance.
  function paintLive() {
    var E = S.E; if (!E) return;
    var shown = sh(S.live), pe = $("price"), open = marketOpen(), paxg = S.feed && S.feed.source === "paxg";
    $("price-k").textContent = (open ? tx("现价 · ", "Price now · ") : tx("收盘价 · ", "Close · ")) + (M.priceWord || tx("现货金", "spot gold"));
    pe.textContent = fmt(shown, 2);
    if (S.lastShown !== null && shown !== S.lastShown) { pe.classList.remove("up", "dn"); void pe.offsetWidth; pe.classList.add(shown > S.lastShown ? "up" : "dn"); }
    S.lastShown = shown;
    $("price-sub").textContent = !open ? (EN ? "Market closed; opens " + openWords() : "休市中，" + openWords() + "开盘") : S.gapOk && num(S.raw) !== null ? (!M.calibrate ? tx("实时成交价 · ", "Live trade price · ") + M.liveName : tx("实时推送 · ", "Live stream · ") + (S.basisAt && Date.now() - S.basisAt < 20 * 60000 ? tx("按现货 1 分钟 K 线校准（买价，和 MT5 图表同一种价）", "matched to spot 1-minute candles (bid, the same price as MT5 charts)") : (S.gapSrc === "state" ? tx("按服务器最近一根现货 15 分钟收盘校准", "matched to the server's last spot 15-minute close") : tx("按 gold-api 现货报价校准", "matched to the gold-api spot quote"))) + (paxg ? tx("（备用数据源）", " (backup feed)") : "")) : tx("最近一根 15 分钟 K 线的收盘价，实时报价连接中", "Last 15-minute close; connecting to the live price");
    // where price sits between the nearest support and resistance
    var nr = P.nearest(E), vr = $("v-range"); vr.hidden = !(nr.sup && nr.res);
    if (nr.sup && nr.res) {
      var a = sh(nr.sup.price), b = sh(nr.res.price), pos = Math.max(2, Math.min(98, (shown - a) / (b - a) * 100));
      $("vr-sup").textContent = fmt(a, 1); $("vr-sup-l").textContent = nr.sup.labels.slice(0, 2).join(" · ") + (EN ? ", $" + fmt(shown - a, 1) + " below the price" : "，比现价低 " + fmt(shown - a, 1) + " 美元");
      $("vr-res").textContent = fmt(b, 1); $("vr-res-l").textContent = nr.res.labels.slice(0, 2).join(" · ") + (EN ? ", $" + fmt(b - shown, 1) + " above the price" : "，比现价高 " + fmt(b - shown, 1) + " 美元");
      $("vr-dot").style.left = pos + "%"; $("vr-cap").style.left = pos + "%"; $("vr-cap").textContent = tx("现价 ", "Now ") + fmt(shown, 1);
    }
    paintPreview(E, shown); paintNeed(); paintPatLive(); paintPal(); paintGap();
  }
  // ---------- Monday's gap (gold) ----------
  // From the open (Sunday 18:00 New York) until that broker day ends: how far gold opened from Friday's close, which of
  // the page's levels the gap jumped, whether the plan's or the tracked position's stop sits inside it (a stop order in
  // a gap fills at the first price after it, not at its own price), and whether price has been back to Friday's close
  // since (the gap filled). Facts only; the replay's trades were held over weekends too.
  function gapInfo() {
    if (!M.weekend || !S.feed || !S.E || !marketOpen()) return null;
    var nowS = Date.now() / 1000, wk = Feed.bucket(nowS, "W"); if (Feed.bucket(nowS, "D") !== wk) return null;   // the week's first broker day only
    var K = S.feed.K["15M"] || [], i = 0; while (i < K.length && K[i][0] < wk * 1000) i++;
    if (!i) return null;
    var fri = K[i - 1][4], open = null;
    if (i < K.length) open = K[i][1];
    else { var m = (S.mins || []).filter(function (r) { return r[0] >= wk; })[0]; if (m) open = m[1]; }   // the first minutes, before a quarter-hour has closed
    if (open === null) return null;
    var gap = open - fri, filled = null, px = num(S.live);
    for (var j = i; j < K.length && filled === null; j++) if (gap > 0 ? K[j][3] <= fri : K[j][2] >= fri) filled = K[j][0];
    if (filled === null && px !== null && (gap > 0 ? Math.min(px, S.tLo === null ? px : S.tLo) <= fri : Math.max(px, S.tHi === null ? px : S.tHi) >= fri)) filled = Date.now();
    var lo = Math.min(fri, open), hi = Math.max(fri, open), inGap = function (v) { v = num(v); return v !== null && v > lo && v < hi; };
    var jumped = P.levels(S.E).points.filter(function (l) { return inGap(l.price); }).sort(function (a, b) { return Math.abs(a.price - fri) - Math.abs(b.price - fri); }).slice(0, 2);
    // a stop the gap went through: a long's on a gap down, a short's on a gap up
    var hit = function (side, v) { return inGap(v) && (side === "short" ? gap > 0 : gap < 0); }, stops = [];
    if (hit(S.plan.side, S.plan.stop)) stops.push([tx("计划止损", "the plan's stop"), S.plan.stop]); if (S.pos && hit(S.pos.side, S.pos.stop)) stops.push([tx("持仓止损", "your position's stop"), S.pos.stop]);
    return { fri: fri, open: open, gap: gap, filled: filled, px: px, jumped: jumped, stops: stops };
  }
  function gapText(g) {
    var up = g.gap > 0, d = Math.abs(g.gap), pct = fmt(d / g.fri * 100, 2), flat = d < 0.5;
    var head = flat ? (EN ? "Monday opened flat: Friday " + fmt(g.fri, 1) + ", open " + fmt(g.open, 1) + "." : "周一基本平开：周五收 " + fmt(g.fri, 1) + "，开 " + fmt(g.open, 1) + "。")
      : (EN ? "Monday gapped " + (up ? "up" : "down") + " $" + fmt(d, 1) + " (" + (up ? "+" : "−") + pct + "%): Friday " + fmt(g.fri, 1) + ", open " + fmt(g.open, 1) + ". " : "周一跳空" + (up ? "高开" : "低开") + " " + fmt(d, 1) + " 美元（" + (up ? "+" : "−") + pct + "%）：周五收 " + fmt(g.fri, 1) + "，开 " + fmt(g.open, 1) + "。");
    if (flat) return head;
    var fill = g.filled !== null ? (EN ? "Filled at " + sgt(g.filled, "t") + " (back to Friday's close). " : sgt(g.filled, "t") + " 已回补（回到过周五收盘价）。")
      : g.px !== null ? (EN ? "Not filled: $" + fmt(Math.abs(g.px - g.fri), 1) + " to Friday's close. " : "未回补：离周五收盘还差 " + fmt(Math.abs(g.px - g.fri), 1) + " 美元。") : "";
    var jump = g.jumped.length ? (EN ? "It jumped " + g.jumped.map(function (l) { return fmt(l.price, 1) + " (" + l.labels[0] + ")"; }).join(" and ") + ". " : "缺口跳过了 " + g.jumped.map(function (l) { return fmt(l.price, 1) + "（" + l.labels[0] + "）"; }).join("、") + "。") : "";
    var sw = g.stops.map(function (s) { return s[0] + " " + fmt(s[1], 1); }).join(EN ? " and " : "、");
    var st = g.stops.length ? (EN ? sw.charAt(0).toUpperCase() + sw.slice(1) + (g.stops.length > 1 ? " are" : " is") + " inside the gap: in a gap a stop order fills at the first price after it, not at its own price."
      : sw + " 在缺口里：跳空时止损单按开盘后的第一个价格成交，不是它自己的价。") : "";
    return (head + fill + jump + st).trim();
  }
  function paintGap() {
    var el = $("price-gap"); if (!el) return;
    var g = gapInfo(), t = g ? "↕ " + gapText(g) : "";
    el.hidden = !g; if (el.textContent !== t) el.textContent = t;
  }
  // 按现价预估: the rule decides on closed candles only (crosses inside a candle often reverse), but the visitor can
  // see at any second which timeframes the price now stands beyond the turning close of, when that candle closes,
  // and what the answer would become if it closed here. Not a signal, and never alerted.
  function paintPreview(E, px) {
    var el = $("v-pre"); if (!el) return;
    if (!marketOpen() || num(px) === null) { el.hidden = true; return; }
    var flips = [];
    P.votes(E).forEach(function (v) {
      if (!v.v) return;
      var lvl = P.flipLevel(E, v.tf, -v.v); if (lvl === null) return;
      if ((v.v > 0 && px < lvl) || (v.v < 0 && px > lvl)) flips.push({ tf: v.tf, to: -v.v, lvl: lvl });
    });
    if (!flips.length) { el.hidden = true; S.preKey = ""; return; }
    var key = flips.map(function (f) { return f.tf + f.to; }).join(",");
    if (key !== S.preKey) {
      var E2 = Object.assign({}, E, { tfs: Object.assign({}, E.tfs) });
      flips.forEach(function (f) { E2.tfs[f.tf] = Object.assign({}, E.tfs[f.tf], { trend: f.to > 0 ? "bullish" : "bearish", since: Date.now() }); });
      S.preV = P.verdict(E2); S.preNow = P.verdict(E); S.preKey = key;
    }
    var nowS = Date.now() / 1000, close = function (tf) { var end = (Feed.bucket(nowS, tf) + Feed.DUR[tf]) * 1000; return (end - Date.now() > 20 * 3600000 ? sgt(end) : sgt(end, "t")) + " SGT"; };
    clear(el);
    el.appendChild(h("b", { text: tx("按现价预估（K 线还没收盘，不算数）：", "Preview at the price now (the candle has not closed; it does not count yet): ") }));
    el.appendChild(document.createTextNode(flips.map(function (f) {
      return EN ? P.TF_ZH[f.tf] + ": the price is already " + (f.to < 0 ? "below " : "above ") + fmt(f.lvl, 1) + "; if still " + (f.to < 0 ? "below" : "above") + " when this candle closes at " + close(f.tf) + ", it turns " + (f.to < 0 ? "down" : "up")
        : P.TF_ZH[f.tf] + "：现价已经" + (f.to < 0 ? "低于 " : "高于 ") + fmt(f.lvl, 1) + "，这根 K 线 " + close(f.tf) + " 收盘时还在" + (f.to < 0 ? "下方" : "上方") + "，就转" + (f.to < 0 ? "向下" : "向上");
    }).join(tx("；", "; ")) + (EN ? ". If it closes like that, the answer " + (S.preV.tag === S.preNow.tag ? "stays «" + S.preV.tag + "»." : "changes from «" + S.preNow.tag + "» to «" + S.preV.tag + "».") : "。真这样收盘的话，结论" + (S.preV.tag === S.preNow.tag ? "仍是「" + S.preV.tag + "」。" : "会从「" + S.preNow.tag + "」变成「" + S.preV.tag + "」。"))));
    el.hidden = false;
  }

  // ---------- timeframe table ----------
  function rsiWord(r) { return EN ? (r >= 70 ? "hot" : r <= 30 ? "cold" : r >= 55 ? "firm" : r <= 45 ? "soft" : "balanced") : r >= 70 ? "偏热" : r <= 30 ? "偏冷" : r >= 55 ? "偏强" : r <= 45 ? "偏弱" : "均衡"; }
  // Phones show wide tables as one small card per row (.tablewrap.stk in the page CSS): each cell carries its
  // column's name in data-l.
  function stackLabels(table) {
    if (!table || !table.tHead || !table.tHead.rows[0]) return;
    var names = [].map.call(table.tHead.rows[0].cells, function (c) { return (c.firstChild && c.firstChild.nodeType === 3 ? c.firstChild.textContent : c.textContent).replace(/\?$/, "").trim(); });
    [].forEach.call(table.tBodies, function (b) { [].forEach.call(b.rows, function (r) { var k = 0; [].forEach.call(r.cells, function (c) { if (names[k]) c.setAttribute("data-l", names[k]); k += c.colSpan || 1; }); }); });
  }
  function renderMatrix() {
    var tb = clear($("matrix")), E = S.E;
    P.TF_ORDER.forEach(function (tf) {
      var t = E.tfs[tf];
      if (!t || t.error) { tb.appendChild(h("tr", null, [h("td", { class: "tf", text: P.TF_ZH[tf] }), h("td", { colspan: "6", class: "muted", text: tx("数据不足：", "Not enough data: ") + ((t && t.error) || tx("无响应", "no answer")) })])); return; }
      var tr = h("tr");
      tr.appendChild(h("td", { class: "tf" }, [P.TF_ZH[tf], h("span", { class: "w", text: tf + tx(" · 权重 ", " · weight ") + P.TF_WEIGHT[tf] })]));
      var cls = t.trend === "bullish" ? "bull" : t.trend === "bearish" ? "bear" : "neut";
      tr.appendChild(h("td", null, [h("span", { class: "chip " + cls, text: cls === "bull" ? tx("▲ 向上", "▲ up") : cls === "bear" ? tx("▼ 向下", "▼ down") : tx("不明", "unclear") }), h("div", { class: "sm", text: tx("小级别", "internal ") + (t.internal === "bullish" ? tx("向上", "up") : t.internal === "bearish" ? tx("向下", "down") : tx("不明", "unclear")) })]));
      tr.appendChild(h("td", null, [h("div", { class: "mono", text: P.eventText(t.lastEvent, sh) }), h("div", { class: "sm", text: t.lastEvent ? (EN ? (t.lastEvent.dir === "bull" ? "bullish" : "bearish") + (t.lastEvent.type === "CHoCH" ? " turn" : " continuation") + " · " + t.lastEvent.barsAgo + " bars ago" : (t.lastEvent.dir === "bull" ? "向上" : "向下") + (t.lastEvent.type === "CHoCH" ? "转折" : "延续") + " · " + t.lastEvent.barsAgo + " 根前") : "" })]));
      var z = h("td");
      if (t.range) {
        z.appendChild(h("div", { text: (t.range.zone === "premium" ? tx("偏贵", "premium") : t.range.zone === "discount" ? tx("偏便宜", "discount") : tx("中间", "middle")) + " " + t.range.pct + "%" }));
        var zb = h("div", { class: "zbar", role: "img", "aria-label": EN ? t.range.pct + "% of the range" : "在区间的 " + t.range.pct + "% 处" }), i = h("i"); i.style.left = Math.max(0, Math.min(100, t.range.pct)) + "%"; zb.appendChild(i); z.appendChild(zb);
        z.appendChild(h("div", { class: "sm mono", text: fmt(sh(t.range.bottom), 0) + " – " + fmt(sh(t.range.top), 0) }));
      } else z.appendChild(document.createTextNode("—"));
      tr.appendChild(z);
      tr.appendChild(h("td", null, [h("div", { class: "mono", text: t.rsi === null ? "—" : String(t.rsi) }), h("div", { class: "sm", text: t.rsi === null ? "" : rsiWord(t.rsi) })]));
      var em = t.ema || {};
      tr.appendChild(h("td", null, [h("div", { text: P.ZH.stack[em.stack] || em.stack || "—" }), h("div", { class: "sm mono", text: fmt(sh(em.e20), 0) + " / " + fmt(sh(em.e50), 0) + " / " + fmt(sh(em.e200), 0) })]));
      var notes = [];
      (t.patterns || []).forEach(function (p) { notes.push(P.patternText(p) + "（" + P.statusText(p.status) + "）"); });
      ((t.liquidity || {}).sweeps || []).forEach(function (s) { notes.push((s.side === "high" ? tx("刚扫过高点 ", "swept a high ") : tx("刚扫过低点 ", "swept a low ")) + fmt(sh(s.level), 1) + " · " + s.barsAgo + tx(" 根前", " bars ago")); });
      (t.fvgs || []).forEach(function (g) { if (g.inside) notes.push(EN ? "price inside a " + (g.dir === "bull" ? "bullish" : "bearish") + " gap" : "价格在" + (g.dir === "bull" ? "看多" : "看空") + "缺口内"); });
      var eqh = (t.liquidity || {}).equalHighs || [], eql = (t.liquidity || {}).equalLows || [];
      if (eqh.length) notes.push(tx("等高 ", "equal highs ") + eqh.map(function (p) { return fmt(sh(p), 1); }).join(tx("、", ", ")));
      if (eql.length) notes.push(tx("等低 ", "equal lows ") + eql.map(function (p) { return fmt(sh(p), 1); }).join(tx("、", ", ")));
      var last = h("td"); if (!notes.length) last.appendChild(h("span", { class: "muted", text: "—" }));
      notes.forEach(function (n, k) { last.appendChild(h("div", { class: k ? "sm" : "", text: n })); });
      tr.appendChild(last); tb.appendChild(tr);
    });
    stackLabels(tb.parentNode);
  }

  // ---------- chart ----------
  var CH = null; // the bars of the last draw, for the hover layer and the data table
  function niceStep(span, target) { var raw = span / target, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), n = raw / mag; return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag; }
  function renderTfTabs() {
    var el = clear($("tftabs"));
    CHART_TFS.forEach(function (tf) {
      el.appendChild(h("button", { type: "button", "aria-pressed": String(tf === S.tf), text: P.TF_ZH[tf].replace(" ", ""), onclick: function () { S.tf = tf; LS.set("tf", tf); renderTfTabs(); drawChart(); fillTable(); } }));
    });
    all("[data-cmode]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-cmode") === S.cmode)); });
  }
  // In "simple" mode the chart shows only what the verdict talks about: the two nearest strong levels on each
  // side and this timeframe's own gaps nearest to price.
  function chartLevels(E) {
    var LV = P.levels(E), tfs = ZONE_TFS[S.tf], pts = LV.points, zs = LV.zones.filter(function (z) { return tfs.indexOf(z.tf) >= 0; });
    if (S.cmode !== "simple") return { points: pts, zones: zs };
    var near = function (side) { var l = pts.filter(function (p) { return p.side === side && p.strength >= 3; }); if (side === "res") l = l.slice().reverse(); return l.slice(0, 2); };
    var own = zs.filter(function (z) { return z.tf === tfs[0]; }), pick = function (side) { var l = own.filter(function (z) { return z.side === side; }); return side === "res" ? l.slice(-1) : l.slice(0, 1); };
    return { points: near("res").concat(near("sup")), zones: pick("res").concat(own.filter(function (z) { return z.side === "in"; }), pick("sup")) };
  }
  function drawChart() {
    var box = $("chart"), E = S.E; if (!E) return;
    var t = E.tfs[S.tf], tip = null;
    clear(box);
    if (!t || t.error || !t.bars || t.bars.length < 5) { box.appendChild(h("p", { class: "note", text: tx("这个周期暂时没有 K 线数据。", "No candles for this timeframe yet.") })); CH = null; return; }
    var W = Math.max(300, Math.round(box.clientWidth)), H = W < 560 ? 320 : W < 800 ? 380 : 440;
    var L = 8, R = 68, T = 14, B = 26, plotW = W - L - R;
    var fb = formingBar(S.tf), src = fb && fb[0] > t.bars[t.bars.length - 1][0] ? t.bars.concat([fb]) : t.bars, live = src !== t.bars;
    var n = Math.max(30, Math.min(src.length, Math.floor(plotW / 7)));
    var bars = src.slice(-n).map(function (b) { return [b[0], sh(b[1]), sh(b[2]), sh(b[3]), sh(b[4])]; });
    var lo = Infinity, hi = -Infinity; bars.forEach(function (b) { lo = Math.min(lo, b[3]); hi = Math.max(hi, b[2]); });
    var span0 = hi - lo, price = sh(S.live), extras = [price];
    FIELDS.forEach(function (k) { extras.push(num(S.plan[k])); });
    extras.forEach(function (v) { if (v !== null && v > lo - span0 * 0.8 && v < hi + span0 * 0.8) { lo = Math.min(lo, v); hi = Math.max(hi, v); } });
    var pad = (hi - lo) * 0.07; lo -= pad; hi += pad;
    var y = function (p) { return T + (hi - p) / (hi - lo) * (H - T - B); };
    var cw = plotW / n, x = function (i) { return L + cw * i + cw / 2; };
    var svg = sv("svg", { viewBox: "0 0 " + W + " " + H, role: "img", tabindex: "0", "aria-label": P.TF_ZH[S.tf] + tx(" K 线图，含支撑阻力、缺口和你的计划价位。左右方向键可逐根查看。", " candle chart with support and resistance, gaps and your plan's prices. Left and right arrow keys step through the candles.") });

    // grid + price axis (solid hairlines)
    var step = niceStep(hi - lo, 5), ticks = [];
    for (var v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      var gy = y(v);
      sv("line", { x1: L, x2: W - R, y1: gy, y2: gy, stroke: "var(--border)", "stroke-width": 1 }, svg);
      ticks.push({ y: gy, text: Math.round(v).toLocaleString("en-US") });
    }
    var labels = []; // {y, x, text, strength}: placed later so that the strongest win the space
    var LV = chartLevels(E);

    LV.zones.forEach(function (z) {
      var top = sh(z.top), bot = sh(z.bottom); if (bot > hi || top < lo) return;
      if (top - bot > (hi - lo) * 0.6) return;                                   // too tall to say anything as a band
      var zt = Date.parse(z.time) / 1000, xi = 0;
      for (var k = 0; k < bars.length; k++) { if (bars[k][0] >= zt) { xi = k; break; } }
      var x0 = zt <= bars[0][0] ? L : x(xi) - cw / 2, col = z.polarity === "bull" ? "var(--m-bull)" : "var(--m-bear)";
      var yt = Math.max(T, y(top)), yb = Math.min(H - B, y(bot));
      sv("rect", { x: x0, y: yt, width: W - R - x0, height: Math.max(2, yb - yt), fill: col, "fill-opacity": 0.1 }, svg);
      sv("line", { x1: x0, x2: W - R, y1: yt, y2: yt, stroke: col, "stroke-opacity": 0.35, "stroke-width": 1 }, svg);
      sv("line", { x1: x0, x2: W - R, y1: yb, y2: yb, stroke: col, "stroke-opacity": 0.35, "stroke-width": 1 }, svg);
      labels.push({ y: yt + 12, x: x0 + 6, text: z.label, strength: z.strength - 0.5 });
    });

    LV.points.forEach(function (l) {
      var p = sh(l.price); if (p > hi || p < lo) return;
      var col = l.side === "res" ? "var(--m-bear)" : "var(--m-bull)", ly = y(p);
      sv("line", { class: "lv", "data-lv": l.price, x1: L, x2: W - R, y1: ly, y2: ly, stroke: col, "stroke-opacity": 0.6, "stroke-width": 1, "stroke-dasharray": "5 4" }, svg);
      labels.push({ y: ly - 4, x: L + 6, text: (l.side === "res" ? tx("阻力 ", "R ") : tx("支撑 ", "S ")) + fmt(p, 1) + " · " + l.labels[0] + (l.labels.length > 1 ? (EN ? " +" + (l.labels.length - 1) : " 等 " + l.labels.length + " 项") : ""), strength: l.strength });
    });

    bars.forEach(function (b, i) {
      var up = b[4] >= b[1], col = up ? "var(--m-bull)" : "var(--m-bear)", cx = x(i), bw = Math.max(1.5, cw * 0.62);
      sv("line", { x1: cx, x2: cx, y1: y(b[2]), y2: y(b[3]), stroke: col, "stroke-width": 1 }, svg);
      var open = live && i === bars.length - 1;                                  // the candle still forming is drawn hollow
      sv("rect", { x: cx - bw / 2, y: y(Math.max(b[1], b[4])), width: bw, height: Math.max(1, Math.abs(y(b[1]) - y(b[4]))), rx: bw > 4 ? 1 : 0, fill: open ? "var(--bg2)" : col, stroke: col, "stroke-width": open ? 1.25 : 0 }, svg);
    });

    // The rule's past signals from the paper record (data/xau-signals.json or btc-signals.json, since it started): a
    // triangle on the candle it fired in (▲ buy below the low, ▼ sell above the high), coloured by how it ended with its
    // R beside it, and a dotted line from the entry to the exit (or to the price now while it is on). Signals the record
    // skipped because a paper trade was already on are hollow. Owner, 2026-11-28 ("yes" to past signals on the chart).
    var DURS = Feed.DUR[S.tf], sigAt = {}, inPx = function (p) { p = num(p); return p !== null && p >= lo && p <= hi; };
    var barOf = function (ms) { var tt = ms / 1000; if (!bars.length || tt < bars[0][0]) return -1; for (var k = bars.length - 1; k >= 0; k--) if (bars[k][0] <= tt) return tt < bars[k][0] + DURS ? k : -1; return -1; };
    ((S.rec && S.rec.signals) || []).forEach(function (sg) {
      var i = barOf(sg.ms); if (i < 0) return;
      var d = sg.side === "做空" || sg.side === "short" ? -1 : 1, skip = sg.status === "skipped", r = num(sg.R), col = skip ? "var(--dim)" : r === null ? "var(--m-gold)" : r > 0 ? "var(--m-bull)" : "var(--m-bear)";
      var list = sigAt[i] || (sigAt[i] = []); list.push(sg);
      var k = list.length - 1, cx = x(i), b = bars[i], m = Math.max(3.5, Math.min(5.5, cw * 0.42)), my = d < 0 ? y(b[2]) - m - 4 - k * (2 * m + 3) : y(b[3]) + m + 4 + k * (2 * m + 3);
      my = Math.max(T + m, Math.min(H - B - m, my));
      if (!skip) {
        var j = sg.exitMs ? barOf(sg.exitMs) : bars.length - 1, ex = sg.exitMs ? num(sg.exitPrice) : price;
        if (j >= i && inPx(sg.entry) && inPx(ex)) { sv("line", { x1: cx, y1: y(sg.entry), x2: x(j), y2: y(ex), stroke: col, "stroke-width": 1.25, "stroke-dasharray": "3 3", "stroke-opacity": 0.9 }, svg); sv("circle", { cx: x(j), cy: y(ex), r: 2.5, fill: col }, svg); }
      }
      sv("path", { d: d > 0 ? "M" + (cx - m) + " " + (my + m) + "L" + (cx + m) + " " + (my + m) + "L" + cx + " " + (my - m) + "Z" : "M" + (cx - m) + " " + (my - m) + "L" + (cx + m) + " " + (my - m) + "L" + cx + " " + (my + m) + "Z", fill: skip ? "var(--bg2)" : col, stroke: col, "stroke-width": 1.25 }, svg);
      if (!skip) {
        var lt = r === null ? tx("持有中", "on") : (r > 0 ? "+" : "−") + (Math.abs(r) % 1 ? Math.abs(r).toFixed(1) : Math.abs(r)) + "R", lw = lt.length * (r === null && !EN ? 10.5 : 6.6);
        sv("rect", { x: cx + m + 1, y: my - 7.5, width: lw + 5, height: 14, rx: 3, fill: "var(--bg2)", "fill-opacity": 0.88 }, svg);
        sv("text", { x: cx + m + 3.5, y: my + 3.5, style: "fill:" + col + ";font-weight:700;font-size:10.5px" }, svg).textContent = lt;
      }
    });

    // plan: risk / reward wash, then lines
    var pl = S.plan, e = num(pl.entry), s = num(pl.stop), t1 = num(pl.tp1), t2 = num(pl.tp2), tags = [];
    var inR = function (p) { return p !== null && p >= lo && p <= hi; };
    var wx = L + plotW * 0.78;
    if (inR(e) && s !== null) { var ys = Math.max(T, Math.min(H - B, y(s))); sv("rect", { x: wx, y: Math.min(y(e), ys), width: W - R - wx, height: Math.abs(y(e) - ys), fill: "var(--m-bear)", "fill-opacity": 0.1 }, svg); }
    var far = t2 !== null ? t2 : t1;
    if (inR(e) && far !== null) { var yf = Math.max(T, Math.min(H - B, y(far))); sv("rect", { x: wx, y: Math.min(y(e), yf), width: W - R - wx, height: Math.abs(y(e) - yf), fill: "var(--m-bull)", "fill-opacity": 0.1 }, svg); }
    [["entry", e, "var(--m-blue)", "#08101C", tx("入场", "Entry")], ["stop", s, "var(--m-bear)", "#FFFFFF", tx("止损", "Stop")], ["tp1", t1, "var(--m-bull)", "#08101C", tx("目标1", "TP1")], ["tp2", t2, "var(--m-bull)", "#08101C", tx("目标2", "TP2")]].forEach(function (d) {
      if (!inR(d[1])) return;
      sv("line", { x1: L, x2: W - R, y1: y(d[1]), y2: y(d[1]), stroke: d[2], "stroke-width": 1.5 }, svg);
      tags.push({ y: y(d[1]), text: Math.round(d[1]).toLocaleString("en-US"), fill: d[2], ink: d[3] });
      labels.push({ y: y(d[1]) - 4, x: W - R - 46, text: d[4], strength: 99 });
    });

    palList().forEach(function (a) {                                            // your price alerts that are still waiting
      var p = sh(a.price); if (a.at || !inR(p)) return;
      sv("line", { x1: L, x2: W - R, y1: y(p), y2: y(p), stroke: "#A78BFA", "stroke-width": 1, "stroke-dasharray": "2 3" }, svg);
      tags.push({ y: y(p), text: "🔔" + Math.round(p).toLocaleString("en-US"), fill: "#A78BFA", ink: "#08101C" });
    });
    if (inR(price)) {
      sv("line", { x1: L, x2: W - R, y1: y(price), y2: y(price), stroke: "var(--m-gold)", "stroke-width": 1.25 }, svg);
      tags.push({ y: y(price), text: fmt(price, 1), fill: "var(--m-gold)", ink: "#08101C" });
    }

    // labels: strongest first, skip any that would collide
    var placed = [];
    labels.sort(function (a, b) { return b.strength - a.strength; }).forEach(function (lb) {
      if (lb.y < T + 9 || lb.y > H - B - 3) return;
      var tw = 0; for (var ci = 0; ci < lb.text.length; ci++) tw += lb.text.charCodeAt(ci) > 255 ? 10.6 : 6.35;
      if (lb.x + tw + 6 > W - R) return;
      for (var k = 0; k < placed.length; k++) if (Math.abs(placed[k].y - lb.y) < 14 && lb.x < placed[k].x1 + 6 && lb.x + tw > placed[k].x0 - 6) return;
      placed.push({ y: lb.y, x0: lb.x, x1: lb.x + tw });
      sv("rect", { x: lb.x - 4, y: lb.y - 10.5, width: tw + 8, height: 14, rx: 3, fill: "var(--bg2)", "fill-opacity": 0.86 }, svg);
      sv("text", { x: lb.x, y: lb.y, style: "fill:var(--text)" }, svg).textContent = lb.text;
    });

    // axis tags: keep them apart, and never print a tick under one
    tags.sort(function (a, b) { return a.y - b.y; });
    for (var q = 1; q < tags.length; q++) if (tags[q].y - tags[q - 1].y < 17) tags[q].y = tags[q - 1].y + 17;
    ticks.forEach(function (tk) {
      for (var k = 0; k < tags.length; k++) if (Math.abs(tags[k].y - tk.y) < 15) return;
      sv("text", { x: W - R + 8, y: tk.y + 3.5 }, svg).textContent = tk.text;
    });
    tags.forEach(function (g) {
      var ty = Math.max(T + 8, Math.min(H - B - 8, g.y));
      sv("rect", { x: W - R + 3, y: ty - 8.5, width: R - 5, height: 17, rx: 4, fill: g.fill }, svg);
      sv("text", { x: W - R + 8, y: ty + 3.5, style: "fill:" + g.ink + ";font-weight:600" }, svg).textContent = g.text;
    });

    // time axis
    var mode = S.tf === "D" || S.tf === "4H" ? "d" : S.tf === "1H" ? "dt" : "t", cnt = W < 560 ? 3 : mode === "dt" ? 4 : 5;
    for (var a = 0; a < cnt; a++) {
      var idx = Math.round(a * (n - 1) / (cnt - 1));
      sv("text", { x: x(idx), y: H - 7, "text-anchor": a === 0 ? "start" : a === cnt - 1 ? "end" : "middle" }, svg).textContent = sgt(bars[idx][0] * 1000, mode === "t" && a === 0 ? "dt" : mode);
    }

    // hover layer
    var vl = sv("line", { y1: T, y2: H - B, stroke: "var(--dim)", "stroke-width": 1, visibility: "hidden" }, svg);
    var hl = sv("line", { x1: L, x2: W - R, stroke: "var(--dim)", "stroke-width": 1, visibility: "hidden" }, svg);
    var ab = sv("rect", { x: W - R + 3, width: R - 5, height: 17, rx: 4, fill: "var(--bg4)", visibility: "hidden" }, svg);
    var at = sv("text", { x: W - R + 8, style: "fill:var(--ink);font-weight:600", visibility: "hidden" }, svg);
    sv("rect", { x: L, y: T, width: plotW, height: H - T - B, fill: "transparent" }, svg);
    box.appendChild(svg);
    tip = h("div", { class: "tip", hidden: true }); box.appendChild(tip);
    CH = { bars: bars, n: n, i: n - 1, live: live, sig: sigAt };

    function show(i, py) {
      i = Math.max(0, Math.min(n - 1, i)); CH.i = i;
      var b = bars[i], cx = x(i), pr = py === null ? b[4] : hi - (py - T) / (H - T - B) * (hi - lo), yy = py === null ? y(b[4]) : py;
      vl.setAttribute("x1", cx); vl.setAttribute("x2", cx); vl.setAttribute("visibility", "visible");
      hl.setAttribute("y1", yy); hl.setAttribute("y2", yy); hl.setAttribute("visibility", "visible");
      ab.setAttribute("y", yy - 8.5); ab.setAttribute("visibility", "visible");
      at.setAttribute("y", yy + 3.5); at.textContent = fmt(pr, 1); at.setAttribute("visibility", "visible");
      clear(tip); tip.hidden = false;
      var chg = (b[4] - b[1]) / b[1] * 100;
      tip.appendChild(h("div", { class: "t", text: P.TF_ZH[S.tf] + " · " + sgt(b[0] * 1000, S.tf === "D" ? "d" : "dt") + " SGT" + (live && i === n - 1 ? tx(" · 还没收盘", " · not closed yet") : "") }));
      [[tx("开盘", "Open"), fmt(b[1], 2)], [tx("最高", "High"), fmt(b[2], 2)], [tx("最低", "Low"), fmt(b[3], 2)], [tx("收盘", "Close"), fmt(b[4], 2)], [tx("涨跌", "Change"), (chg >= 0 ? "▲ +" : "▼ −") + Math.abs(chg).toFixed(2) + "%"]].forEach(function (r) {
        tip.appendChild(h("div", { class: "r" }, [h("span", { text: r[0] }), h("b", { text: r[1] })]));
      });
      (CH.sig[i] || []).forEach(function (sg) {                                 // the paper record's signals on this candle
        var d = sg.side === "做空" || sg.side === "short" ? -1 : 1, r = num(sg.R), st = sg.status;
        tip.appendChild(h("div", { class: "r" }, [h("span", { text: (d > 0 ? "▲ " : "▼ ") + tx("信号 #", "Signal #") + sg.id + " " + (d > 0 ? tx("买 ", "buy ") : tx("卖 ", "sell ")) + fmt(sg.entry, 1) }),
          h("b", { text: st === "skipped" ? tx("跳过（已有模拟单）", "skipped (a paper trade was on)") : r === null ? tx("持有中", "still on") : (st === "target" ? tx("到目标 ", "target ") : st === "stop" ? tx("止损 ", "stop ") : "") + sgn(r, r % 1 ? 1 : 0) + "R" })]));
      });
      var scale = box.clientWidth / W, tw = tip.offsetWidth, lf = cx * scale + 14;
      if (lf + tw > box.clientWidth - R * scale) lf = cx * scale - tw - 14;
      tip.style.left = Math.max(4, lf) + "px"; tip.style.top = Math.max(4, Math.min(yy * scale - 20, box.clientHeight - tip.offsetHeight - 8)) + "px";
    }
    function hide() { [vl, hl, ab, at].forEach(function (el) { el.setAttribute("visibility", "hidden"); }); tip.hidden = true; }
    function at2(ev) { var r = svg.getBoundingClientRect(), k = W / r.width; return { px: (ev.clientX - r.left) * k, py: (ev.clientY - r.top) * k }; }
    svg.addEventListener("pointermove", function (ev) { var p = at2(ev); if (p.px < L || p.px > W - R || p.py < T || p.py > H - B) { hide(); return; } show(Math.floor((p.px - L) / cw), p.py); });
    svg.addEventListener("pointerleave", hide);
    svg.addEventListener("click", function (ev) {
      if (!S.armed) return; var p = at2(ev); if (p.py < T || p.py > H - B) return;
      setField(S.armed, Math.round((hi - (p.py - T) / (H - T - B) * (hi - lo)) * 10) / 10);
    });
    svg.addEventListener("keydown", function (ev) {
      if (ev.key === "ArrowLeft") { show(CH.i - 1, null); ev.preventDefault(); }
      else if (ev.key === "ArrowRight") { show(CH.i + 1, null); ev.preventDefault(); }
      else if (ev.key === "Escape") hide();
    });
    svg.addEventListener("focus", function () { show(CH.i, null); });
    svg.addEventListener("blur", hide);
    box.classList.toggle("picking", !!S.armed);
  }
  function fillTable() {
    var d = $("tbl"), body = $("tbl-body"); if (!d.open || !CH) return;
    clear(body);
    var tb = h("tbody");
    CH.bars.slice().reverse().forEach(function (b, k) { tb.appendChild(h("tr", null, [h("td", { text: sgt(b[0] * 1000, S.tf === "D" ? "d" : "dt") + (CH.live && k === 0 ? tx("（未收盘）", " (open)") : "") }), h("td", { text: fmt(b[1], 2) }), h("td", { text: fmt(b[2], 2) }), h("td", { text: fmt(b[3], 2) }), h("td", { text: fmt(b[4], 2) })])); });
    body.appendChild(h("table", null, [h("thead", null, [h("tr", null, [h("th", { text: P.TF_ZH[S.tf] + " · SGT" }), h("th", { text: tx("开", "O") }), h("th", { text: tx("高", "H") }), h("th", { text: tx("低", "L") }), h("th", { text: tx("收", "C") })])]), tb]));
  }

  // ---------- levels, gaps, patterns ----------
  function levelRow(l) {
    var p = sh(l.price), d = p - sh(S.live);
    var dots = h("span", { class: "str", title: tx("重合的依据越多越满", "Fuller when more reasons land on it") }), lv = l.strength >= 6 ? 3 : l.strength >= 3 ? 2 : 1;
    for (var k = 0; k < 3; k++) dots.appendChild(h("i", { class: k < lv ? "on" : "" }));
    var li = h("li", { class: l.side, tabindex: "0", role: "button", "aria-label": fmt(p, 1) + " " + l.labels.join(tx("，", ", ")) }, [h("span", { class: "bar" }), h("b", { text: fmt(p, 1) }), h("span", { class: "lb" }, [l.labels.join(" · "), dots]), h("span", { class: "dist", text: (d >= 0 ? tx("高 ", "+") : tx("低 ", "−")) + fmt(Math.abs(d), 1) })]);
    var pick = function () {
      if (S.armed) { setField(S.armed, Math.round(p * 10) / 10); return; }
      S.openLevel = S.openLevel === l.price ? null : l.price; renderLevels();
    };
    li.addEventListener("click", pick);
    li.addEventListener("keydown", function (ev) { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(); } });
    li.addEventListener("mouseenter", function () { hlLevel(l.price, true); }); li.addEventListener("mouseleave", function () { hlLevel(l.price, false); });
    return li;
  }
  function hlLevel(raw, on) { var el = $("chart").querySelector('.lv[data-lv="' + raw + '"]'); if (el) el.classList.toggle("hl", on); }
  function renderLevels() {
    var E = S.E, LV = P.levels(E), ul = clear($("ladder")), nowDone = false;
    var addNow = function () { ul.appendChild(h("li", { class: "now" }, [h("span", { class: "bar" }), h("b", { text: fmt(sh(S.live), 1) }), h("span", { class: "lb", text: tx("现价", "Price now") }), h("span", { class: "dist" })])); nowDone = true; };
    LV.points.forEach(function (l) {
      if (!nowDone && l.side === "sup") addNow();
      ul.appendChild(levelRow(l));
      if (S.openLevel === l.price) {
        var q = h("span", { class: "quick" });
        FIELDS.forEach(function (f) { q.appendChild(h("button", { type: "button", text: tx("设为", "Set as ") + FIELD_ZH[f], onclick: function (ev) { ev.stopPropagation(); S.openLevel = null; setField(f, Math.round(sh(l.price) * 10) / 10); renderLevels(); } })); });
        ul.appendChild(h("li", { class: "act" }, [q]));
      }
    });
    if (!nowDone) addNow();

    var zl = clear($("zones")), zs = LV.zones.filter(function (z) { return z.tf !== "W" || z.side === "in"; }).slice(0, 8);
    if (!zs.length) zl.appendChild(h("p", { class: "note", text: tx("附近没有还留着的缺口。", "No unfilled gaps nearby.") }));
    zs.forEach(function (z) {
      var top = sh(z.top), bot = sh(z.bottom), pr = sh(S.live);
      var st = z.side === "in" ? tx("价格在里面", "price inside") : z.side === "res" ? tx("在上方 ", "above, ") + fmt(bot - pr, 1) : tx("在下方 ", "below, ") + fmt(pr - top, 1);
      zl.appendChild(h("div", { class: "zi " + z.polarity + (z.side === "in" ? " in" : "") }, [h("span", { class: "bar" }), h("div", null, [h("div", { class: "zt", text: z.label + (z.tapped ? "" : tx(" · 还没被碰过", " · not touched yet")) }), h("div", { class: "zr", text: fmt(bot, 1) + " – " + fmt(top, 1) })]), h("span", { class: "zs", text: st })]));
    });

    var pt = clear($("patterns")), any = false, Rp = P.regime(E), pw = P.words();
    if (pw.patNote) pt.appendChild(h("p", { class: "note", text: pw.patNote }));
    P.TF_ORDER.forEach(function (tf) {
      var t = E.tfs[tf]; if (!t || t.error) return;
      (t.patterns || []).forEach(function (p) {
        any = true;
        var pd = P.patternWay(p), rel = !pd ? "" : tx(" · 已完成", " · finished") + (!Rp.dir ? "" : pd === Rp.dir ? tx("，和大方向一致", ", with the big trend") : tx("，和大方向相反", ", against the big trend"));
        var bits = [], pl = P.patternPlan(p, E.price);
        if (pl) {
          bits.push(EN ? (pl.done ? (pl.dir > 0 ? "buy (now) " : "sell (now) ") : (pl.dir > 0 ? "buy on a close above " : "sell on a close below ")) + fmt(sh(pl.entry), 1) + " · stop SL " + fmt(sh(pl.stop), 1) + " · target TP " + fmt(sh(pl.target), 1) + " · R:R " + pl.rr.toFixed(2) + (pl.rr < 1 ? " (below 1, " + (pl.done ? "mostly run already, not worth chasing)" : "not worth taking)") : "")
            : (pl.done ? (pl.dir > 0 ? "买入（现价）" : "卖出（现价）") : (pl.dir > 0 ? "收盘站上才买 " : "收盘跌破才卖 ")) + fmt(sh(pl.entry), 1) + " · 止损 SL " + fmt(sh(pl.stop), 1) + " · 目标 TP " + fmt(sh(pl.target), 1) + " · 盈亏比 " + pl.rr.toFixed(2) + (pl.rr < 1 ? "（低于 1，" + (pl.done ? "大部分已走完，不值得追）" : "不值得做）") : ""));
        } else {
          if (num(p.level) !== null) bits.push(tx("关键位 ", "key level ") + fmt(sh(p.level), 1));
          if (num(p.upper) !== null) bits.push(tx("上沿 ", "upper ") + fmt(sh(p.upper), 1) + tx(" · 下沿 ", " · lower ") + fmt(sh(p.lower), 1));
        }
        pt.appendChild(h("div", { class: "pat " + p.bias }, [h("span", { class: "t", text: P.TF_ZH[tf] + " · " + P.patternText(p) + (p.bias === "bullish" ? tx("（偏多）", " (bullish)") : p.bias === "bearish" ? tx("（偏空）", " (bearish)") : "") }), h("span", { class: "s", text: P.statusText(p.status) + rel }), bits.length ? h("span", { class: "s mono", text: bits.join(" · ") }) : null]));
      });
    });
    if (!any) pt.appendChild(h("p", { class: "note", text: tx("各周期暂时没有清晰的形态。", "No clear pattern on any timeframe right now.") }));
  }

  // ---------- the chart pattern under the price ----------
  // The patterns on the daily, 4-hour and 1-hour charts (finished ones first), each drawn on its own candles with its
  // textbook levels (assets/pattern-chart.js). Reference only: the replay found no edge in patterns.
  function patItems() {
    var out = [];
    ["D", "4H", "1H"].forEach(function (tf) { var t = S.E.tfs[tf]; if (!t || t.error) return; (t.patterns || []).forEach(function (p) { if (p.geo) out.push({ tf: tf, p: p, done: P.patternWay(p), key: tf + "|" + p.name }); }); });
    return out.sort(function (a, b) { return (b.done ? 1 : 0) - (a.done ? 1 : 0); });
  }
  var patW = 0; window.addEventListener("resize", function () { var b = $("v-pat"); if (b && !b.hidden && Math.abs(b.clientWidth - patW) > 40) { patW = b.clientWidth; renderPatChart(true); } });
  function renderPatChart(force) {
    var box = $("v-pat"); if (!box || !S.E || !S.feed || !window.PatChart) return;
    if (!force && S.patE === S.E) return; S.patE = S.E;
    var list = patItems(), Rp = P.regime(S.E); clear(box); box.hidden = false; patW = box.clientWidth;
    var it = list.filter(function (x) { return x.key === S.patSel; })[0] || list[0];
    var head = h("div", { class: "vp-h" }, [h("span", { class: "vp-k" }, [tx("图表形态", "Chart pattern"), h("i", { text: tx("参考，不是信号", "reference, not a signal") })])]);
    if (list.length > 1) head.appendChild(h("div", { class: "vp-tabs" }, list.map(function (x) {
      return h("button", { type: "button", "aria-pressed": String(x === it), text: P.TF_ZH[x.tf] + " " + P.patternText(x.p), onclick: function () { S.patSel = x.key; renderPatChart(true); } });
    })));
    box.appendChild(head);
    if (!it) { S.patChart = S.patPlan = S.patP = null; box.appendChild(h("p", { class: "vp-none", text: tx("日线、4 小时、1 小时现在都没有清楚的形态。出现双顶、头肩、三角形、楔形、通道或旗形时，会画在这里。", "No clear pattern on the daily, 4-hour or 1-hour right now. When a double top or bottom, head and shoulders, triangle, wedge, channel or flag forms, it is drawn here.") })); return; }
    var p = it.p, pl = P.patternPlan(p, S.E.price), way = it.done;
    var rel = !way || !Rp.dir ? "" : way === Rp.dir ? tx("，和大方向一致", ", with the big trend") : tx("，和大方向相反", ", against the big trend");
    box.appendChild(h("p", { class: "vp-s" }, [h("b", { text: P.TF_ZH[it.tf] + " · " + P.patternText(p) }), h("span", { class: p.bias === "bullish" ? "up" : p.bias === "bearish" ? "dn" : "", text: p.bias === "bullish" ? tx("（偏多）", " (bullish)") : p.bias === "bearish" ? tx("（偏空）", " (bearish)") : tx("（没有方向）", " (no direction)") }), " " + P.statusText(p.status) + rel,
      // 形态说明 (assets/pattern-guide.js): how to spot it, and its textbook entry, stop and target with these prices
      window.PatGuide ? h("button", { type: "button", class: "vp-how", text: tx("ⓘ 怎么认 · 进场止损止盈", "ⓘ How to spot & trade it"), onclick: function (ev) {
        PatGuide.open(p, { tf: it.tf, fmt: function (v) { return fmt(sh(v), 1); }, price: function () { return num(S.live); }, priceWord: marketOpen() ? tx("现价", "Price now") : tx("收盘价", "Last close"),
          market: M.name, live: true, replay: "data/" + M.id + "-backtest.json", replayName: M.name, opener: ev.currentTarget });
      } }) : null]));
    var rows = (S.feed.K[it.tf] || []).filter(function (k) { return k[6] < Date.now(); }), Lv = marketOpen() ? num(S.live) : null;
    var chart = PatChart.draw(rows, p, { fmt: function (v) { return fmt(sh(v), 1); }, plan: pl, tfLabel: P.TF_ZH[it.tf], title: EN ? P.TF_ZH[it.tf] + " " + P.patternText(p) + " chart" : P.TF_ZH[it.tf] + P.patternText(p) + "形态图", w: box.clientWidth - 28, live: Lv, bar: Lv !== null ? formingBar(it.tf) : null });
    S.patChart = chart || null; S.patPlan = pl || null; S.patTf = it.tf; S.patP = p;
    if (chart) box.appendChild(chart); else box.appendChild(h("p", { class: "vp-none", text: tx("这个形态的 K 线还没读到，下一次刷新再画。", "This pattern's candles are not loaded yet; it is drawn at the next refresh.") }));
    box.appendChild(h("p", { class: "vp-live", id: "vp-live" }));
    var more = h("details", { class: "vp-more" }, [h("summary", { text: tx("形态的价位、提醒和成绩", "Its levels, alerts and record") })]); if (S.patOpen) more.open = true;
    more.addEventListener("toggle", function () { S.patOpen = more.open; }); box.appendChild(more);
    if (pl) more.appendChild(h("p", { class: "vp-plan", id: "vp-plan", text: patPlanText(pl) }));
    more.appendChild(h("div", { class: "vp-pal", id: "vp-pal" })); renderPatPal();
    paintPatLive();
    more.appendChild(h("p", { class: "vp-n", text: tx("参考，不是信号：回放里形态单独拿来做没有优势（按它自己的止损和目标，大约六成赢、平均约 0R）。它的用处是标出关键位、目标和失效位；进场仍以这页的结论为准。每根 15 分钟 K 线收盘后重算。", "Reference, not a signal: in the replay patterns had no edge on their own (with their own stop and target, about six in ten won, about 0R on average). They mark key levels, targets and where a move fails; entries still go by the answer on this page. Worked out again after every 15-minute close.") }));
  }

  // The pattern's own textbook trade in one line. A pattern that has already broken is entered at the price now, so
  // its line follows the live price (paintPatLive).
  function patPlanText(pl) {
    return EN ? "The pattern's own trade: " + (pl.done ? (pl.dir > 0 ? "broke up, price now " : "broke down, price now ") : (pl.dir > 0 ? "on a close above " : "on a close below ")) + fmt(sh(pl.done ? pl.entry : pl.trigger), 1) + " · fails " + fmt(sh(pl.stop), 1) + " · target " + fmt(sh(pl.target), 1) + " · R:R " + pl.rr.toFixed(2) + (pl.rr < 1 ? " (below 1)" : "")
      : "形态自己的做法：" + (pl.done ? (pl.dir > 0 ? "已向上突破，现价 " : "已向下突破，现价 ") : (pl.dir > 0 ? "收盘站上 " : "收盘跌破 ")) + fmt(sh(pl.done ? pl.entry : pl.trigger), 1) + " · 失效 " + fmt(sh(pl.stop), 1) + " · 目标 " + fmt(sh(pl.target), 1) + " · 盈亏比 " + pl.rr.toFixed(2) + (pl.rr < 1 ? "（低于 1）" : "");
  }
  // The pattern chart between candle closes: the live price and the candle still forming drawn on it, and how far the
  // price is from the pattern's levels. The pattern itself is worked out again after every 15-minute close (renderAll
  // after refresh), on closed candles only. Called from paintLive, so it moves with every price the page shows.
  function paintPatLive() {
    var line = $("vp-live"); if (!line) return;
    var open = marketOpen(), L = open ? num(S.live) : null, pl = S.patPlan, f = function (v) { return fmt(sh(v), 1); };
    // a price that has left the drawn scale (a gap, a fast move): the chart is drawn again around it, at most every 10 s
    if (S.patChart && S.patChart.setLive && S.patChart.setLive(L, L !== null ? formingBar(S.patTf) : null) === false && Date.now() - (S.patFit || 0) > 10000) { S.patFit = Date.now(); renderPatChart(true); return; }
    var pe = $("vp-plan");
    if (pe && L !== null && pl && pl.done) { var p2 = P.patternPlan(S.patP, L); pe.textContent = p2 ? patPlanText(p2) : tx("形态自己的做法：按现价已经没有（价格已过它的目标或失效位）", "The pattern's own trade: none left at this price (it is past the target or where the pattern fails)"); }
    var bits = [];
    if (L !== null && pl) {
      var gap = function (v) { return fmt(Math.abs(L - v), 1); };
      if (!pl.done && num(pl.trigger) !== null) {
        var past = pl.dir > 0 ? L > pl.trigger : L < pl.trigger;
        bits.push(past ? (EN ? "price is already " + gap(pl.trigger) + (pl.dir > 0 ? " above" : " below") + " the break level " + f(pl.trigger) + ": it counts only if the " + P.TF_ZH[S.patTf] + " candle closes there" : "现价已经" + (pl.dir > 0 ? "高于" : "低于") + "突破位 " + f(pl.trigger) + " " + gap(pl.trigger) + "：要" + P.TF_ZH[S.patTf] + " K 线收在那边才算")
          : (EN ? gap(pl.trigger) + " from the break level " + f(pl.trigger) : "离突破位 " + f(pl.trigger) + " 还有 " + gap(pl.trigger)));
      }
      if (num(pl.stop) !== null) bits.push((pl.dir > 0 ? L <= pl.stop : L >= pl.stop) ? (EN ? "price is through where it fails (" + f(pl.stop) + ")" : "现价已过失效位 " + f(pl.stop)) : (EN ? gap(pl.stop) + " from where it fails" : "离失效位 " + gap(pl.stop)));
      if (num(pl.target) !== null) bits.push((pl.dir > 0 ? L >= pl.target : L <= pl.target) ? (EN ? "target " + f(pl.target) + " reached" : "已到目标 " + f(pl.target)) : (EN ? gap(pl.target) + " from the target" : "离目标 " + gap(pl.target)));
    } else if (L !== null && S.patP) {      // no trade left in it (target already passed, or no direction): where price stands against its own levels
      var pp = S.patP, d = P.patternWay(pp) || (pp.bias === "bullish" ? 1 : pp.bias === "bearish" ? -1 : 0), tg = num(pp.target), iv = num(pp.invalid), far = function (v) { return fmt(Math.abs(L - v), 1); };
      if (d && tg !== null) bits.push((d > 0 ? L >= tg : L <= tg) ? (EN ? "price is past its target " + f(tg) + ": the measured move is done" : "现价已过它的目标 " + f(tg) + "：量度的幅度已经走完") : (EN ? far(tg) + " from its target " + f(tg) : "离它的目标 " + f(tg) + " 还有 " + far(tg)));
      if (d && iv !== null) bits.push((d > 0 ? L <= iv : L >= iv) ? (EN ? "price is through where it fails (" + f(iv) + ")" : "现价已过失效位 " + f(iv)) : (EN ? far(iv) + " from where it fails" : "离失效位 " + far(iv)));
    }
    var at = S.lastRun ? sgt(S.lastRun, "t") : "--:--";
    clear(line);
    line.appendChild(h("span", { class: "vp-dot" + (open ? " on" : "") }));
    line.appendChild(h("b", { text: open ? (EN ? "Live " + (L !== null ? fmt(sh(L), 1) : "—") : "现价 " + (L !== null ? fmt(sh(L), 1) : "—")) : tx("休市中", "Market closed") }));
    line.appendChild(document.createTextNode(!open ? (EN ? ": opens " + openWords() + ". From the open, the live price and the candle still forming are drawn on the chart." : "：" + openWords() + "开盘。开盘后，现价和正在走的这根 K 线会实时画在图上。")
      : (bits.length ? tx("：", ": ") + bits.join(tx("；", "; ")) : "") + tx(" · ", " · ") + (EN ? "checked " + at : at + " 重算")));
  }

  // ---------- plan ----------
  function persistPlan() { LS.set("plan", S.plan); LS.set("acct", S.acct); }
  function syncInputs() {
    FIELDS.forEach(function (f) { var v = num(S.plan[f]); $("in-" + f).value = v === null ? "" : String(Math.round(v * 100) / 100); });
    $("in-bal").value = num(S.acct.balance) === null ? "" : S.acct.balance;
    $("in-risk").value = num(S.acct.riskPct) === null ? "" : S.acct.riskPct;
    $("in-contract").value = S.acct.contract; $("in-step").value = S.acct.lotStep; $("in-spread").value = S.acct.spread; $("in-lev").value = num(S.acct.leverage) || 100;
    $("in-note").value = S.plan.note || "";
    all("[data-side]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-side") === S.plan.side)); });
  }
  function replan() { persistPlan(); syncInputs(); if (S.E) renderCands(); renderPlan(); drawChart(); }
  function setField(f, v) {
    S.plan[f] = v; S.armed = null; touched(); replan(); renderArm();
    var el = $("in-" + f).closest(".f"); el.classList.add("flash"); setTimeout(function () { el.classList.remove("flash"); }, 700);
  }
  function renderArm() {
    all("[data-pick]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-pick") === S.armed)); });
    var hint = $("pickhint"); hint.hidden = !S.armed;
    if (S.armed) hint.textContent = EN ? "Picking the " + FIELD_ZH[S.armed] + ": tap a price on the chart to fill it in. Tap ⌖ again to cancel." : "正在选「" + FIELD_ZH[S.armed] + "」：在图表上点一个价位就填好了。再点一次 ⌖ 取消。";
    $("chart").classList.toggle("picking", !!S.armed);
  }
  function touched() { S.plan.at = Date.now(); }                                // when the prices were last set: old ones are flagged
  function hasPlan() { return num(S.plan.entry) !== null && num(S.plan.stop) !== null; }
  function clearPlan() { S.plan = { side: S.plan.side, entry: null, stop: null, tp1: null, tp2: null, note: "", at: null }; S.manual = { _d: TODAY }; LS.set("manual", S.manual); replan(); }
  function loadCandidate(c, label) {
    S.plan.side = c.side; S.plan.entry = c.entry; S.plan.stop = c.stop; S.plan.tp1 = c.tp1; S.plan.tp2 = c.tp2; touched();
    replan(); toast(tx("已填好：", "Filled in: ") + label);
  }
  function shownCand(c) { return { side: c.side, entry: r1(sh(c.entry)), stop: r1(sh(c.stop)), tp1: r1(sh(c.tp1)), tp2: r1(sh(c.tp2)) }; }
  function isSel(c) { return S.plan.side === c.side && num(S.plan.entry) !== null && Math.abs(S.plan.entry - c.entry) < 0.06 && num(S.plan.stop) !== null && Math.abs(S.plan.stop - c.stop) < 0.06 && (num(S.plan.tp1) === null) === (num(c.tp1) === null); }
  function renderCands() {
    var el = clear($("cands")), E = S.E, R = P.regime(E), any = false, picked = false;
    var card = function (k, side, tagline, line, sub, rr, label, live) {
      var on = isSel(k); any = true; if (on) picked = true;
      var btn = h("button", { type: "button", class: "cand" + (on ? " sel" : ""), "aria-pressed": String(on), title: tx("把这个方案填进计划", "Put this plan in the planner") }, [
        h("span", { class: "cs " + side, text: side === "long" ? tx("▲ 做多", "▲ Long") : tx("▼ 做空", "▼ Short") }),
        h("span", null, [h("div", { class: "ct", text: line }), h("div", { class: "cd", text: tagline + (sub ? " · " + sub : "") })]),
        h("span", { class: "cr" }, [rr === null ? tx("跟踪", "Trail") : rr.toFixed(1) + "R", h("small", { text: rr === null ? tx("不设目标", "no target") : tx("赚赔比", "reward:risk") })])
      ]);
      btn.addEventListener("click", function () { loadCandidate(live ? live() || k : k, label); });
      el.appendChild(btn);
    };
    if (R.dir) [false, true].forEach(function (trail) {
      var k = P.systemPlan(E, R.dir, { trail: trail }); if (!k) return; var buy = R.dir > 0;
      card(k, k.side, R.full ? tx("回放里有优势的情形", "The situation with an edge in the replay") : tx("大方向对了，等小周期转回来再用", "Big trend right; use it once the small timeframes turn back"), (buy ? tx("现价买入 ", "Buy now ") : tx("现价卖出 ", "Sell now ")) + fmt(k.entry, 0) + tx(" · 止损 ", " · stop ") + fmt(k.stop, 0) + (trail ? tx(" · 跟踪止损", " · trailing stop") : tx(" · 目标 ", " · target ") + fmt(k.tp1, 0)),
        EN ? "Stop $" + fmt(k.dist, 0) + " = 3 × the 1-hour ATR" : "止损 " + fmt(k.dist, 0) + " 美元 = 3 倍小时波幅", trail ? null : P.SYS.targetR, trail ? tx("跟踪止损方案", "Trailing-stop plan") : tx("目标 3R 方案", "3R target plan"), function () { return sysPlanNow(trail); });
    });
    else {
      el.appendChild(h("p", { class: "note", text: tx("现在没有信号，所以这里没有方案。周线、日线、4 小时同向以后，会自动出现按规则算好的价位。", "No signal now, so no plan here. Once weekly, daily and 4-hour agree, the rule's prices appear here by themselves.") }));
      var H1 = E.tfs["1H"];
      if (H1 && H1.atr && num(E.price) !== null) {                              // a worked example to learn the sizing on, clearly not a signal
        var row = h("div", { class: "prac" }, [h("span", { text: tx("想先熟悉手数怎么算？按现价生成一个示例（不是信号）：", "Want to practise the sizing first? Make an example at the price now (not a signal):") })]);
        [1, -1].forEach(function (d) { row.appendChild(h("button", { type: "button", class: "btn sm ghost", text: d > 0 ? tx("▲ 练习做多", "▲ Practise long") : tx("▼ 练习做空", "▼ Practise short"), onclick: function () { var k = P.systemPlan(S.E, d, {}); if (k) loadCandidate(k, tx("练习方案（不是信号）", "Practice plan (not a signal)")); } })); });
        el.appendChild(row);
      }
    }
    var pxNow = num(S.live) !== null ? S.live : num(E.price);
    S.daily.forEach(function (d) {
      if (pxNow !== null && (pxNow - d.stop) * (d.side === "short" ? -1 : 1) <= 0) return;   // price already through its stop
      var buy = d.side === "long", k = { side: d.side, entry: r1(d.entry), stop: r1(d.stop), tp1: d.tp1 === null ? null : r1(d.tp1), tp2: d.tp2 === null ? null : r1(d.tp2) };
      card(k, d.side, tx("来自每日分析，没有回放过", "From the daily brief, not replayed"), EN ? (buy ? "Buy " : "Sell ") + fmt(k.entry, 0) + " · stop " + fmt(k.stop, 0) + (k.tp1 !== null ? " · target " + fmt(k.tp1, 0) : "") : fmt(k.entry, 0) + (buy ? " 买入" : " 卖出") + " · 止损 " + fmt(k.stop, 0) + (k.tp1 !== null ? " · 目标 " + fmt(k.tp1, 0) : ""), "", d.rr, tx("每日分析的方案", "The daily brief's plan"));
    });
    S.cardState = !any ? "na" : picked ? "done" : "";
  }
  // What 0.01 lot is worth at the live price: the money each move makes, the loss at the stop (the plan's, else the
  // rule's 3 x 1-hour ATR), the contract value and its margin, and the lots this account can take at that stop.
  function renderLotRef() {
    var el = $("lotref"); if (!el) return; clear(el);
    var px = num(S.live) !== null ? S.live : S.E ? num(S.E.price) : null, c = num(S.acct.contract) || M.contract, lev = num(S.acct.leverage) || 100;
    var step = num(S.acct.lotStep) || 0.01, spread = num(S.acct.spread) || 0, H1 = S.E && S.E.tfs["1H"], mine = hasPlan();
    var dist = mine ? Math.abs(S.plan.entry - S.plan.stop) : H1 && H1.atr ? 3 * H1.atr : null, sw = mine ? tx("你的止损", "Your stop") : tx("规则止损", "The rule's stop");
    var mv = M.moves || [1, 10], qty = function (l) { var q = Math.round(l * c * 1e6) / 1e6; return q.toLocaleString("en-US", { maximumFractionDigits: 4 }) + " " + M.unitShort; };
    el.appendChild(h("div", { class: "lr-t" }, [h("b", { text: tx("0.01 手等于多少", "What 0.01 lot is") }), px !== null ? h("span", { text: tx("按现价 ", "At ") + fmt(px, M.pxDec) + tx(" · 1 手 = ", " · 1 lot = ") + qty(1) }) : null]));
    var head = EN ? ["Lots", "Size", M.moveWord + " moves $" + mv[0].toLocaleString("en-US"), "moves $" + mv[1].toLocaleString("en-US")].concat(dist !== null ? ["to the stop"] : []) : ["手数", "数量", M.moveWord + "动 $" + mv[0].toLocaleString("en-US"), "动 $" + mv[1].toLocaleString("en-US")].concat(dist !== null ? ["到止损"] : []);
    var body = [0.01, 0.1, 1].map(function (l) {
      var cells = [l.toFixed(2) + tx(" 手", " lots"), qty(l), "±" + P.usd(l * c * mv[0]), "±" + P.usd(l * c * mv[1])].concat(dist !== null ? ["−" + P.usd(l * c * (dist + spread)).replace("−", "")] : []);
      return h("tr", null, cells.map(function (t, i) { return h("td", { "data-l": head[i], class: i === 4 ? "dn" : null, text: t }); }));
    });
    el.appendChild(h("table", { class: "lr-tab" }, [h("thead", null, [h("tr", null, head.map(function (t) { return h("th", { text: t }); }))]), h("tbody", null, body)]));
    var lines = [];
    if (dist !== null) lines.push(EN ? sw + " distance $" + fmt(dist, M.pxDec) + (mine ? "" : " (3 × the 1-hour ATR, the rule's stop until you fill in a plan)") + (spread ? ", spread of $" + spread + " added" : "") : sw + "距离 $" + fmt(dist, M.pxDec) + (mine ? "" : "（3 倍 1 小时波幅，还没填计划时按规则算）") + (spread ? "，已加点差 $" + spread : ""));
    var bal = num(S.acct.balance), pct = num(S.acct.riskPct);
    if (dist !== null && bal && pct) {
      var risk = bal * pct / 100, per = step * c * (dist + spread), n = Math.floor(risk / per + 1e-9);
      lines.push(EN ? "You risk at most " + P.usd(risk) + " a trade; " + step + " lot loses " + P.usd(per) + " at the stop → " + (n ? "at most " + (n * step).toFixed(Math.max(2, Math.round(-Math.log(step) / Math.LN10))) + " lots" : "even " + step + " lot is over the limit, so this one cannot be opened") : "你每笔最多亏 " + P.usd(risk) + "，" + step + " 手到止损亏 " + P.usd(per) + " → " + (n ? "最多 " + (n * step).toFixed(Math.max(2, Math.round(-Math.log(step) / Math.LN10))) + " 手" : "连 " + step + " 手都超过上限，这笔开不了"));
    } else if (dist !== null) lines.push(tx("在上面填账户余额，这里直接告诉你最多做几手", "Fill in your balance above and this tells you the most lots to trade"));
    if (px !== null) lines.push(EN ? "0.01 lot's contract value is about " + P.usd(0.01 * c * px) + "; at 1:" + lev + " leverage it takes about " + P.usd(0.01 * c * px / lev) + " of margin (set your account's leverage in «Contract settings»)" : "0.01 手的合约价值约 " + P.usd(0.01 * c * px) + "，按 1:" + lev + " 杠杆要占保证金约 " + P.usd(0.01 * c * px / lev) + "（杠杆在「合约设置」里改成你账户的）");
    lines.forEach(function (t) { el.appendChild(h("p", { class: "lr-n", text: t })); });
  }
  function currentSize() { return P.size({ side: S.plan.side, entry: S.plan.entry, stop: S.plan.stop, tp1: S.plan.tp1, tp2: S.plan.tp2, balance: S.acct.balance, riskPct: S.acct.riskPct, contract: S.acct.contract, lotStep: S.acct.lotStep, spread: S.acct.spread }); }
  // Auto version of the "stay clear of big data" rule, when the risk calendar gives exact SGT times.
  function newsCheck() {
    var now = Date.now(), ev = S.events.filter(function (e) { return e.timed && e.hi; }); if (!S.events.length) return null;
    if (!ev.length) { var nm = S.events.filter(function (e) { return e.timed && e.ms > now; })[0]; return { id: "news", label: NEWS_MANUAL.label, ok: true, detail: EN ? "Nothing of high impact left on this week's calendar" + (nm ? "; the next medium-impact one is " + nm.name + " (" + nm.date + " " + nm.time.split(" ")[0] + " SGT)" : "") : "本周日历上剩下的都不是高影响数据" + (nm ? "；下一个中等影响的是 " + nm.name + "（" + nm.date + " " + nm.time.split(" ")[0] + " SGT）" : "") }; }
    var next = ev.filter(function (e) { return e.ms > now; })[0], last = ev.filter(function (e) { return e.ms <= now; }).pop();
    if (next && next.ms - now <= 30 * 60000) return { id: "news", label: NEWS_MANUAL.label, ok: false, detail: EN ? next.name + " in " + left(next.ms - now) + ": no new trade in the 30 minutes before a release" : left(next.ms - now) + "后公布 " + next.name + "：数据前 30 分钟不开新仓" };
    if (last && now - last.ms <= 30 * 60000) return { id: "news", label: NEWS_MANUAL.label, ok: false, detail: EN ? last.name + " came out " + left(now - last.ms) + " ago: let the first move finish before entering" : last.name + " 刚公布 " + left(now - last.ms) + "：等第一波走完再进" };
    return { id: "news", label: NEWS_MANUAL.label, ok: true, detail: EN ? (next ? "The next big release is " + next.name + " (" + next.date + " " + next.time.split(" ")[0] + " SGT), in " + left(next.ms - now) : "No timed big release on the calendar yet") : next ? "下一个大数据是 " + next.name + "（" + next.date + " " + next.time.split(" ")[0] + " SGT），还有 " + left(next.ms - now) : "日历上暂时没有带时间的大数据" };
  }
  function manualList() { return newsCheck() ? [STREAK] : [NEWS_MANUAL, STREAK]; }
  function currentChecks(sz) { var ck = S.E ? P.checks(S.E, S.plan, sz) : [], nw = newsCheck(); if (nw) ck.push(nw); return ck; }
  function helper(k) {
    var E = S.E; if (!E) return; var H1 = E.tfs["1H"], dir = S.plan.side === "short" ? -1 : 1, e = num(S.plan.entry), st = num(S.plan.stop);
    var set = function (f, v) { S.plan[f] = r1(v); };
    if (k === "e-now") set("entry", S.live);
    else if (k.slice(0, 2) === "s-") { if (e === null || !H1 || !H1.atr) { toast(tx("先填入场价", "Fill in the entry first")); return; } set("stop", e - dir * parseFloat(k.slice(2)) * H1.atr); }
    else if (k === "t-none") { S.plan.tp1 = null; S.plan.tp2 = null; }
    else if (k === "t-2" || k === "t-3") { if (e === null || st === null) { toast(tx("先填入场价和止损价", "Fill in the entry and stop first")); return; } set("tp1", e + dir * parseFloat(k.slice(2)) * Math.abs(e - st)); S.plan.tp2 = null; }
    else if (k === "t-level") {
      if (e === null) { toast(tx("先填入场价", "Fill in the entry first")); return; }
      var minD = st === null ? 0 : 2 * Math.abs(e - st);                          // nothing closer than 2R
      var pts = P.levels(E, { each: 12 }).points.map(function (l) { return l.price; }).filter(function (p) { return (p - e) * dir >= Math.max(minD, 1); }).sort(function (a, b) { return (a - b) * dir; });
      if (!pts.length) { toast(tx("这个方向上 2R 以外没有关键位", "No key level beyond 2R in this direction")); return; }
      set("tp1", pts[0]); S.plan.tp2 = pts.length > 1 ? r1(pts[1]) : null;
    }
    touched(); replan();
  }
  function ring(done, total, col) {
    var svg = sv("svg", { viewBox: "0 0 44 44", role: "img", "aria-label": EN ? done + " of " + total + " passed" : "通过 " + done + " 项，共 " + total + " 项" }), c = 2 * Math.PI * 18;
    sv("circle", { cx: 22, cy: 22, r: 18, fill: "none", stroke: "var(--bg4)", "stroke-width": 4 }, svg);
    if (done > 0) sv("circle", { cx: 22, cy: 22, r: 18, fill: "none", stroke: col, "stroke-width": 4, "stroke-linecap": "round", "stroke-dasharray": (c * done / total).toFixed(1) + " " + c.toFixed(1), transform: "rotate(-90 22 22)" }, svg);
    sv("text", { x: 22, y: 26, "text-anchor": "middle" }, svg).textContent = done + "/" + total;
    return svg;
  }
  // One line at the top of the plan: how what is typed in compares with the answer at the top of the page.
  function planState(sz) {
    if (!S.E) return null;
    if (S.feed && S.feed.source === "paxg" && P.regime(S.E).full && !(S.srv && S.srv.level === "go")) return ["bad", tx("备用数据：信号没法确认", "Backup data: the signal cannot be confirmed"), tx("现货数据连不上，五个周期同向是用 PAXG 代币算的，和现货可能不一样。先别下单，等现货恢复。", "The spot feed cannot be reached; the five timeframes agreeing comes from the PAXG token and may differ from spot. Do not trade yet; wait for spot to return.")];
    var R = P.regime(S.E), dir = S.plan.side === "short" ? -1 : 1, way = R.dir > 0 ? tx("向上", "up") : tx("向下", "down"), act = R.dir > 0 ? tx("做多", "long") : tx("做空", "short"), mine = dir > 0 ? tx("做多", "long") : tx("做空", "short");
    if (EN) {
      if (!hasPlan()) return R.full ? ["go", "There is a signal now", "Tap the plan in step 1 and the entry, stop and target fill in by themselves."]
        : R.dir ? ["ready", "Big trend " + way + ", waiting for the small timeframes", "You can tap the plan in step 1 to get it ready, and trade once the signal comes."]
        : ["none", "No signal now, no plan needed", "The answer above is «Wait». To practise the sizing, use the practice buttons in step 1."];
      if (!sz.valid) return ["bad", "The prices are not right yet", "See the hints below; one tap fixes them."];
      if (R.dir === dir) return R.full ? ["go", "This trade goes with the signal now", "All five timeframes " + way + ". If the checks below pass, follow the plan."]
        : ["ready", "Right direction, not the time yet", "Wait for the small timeframes to turn back " + way + " and the answer above to say «Go " + act + " with the trend»."];
      if (R.dir === -dir) return ["bad", "This trade is against the trend", "Weekly, daily and 4-hour are all " + way + " and you filled in a " + mine + ". In the replay, trading against the three big trends lost steadily."];
      return ["none", "This is practice, not a signal", "The answer above is «Wait». Use it to practise the sizing; trading it for real now is not advised."];
    }
    if (!hasPlan()) return R.full ? ["go", "现在有信号", "点第 1 步里的方案，入场、止损、目标会自动填好。"]
      : R.dir ? ["ready", "大方向" + way + "，还在等小周期", "可以先点第 1 步里的方案，把计划准备好，等信号出现再下单。"]
      : ["none", "现在没有信号，不用做计划", "上面的结论是「先观望」。想熟悉手数怎么算，可以用第 1 步的练习按钮。"];
    if (!sz.valid) return ["bad", "价位还没填对", "看下面的提示，点一下就能改好。"];
    if (R.dir === dir) return R.full ? ["go", "这笔和现在的信号同向", "五个周期都" + way + "。下面的检查都通过，就可以按计划执行。"]
      : ["ready", "方向对了，时机还没到", "等小周期转回" + way + "、上面的结论变成「可以顺势" + act + "」再下单。"];
    if (R.dir === -dir) return ["bad", "这笔是逆势", "周线、日线、4 小时都" + way + "，你填的是" + mine + "。回放里逆着三个大周期做是长期亏损。"];
    return ["none", "这是练习，不是信号", "上面的结论是「先观望」。可以用它熟悉手数怎么算，不建议现在真的下单。"];
  }
  function setHint(id, text, cls) { var el = $("fh-" + id); el.textContent = text || ""; el.className = "fh" + (cls ? " " + cls : ""); $("in-" + id).closest(".f").classList.toggle("bad", cls === "bad"); }
  // The line under each box: how far the price is from the entry, in dollars and in the units the rules use;
  // or, when it is on the wrong side for the direction, what is wrong with it.
  function renderHints() {
    var e = num(S.plan.entry), st = num(S.plan.stop), sell = S.plan.side === "short", dir = sell ? -1 : 1, px = num(S.live), H1 = S.E && S.E.tfs["1H"], atr = H1 && H1.atr ? H1.atr : null;
    var sx = clear($("side-x")); sx.appendChild(h("b", { text: sell ? tx("做空", "Short") : tx("做多", "Long") }));
    sx.appendChild(document.createTextNode(sell ? tx("：先卖后买，价格跌了才赚钱。止损放在入场价上方，目标放在下方。", ": sell first, buy back later; it makes money when price falls. The stop goes above the entry, the target below.") : tx("：先买后卖，价格涨了才赚钱。止损放在入场价下方，目标放在上方。", ": buy first, sell later; it makes money when price rises. The stop goes below the entry, the target above.")));
    setHint("entry", e === null ? (px !== null ? tx("现价 ", "Price now ") + fmt(px, 1) : "") : px === null ? "" : Math.abs(e - px) < 0.05 ? tx("就是现价", "the price now") : EN ? "$" + fmt(Math.abs(e - px), 1) + (e > px ? " above" : " below") + " the price now" : "比现价" + (e > px ? "高 " : "低 ") + fmt(Math.abs(e - px), 1) + " 美元");
    var same = e !== null && st === e, stBad = e !== null && st !== null && (e - st) * dir < 0;
    setHint("stop", st === null ? (e !== null && atr ? (EN ? "Rule: $" + fmt(P.SYS.stopAtr * atr, 0) + " from the entry (3 × the 1-hour ATR)" : "规则：离入场价 " + fmt(P.SYS.stopAtr * atr, 0) + " 美元（3 倍小时波幅）") : "") : e === null ? "" : same ? tx("不能和入场价一样", "cannot equal the entry") : stBad ? (sell ? tx("做空的止损要高于入场价", "a short's stop goes above the entry") : tx("做多的止损要低于入场价", "a long's stop goes below the entry"))
      : (EN ? "$" + fmt(Math.abs(e - st), 1) + " from the entry" + (atr ? " · " + (Math.abs(e - st) / atr).toFixed(1) + " × 1-hour ATR" : "") : "离入场价 " + fmt(Math.abs(e - st), 1) + " 美元" + (atr ? " · " + (Math.abs(e - st) / atr).toFixed(1) + " 倍小时波幅" : "")), st !== null && (same || stBad) ? "bad" : "");
    ["tp1", "tp2"].forEach(function (k) {
      var t = num(S.plan[k]), bad = e !== null && t !== null && (t - e) * dir <= 0, okStop = e !== null && st !== null && !stBad && !same;
      setHint(k, t === null ? (k === "tp1" ? tx("不填 = 用跟踪止损离场", "empty = leave by the trailing stop") : "") : e === null ? "" : bad ? (sell ? tx("做空的目标要低于入场价", "a short's target goes below the entry") : tx("做多的目标要高于入场价", "a long's target goes above the entry"))
        : (EN ? "$" + fmt(Math.abs(t - e), 1) + " from the entry" + (okStop ? " · " + (Math.abs(t - e) / Math.abs(e - st)).toFixed(1) + " × the stop distance" : "") : "离入场价 " + fmt(Math.abs(t - e), 1) + " 美元" + (okStop ? " · 止损距离的 " + (Math.abs(t - e) / Math.abs(e - st)).toFixed(1) + " 倍" : "")), bad ? "bad" : "");
    });
    var bal = num(S.acct.balance), pct = num(S.acct.riskPct), cash = bal !== null && bal > 0 && pct !== null && pct > 0 ? bal * pct / 100 : null;
    all("#riskq button").forEach(function (b) { b.setAttribute("aria-pressed", String(parseFloat(b.getAttribute("data-r")) === pct)); });
    setHint("bal", bal === null || bal <= 0 ? tx("MT5 里显示的余额", "the balance MT5 shows") : "");
    setHint("risk", pct === null || pct <= 0 ? tx("建议 0.5%", "0.5% suggested") : cash === null ? tx("填上余额就能算出金额", "fill in the balance for the amount") : (EN ? "= at most " + P.usd(cash) + " lost" + (pct > 1 ? " · over 1%, high" : pct < 0.1 ? " · very small; 0.25%–1% is usual" : "") : "= 最多亏 " + P.usd(cash) + (pct > 1 ? " · 超过 1%，偏高" : pct < 0.1 ? " · 很小，常用 0.25%–1%" : "")), pct !== null && pct > 1 ? "bad" : pct !== null && pct > 0 && pct < 0.1 ? "warn" : "");
  }
  // Prices that do not fit the direction: say what is wrong in plain words and offer the repair as a button.
  function fixPanel(sz) {
    var sell = S.plan.side === "short", mine = sell ? tx("做空", "short") : tx("做多", "long"), other = sell ? tx("做多", "long") : tx("做空", "short"), box = h("div", { class: "fix" });
    if (sz.same) {
      box.appendChild(h("div", { class: "fx-t", text: tx("入场价和止损价不能一样", "The entry and the stop cannot be the same") }));
      box.appendChild(h("p", { text: tx("止损是「看错了就认输」的价位，要和入场价拉开距离。规则用的是 3 倍小时波幅。", "The stop is where you admit you were wrong; it needs distance from the entry. The rule uses 3 × the 1-hour ATR.") }));
      box.appendChild(h("div", { class: "fa" }, [h("button", { type: "button", class: "btn sm pri", text: tx("按 3 倍小时波幅设止损", "Set the stop at 3 × the 1-hour ATR"), onclick: function () { helper("s-3"); } })]));
      return box;
    }
    box.appendChild(h("div", { class: "fx-t", text: tx("价位和方向对不上", "The prices do not match the direction") }));
    box.appendChild(h("p", null, EN ? ["You chose ", h("b", { text: mine }), ": it makes money when price " + (sell ? "falls" : "rises") + ", so the stop goes " + (sell ? "above" : "below") + " the entry and the target " + (sell ? "below" : "above") + ". What is filled in now:"] : ["你选的是", h("b", { text: mine }), "：价格" + (sell ? "下跌" : "上涨") + "才赚钱，所以止损要在入场价" + (sell ? "上方" : "下方") + "，目标要在入场价" + (sell ? "下方" : "上方") + "。现在填的是："]));
    var ul = h("ul"), hasS = false, hasT = false;
    sz.issues.forEach(function (it) { if (it.f === "stop") hasS = true; else hasT = true; ul.appendChild(h("li", null, [FIELD_ZH[it.f] + " ", h("b", { class: "n", text: fmt(it.price, 1) }), (EN ? (it.at === "above" ? " above" : " below") + " the entry" : " 在入场价" + (it.at === "above" ? "上方" : "下方"))])); });
    box.appendChild(ul);
    var fa = h("div", { class: "fa" });
    if (sz.otherSideFits) fa.appendChild(h("button", { type: "button", class: "btn sm pri", text: EN ? "Make it a " + other + " (prices unchanged)" : "改成" + other + "（价位不动）", onclick: function () { S.plan.side = sell ? "long" : "short"; touched(); replan(); toast(EN ? "Changed to " + other : "已改成" + other); } }));
    fa.appendChild(h("button", { type: "button", class: "btn sm" + (sz.otherSideFits ? "" : " pri"), text: EN ? "Keep it " + mine + ", flip the " + (hasS && hasT ? "stop and target" : hasS ? "stop" : "target") + " to the other side" : "保持" + mine + "，把" + (hasS && hasT ? "止损和目标" : hasS ? "止损" : "目标") + "翻到另一边",
      onclick: function () { var m = P.mirror(S.plan, S.plan.side); S.plan.stop = m.plan.stop; S.plan.tp1 = m.plan.tp1; S.plan.tp2 = m.plan.tp2; touched(); replan(); toast(tx("已翻到另一边，距离不变", "Flipped to the other side, same distance")); } }));
    fa.appendChild(h("button", { type: "button", class: "btn sm ghost", text: tx("清空重填", "Clear and start again"), onclick: clearPlan }));
    box.appendChild(fa);
    return box;
  }
  function pctTxt(v) { return (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)) + "%"; }
  // The account allows less than the smallest position costs: show it with their own numbers and say what can be done.
  function smallPanel(sz) {
    var bal = S.acct.balance, step = num(S.acct.lotStep) || 0.01, box = h("div", { class: "fix small" }), one = Math.round(sz.minLotRisk * 100) / 100;
    box.appendChild(h("div", { class: "fx-t", text: tx("这笔开不了：最小手数也超过你的亏损上限", "This one cannot be opened: even the smallest lot is over your loss limit") }));
    box.appendChild(h("p", null, EN ? ["You accept losing at most ", h("b", { class: "n", text: P.usd(sz.riskUsd) }), " (" + S.acct.riskPct + "% of " + P.usd(bal) + "). But the smallest size, " + step + " lot, loses ", h("b", { class: "n", text: P.usd(sz.minLotRisk) }), " at the stop, " + pctTxt(sz.minLotPct) + " of the account."] : ["你最多肯亏 ", h("b", { class: "n", text: P.usd(sz.riskUsd) }), "（" + P.usd(bal) + " 的 " + S.acct.riskPct + "%）。可是最小的 " + step + " 手，到止损就要亏 ", h("b", { class: "n", text: P.usd(sz.minLotRisk) }), "，是账户的 " + pctTxt(sz.minLotPct) + "。"]));
    var ul = h("ul"), fa = h("div", { class: "fa" });
    if (sz.minLotPct <= 1) {
      var up = +(Math.ceil(sz.minLotPct * 20 - 1e-9) / 20).toFixed(2);          // the next 0.05% that fits one minimum lot
      ul.appendChild(h("li", { text: EN ? "Set «Most to lose» to " + up + "% and " + step + " lot fits, still within 1%." : "把「这笔最多亏」调到 " + up + "%，就能开 " + step + " 手，仍在 1% 以内。" }));
      fa.appendChild(h("button", { type: "button", class: "btn sm pri", text: tx("改成 ", "Make it ") + up + "%", onclick: function () { S.acct.riskPct = up; persistPlan(); syncInputs(); renderPlan(); } }));
    } else {
      ul.appendChild(h("li", { text: EN ? "For " + step + " lot to be 1% of the account, it needs about " + P.usd(Math.ceil(one * 10 - 1e-6) * 10) + "; for 0.5%, about " + P.usd(Math.ceil(one * 20 - 1e-6) * 10) + "." : "要让 " + step + " 手只占账户的 1%，账户需要约 " + P.usd(Math.ceil(one * 10 - 1e-6) * 10) + "；只占 0.5% 需要约 " + P.usd(Math.ceil(one * 20 - 1e-6) * 10) + "。" }));
      ul.appendChild(h("li", { text: tx("可以先用模拟账户照这页练习；或者用合约更小的账户（例如每手 1 盎司的美分账户），并在上面「合约设置」里把每手盎司改成你平台的数字。", "Practise with this page on a demo account first; or use an account with a smaller contract (a cent account at 1 oz a lot, for example) and set the oz a lot in «Contract settings» above to your platform's number.") }));
    }
    ul.appendChild(h("li", { text: tx("不要为了凑手数把止损收近：回放里近的止损没有优势。", "Do not move the stop closer to make the size fit: close stops had no edge in the replay.") }));
    box.appendChild(ul); if (fa.firstChild) box.appendChild(fa);
    return box;
  }
  function renderPlan() {
    renderLotRef();
    var sz = currentSize(), tk = clear($("ticket")), E = S.E, H1 = E && E.tfs["1H"], has = hasPlan(), ok = has && sz.valid, sell = S.plan.side === "short";
    // where this plan stands against the answer, the hint under each box, and a flag on prices left from another day
    var ps = planState(sz), pe = $("pstate"); pe.hidden = !ps;
    if (ps) { pe.className = "pstate " + ps[0]; $("pstate-t").textContent = ps[1]; $("pstate-x").textContent = ps[2]; }
    renderHints();
    var age = S.plan.at ? Date.now() - S.plan.at : null, old = has && (age === null || age > 12 * 3600000);
    $("stale").hidden = !old;
    if (old) { $("stale-t").textContent = EN ? "These prices were filled in " + (age === null ? "earlier" : ago(S.plan.at)) + ", not worked out from the market now." : "这组价位是" + (age === null ? "以前" : ago(S.plan.at)) + "填的，不是按现在的行情算的。"; $("stale-new").hidden = !(E && P.regime(E).dir); }
    var stepMark = function (id, n, st) { var el = $(id); el.className = "st-n" + (st ? " " + st : ""); el.textContent = st === "done" ? "✓" : st === "bad" ? "!" : String(n); };
    stepMark("st1", 1, S.cardState || ""); stepMark("st2", 2, ok ? "done" : has ? "bad" : ""); stepMark("st3", 3, ok && sz.lots > 0 ? "done" : ok && sz.lots === 0 ? "bad" : "");

    tk.className = "ticket" + (!has ? " empty" : !sz.valid ? " need" : "");
    if (!has) tk.appendChild(h("p", { class: "note", text: tx("点第 1 步里的方案，或在第 2 步输入入场价和止损价。这里会告诉你该下多少手、会亏多少、能赚多少。", "Tap a plan in step 1, or type the entry and stop in step 2. This then tells you how many lots, how much you could lose and how much you could make.") }));
    else if (!sz.valid) tk.appendChild(fixPanel(sz));
    else {
      var dec = Math.max(2, Math.round(-Math.log(num(S.acct.lotStep) || 0.01) / Math.LN10)), top = h("div", { class: "tk-top" });
      top.appendChild(h("span", { class: "v", text: sz.lots !== null ? sz.lots.toFixed(dec) : "—" }));
      top.appendChild(h("span", { class: "u" }, [sz.lots !== null ? tx("手", "lots") : tx("填上账户余额就能算出手数", "Fill in your balance for the lot size"), sz.lots !== null ? h("button", { type: "button", class: "q", "data-g": "lots", "aria-label": tx("解释：手数", "Explain: lots"), text: "?" }) : null]));
      top.appendChild(h("span", { class: "chip " + (sell ? "bear" : "bull"), text: sell ? tx("▼ 做空", "▼ Short") : tx("▲ 做多", "▲ Long") }));
      tk.appendChild(top);
      if (sz.lots === 0) tk.appendChild(smallPanel(sz));
      else { var say = P.sentence(S.plan, sz); if (say.length) { var p = h("p", { class: "tk-say" }); say.forEach(function (x) { p.appendChild(x.b ? h("b", { text: x.t }) : document.createTextNode(x.t)); }); tk.appendChild(p); } }
      var nums = h("div", { class: "tk-nums" }), cell = function (k, v, d) { nums.appendChild(h("div", null, [h("div", { class: "tk", text: k }), h("div", { class: "tv", text: v }), h("div", { class: "td", text: d })])); };
      cell(tx("止损时亏", "Loss at the stop"), sz.lots ? P.usd(sz.actualRisk) : "$" + fmt(sz.dist, 1), sz.lots ? (EN ? sz.actualPct.toFixed(2) + "% of the account" : "账户的 " + sz.actualPct.toFixed(2) + "%") : (EN ? "a " + M.unit + ", the stop distance" : "每" + M.unit + "，止损距离"));
      cell(tx("目标 1", "Target 1"), sz.r1 === null ? "—" : sz.pnl1 !== null && sz.lots ? "+" + P.usd(sz.pnl1) : sz.r1.toFixed(1) + "R", sz.r1 === null ? tx("未设置", "not set") : tx("赚赔比 ", "reward:risk ") + sz.r1.toFixed(1));
      cell(tx("目标 2", "Target 2"), sz.r2 === null ? "—" : sz.pnl2 !== null && sz.lots ? "+" + P.usd(sz.pnl2) : sz.r2.toFixed(1) + "R", sz.r2 === null ? tx("未设置", "not set") : tx("赚赔比 ", "reward:risk ") + sz.r2.toFixed(1));
      tk.appendChild(nums);
      var foot = h("div", { class: "tk-foot" });
      if (sz.r1 || sz.r2) {
        var a = sz.r1 || sz.r2, bx = sz.r1 && sz.r2 && sz.r2 > sz.r1 ? sz.r2 - sz.r1 : 0, bar = h("div", { class: "rrbar", role: "img", "aria-label": EN ? "risk 1 to make " + (a + bx).toFixed(1) : "亏 1 份，赚 " + (a + bx).toFixed(1) + " 份" });
        var seg = function (c, w) { var i = h("i", { class: c }); i.style.flex = w + " 1 0"; bar.appendChild(i); };
        seg("rk", 1); seg("rw", a); if (bx) seg("rw2", bx);
        foot.appendChild(bar);
        foot.appendChild(h("div", { class: "rrbar-l" }, [h("span", { text: tx("亏 1 份", "risk 1") }), h("span", { text: tx("赚 ", "make ") + (a + bx).toFixed(1) + tx(" 份", "") })]));
      }
      var meta = [];
      if (H1 && H1.atr) meta.push(EN ? "Stop $" + fmt(sz.dist, 1) + " away, " + (sz.dist / H1.atr).toFixed(1) + " × the 1-hour ATR" : "止损距离 " + fmt(sz.dist, 1) + " 美元，是 1 小时平均波幅的 " + (sz.dist / H1.atr).toFixed(1) + " 倍");
      if (sz.breakeven !== null) meta.push(EN ? "Winning more than " + sz.breakeven.toFixed(0) + "% of the time breaks even" : "胜率超过 " + sz.breakeven.toFixed(0) + "% 就不亏");
      if (meta.length) foot.appendChild(h("div", { class: "tk-meta", text: meta.join(" · ") }));
      foot.appendChild(h("div", { class: "tk-meta", text: exitRule(sz) }));
      tk.appendChild(foot);
    }

    // checklist: what is wrong first, what is fine folded away. It waits until the prices themselves make sense.
    var MAN = manualList(), ck = currentChecks(sz), bad = [], open = [], good = [];
    ck.forEach(function (c) { (c.ok === true ? good : c.ok === false ? bad : open).push(c); });
    var total = ck.length + MAN.length, okN = good.length + MAN.filter(function (m) { return S.manual[m.id]; }).length;
    var sum = clear($("chk-sum")), unsure = open.length + MAN.filter(function (m) { return !S.manual[m.id]; }).length;
    var cls = !ok ? "" : bad.length >= 3 ? "bad" : bad.length || unsure ? "warn" : "ok";
    sum.className = "chk-sum " + cls;
    sum.appendChild(ring(ok ? okN : 0, total, cls === "ok" ? "var(--m-bull)" : cls === "bad" ? "var(--m-bear)" : "var(--m-gold)"));
    sum.appendChild(h("div", null, [h("b", { text: !ok ? tx("开仓前检查", "Checks before entering") : bad.length ? (EN ? bad.length + " not passed" : "有 " + bad.length + " 项没通过") : unsure ? (EN ? unsure + " still to confirm" : "还有 " + unsure + " 项要你确认") : tx("全部通过，可以按计划执行", "All passed: follow the plan") }),
      h("span", { text: !has ? tx("填好价位后，这里按回放里有优势的规则逐项检查", "Once the prices are in, this checks them one by one against the rule that had an edge in the replay") : !ok ? tx("先把上面的价位改对，这里再逐项检查", "Fix the prices above first, then this checks them") : bad.length ? bad.map(function (c) { return c.label; }).join(tx("、", "; ")) : unsure ? tx("看一下下面的项目，确认后点一下", "Look through the items below and tap each once confirmed") : tx("方向、止损、风险都符合回放里的规则", "Direction, stop and risk all follow the replay's rule") })]));
    var ul = clear($("checks")), okList = clear($("checks-ok"));
    var row = function (c) { return h("li", null, [mark(c.ok), h("div", null, [h("div", { class: "cl", text: c.label }), h("div", { class: "cx", text: c.detail })])]); };
    if (ok) {
      bad.forEach(function (c) { ul.appendChild(row(c)); }); open.forEach(function (c) { ul.appendChild(row(c)); });
      MAN.forEach(function (m) {
        var on = !!S.manual[m.id], box = h("input", { type: "checkbox", id: "mc-" + m.id }); box.checked = on;
        var li = h("li", { class: "manual" }, [h("span", { class: "ck " + (on ? "ok" : "na"), text: on ? "✓" : "" }), h("label", { for: "mc-" + m.id, style: "cursor:pointer" }, [box, h("div", { class: "cl", text: m.label + tx("（自己确认后点一下）", " (tap once you have checked)") }), h("div", { class: "cx", text: m.detail })])]);
        box.addEventListener("change", function () { S.manual[m.id] = box.checked; LS.set("manual", S.manual); renderPlan(); });
        li.addEventListener("click", function (ev) { if (ev.target.tagName !== "INPUT" && !ev.target.closest("label")) box.click(); });
        ul.appendChild(li);
      });
      good.forEach(function (c) { okList.appendChild(row(c)); });
    }
    $("chk-pass").hidden = !ok || !good.length; $("chk-pass-s").textContent = EN ? good.length + " passed" : "已通过的 " + good.length + " 项";
  }
  // How to manage the trade once it is on, in one line. The trailing distance is 2R.
  function exitRule(sz) {
    var hasT = num(S.plan.tp1) !== null || num(S.plan.tp2) !== null;
    // the two ways out the replay tested, each on its own: fixed stop and target, or a daily trailing stop with the regime exit
    if (EN) return "After entry: " + (hasT ? "leave the stop and target alone and take whichever comes; a change in the big trends is not a reason to leave early (target exit)" : "each day at 08:00 SGT move the stop to $" + fmt(2 * sz.dist, 0) + " behind the best price since entry, only in your favour; leave when the three big trends stop agreeing (the answer turns back to «Wait») (trailing-stop exit)") + ". Do not move it to break-even early";
    return "持仓后：" + (hasT ? "止损和目标都不动，碰到哪个算哪个；大周期变了也不提前走（目标做法）" : "每天 08:00 SGT 把止损挪到入场以来最好价格后面 " + fmt(2 * sz.dist, 0) + " 美元，只往有利方向挪；三个大周期不再同向（结论变回「先观望」）就离场（跟踪止损做法）") + "。别提前挪到成本价";
  }
  function planAsText() {
    var sz = currentSize(), ck = currentChecks(sz).concat(manualList().map(function (m) { return { label: m.label, ok: !!S.manual[m.id] }; }));
    return P.planText({ plan: S.plan, size: sz, when: sgt(Date.now(), "full"), votes: S.E ? S.E.overall.votes : "", score: S.E ? S.E.overall.score : "", checks: ck, basis: basisName(), exit: sz.dist ? exitRule(sz).replace("持仓后：", "").replace("After entry: ", "") : "" });
  }
  function copyText(t) {
    var done = function () { toast(tx("计划已复制", "Plan copied")); };
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(t).then(done, fallback); } else fallback();
    function fallback() { var ta = h("textarea", { style: "position:fixed;opacity:0" }); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); done(); } catch (e) { toast(tx("复制失败，请手动选择", "Copy failed; select it by hand")); } document.body.removeChild(ta); }
  }
  function renderSaved() {
    var el = clear($("saved")), st = clear($("stats")), wins = 0, losses = 0, rsum = 0;
    $("saved-empty").hidden = !!S.saved.length; $("saved-n").textContent = S.saved.length ? String(S.saved.length) : "";
    S.saved.forEach(function (p) {
      var risk = Math.abs(p.entry - p.stop); if (!risk) return;
      if (p.status === "已止盈") { wins++; rsum += num(p.tp1) !== null ? Math.abs(p.tp1 - p.entry) / risk : 0; } else if (p.status === "已止损") { losses++; rsum -= 1; }
    });
    if (wins + losses) {
      st.appendChild(h("span", { class: "chip neut", text: EN ? (wins + losses) + " finished" : "已结束 " + (wins + losses) + " 笔" }));
      st.appendChild(h("span", { class: "chip " + (wins >= losses ? "bull" : "bear"), text: tx("胜率 ", "Win rate ") + Math.round(wins / (wins + losses) * 100) + "%" }));
      st.appendChild(h("span", { class: "chip " + (rsum >= 0 ? "bull" : "bear"), text: tx("累计 ", "Total ") + (rsum >= 0 ? "+" : "−") + Math.abs(rsum).toFixed(1) + tx("R（止盈按目标 1 算）", "R (wins at target 1)") }));
    }
    S.saved.forEach(function (p, idx) {
      var sel = h("select", { "aria-label": tx("状态", "Status") }), STATUS_EN = { "计划中": "planned", "已入场": "entered", "已止盈": "target hit", "已止损": "stopped out", "已取消": "cancelled" };   // stored in Chinese; shown in the page's language
      ["计划中", "已入场", "已止盈", "已止损", "已取消"].forEach(function (s) { var o = h("option", { value: s, text: EN ? STATUS_EN[s] : s }); if (s === p.status) o.selected = true; sel.appendChild(o); });
      sel.addEventListener("change", function () { p.status = sel.value; LS.set("saved", S.saved); renderSaved(); renderProof(); });
      el.appendChild(h("div", { class: "sv" }, [
        h("span", { class: "chip " + (p.side === "long" ? "bull" : "bear"), text: p.side === "long" ? tx("▲ 做多", "▲ Long") : tx("▼ 做空", "▼ Short") }),
        h("div", null, [h("div", { class: "sm1", text: tx("入场 ", "Entry ") + fmt(p.entry, 1) + tx(" · 止损 ", " · stop ") + fmt(p.stop, 1) + (num(p.tp1) !== null ? tx(" · 目标 ", " · target ") + fmt(p.tp1, 1) + (num(p.tp2) !== null ? " / " + fmt(p.tp2, 1) : "") : "") + (num(p.lots) !== null ? " · " + p.lots + tx(" 手", " lots") : "") }), h("div", { class: "sm2", text: p.when + " · " + p.basis + (p.note ? " · " + p.note : "") })]),
        h("div", { class: "sa" }, [sel,
          h("button", { type: "button", class: "btn sm", text: tx("载入", "Load"), onclick: function () { S.plan = { side: p.side, entry: p.entry, stop: p.stop, tp1: p.tp1, tp2: p.tp2, note: p.note || "", at: Date.now() }; replan(); $("plan").scrollIntoView({ behavior: "smooth", block: "start" }); } }),
          h("button", { type: "button", class: "btn sm ghost", text: tx("删除", "Delete"), onclick: function () { S.saved.splice(idx, 1); LS.set("saved", S.saved); renderSaved(); } })])
      ]));
    });
  }

  // ---------- my position ----------
  // One open position at a time, kept in this browser (xau4h.pos). The page follows it live: profit and loss, how far
  // the stop and target are, where the rule moves the stop each day and when it says to leave (P.manage). Closing it
  // can write the result into the P&L calendar (journal.html keeps "pnl.v1" in this same browser).
  function posBars(since) {
    if (!S.feed) return [];
    var K15 = S.feed.K["15M"] || [], K1 = S.feed.K["1H"] || [], first15 = K15.length ? K15[0][0] : Infinity, out = [];
    K1.forEach(function (k) { if (k[0] >= since && k[6] < first15) out.push(k); });    // hours older than the 15-minute history
    K15.forEach(function (k) { if (k[0] >= since) out.push(k); });
    return out;
  }
  function posState() { var p = S.pos; return p && S.E ? P.manage(p, posBars(p.at), S.live, Date.now(), P.regime(S.E).dir) : null; }
  function savePos() { LS.set("pos", S.pos); if ($("v-alert") && $("v-alert").firstChild) renderAlert(); }   // the alerts panel names the position followed
  function enterPos() {
    var sz = currentSize(); if (!hasPlan() || !sz.valid) { toast(tx("先把计划里的价位填对", "Fix the plan's prices first")); return; }
    if (S.pos && !window.confirm(tx("已经有一笔持仓在跟踪。换成这一笔吗？（旧的不会记账）", "A position is already being tracked. Switch to this one? (The old one is not logged.)"))) return;
    var dir = S.plan.side === "short" ? -1 : 1, V = S.E ? P.verdict(S.E) : null;
    S.pos = { side: S.plan.side, entry: S.plan.entry, stop: S.plan.stop, initStop: S.plan.stop, tp1: num(S.plan.tp1), lots: sz.lots || null, at: Date.now(), stopAt: Date.now(),
      mode: num(S.plan.tp1) !== null ? "target" : "trail", rule: !!(V && V.level === "go" && V.regime.dir === dir && !(S.feed && S.feed.source === "paxg")) };
    savePos(); S.posForm = "edit"; renderPos(); if (S.E) renderVerdict();
    $("pos").scrollIntoView({ behavior: "smooth", block: "start" }); toast(tx("开始跟踪这笔持仓：先核对成交价和手数", "Tracking this position: check the fill price and lots first"));
  }
  function journalAdd(item) {
    var J = null; try { J = JSON.parse(localStorage.getItem("pnl.v1")); } catch (e) {}
    if (!J || !Array.isArray(J.items)) J = { cur: "$", start: null, items: [] };
    J.items.push(item);
    try { localStorage.setItem("pnl.v1", JSON.stringify(J)); return true; } catch (e) { return false; }
  }
  function closePos(price, lots, toJournal) {
    var p = S.pos, dir = p.side === "short" ? -1 : 1, contract = num(S.acct.contract) || M.contract, R = Math.abs(p.entry - p.initStop), pts = (price - p.entry) * dir;
    var amt = lots ? Math.round(pts * lots * contract * 100) / 100 : null, msg = tx("已平仓：", "Closed: ") + (amt !== null ? (amt >= 0 ? "+" : "−") + P.usd(Math.abs(amt)) + tx("，", ", ") : "") + sgn(pts / R) + "R";
    if (toJournal && amt !== null) {
      var d = new Date(), pad = function (n) { return (n < 10 ? "0" : "") + n; };
      var ok = journalAdd({ id: "x" + Date.now().toString(36), d: d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()), amt: amt, sym: M.sym, side: p.side, lots: lots,
        risk: Math.round(lots * R * contract * 100) / 100, rule: p.rule, note: EN ? "Gold page position: entry " + fmt(p.entry, 1) + ", first stop " + fmt(p.initStop, 1) + ", closed " + fmt(price, 1) + " (" + sgn(pts / R) + "R)" : "4H 报告持仓：入场 " + fmt(p.entry, 1) + "，初始止损 " + fmt(p.initStop, 1) + "，平仓 " + fmt(price, 1) + "（" + sgn(pts / R) + "R）" });
      msg += ok ? tx("，已记到盈亏日历", ", logged in the P&L Journal") : tx("，但记账失败：浏览器不允许存储", ", but logging failed: the browser does not allow storage");
    }
    S.pos = null; S.posForm = null; savePos(); renderPos(); renderProof(); if (S.E) renderVerdict(); toast(msg);
  }
  function posField(id, label, val, step) { return h("div", { class: "f" }, [h("label", { for: id, text: label }), h("div", { class: "inp" }, [(function () { var i = h("input", { id: id, type: "number", inputmode: "decimal", step: step || "0.1", placeholder: "—" }); i.value = val === null || val === undefined ? "" : String(val); return i; })()])]); }
  function renderPos() {
    var box = $("pos"), p = S.pos; box.hidden = !p; clear(box); if (!p) return;
    var m = posState(), sell = p.side === "short", dir = sell ? -1 : 1, contract = num(S.acct.contract) || M.contract, lots = num(p.lots), px = num(S.live);
    var held = Date.now() - p.at, heldTxt = held < 3600000 ? Math.max(1, Math.round(held / 60000)) + tx(" 分钟", " min") : held < 172800000 ? Math.round(held / 3600000) + tx(" 小时", " h") : Math.round(held / 86400000) + tx(" 天", " days");
    box.appendChild(h("div", { class: "card-head" }, [h("h2", null, [tx("我的持仓 ", "My position "), EN ? null : h("small", { text: "Position" })]), h("div", { class: "ph" }, [
      h("span", { class: "chip " + (sell ? "bear" : "bull"), text: (sell ? tx("▼ 做空 ", "▼ Short ") : tx("▲ 做多 ", "▲ Long ")) + (lots ? lots + tx(" 手", " lots") : tx("手数未填", "lots not set")) }),
      h("span", { class: "chip neut", text: p.mode === "trail" ? tx("跟踪止损做法", "Trailing-stop exit") : tx("目标 3R 做法", "3R target exit") }), h("span", { class: "chip neut", text: tx("已持有 ", "Held ") + heldTxt })])]));
    if (m) {
      var cash = m.pnlPts !== null && lots ? m.pnlPts * lots * contract : null, cls = m.pnlPts > 0 ? "up" : m.pnlPts < 0 ? "dn" : "";
      box.appendChild(h("div", { class: "pbig" }, [h("span", { class: "v " + cls, text: cash !== null ? (cash >= 0 ? "+" : "−") + P.usd(Math.abs(cash)) : m.pnlPts !== null ? sgn(m.pnlPts, 1) + tx(" 美元/盎司", " $/oz") : "—" }),
        h("span", { class: "r " + cls, text: m.pnlR !== null ? sgn(m.pnlR) + "R" : "" }), h("span", { class: "px", text: px !== null ? tx("现价 ", "Price now ") + fmt(px, 2) + (S.feed && S.feed.source === "paxg" ? tx("（备用数据）", " (backup data)") : "") : "" })]));
      // where price sits between the stop and the target (or 3R when trailing)
      var far = num(p.tp1) !== null ? p.tp1 : p.entry + dir * 3 * m.R, span = (far - p.stop) * dir, at = function (v) { return Math.max(0, Math.min(100, (v - p.stop) * dir / span * 100)); };
      if (span > 0) {
        var tr = h("div", { class: "ptrack", role: "img", "aria-label": EN ? "Where the price stands between the stop and the " + (num(p.tp1) !== null ? "target" : "3R level") : "现价在止损和" + (num(p.tp1) !== null ? "目标" : "3R") + "之间的位置" }), mk = h("i"), en = h("b");
        en.style.left = at(p.entry) + "%"; mk.style.left = at(px === null ? p.entry : px) + "%"; tr.appendChild(en); tr.appendChild(mk); box.appendChild(tr);
        box.appendChild(h("div", { class: "plab" }, [h("span", { text: tx("止损 ", "Stop ") + fmt(p.stop, 1) }), h("span", { text: tx("入场 ", "Entry ") + fmt(p.entry, 1) }), h("span", { text: (num(p.tp1) !== null ? tx("目标 ", "Target ") : "3R ") + fmt(far, 1) })]));
      }
      // the one thing to do now
      var todo, tcls = "", btn = null;
      if (m.first === "stop") { todo = EN ? [h("b", { text: "Price hit the stop " + fmt(p.stop, 1) + (m.stopHitAt < Date.now() - 60000 ? " at " + sgt(m.stopHitAt) : "") + ". " }), "Check in MT5 that it is closed, then press «Close and log»."] : [h("b", { text: "价格" + (m.stopHitAt < Date.now() - 60000 ? "在 " + sgt(m.stopHitAt) + " " : "") + "碰到了止损 " + fmt(p.stop, 1) + "。" }), "在 MT5 确认这笔已经平仓，然后点「平仓记账」。"]; tcls = "bad"; }
      else if (m.first === "target") { todo = EN ? [h("b", { text: "Price reached the target " + fmt(p.tp1, 1) + (m.targetHitAt < Date.now() - 60000 ? " at " + sgt(m.targetHitAt) : "") + ". " }), "Check in MT5 that it took profit, then press «Close and log»."] : [h("b", { text: "价格" + (m.targetHitAt < Date.now() - 60000 ? "在 " + sgt(m.targetHitAt) + " " : "") + "到了目标 " + fmt(p.tp1, 1) + "。" }), "在 MT5 确认已经止盈，然后点「平仓记账」。"]; tcls = "good"; }
      else if (p.mode === "trail" && m.split) { todo = [h("b", { text: tx("三个大周期不再同向，规则说现在离场。", "The three big trends no longer agree: the rule says leave now. ") }), tx("在 MT5 平仓，然后点「平仓记账」。", "Close it in MT5, then press «Close and log».")]; tcls = "bad"; }
      else if (m.moveStop) {
        todo = EN ? [h("b", { text: "Today (from 08:00 SGT) the stop moves to " + fmt(m.trailStop, 1) + ". " }), "The best price since entry is " + fmt(m.best, 1) + ", less 2R ($" + fmt(2 * m.R, 0) + "). Change it in MT5, then press the button on the right."] : [h("b", { text: "今天（08:00 SGT 起）止损该挪到 " + fmt(m.trailStop, 1) + "。" }), "入场以来最好的价格是 " + fmt(m.best, 1) + "，往回 2R（" + fmt(2 * m.R, 0) + " 美元）。在 MT5 改好以后点右边的按钮。"]; tcls = "warn";
        btn = h("button", { type: "button", class: "btn sm pri", text: tx("已改到 ", "Moved to ") + fmt(m.trailStop, 1), onclick: function () { S.pos.stop = m.trailStop; S.pos.stopAt = Date.now(); savePos(); renderPos(); toast(tx("止损已更新", "Stop updated")); } });
      }
      else if (p.mode === "trail") todo = [EN ? "The stop stays at " + fmt(p.stop, 1) + ". Look once a day at 08:00 SGT: " + ((m.nextStop - p.stop) * dir > 0.05 ? "at the price now, tomorrow it moves to " + fmt(m.nextStop, 1) + "." : "price has not run more than 1R yet, so no move tomorrow either.") : "止损 " + fmt(p.stop, 1) + " 不动。每天 08:00 SGT 看一次：" + ((m.nextStop - p.stop) * dir > 0.05 ? "按现在的价格，明天要挪到 " + fmt(m.nextStop, 1) + "。" : "价格还没走出 1R 以上，明天也不用挪。")];
      else todo = [EN ? "The stop " + fmt(p.stop, 1) + " and the target " + fmt(p.tp1, 1) + " stay put; wait for price to reach one. That is the replay's 3R exit. " + (m.split ? "The three big trends no longer agree, but the 3R exit does not leave early because of it." : "") : "止损 " + fmt(p.stop, 1) + " 和目标 " + fmt(p.tp1, 1) + " 都不动，等价格碰到其中一个。这是回放里 3R 做法的规则。" + (m.split ? "三个大周期已经不再同向，但 3R 做法不因此提前离场。" : "")];
      box.appendChild(h("div", { class: "pdo " + tcls }, [h("div", null, todo), btn]));
      box.appendChild(h("p", { class: "pmeta", text: EN ? "Entry " + fmt(p.entry, 1) + " (" + sgt(p.at) + ") · first stop " + fmt(p.initStop, 1) + ", 1R = $" + fmt(m.R, 1) + (lots ? " (" + P.usd(lots * m.R * contract) + ")" : "") +
        " · best since entry " + fmt(m.best, 1) + " (" + sgn(m.bestR) + "R)" + (m.toStop !== null ? " · $" + fmt(Math.max(0, m.toStop), 1) + " to the stop" : "") + (m.toTarget !== null ? " · $" + fmt(Math.max(0, m.toTarget), 1) + " to the target" : "") + (p.rule ? " · opened by the rule" : " · not opened on a signal")
        : "入场 " + fmt(p.entry, 1) + "（" + sgt(p.at) + "）· 初始止损 " + fmt(p.initStop, 1) + "，1R = " + fmt(m.R, 1) + " 美元" + (lots ? "（" + P.usd(lots * m.R * contract) + "）" : "") +
        " · 入场以来最好 " + fmt(m.best, 1) + "（" + sgn(m.bestR) + "R）" + (m.toStop !== null ? " · 离止损 " + fmt(Math.max(0, m.toStop), 1) + " 美元" : "") + (m.toTarget !== null ? " · 离目标 " + fmt(Math.max(0, m.toTarget), 1) + " 美元" : "") + (p.rule ? " · 按规则开的" : " · 不是按信号开的") }));
    } else box.appendChild(h("p", { class: "note", text: tx("价格还在载入，或者这笔持仓少了入场价、止损价。点「修改」补上。", "The price is still loading, or this position is missing its entry or stop. Press «Edit» to fill them in.") }));

    var acts = h("div", { class: "actions", style: "margin-top:14px" });
    acts.appendChild(h("button", { type: "button", class: "btn pri", text: tx("平仓记账", "Close and log"), onclick: function () { S.posForm = S.posForm === "close" ? null : "close"; renderPos(); } }));
    acts.appendChild(h("button", { type: "button", class: "btn", text: tx("修改", "Edit"), onclick: function () { S.posForm = S.posForm === "edit" ? null : "edit"; renderPos(); } }));
    acts.appendChild(h("button", { type: "button", class: "btn ghost", text: tx("撤销（没成交）", "Undo (not filled)"), onclick: function () { if (window.confirm(tx("撤销这笔持仓？不会记账。", "Undo this position? Nothing is logged."))) { S.pos = null; S.posForm = null; savePos(); renderPos(); if (S.E) renderVerdict(); } } }));
    box.appendChild(acts);
    if (S.posForm === "edit") {
      var mode = h("select", { id: "pe-mode" }, [h("option", { value: "target", text: tx("目标 3R（止损目标都不动）", "Target 3R (stop and target stay put)") }), h("option", { value: "trail", text: tx("跟踪止损（每天挪一次）", "Trailing stop (moved once a day)") })]); mode.value = p.mode;
      var form = h("form", { class: "pform" }, [posField("pe-entry", tx("成交价", "Fill price"), p.entry), posField("pe-stop", tx("止损价", "Stop"), p.stop), posField("pe-tp1", tx("目标价（可空）", "Target (optional)"), p.tp1), posField("pe-lots", tx("手数", "Lots"), p.lots, "0.01"),
        h("div", { class: "f", style: "grid-column:1/-1" }, [h("label", { for: "pe-mode", text: tx("离场做法", "Exit") }), h("div", { class: "inp" }, [mode])]),
        h("div", { class: "actions", style: "grid-column:1/-1;margin-top:0" }, [h("button", { type: "submit", class: "btn sm pri", text: tx("保存", "Save") }), h("button", { type: "button", class: "btn sm ghost", text: tx("取消", "Cancel"), onclick: function () { S.posForm = null; renderPos(); } })])]);
      form.addEventListener("submit", function (ev) {
        ev.preventDefault(); var g = function (id) { var v = parseFloat($(id).value); return isFinite(v) && v > 0 ? v : null; };
        var e = g("pe-entry"), st = g("pe-stop"), tp = g("pe-tp1"), lt = g("pe-lots"), d = S.pos.side === "short" ? -1 : 1;
        if (e === null || st === null || (e - st) * d <= 0) { toast(d > 0 ? tx("做多的止损要低于成交价", "A long's stop goes below the fill price") : tx("做空的止损要高于成交价", "A short's stop goes above the fill price")); return; }
        if (tp !== null && (tp - e) * d <= 0) { toast(d > 0 ? tx("做多的目标要高于成交价", "A long's target goes above the fill price") : tx("做空的目标要低于成交价", "A short's target goes below the fill price")); return; }
        if (S.pos.stop !== st) S.pos.stopAt = Date.now();
        if (S.pos.entry !== e && S.pos.stop === S.pos.initStop) S.pos.initStop = st;          // the fill price changed before the stop was ever moved
        S.pos.entry = e; S.pos.stop = st; if (S.pos.initStop === null || (e - S.pos.initStop) * d <= 0) S.pos.initStop = st;
        S.pos.lots = lt; S.pos.mode = $("pe-mode").value === "trail" || tp === null ? "trail" : "target"; S.pos.tp1 = S.pos.mode === "trail" ? null : tp;
        S.posForm = null; savePos(); renderPos(); toast(tx("持仓已更新", "Position updated"));
      });
      box.appendChild(form);
    }
    if (S.posForm === "close") {
      var cf = h("form", { class: "pform" }, [posField("pc-price", tx("平仓价（MT5 实际成交）", "Close price (MT5's actual fill)"), px === null ? null : r1(px)), posField("pc-lots", tx("手数", "Lots"), p.lots, "0.01"),
        h("label", { class: "f", style: "grid-column:span 2;display:flex;gap:8px;align-items:center;font-size:12px;color:var(--text);cursor:pointer" }, [(function () { var c = h("input", { type: "checkbox", id: "pc-j" }); c.checked = true; return c; })(), tx("同时记到盈亏日历", "Also log it in the P&L Journal")]),
        h("div", { class: "actions", style: "grid-column:1/-1;margin-top:0" }, [h("button", { type: "submit", class: "btn sm pri", text: tx("确认平仓", "Confirm close") }), h("button", { type: "button", class: "btn sm ghost", text: tx("取消", "Cancel"), onclick: function () { S.posForm = null; renderPos(); } })])]);
      cf.addEventListener("submit", function (ev) {
        ev.preventDefault(); var pr = parseFloat($("pc-price").value), lt = parseFloat($("pc-lots").value);
        if (!isFinite(pr) || pr <= 0) { toast(tx("请填平仓价", "Fill in the close price")); return; }
        closePos(pr, isFinite(lt) && lt > 0 ? lt : null, $("pc-j").checked);
      });
      box.appendChild(cf);
    }
  }

  // ---------- alerts for the visitor's own position (owner, 2026-11-28: "more ez to see and more 精准") ----------
  // After 我已入场 the page knows the trade, so it alerts the rule's own exits for it: the stop touched, the target
  // reached, the trailing exit's daily stop move (from 08:00 SGT) and its exit when the weekly, daily and 4-hour no
  // longer agree. Sent like the visitor's own price levels (whenever the browser allows notifications, also in
  // strong-signals-only mode); each once per position; while gold is shut nothing; on the backup feed only the stop and
  // the target, saying so. A stop or target already hit more than 30 minutes before the page was opened is kept in the
  // record without a notification (the position card says it).
  var posAt = 0, posT = 0, PAGE_AT = Date.now();
  function posCheck() {
    var p = S.pos; if (!p || !S.nopt.pos || !S.E || !S.feed) return;
    var wait = posAt + 3000 - Date.now(); if (wait > 0) { if (!posT) posT = setTimeout(function () { posT = 0; posCheck(); }, wait); return; }
    posAt = Date.now();
    if (!marketOpen()) return;
    var m = posState(); if (!m) return;
    var told = LS.get("posTold", {}); if (!told || told.id !== p.at) told = { id: p.at };
    if (!m.split && told.split) { delete told.split; LS.set("posTold", told); }        // agreeing again: a later split is told again
    var backup = S.feed.source === "paxg", ev = m.first === "stop" ? "stop:" + p.stop : m.first === "target" ? "tgt:" + p.tp1
      : backup ? null : p.mode === "trail" && m.split ? "split" : m.moveStop ? "move:" + m.trailStop : null;
    if (!ev || told[ev]) return;
    told[ev] = Date.now(); LS.set("posTold", told);
    var sell = p.side === "short", dir = sell ? -1 : 1, lots = num(p.lots), contract = num(S.acct.contract) || M.contract, px = num(S.live), kind = ev.split(":")[0];
    var res = function (price) { var pts = (price - p.entry) * dir, r = sgn(pts / m.R, 1) + "R"; return lots ? r + (EN ? ", about " : "，约 ") + (pts >= 0 ? "+" : "−") + P.usd(Math.abs(pts * lots * contract)) : r; };
    var who = EN ? "Your " + (sell ? "short" : "long") + (lots ? " " + lots + " lots" : "") + " (entry " + f1(p.entry) + ")" : "你的" + (sell ? "做空" : "做多") + (lots ? " " + lots + " 手" : "") + "（入场 " + f1(p.entry) + "）";
    var hitAt = kind === "stop" ? m.stopHitAt : kind === "tgt" ? m.targetHitAt : null, at = hitAt && hitAt < Date.now() - 60000 ? (EN ? " at " : "在 ") + sgt(hitAt) + (EN ? "" : " ") : "";
    var bk = backup ? tx("（备用数据：在 MT5 核对）", " (backup data: check in MT5)") : "", far = num(p.tp1) !== null ? p.tp1 : p.entry + dir * 3 * m.R, title, lines;
    if (kind === "stop") {
      title = "🛑 " + M.name + tx(" · 持仓碰到止损 ", " · your position hit its stop ") + f1(p.stop);
      lines = [EN ? who + ": price touched the stop " + f1(p.stop) + at + bk + ", " + res(p.stop) + "." : who + "：价格" + at + "碰到止损 " + f1(p.stop) + bk + "，这笔 " + res(p.stop) + "。",
        tx("在 MT5 确认已经平仓，然后在页面点「平仓记账」。", "Check in MT5 that it closed, then press «Close and log» on the page.")];
    } else if (kind === "tgt") {
      title = "🎯 " + M.name + tx(" · 持仓到了目标 ", " · your position reached its target ") + f1(p.tp1);
      lines = [EN ? who + ": price reached the target " + f1(p.tp1) + at + bk + ", " + res(p.tp1) + "." : who + "：价格" + at + "到了目标 " + f1(p.tp1) + bk + "，这笔 " + res(p.tp1) + "。",
        tx("在 MT5 确认已经止盈，然后在页面点「平仓记账」。", "Check in MT5 that it took profit, then press «Close and log» on the page.")];
    } else if (kind === "split") {
      title = "🚪 " + M.name + tx(" · 规则说离场（跟踪止损做法）", " · the rule says leave (trailing exit)");
      lines = [EN ? "The weekly, daily and 4-hour no longer agree (" + arrowsNow() + "): with the trailing exit the trade ends here." : "周线、日线、4 小时不再同向（" + arrowsNow() + "）：跟踪止损做法在这时离场。",
        EN ? who + ": price " + f1(px) + ", " + res(px) + ". Close it in MT5, then press «Close and log»." : who + "：现价 " + f1(px) + "，这笔 " + res(px) + "。在 MT5 平仓，然后点「平仓记账」。"];
    } else {
      title = "↗️ " + M.name + tx(" · 今天把止损挪到 ", " · move your stop to ") + f1(m.trailStop) + tx("", " today");
      lines = [EN ? "Trailing exit: the best price since entry is " + f1(m.best) + "; 2R behind it ($" + fmt(2 * m.R, 0) + ") the stop goes from " + f1(p.stop) + " to " + f1(m.trailStop) + ", only ever towards profit." : "跟踪止损做法：入场以来最好的价格 " + f1(m.best) + "，往回 2R（" + fmt(2 * m.R, 0) + " 美元），止损从 " + f1(p.stop) + " 挪到 " + f1(m.trailStop) + "，只往有利的方向挪。",
        EN ? who + ": price " + f1(px) + ", " + res(px) + ". Change it in MT5, then press «Moved to " + f1(m.trailStop) + "» on the page." : who + "：现价 " + f1(px) + "，这笔 " + res(px) + "。在 MT5 改好后，在页面点「已改到 " + f1(m.trailStop) + "」。"];
    }
    var lv = [{ v: p.entry, kind: "entry", label: tx("入场", "entry") }, { v: p.stop, kind: "stop", label: tx("止损", "stop") }, { v: far, kind: "tgt", label: num(p.tp1) !== null ? tx("目标", "target") : "3R" }];
    if (kind === "move") lv.push({ v: m.trailStop, kind: "need", label: tx("新止损", "new stop") });
    sendAlert({ kind: "pos", own: true, key: M.id + ":pos:" + p.at + ":" + ev, tag: M.id + "-pos", title: title, lines: lines,
      chip: kind === "move" ? tx("你的持仓 · 规则的止损调整", "your position · the rule's stop move") : null,
      quiet: !!(hitAt && hitAt < PAGE_AT - 30 * 60000), chart: alertChart("1H", lv, { what: tx("我的持仓", "my position"), pat: null }) });
  }

  // ---------- hub context: risk calendar + daily plan ----------
  function txt(el) { return el ? el.textContent.replace(/\s+/g, " ").trim() : ""; }
  function getDoc(url) { return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (t) { return new DOMParser().parseFromString(t, "text/html"); }); }
  function showEvents(rowsAll, srcNote) {
    var now = Date.now();
    S.events = rowsAll.filter(function (e) { return e.ms !== null; }).sort(function (a, b) { return a.ms - b.ms; });
    var rows = rowsAll.filter(function (e) { return !e.done && (e.ms === null || e.ms > now - 3 * 3600000); }).slice(0, 6);   // upcoming, and anything in the last 3 hours
    var el = clear($("events")); $("events-src").textContent = srcNote;
    if (!rows.length) { el.appendChild(h("p", { class: "note", text: M.calEmpty })); }
    rows.forEach(function (e) {
      var cd = !e.timed ? "" : e.ms > now ? (EN ? "in " + left(e.ms - now) : "还有 " + left(e.ms - now)) : tx("已公布", "released");
      el.appendChild(h("div", { class: "ev" }, [h("div", null, [h("div", { class: "when", text: e.date }), h("div", { class: "time", text: e.time })]), h("div", null, [e.imp ? h("span", { class: "chip " + (e.hi ? "bear" : "gold"), text: tx("影响 ", "Impact ") + e.imp }) : null, cd ? h("span", { class: "chip neut", style: "margin-left:6px", text: cd }) : null, h("div", { class: "name", style: "margin-top:5px", text: e.name }), e.extra ? h("div", { class: "note", style: "margin-top:2px", text: e.extra }) : null])]));
    });
    renderSessions(); renderPlan(); if (S.E) renderVerdict();
  }
  // Fallback: the calendar table the daily refresh writes on the risk page.
  function calWeek(ms) { return Math.floor((ms - 5 * 3600000 - 3 * 86400000) / 604800000); }   // weeks from Sunday 00:00 New York (EST; an hour off in summer does not matter here)
  function eventsFromRisk() {
    return getDoc("risk.html").then(function (doc) {
      var now = Date.now(), np = parts(now);
      var rowsAll = [].slice.call(doc.querySelectorAll("table.cal tbody tr")).map(function (tr) {
        var date = txt(tr.querySelector(".cal-date")), time = txt(tr.querySelector(".cal-time")), name = txt(tr.querySelector(".cal-event")), imp = tr.querySelector(".imp");
        var m = date.match(/(\d{1,2})月(\d{1,2})/), t = time.match(/(\d{1,2}):(\d{2})\s*SGT/), ms = null;
        if (m) { var y = +np.year, mo = +m[1]; if (mo < +np.month - 6) y += 1; ms = Date.UTC(y, mo - 1, +m[2], t ? +t[1] : 0, t ? +t[2] : 0) - 8 * 3600000; }
        return { date: date.replace(/[✓✔▲△⚠️]/g, "").trim(), time: time, name: name.replace(/^[✓★\s]+/, ""), imp: imp ? txt(imp) : "", hi: !!(imp && /\bh\b/.test(imp.className)), ms: ms, timed: !!(m && t), done: date.indexOf("✓") >= 0 || name.indexOf("✓") === 0 };
      }).filter(function (e) { return e.date; });
      if (!rowsAll.some(function (e) { return e.ms !== null && calWeek(e.ms) === calWeek(now); })) throw new Error("not this week");
      showEvents(rowsAll, tx("自动日历暂时读不到，这里取自风险计划页（每天更新一次）", "The automatic calendar cannot be read right now; this comes from the risk page (updated once a day)"));
    });
  }
  function loadContext() {
    (M.state ? fetch(M.state, { cache: "no-cache" }) : Promise.reject(new Error("no state"))).then(function (r) { return r.ok ? r.json() : null; }).then(function (st) {
      anchorGap(st);
      if (st && st.verdict) { S.srv = { updated: st.updated || "", tag: st.verdict.tag, level: st.verdict.level, side: st.plan ? (st.plan.side === "做多" ? "long" : "short") : st.verdict.level === "none" ? "none" : null, source: st.source || "" }; if (S.E) renderVerdict(); }
    }).catch(function () {});
    // 1. the calendar file a scheduled job refreshes several times a day; 2. the risk page's table
    // the file is rewritten only when the week's events change, so its age says nothing: what counts is whether its
    // events are this week's (ForexFactory's week, Sunday to Saturday in New York)
    fetch("data/calendar.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (cal) {
      if (!cal.events || !cal.events.some(function (e) { return calWeek(e.ms) === calWeek(Date.now()); })) throw new Error("not this week");
      var by = {}, rows = [];
      cal.events.forEach(function (e) {                                           // one row per release time: CPI m/m, y/y and core land together
        var key = e.ms + "|" + e.impact, g = by[key];
        var dm = String(e.date || "").match(/(\d{1,2})月(\d{1,2})/), en = EN && e.title ? e.title : e.zh || e.title;
        if (!g) { g = by[key] = { date: EN ? (dm ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][+dm[1] - 1] + " " + dm[2] : e.date) + " (" + window.I18N.wd(e.weekday) + ")" : e.date + "（" + e.weekday + "）", time: e.allDay ? tx("全天", "all day") : e.time + " SGT", names: [], imp: e.impact === "high" ? tx("高", "high") : e.impact === "medium" ? tx("中", "medium") : tx("假日", "holiday"), hi: e.impact === "high", ms: e.ms, timed: !e.allDay, done: false, fc: [] }; rows.push(g); }
        g.names.push(en); if (e.forecast) g.fc.push(en + tx(" 预期 ", " forecast ") + e.forecast + (e.previous ? tx("（前值 " + e.previous + "）", " (previous " + e.previous + ")") : ""));
      });
      rows.forEach(function (g) { g.name = g.names.slice(0, 3).join(tx("、", ", ")) + (g.names.length > 3 ? (EN ? " and " + (g.names.length - 3) + " more" : " 等 " + g.names.length + " 项") : ""); g.extra = g.fc.slice(0, 2).join(tx("；", "; ")); });
      showEvents(rows, tx("本周美国数据（ForexFactory，服务器每次运行都会检查）· 内容上次变化 ", "This week's US releases (ForexFactory, checked on every server run) · last changed ") + cal.updated);
    }).catch(function () {
      eventsFromRisk().catch(function () { clear($("events")).appendChild(h("p", { class: "note", text: tx("这一周的日历暂时读不到：进场前自己在 ForexFactory 看一眼有没有大数据。", "This week's calendar cannot be read right now: check ForexFactory yourself for big releases before entering.") })); });
    });

    // the daily brief (66 KB) is read only for its two entry lines: fetch it when the planner, the plans box or the brief
    // comes near the screen, not on every visit
    if (M.dailyPlans !== false && "IntersectionObserver" in window && !S.dailyAsked) {
      var near = ["plan", "dplans", "read"].map($).filter(Boolean);
      if (near.length) {
        var dio = new IntersectionObserver(function (es) { if (es.some(function (x) { return x.isIntersecting; })) { dio.disconnect(); S.dailyAsked = true; loadDailyPlans(); } }, { rootMargin: "600px 0px" });
        near.forEach(function (e) { dio.observe(e); });
        return;
      }
    }
    loadDailyPlans();
  }
  function loadDailyPlans() {
    (M.dailyPlans === false ? Promise.reject(new Error("none")) : getDoc("daily.html")).then(function (doc) {
      var items = [].slice.call(doc.querySelectorAll(".risk-list li")).map(txt).filter(function (t) { return t.indexOf("入场方案") >= 0; }).slice(0, 2);
      // when the brief was written: older than 30 hours (the daily refresh did not run), its plans are not offered
      var hdt = txt(doc.querySelector(".hdate")), dm = hdt.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/), tm = hdt.match(/(\d{1,2}):(\d{2})\s*SGT/);
      var wAt = dm && tm ? Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1] - 8, +tm[2]) : null, ageH = wAt === null ? null : (Date.now() - wAt) / 3600000, old = ageH !== null && ageH > 30;
      var agoTxt = ageH === null ? "" : ageH < 48 ? Math.round(ageH) + tx(" 小时前", " h ago") : Math.floor(ageH / 24) + tx(" 天前", " days ago"), wTxt = wAt === null ? "" : sgt(wAt, "dt");
      var chip = document.querySelector("#read .card-head .chip");
      if (chip && wAt !== null) { chip.textContent = EN ? "Written " + wTxt + " SGT (" + agoTxt + ")" + (old ? " · out of date: go by the live answer above" : " · levels marked against the live price") : "文字写于 " + wTxt + " SGT（" + agoTxt + "）" + (old ? " · 已过期，先看上面的实时结论" : " · 价位按实时价格标注"); chip.className = "chip " + (old ? "bear" : "neut"); }
      var el = $("dplans") ? clear($("dplans")) : document.createElement("div"); if (!items.length) throw new Error("none");   // the gold page no longer lists them a second time (2026-11-15): they are offered in the planner's step 1
      // the brief is written in Chinese: in English, each line as the facts it states (side, entry, stop, targets)
      var show = function (t) {
        if (!EN) return t;
        var num1 = function (re) { var m = t.match(re); return m ? m[1] : null; }, long = t.indexOf("多头") >= 0, side = long ? "Long plan" : t.indexOf("空头") >= 0 ? "Short plan" : "Plan";
        if (/暂无/.test(t)) return side + ": none (the reason is in the Chinese brief).";
        var e = num1(/\$\s?([\d,]+(?:\.\d+)?)/), st = num1(/止损\s?\$?\s?([\d,]+(?:\.\d+)?)/), t1 = num1(/TP1[:：]?\s?\$?\s?([\d,]+(?:\.\d+)?)/), t2 = num1(/TP2[:：]?\s?\$?\s?([\d,]+(?:\.\d+)?)/);
        return side + ": " + (long ? "buy" : "sell") + (e ? " around $" + e : "") + (st ? ", stop $" + st : "") + (t1 ? ", TP1 $" + t1 : "") + (t2 ? ", TP2 $" + t2 : "") + ". (From the Chinese brief.)";
      };
      S.daily = [];
      if (old) {
        items.forEach(function (t) { el.appendChild(h("div", { class: "dplan", style: "opacity:.55", text: show(t) })); });
        el.appendChild(h("p", { class: "note" }, [EN ? "These two were written " + wTxt + " SGT (" + agoTxt + "); the daily update has not run, so their levels are out of date: not to be used, and not offered in the planner. The rule's plan for now is above. " : "这两条是 " + wTxt + " SGT 写的（" + agoTxt + "），每日更新没有运行，价位已经过期，不能再用，也不放进计划器。现在按规则算的方案在上面。 ", h("a", { href: "daily.html", style: "color:var(--gold-lt)", text: tx("打开每日分析 →", "Open the daily brief →") })]));
        if (S.E) renderCands();
        return;
      }
      items.forEach(function (t) {
        el.appendChild(h("div", { class: "dplan", text: show(t) }));
        var side = t.indexOf("空头") >= 0 ? "short" : t.indexOf("多头") >= 0 ? "long" : null, n = function (m) { return m ? parseFloat(m[1].replace(/,/g, "")) : null; };
        var entry = n(t.match(/\$\s?([\d,]+(?:\.\d+)?)/)), stop = n(t.match(/止损\s?\$?\s?([\d,]+(?:\.\d+)?)/)), tp1 = n(t.match(/TP1[:：]?\s?\$?\s?([\d,]+(?:\.\d+)?)/)), tp2 = n(t.match(/TP2[:：]?\s?\$?\s?([\d,]+(?:\.\d+)?)/));
        var dir = side === "short" ? -1 : 1;
        if (!side || entry === null || stop === null || (entry - stop) * dir <= 0) return;      // only offer one-click use when the line parses cleanly
        if (tp1 !== null && (tp1 - entry) * dir <= 0) tp1 = null; if (tp2 !== null && (tp2 - entry) * dir <= 0) tp2 = null;
        S.daily.push({ side: side, entry: entry, stop: stop, tp1: tp1, tp2: tp2, rr: tp1 === null ? null : Math.abs(tp1 - entry) / Math.abs(entry - stop) });
      });
      var hd = txt(doc.querySelector(".hdate")).split("·")[0];
      el.appendChild(h("p", { class: "note" }, [EN ? "From the daily brief" + (hd ? " (" + hd.trim() + ")" : "") + ". Written once a day, never replayed, and not always in line with the answer above; they are also in step 1 of the planner. " : "摘自每日分析" + (hd ? "（" + hd.trim() + "）" : "") + "。这是每天写一次的文字方案，没有做过回放，和上面的结论不一定一致；它们也在计划器第 1 步里。 ", h("a", { href: "daily.html", style: "color:var(--gold-lt)", text: tx("打开每日分析 →", "Open the daily brief →") })]));
      if (S.E) renderCands();
    }).catch(function () { if (M.dailyPlans === false || !$("dplans")) return; clear($("dplans")).appendChild(h("p", { class: "note" }, [tx("这里读不到每日方案，", "The daily plans cannot be read here; "), h("a", { href: "daily.html", style: "color:var(--gold-lt)", text: tx("打开每日分析 →", "open the daily brief →") })])); });
  }

  // ---------- Claude's written report (snapshot file) ----------
  function loadSnapshot() {
    if (M.snapshot === null) return;
    fetch(M.snapshot || "data/xau-report.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (r) {
      if (!r || !r.headline) return;
      var ms = Date.parse(r.createdAt), stale = !isFinite(ms) || Date.now() - ms > 12 * 3600 * 1000, body = clear($("ai-body"));
      $("ai-age").textContent = isFinite(ms) ? sgt(ms, "dt") + " SGT · " + ago(ms) : tx("时间未知", "time unknown");
      $("ai-stale").hidden = !stale;
      var inner = h("div");
      inner.appendChild(h("h3", { class: "hl", text: r.headline })); inner.appendChild(h("p", { text: r.summary || "" }));
      var grid = h("div", { class: "ai-grid" }), st = r.setup || {};
      if (st.state || st.trigger) grid.appendChild(h("div", { class: "ai-box" }, [h("h3", { text: tx("当期方案", "Current plan") }), st.state ? h("p", null, [h("b", { text: st.state })]) : null, st.trigger ? h("p", null, [h("b", { text: tx("触发：", "Trigger: ") }), st.trigger]) : null, st.invalidation ? h("p", null, [h("b", { text: tx("失效：", "Fails: ") }), st.invalidation]) : null, st.note ? h("p", { class: "muted", text: st.note }) : null]));
      (r.scenarios || []).forEach(function (x) {
        var b = /bull/i.test(x.name) ? "bull" : /bear/i.test(x.name) ? "bear" : "";
        grid.appendChild(h("div", { class: "ai-box " + b }, [h("h3", { text: x.name }), x.trigger ? h("p", null, [h("b", { text: tx("如果：", "If: ") }), x.trigger]) : null, x.path ? h("p", null, [h("b", { text: tx("那么：", "Then: ") }), x.path]) : null, x.invalidation ? h("p", { class: "muted", text: tx("失效条件：", "Fails if: ") + x.invalidation }) : null]));
      });
      if (grid.children.length) inner.appendChild(grid);
      (r.analysis || []).forEach(function (sec, i) {
        var d = h("details", null, [h("summary", { text: sec.title || tx("分析", "Analysis") })]); if (i === 0 && !stale) d.open = true;
        String(sec.body || "").split(/\n\n+/).forEach(function (par) { if (par.trim()) d.appendChild(h("p", { text: par.trim() })); });
        inner.appendChild(d);
      });
      if (r.news && r.news.length) {
        var d2 = h("details", null, [h("summary", { text: M.newsWord })]), ul = h("ul", { class: "newsl" });
        r.news.forEach(function (nw) {
          var li = h("li");
          if (/^https:\/\//.test(String(nw.url || ""))) li.appendChild(h("a", { href: nw.url, target: "_blank", rel: "noopener noreferrer", text: nw.title || nw.url })); else li.appendChild(h("b", { text: nw.title || "" }));
          if (nw.note) li.appendChild(h("span", { text: nw.note }));
          ul.appendChild(li);
        });
        d2.appendChild(ul); inner.appendChild(d2);
      }
      if (stale) body.appendChild(h("details", null, [h("summary", { text: tx("这期解读已超过 12 小时，展开查看", "This reading is over 12 hours old; open to see it") }), inner])); else body.appendChild(inner);
      if (!isFinite(ms) || Date.now() - ms > 24 * 3600 * 1000) return;                 // an old write-up would contradict the live answer: leave the tab hidden
      S.hasAi = true; $("tab-ai").hidden = false; if (LS.get("tab", "levels") === "ai") showTab("ai");
    }).catch(function () {});
  }

  // ---------- sessions ----------
  function tzp(tz, ms) { var p = {}; new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; }); return p; }
  function spans(m, now) {      // open/close instants for yesterday, today and tomorrow on that market's clock
    var out = [];
    for (var k = -1; k <= 1; k++) {
      var ref = now + k * 86400000, p = tzp(m.tz, ref), day = Date.UTC(+p.year, +p.month - 1, +p.day), wd = new Date(day).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      var off = Date.UTC(+p.year, +p.month - 1, +p.day, (+p.hour) % 24, +p.minute) - Math.floor(ref / 60000) * 60000;   // zone offset in ms
      out.push({ s: day + m.open * 3600000 - off, e: day + m.close * 3600000 - off });
    }
    return out;
  }
  function sessionState(now) {
    var open = [], next = null;
    MKTS.forEach(function (m) { spans(m, now).forEach(function (x) { if (now >= x.s && now < x.e) open.push(m.zh); else if (x.s > now && (!next || x.s < next.ms)) next = { ms: x.s, zh: m.zh }; }); });
    return { open: open, next: next, overlap: open.indexOf(MKTS[1].zh) >= 0 && open.indexOf(MKTS[2].zh) >= 0 };
  }
  function renderSessions() {
    var now = Date.now(), np = parts(now), d0 = Date.UTC(+np.year, +np.month - 1, +np.day) - 8 * 3600000, d1 = d0 + 86400000;   // today in SGT
    var pct = function (ms) { return Math.max(0, Math.min(100, (ms - d0) / 864000)); };
    var tl = clear($("tl")), st = sessionState(now), ivs = {};
    MKTS.forEach(function (m) {
      var sp = spans(m, now), on = st.open.indexOf(m.zh) >= 0, track = h("div", { class: "tl-track" }), hours = "";
      sp.forEach(function (x) {
        if (x.e <= d0 || x.s >= d1) return;
        var i = h("i"); i.style.left = pct(x.s) + "%"; i.style.width = (pct(x.e) - pct(x.s)) + "%"; track.appendChild(i);
        if (x.s >= d0 && !hours) hours = sgt(x.s, "t") + "–" + sgt(x.e, "t");
      });
      if (!hours && sp.length) hours = sgt(sp[sp.length - 1].s, "t") + "–" + sgt(sp[sp.length - 1].e, "t");
      ivs[m.zh] = sp;
      tl.appendChild(h("div", { class: "tl-row" + (on ? " on" : "") }, [h("div", { class: "tl-name" }, [m.zh + (on ? " ●" : ""), h("span", { text: hours ? hours + " SGT" : tx("周末休市", "weekend, closed") })]), track]));
    });
    var over = h("div", { class: "tl-over" });
    (ivs[MKTS[1].zh] || []).forEach(function (a) { (ivs[MKTS[2].zh] || []).forEach(function (b) {
      var s0 = Math.max(a.s, b.s, d0), e0 = Math.min(a.e, b.e, d1); if (e0 <= s0) return;
      var o = h("div", { class: "tl-ov", title: M.overlapTip }); o.style.left = pct(s0) + "%"; o.style.width = (pct(e0) - pct(s0)) + "%"; over.appendChild(o);
    }); });
    var nl = h("div", { class: "tl-now", title: tx("现在 ", "Now ") + sgt(now, "t") + " SGT" }); nl.style.left = pct(now) + "%"; over.appendChild(nl); tl.appendChild(over);
    var head = clear($("sess-now"));
    head.appendChild(h("span", { class: "chip neut", text: tx("现在 ", "Now ") + sgt(now, "t") + " SGT" }));
    if (st.open.length) head.appendChild(h("span", { class: "chip gold", text: st.open.join(" + ") + (st.overlap ? tx(" · 重叠时段", " · overlap") : "") }));
    else if (st.next) head.appendChild(h("span", { class: "chip neut", text: EN ? st.next.zh + " opens in " + left(st.next.ms - now) : st.next.zh + " " + left(st.next.ms - now) + "后开盘" }));
  }

  var vAt = 0;
  function checkVerdict() {
    if (!S.E || S.vLevel === null || Date.now() - vAt < 500) return; vAt = Date.now();
    if (P.verdict(S.E).level === S.vLevel) return;
    renderVerdict(); renderCands();
  }

  // ---------- the early word before a signal ----------
  // The live price already stands beyond every close still needed for all five timeframes to agree, whichever
  // timeframes those are (a 4-hour or daily close can keep a signal waiting for hours). The rule decides on closed
  // candles only, so this says which close to watch and what the trade would look like. Once per deciding candle,
  // across tabs; never on the backup feed or with the market shut.
  var soonAt = 0, soonT = 0, TF_SEC = { W: 604800, D: 86400, "4H": 14400, "1H": 3600, "15M": 900 };
  // In strong-signals-only mode (gold) it is sent only in the last 15 minutes before a 1-hour or bigger close: in the
  // replay 78% of those became the signal at that close, against 61% when only a 15-minute close was missing
  // (research/xau-replay/headsup_check.js, `headsUp` in data/xau-backtest.json; owner, 2026-11-28: "more 精准").
  function soonCheck() {
    var strong = !!S.nopt.strong;
    if (!S.E || !alertsOn() || (strong ? !(STRONG && S.nopt.soonStrong) : !S.nopt.soon)) return;
    var wait = soonAt + 5000 - Date.now();                                       // at most every 5 s; a price inside that gap is checked when it ends
    if (wait > 0) { if (!soonT) soonT = setTimeout(function () { soonT = 0; soonCheck(); }, wait); return; }
    soonAt = Date.now();
    if (!marketOpen() || (S.feed && S.feed.source === "paxg")) return;
    var px = num(S.live), sn = P.soonNeed(S.E, px); if (!sn) return;
    var dir = sn.dir, tf = sn.tf, start = Feed.bucket(Date.now() / 1000, tf), end = (start + TF_SEC[tf]) * 1000;
    if (strong && (tf === "15M" || end - Date.now() > 15 * 60000)) return;
    var key = "soon:" + dir + ":" + tf + ":" + start; if (LS.get("notifiedSoon", "") === key) return; LS.set("notifiedSoon", key);
    var k = P.systemPlan(S.E, dir), buy = dir > 0, wd = P.words(), when = tf === "W" ? tx("本周收盘", "the weekly close") : EN ? "the " + sgt(end, tf === "D" ? "" : "t") + " close" : sgt(end, tf === "D" ? "" : "t") + " 收盘";
    sendAlert({ kind: "soon", key: M.id + ":" + key, tag: M.id + "-soon",
      title: "⏳ " + M.name + " · " + (EN ? "a " + (buy ? "buy" : "sell") + " signal may come at " + when + (wd.observe ? " (watch only)" : "") : when + "可能出" + (buy ? "买入" : "卖出") + "信号" + (wd.observe ? "（仅观察）" : "")),
      lines: [EN ? sn.need.map(function (g) { return "a " + P.TF_ZH[g.tf] + " close " + (buy ? "above " : "below ") + f1(g.p); }).join(" and ") + " is a " + (buy ? "buy" : "sell") + " signal. The price " + f1(px) + " is already on that side."
          : sn.need.map(function (g) { return P.TF_ZH[g.tf] + "收盘" + (buy ? "站上 " : "跌破 ") + f1(g.p); }).join("、") + " 就是" + (buy ? "买入" : "卖出") + "信号。现价 " + f1(px) + " 已经在这边。",
        EN ? "It counts only if still there at " + when + " (in " + left(end - Date.now()) + "): not a signal yet, and entering before the close did worse in the replay." : when + "时还在才算（还有 " + left(end - Date.now()) + "）：现在还不是信号，回放里收盘前抢进做得更差。",
        hsLine(tf),
        k ? (EN ? "If it comes, about: " + (buy ? "buy " : "sell ") + f1(px) + ", stop " + f1(px - dir * k.dist) + ", target " + f1(px + dir * 3 * k.dist) + "." : "到时约：" + (buy ? "买入 " : "卖出 ") + f1(px) + "，止损 " + f1(px - dir * k.dist) + "，目标 " + f1(px + dir * 3 * k.dist) + "。") : "",
        k && !wd.observe ? lotLine(buy ? "long" : "short", px, px - dir * k.dist, px + dir * 3 * k.dist) : "",
        patSentence(patFor(tf))],
      chart: alertChart(tf, sn.need.map(function (g) { return { v: g.p, kind: "need", label: P.TF_S[g.tf] + tx(" 收盘线", " close") }; }), { what: EN ? "may give a " + (buy ? "buy" : "sell") + " signal" : "可能出" + (buy ? "买入" : "卖出") + "信号" }) });
  }

  // how often such a heads-up became the signal in the replay (`headsUp` in data/xau-backtest.json), for that close
  function hsLine(tf) {
    var u = STRONG && S.bt && S.bt.headsUp; if (!u) return "";
    var g = (u.byTf || []).filter(function (x) { return x.tf === tf; })[0], pct = g && g.n >= 15 ? g.hitPct : tf !== "15M" && u.big ? u.big.hitPct : g ? g.hitPct : null; if (!pct) return "";
    return EN ? "In the replay " + Math.round(pct) + "% of these heads-ups before a " + P.TF_ZH[tf] + " close became the signal at that close; the rest did not."
      : "回放里" + zt(tf) + "收盘前的这种预告，" + Math.round(pct) + "% 在收盘时真的出了信号，其余没有出。";
  }

  // ---------- records: only what really happened ----------
  // The owner asked on 2026-10-14 for this tab to show real records only: their own trades and the rule's paper
  // record since it went live. The 2011-2026 replay behind the rule is not shown; it stays in data/xau-backtest.json
  // and research/xau-replay/.
  // gold's 3R rule as graded since 2026-12-14: overnight interest on both sides (research/xau-replay/report.js); the rule is
  // unchanged. swapCorrection marks the re-grade: the alert text then says plainly when the 95% range crosses zero.
  function go3r() { return S.bt && S.bt.rules && S.bt.rules.go3r; }
  function noEdgeYet(m) { return !!(S.bt && S.bt.swapCorrection) && m.lo <= 0; }
  function sgn(v, d) { d = d === undefined ? 2 : d; var t = Math.abs(v).toFixed(d); return (+t === 0 ? "" : v > 0 ? "+" : "−") + t; }
  function loadProof() {
    fetch(M.signals, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
      if (d && d.summary) { S.rec = d; renderProof(); renderChanges(); if (S.E) { renderVerdict(); if (!busyUi()) drawChart(); } }
    }).catch(function () {});
  }
  // The visitor's own trades: the P&L calendar (journal.html keeps them in localStorage "pnl.v1", and in Supabase once
  // the visitor signs in there; same site, so this page reads the local copy). Shown first, so they are not mistaken
  // for the rule's automatic record below.
  function ownBlock(el) {
    var J = null; try { J = JSON.parse(localStorage.getItem("pnl.v1")); } catch (e) {}
    var items = J && Array.isArray(J.items) ? J.items.filter(function (x) { return x && /^\d{4}-\d{2}-\d{2}$/.test(x.d) && num(x.amt) !== null; }) : [];
    var cur = J && typeof J.cur === "string" && J.cur ? J.cur : "$", done = S.saved.filter(function (p) { return p.status === "已止盈" || p.status === "已止损"; });
    var cash = function (v) { var a = Math.abs(v); return (v > 0 ? "+" : v < 0 ? "−" : "") + cur + a.toLocaleString("en-US", { maximumFractionDigits: a < 100 ? 2 : 0 }); };
    var link = h("a", { href: "journal.html", style: "color:var(--gold-lt)", text: tx("打开盈亏日历 →", "Open the P&L Journal →") });
    el.appendChild(h("div", { class: "sub-h", text: tx("你自己的交易（来自盈亏日历）", "Your own trades (from the P&L Journal)") }));
    if (!items.length) {
      el.appendChild(h("p", { class: "p-intro", style: "margin-bottom:22px" }, [EN ? "You have not logged any trades in the P&L Journal yet" + (done.length ? " («Saved» has " + done.length + " plans marked finished)" : "") + ". Log the amount after each trade, ideally also «most I planned to lose» and «by the rule or not», and they show here. " : "你还没有在「盈亏日历」里记过交易" + (done.length ? "（「已保存」里有 " + done.length + " 笔标成已结束的计划）" : "") + "。每做完一笔记一下金额，最好也填「原本最多打算亏多少」和「是不是按规则做的」，这里就会自动显示。 ", link]));
      return;
    }
    items.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : 0; });
    var sum = 0, win = 0, loss = 0, rs = [], byRule = 0, notRule = 0;
    items.forEach(function (x) { sum += x.amt; if (x.amt > 0) win++; else if (x.amt < 0) loss++; if (num(x.risk) !== null && x.risk > 0) rs.push(x.amt / x.risk); if (x.rule === true) byRule++; else if (x.rule === false) notRule++; });
    var n = items.length, md = function (d) { return (+d.slice(5, 7)) + "/" + (+d.slice(8, 10)); }, even = n - win - loss, unmarked = n - byRule - notRule;
    var tiles = h("div", { class: "pf-tiles" }), tile = function (k, v, cls, sub) { tiles.appendChild(h("div", { class: "pf-t" }, [h("div", { class: "k", text: k }), h("div", { class: "v " + (cls || ""), text: v }), h("div", { class: "d", text: sub })])); };
    tile(tx("记了几笔", "Trades logged"), n + tx(" 笔", ""), "", md(items[0].d) + (n > 1 ? tx(" 到 ", " to ") + md(items[n - 1].d) : "") + tx("，来自盈亏日历", ", from the P&L Journal"));
    tile(tx("赚 / 亏", "Won / lost"), EN ? win + " won · " + loss + " lost" : win + " 赚 · " + loss + " 亏", "", (win + loss ? tx("胜率 ", "win rate ") + Math.round(win / (win + loss) * 100) + "%" : "") + (even ? (win + loss ? tx("，", ", ") : "") + even + tx(" 笔打平", " break-even") : ""));
    var avgR = rs.length ? rs.reduce(function (a, b) { return a + b; }, 0) / rs.length : null;
    tile(tx("合计", "Total"), cash(sum), sum > 0 ? "up" : sum < 0 ? "dn" : "", avgR !== null ? (EN ? rs.length + " with a planned risk: " + sgn(avgR) + "R a trade" : rs.length + " 笔填了风险：平均每笔 " + sgn(avgR) + "R") : tx("填上「原本最多打算亏」就能换算成 R", "Fill in «most I planned to lose» to see it in R"));
    tile(tx("按规则做的", "By the rule"), byRule + tx(" 笔", ""), "", notRule || unmarked ? (notRule ? notRule + tx(" 笔不是", " not") : "") + (notRule && unmarked ? tx("，", ", ") : "") + (unmarked ? unmarked + tx(" 笔没标记", " not marked") : "") : tx("全部按规则", "all by the rule"));
    el.appendChild(tiles);
    var say = n < 30 ? (EN ? "Only " + n + " trades: too few to judge; it takes 30 or more. " : "只有 " + n + " 笔，还说明不了好坏：要攒到 30 笔以上才看得出来。") : (EN ? n + " trades so far. " : "已经有 " + n + " 笔。");
    if (S.rec && S.rec.summary && !S.rec.summary.signals) say += EN ? "The rule has had no signal since it went live, so none of these " + n + " trades is one of this page's signals. " : "规则上线以来还没出过信号，所以这 " + n + " 笔都不是这页的信号单。";
    el.appendChild(h("p", { class: "p-intro", style: "margin-bottom:22px" }, [say + (done.length ? (EN ? "«Saved» also has " + done.length + " plans marked finished." : "「已保存」里另有 " + done.length + " 笔标成已结束的计划。") : "") + " ", link]));
  }
  // The rule's paper record since it went live, kept by the market job (scripts/xau_track.js).
  // ---------- health check ----------
  // A small edge takes years of live trades to prove, but a broken one shows sooner. The paper record is compared with
  // what the replay says should happen after the same number of trades (average x n, give or take 1.96 x spread x √n),
  // and with the replay's worst drawdown, agreed beforehand as the line to stop trading it with real money.
  function health() {
    var r = S.rec, yard = P.words().health; if (!r || !yard) return null;
    var done = (r.signals || []).filter(function (x) { return (x.status === "target" || x.status === "stop") && typeof x.R === "number"; }).sort(function (a, b) { return a.ms - b.ms; });
    var n = done.length, tot = 0, peak = 0, dd = 0;
    done.forEach(function (x) { tot += x.R; peak = Math.max(peak, tot); dd = Math.max(dd, peak - tot); });
    var oR = openR((r.signals || []).filter(function (x) { return x.status === "open"; })[0]), now = Math.max(dd, peak - (tot + (oR || 0)));
    var lo = yard.avgR * n - 1.96 * yard.sd * Math.sqrt(n), hi = yard.avgR * n + 1.96 * yard.sd * Math.sqrt(n);
    var level = now >= yard.maxDD ? "stop" : !n ? "wait" : tot < lo ? "low" : "ok";
    var text = EN ? (level === "stop" ? "Stop: the paper record has fallen " + now.toFixed(1) + "R from its peak, deeper than the replay's worst drawdown of " + yard.maxDD + "R. By the rule agreed beforehand, stop trading this rule with real money."
      : level === "wait" ? "No paper trade has finished yet; the comparison with the replay starts after the first. Stop line: a fall of more than " + yard.maxDD + "R from the record's peak (the replay's worst drawdown)."
      : level === "low" ? "Low: " + n + " trades total " + sgn(tot, 1) + "R, below the replay's normal range after " + n + " trades (" + sgn(lo, 1) + " to " + sgn(hi, 1) + "R). It may be bad luck, or the rule may have stopped working: halve the size and keep watching."
      : "Normal: " + n + " trades total " + sgn(tot, 1) + "R; after " + n + " trades the replay is usually between " + sgn(lo, 1) + " and " + sgn(hi, 1) + "R. " + now.toFixed(1) + "R below the peak; the stop line is " + yard.maxDD + "R.")
      : level === "stop" ? "停用：纸面记录从高点回落了 " + now.toFixed(1) + "R，超过回放里最深的回撤 " + yard.maxDD + "R。按事先定好的规矩，先停止用真钱做这个规则。"
      : level === "wait" ? "还没有结束的纸面单，第一笔结束后开始和回放对照。停用线：纸面记录从高点回落超过 " + yard.maxDD + "R（回放里最深的回撤）。"
      : level === "low" ? "偏低：" + n + " 笔合计 " + sgn(tot, 1) + "R，低于回放里 " + n + " 笔后的正常范围（" + sgn(lo, 1) + " 到 " + sgn(hi, 1) + "R）。可能只是运气差，也可能规则失效：先把手数减半，继续观察。"
      : "正常：" + n + " 笔合计 " + sgn(tot, 1) + "R，回放里 " + n + " 笔后通常在 " + sgn(lo, 1) + " 到 " + sgn(hi, 1) + "R 之间。从高点回落 " + now.toFixed(1) + "R，停用线 " + yard.maxDD + "R。";
    return { level: level, text: text, word: (EN ? { stop: "stop", wait: "waiting for the first trade", low: "low", ok: "normal" } : { stop: "停用", wait: "等第一笔结束", low: "偏低", ok: "正常" })[level] };
  }
  function recordBlock(el) {
    var r = S.rec; if (!r) return;
    var z = r.summary || {}, sig = r.signals || [], open = sig.filter(function (x) { return x.status === "open"; })[0];
    el.appendChild(h("div", { class: "sub-h", text: EN ? "The rule's automatic record: paper trades a machine logs on each signal, not your trades (since " + r.since + ")" : "规则的自动记录：机器按信号记的纸面交易，不是你的交易（从 " + r.since + " 起）" }));
    el.appendChild(h("p", { class: "p-intro", text: EN ? "Paper trades a machine has logged by the rule since it went live: on each signal it enters by the rule (skipping when a position is already open) and follows it to the stop or target, spread and overnight costs included. Each run looks again at every 15-minute candle since the last, so a late run misses nothing." + (z.signals ? "" : " From " + r.since.replace(" SGT", "") + " until now the five timeframes have never agreed at once, so this is still 0.") : "规则上线之后，机器照着规则记下的纸面交易：出现信号就按规则进场（已有持仓时跳过），一直跟到止损或目标，点差和隔夜利息都算进去。每次运行都会把上次以来的每一根 15 分钟 K 线补看一遍，所以晚运行也不会漏。" + (z.signals ? "" : "从 " + r.since.replace(" SGT", "") + " 到现在，五个周期一次也没有同时同向，所以这里还是 0。") }));
    var tiles = h("div", { class: "pf-tiles" }), tile = function (k, v, cls, sub) { tiles.appendChild(h("div", { class: "pf-t" }, [h("div", { class: "k", text: k }), h("div", { class: "v " + (cls || ""), text: v }), h("div", { class: "d", text: sub })])); };
    tile(tx("出现过的信号", "Signals so far"), z.signals + tx(" 次", ""), "", z.signals ? (EN ? z.taken + " entered, " + (z.signals - z.taken) + " skipped by the rule" : z.taken + " 次进场，" + (z.signals - z.taken) + " 次按规则跳过") : tx("还没有出现", "none yet"));
    tile(tx("已经结束", "Finished"), z.closed + tx(" 笔", ""), "", z.closed ? (EN ? z.wins + " made money" : "其中 " + z.wins + " 笔赚钱") : tx("还没有", "none yet"));
    tile(tx("合计", "Total"), z.closed ? sgn(z.totalR, 1) + "R" : "—", z.totalR > 0 ? "up" : z.totalR < 0 ? "dn" : "", z.closed ? (EN ? sgn(z.avgR) + "R a trade" : "平均每笔 " + sgn(z.avgR) + "R") : tx("等第一笔结束", "waiting for the first to finish"));
    var oR = openR(open);
    tile(tx("进行中", "Open"), open ? sideEn(open.side) + (oR !== null ? " " + sgn(oR) + "R" : "") : tx("没有", "none"), oR !== null ? (oR > 0 ? "up" : oR < 0 ? "dn" : "") : open ? (open.side === "做多" ? "up" : "dn") : "", open ? tx("入场 ", "Entry ") + fmt(open.entry, 1) + tx(" · 止损 ", " · stop ") + fmt(open.stop, 1) + tx(" · 目标 ", " · target ") + fmt(open.target, 1) + (oR !== null ? (EN ? " · at the price now " + fmt(S.live, 1) : " · 按现价 " + fmt(S.live, 1) + " 算") : "") : tx("现在没有纸面持仓", "No paper position now"));
    el.appendChild(tiles);
    var hc = health(); if (hc) el.appendChild(h("div", { class: "hc " + hc.level }, [h("b", { text: tx("健康检查 · ", "Health check · ") + hc.word }), h("span", { text: hc.text })]));
    if (sig.length) {
      var tb = h("tbody"), word = EN ? { open: "open", target: "target hit", stop: "stopped out", skipped: "skipped" } : { open: "进行中", target: "到目标", stop: "止损", skipped: "跳过" };
      sig.slice().reverse().slice(0, 15).forEach(function (x) {
        tb.appendChild(h("tr", null, [h("td", { class: "l", text: "#" + x.id + " · " + x.time.replace(" SGT", "") }), h("td", { class: "num " + (x.side === "做多" ? "up" : "dn"), text: sideEn(x.side) }), h("td", { class: "num", text: fmt(x.entry, 1) }), h("td", { class: "num", text: fmt(x.stop, 1) }), h("td", { class: "num", text: fmt(x.target, 1) }),
          h("td", { class: "num", text: word[x.status] + (x.status === "skipped" && x.why ? (EN ? " (" + dataEn(x.why) + ")" : "（" + x.why + "）") : "") }), (function () { var rr = typeof x.R === "number" ? x.R : openR(x); return h("td", { class: "num " + (rr > 0 ? "up" : rr < 0 ? "dn" : ""), text: rr === null ? "—" : sgn(rr) + "R" + (typeof x.R === "number" ? "" : tx("（现在）", " (now)")) }); })()]));
      });
      el.appendChild(h("div", { class: "tablewrap stk stk-3", style: "margin-bottom:10px" }, [h("table", { class: "pf" }, [h("thead", null, [h("tr", null, [h("th", { class: "l", text: tx("信号（新加坡时间）", "Signal (Singapore time)") }), h("th", { text: tx("方向", "Side") }), h("th", { text: tx("入场", "Entry") }), h("th", { text: tx("止损", "Stop") }), h("th", { text: tx("目标", "Target") }), h("th", { text: tx("状态", "Status") }), h("th", { text: tx("结果", "Result") })])]), tb])]));
      stackLabels(tb.parentNode);
    }
    var ev = (r.events || []).slice(-4).reverse();
    if (ev.length) el.appendChild(h("p", { class: "note", text: EN ? "Latest: " + ev.map(function (e) { return e.time.slice(5, 16) + " " + dataEn(e.text); }).join("; ") + ". " + (num(r.lastChecked) !== null ? "Checked up to the candle that closed " + sgt(r.lastChecked, "dt") + " SGT; " : "") + "it does not know whether you traded yourself." : "最近的动静：" + ev.map(function (e) { return e.time.slice(5, 16) + " " + e.text; }).join("；") + "。" + (num(r.lastChecked) !== null ? "已经检查到 " + sgt(r.lastChecked, "dt") + " SGT 收盘的 K 线；" : "") + "它不知道你自己有没有下单。" }));
    // candidate books (scripts/xau_track.js, research/xau-replay/FORWARD-PLAN.md): totals only, never a signal
    var sh = r.shadow && r.shadow.books;
    if (sh) el.appendChild(h("p", { class: "note", text: EN ? "The same machine also logs a few candidate methods (since " + String(r.shadow.since).slice(0, 10) + "; logged only, no alerts, not signals): " + Object.keys(sh).map(function (id) { var b = sh[id], z = b.summary || {}; return (BOOK_EN[id] || b.name) + " " + (z.closed ? z.closed + " trades, " + sgn(z.totalR, 1) + "R total" : "0 trades") + (z.open ? ", 1 open" : ""); }).join("; ") + ". Neither the replay nor other markets showed them to be better than the rule; each is compared with the rule only after 100 trades (two or three years on gold)." : "同一台机器也在记几个候选做法（" + String(r.shadow.since).slice(0, 10) + " 起，只记录，不提醒，不是信号）：" + Object.keys(sh).map(function (id) { var b = sh[id], z = b.summary || {}; return b.name + " " + (z.closed ? z.closed + " 笔，合计 " + sgn(z.totalR, 1) + "R" : "0 笔") + (z.open ? "，1 笔持有中" : ""); }).join("；") + "。回放和其他市场都没证明它们比现在的规则好；每个攒满 100 笔才拿来和规则比（黄金要两三年）。" }));
  }
  // One line under the answer: the rule's live record so far.
  function renderProofLine(V) {
    var el = clear($("v-proof")), r = S.rec; el.hidden = !r; if (!r) return;
    var z = r.summary || {};
    el.appendChild(h("b", { text: EN ? "Since the rule went live (" + r.since.replace(" SGT", "") + "): " : "规则上线以来（" + r.since.replace(" SGT", "") + " 起）：" }));
    var op = (r.signals || []).filter(function (x) { return x.status === "open"; })[0], oR = openR(op);
    el.appendChild(document.createTextNode(EN ? (z.signals ? z.signals + " signals, " + z.taken + " entered, " + z.closed + " finished" + (z.closed ? ", " + sgn(z.totalR, 1) + "R total" : "") + (op ? "; paper position #" + op.id + " " + sideEn(op.side) + " open" + (oR !== null ? ", " + sgn(oR) + "R now" : "") : "") + "." : "No signal yet.") : z.signals ? "信号 " + z.signals + " 次，进场 " + z.taken + " 笔，已结束 " + z.closed + " 笔" + (z.closed ? "，合计 " + sgn(z.totalR, 1) + "R" : "") + (op ? "；纸面持仓 #" + op.id + " " + op.side + "中" + (oR !== null ? "，现在 " + sgn(oR) + "R" : "") : "") + "。" : "还没有出现过信号。"));
    var hc = health(); if (hc && hc.level !== "wait") el.appendChild(h("span", { class: "hc-w " + hc.level, text: tx(" 健康检查：", " Health check: ") + hc.word + tx("。", ".") }));
    el.appendChild(h("button", { type: "button", text: tx("看成绩记录 →", "See the record →"), onclick: function () { showTab("proof"); document.querySelector('[data-panel="proof"]').scrollIntoView({ behavior: "smooth", block: "start" }); } }));
  }
  function renderProof() { var el = clear($("proof")); ownBlock(el); recordBlock(el); }
  // where the rule's open paper trade stands at the live price, in R (its own risk, before costs)
  // The paper record (data/xau-signals.json) is written in Chinese by scripts/xau_track.js: its fixed phrases in English
  var BOOK_EN = { trail: "same signal, trailing-stop exit", noW: "no weekly trend, 3R target", noWtrail: "no weekly trend, trailing-stop exit", steady: "same signal, half off at 0.75R (since 2 Jan 2027)" };
  function dataEn(t) {
    if (!EN || !t) return t;
    return String(t).replace(/已有纸面持仓/g, "a paper position was open").replace(/出现在每日休市的那一小时/g, "came in the daily closed hour").replace(/，按规则跳过/g, ", skipped by the rule")
      .replace(/三个大周期不再同向/g, "the three big trends stopped agreeing").replace(/开始记录/g, "record started").replace(/到目标/g, "reached the target").replace(/ 止损/g, " stopped out")
      .replace(/信号 #/g, "signal #").replace(/做空/g, "short").replace(/做多/g, "long").replace(/（/g, " (").replace(/）/g, ") ").replace(/：/g, ": ").replace(/，/g, ", ").replace(/\s+/g, " ").trim();
  }
  function sideEn(x) { return EN ? (x === "做多" ? "long" : x === "做空" ? "short" : x) : x; }
  function openR(x) { if (!x || x.status !== "open" || num(S.live) === null || !(x.risk > 0)) return null; return (S.live - x.entry) * (x.side === "做空" ? -1 : 1) / x.risk; }

  // ---------- signal reminder ----------
  // The owner asked on 2026-10-23 for a browser notification when a new buy or sell signal appears. It needs nothing
  // set up beyond allowing notifications: while this page is open (a background tab is fine on a computer), it keeps
  // recomputing after each 15-minute close and notifies when the answer turns into "go". The answer the page opened
  // with is the baseline (no alert for a signal already showing), and each signal alerts once across all open tabs.
  var NOTE_OK = "Notification" in window;
  // On unless the visitor switched it off (the owner asked on 2026-10-23 for it to be on by default). The browser's
  // permission is per site, so allowing it once covers the gold page and the Bitcoin page alike.
  S.notify = LS.get("notify", true) !== false;
  function askPermission() {
    if (!NOTE_OK || !S.notify || Notification.permission !== "default" || S.asking) return;
    S.asking = true;
    var done = function () { S.asking = false; renderAlert(); if (alertsOn()) toast(tx("提醒已开：出现新信号或趋势变化时会弹出通知", "Alerts on: a notification appears on a new signal or a trend change")); };
    try { var r = Notification.requestPermission(done); if (r && r.then) r.then(done, done); } catch (e) { done(); }
  }
  // what to be told about, in four groups: the rule's signals; the daily and 4-hour (a heads-up the moment price crosses
  // a turning price, the turn confirmed at the close, the answer changing); chart patterns (reference); the small
  // timeframes. The owner asked on 2026-10-23 for trend changes too, and on 2026-11-18 for faster word of a possible
  // bullish or bearish turn on the daily and 4-hour, and for the chart pattern with every alert.
  S.nopt = Object.assign({ strong: true, soonStrong: true, pos: true, signal: true, soon: true, pre: true, verdict: true, big: true, pattern: true, pat1h: false, h1: true, small: false }, LS.get("notifyOpts", {}));
  // Strong signals only (owner, 2026-11-26: "dun keep alert with not strong signal, the rate should be more than 70%"): on
  // by default, and switched on once for everyone who had changed the ticks before. Strong means the rule's own signal on
  // gold, the one way in the replay with an edge; Bitcoin's was not proven, so there it leaves only the visitor's own
  // price levels. research/xau-replay/winrate_check.js (`winrate` in data/xau-backtest.json) found no way to a 70% win
  // rate that keeps the edge: the box below quotes it.
  var STRONG = M.id === "xau";
  if (LS.get("notifyVer", 1) < 3) { LS.set("notifyVer", 3); S.nopt.strong = true; LS.set("notifyOpts", S.nopt); }
  S.bt = null;
  fetch("data/" + M.id + "-backtest.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (!d) return; S.bt = d; if ($("v-alert") && $("v-alert").firstChild) renderAlert(); }).catch(function () {});
  function strongBox() {
    var cb = h("input", { type: "checkbox", id: "nopt-strong" }); cb.checked = !!S.nopt.strong;
    cb.addEventListener("change", function () { S.nopt.strong = cb.checked; LS.set("notifyOpts", S.nopt); renderAlert(); paintAlBtn(); });
    var m = go3r(), w = S.bt && S.bt.winrate, x = w ? w.exits.filter(function (e) { return e.key === "fix0.33"; })[0] : null, box = h("div", { class: "al-strong" });
    box.appendChild(h("label", { class: "al-o", for: "nopt-strong" }, [cb, h("span", { text: tx("⭐ 只提醒强信号（推荐）", "⭐ Strong signals only (recommended)") })]));
    box.appendChild(h("p", { text: !STRONG ? tx("比特币的信号在回放里没有被证实（仅观察），不算强信号：开着这一项时，比特币页只提醒你自己设的价位。", "Bitcoin's signals were not proven in its replay (watch only), so they do not count as strong: with this on, the Bitcoin page alerts only your own price levels.")
      : m ? (EN ? "Only when the rule's buy or sell signal appears (all five timeframes agree), and at your own price levels. In the replay " + m.n + " such trades won " + Math.round(m.win) + "% and made " + sgn(m.avgR, 2) + "R each: winners " + sgn(m.avgWin, 1) + "R on average, losers " + sgn(m.avgLoss, 1) + "R." + (noEdgeYet(m) ? " With overnight interest on both sides the 95% range crosses zero (" + sgn(m.lo, 2) + " to " + sgn(m.hi, 2) + "R): no edge is proven yet." : " That is how it makes money with fewer than half winning.")
        : "只在规则真正的买入 / 卖出信号出现时提醒（五个周期同向），加上你自己设的价位。回放里这种信号 " + m.n + " 笔，" + Math.round(m.win) + "% 赚，平均每笔 " + sgn(m.avgR, 2) + "R：赢的单平均 " + sgn(m.avgWin, 1) + "R，输的单平均 " + sgn(m.avgLoss, 1) + "R" + (noEdgeYet(m) ? "。隔夜利息买卖两边都算，95% 范围跨过 0（" + sgn(m.lo, 2) + " 到 " + sgn(m.hi, 2) + "R），还不能证明有优势。" : "，所以赢不到一半也赚钱。"))
      : tx("只在规则真正的买入 / 卖出信号出现时提醒（五个周期同向），加上你自己设的价位。", "Only when the rule's buy or sell signal appears (all five timeframes agree), and at your own price levels.") }));
    if (STRONG) {                                                                // the signal's own heads-up, kept to the closes where it was right most often
      var u = S.bt && S.bt.headsUp && S.bt.headsUp.big, sc = h("input", { type: "checkbox", id: "nopt-soonStrong" }); sc.checked = !!S.nopt.soonStrong; sc.disabled = !S.nopt.strong;
      sc.addEventListener("change", function () { S.nopt.soonStrong = sc.checked; LS.set("notifyOpts", S.nopt); });
      box.appendChild(h("label", { class: "al-o al-sub", for: "nopt-soonStrong" }, [sc, h("span", null, [tx("⏳ 信号前 15 分钟先说一声", "⏳ A heads-up 15 minutes before a signal"),
        h("small", { text: EN ? "When price already stands where the signal needs it and a 1-hour or bigger close is under 15 minutes away. Not a signal yet: wait for the close." + (u ? " In the replay " + Math.round(u.hitPct) + "% of these became the signal at that close, about " + Math.round(u.perYear / 12) + " a month." : "")
          : "价格已经在信号要的那一边、离 1 小时或更大周期的收盘不到 15 分钟时。还不是信号，要等收盘。" + (u ? "回放里这种预告 " + Math.round(u.hitPct) + "% 在收盘时真的出了信号，大约每月 " + Math.round(u.perYear / 12) + " 次。" : "") })])]));
    }
    if (w && x) box.appendChild(h("p", { class: "al-why", text: EN ? "Why not 70% winners: with a 0.33R target the same signals win " + Math.round(x.win) + "% but average " + sgn(x.avgR, 2) + "R a trade, a loss. In " + w.from.slice(0, 4) + "–" + w.to.slice(0, 4) + " no reading at the signal raised the share that went +1R before −1R above " + Math.round(w.range1R.hi) + "% (all signals: " + Math.round(w.base1R.hit) + "%), so no filter makes them 70% right."
      : "为什么不做 70% 胜率：同样的信号把目标放近到 0.33R，胜率能到 " + Math.round(x.win) + "%，但平均每笔 " + sgn(x.avgR, 2) + "R，是亏的。" + w.from.slice(0, 4) + "–" + w.to.slice(0, 4) + " 年里，没有哪个入场时能看到的条件能让「先赚 1R 再亏 1R」的比例超过 " + Math.round(w.range1R.hi) + "%（全部信号是 " + Math.round(w.base1R.hit) + "%），所以没有过滤条件能把它变成七成准。" }));
    return box;
  }
  // the visitor's own position: the rule's exits for it, whatever the strong switch says (see posCheck)
  function posBox() {
    var cb = h("input", { type: "checkbox", id: "nopt-pos" }), p = S.pos; cb.checked = !!S.nopt.pos;
    cb.addEventListener("change", function () { S.nopt.pos = cb.checked; LS.set("notifyOpts", S.nopt); if (cb.checked) posCheck(); });
    var now = p ? (EN ? "Following now: " + (p.side === "short" ? "short" : "long") + (num(p.lots) ? " " + p.lots + " lots" : "") + ", entry " + f1(p.entry) + ", stop " + f1(p.stop) + (num(p.tp1) !== null ? ", target " + f1(p.tp1) : ", trailing stop") + "."
      : "正在跟踪：" + (p.side === "short" ? "做空" : "做多") + (num(p.lots) ? " " + p.lots + " 手" : "") + "，入场 " + f1(p.entry) + "，止损 " + f1(p.stop) + (num(p.tp1) !== null ? "，目标 " + f1(p.tp1) : "，跟踪止损") + "。")
      : tx("现在没有在跟踪的持仓：下单后在页面的计划下面点「我已入场」。", "No position is being followed: after placing the order, press «I'm in» under the plan on the page.");
    return h("div", { class: "al-strong al-posb" }, [h("label", { class: "al-o", for: "nopt-pos" }, [cb, h("span", { text: tx("🧾 持仓提醒（点了「我已入场」以后）", "🧾 Position alerts (after «I'm in»)") })]),
      h("p", { text: tx("碰到止损、到了目标；跟踪止损做法下每天 08:00 SGT 该挪止损时，和周线、日线、4 小时不再同向（规则的离场）时。都是规则对你这一笔的离场，所以「只提醒强信号」开着也照样提醒。", "The stop touched, the target reached; with the trailing exit, the daily stop move from 08:00 SGT, and the weekly, daily and 4-hour no longer agreeing (the rule's exit). These are the rule's exits for your own trade, so they come even with «Strong signals only» on.") }),
      h("p", { class: "al-why", text: now })]);
  }
  var NGROUPS = EN ? [
    ["Signals", "the rule's own entries", [["signal", "A new buy / sell signal", "the moment all five timeframes agree, with stop and target"], ["soon", "Early word before a signal", "price already on the signal's side, that candle not closed yet"]]],
    ["Daily and 4-hour: the earliest word", "a possible bullish or bearish turn", [["pre", "May turn: as soon as price crosses the daily or 4-hour turning price", "before the candle closes; after the close you are told whether it turned. Not a signal"], ["big", "Turn confirmed at the close (weekly, daily, 4-hour)", "HH→LL or LL→HH, with what the daily and 4-hour say together"], ["verdict", "The answer changing", "e.g. a signal ending, the big trends splitting"]]],
    ["Chart patterns · reference", "no edge on their own in the replay", [["pattern", "Daily and 4-hour: a new pattern, price through its break level, a close through it", "with the pattern drawn, its break level, fail level and target"], ["pat1h", "1-hour patterns too", "several a day"]]],
    ["Small timeframes", "entry timing", [["h1", "1-hour structure turning", "once or twice a day"], ["small", "15-min structure turning", "several times a day"]]]
  ] : [
    ["信号", "规则真正的买卖点", [["signal", "新的买入 / 卖出信号", "五个周期同向的那一刻，带止损和目标"], ["soon", "快出信号时先说一声", "价格已到会出信号的一边，那根 K 线还没收盘"]]],
    ["日线 · 4 小时：最快的预警", "潜在的偏多 / 偏空", [["pre", "可能转向：价格一越过日线或 4 小时的转折价就提醒", "不等收盘；收盘后再告诉你转成了没有。还不是信号"], ["big", "收盘确认转向（周线、日线、4 小时）", "HH→LL 或 LL→HH，附日线和 4 小时合起来的方向"], ["verdict", "结论变化", "例如信号失效、大周期不再同向"]]],
    ["形态 · 参考", "回放里形态单独做没有优势", [["pattern", "日线、4 小时：出现新形态、价格越过突破位、收盘突破", "附形态图、突破位、失效位和目标"], ["pat1h", "也看 1 小时形态", "一天好几个"]]],
    ["小周期", "入场时机", [["h1", "1 小时结构转向", "一天一两次"], ["small", "15 分钟结构转向", "一天好几次"]]]
  ];
  function alertsOn() { return NOTE_OK && S.notify && Notification.permission === "granted"; }
  function renderAlert() {
    paintAlBtn();
    var el = clear($("v-alert")); el.hidden = !NOTE_OK; if (!NOTE_OK) return;
    var perm = Notification.permission, on = alertsOn(); el.className = "v-alert" + (on ? " on" : "");
    var t = h("div", { class: "t" });
    if (on) {
      t.appendChild(h("b", { text: tx("🔔 提醒已开，刷新或重开浏览器后也一直开着。", "🔔 Alerts are on, and stay on after a reload or a browser restart. ") })); t.appendChild(document.createTextNode(tx("这一页开着（可以放在后台）就会每 15 分钟检查一次，按下面勾选的弹出通知。手机浏览器会暂停后台页面，电脑上最可靠。", "With this page open (in the background is fine) it checks every 15 minutes and notifies you of what is ticked below. Phone browsers pause background pages; a computer is the most reliable.")));
      t.appendChild(strongBox()); t.appendChild(posBox());
      if (S.nopt.strong) t.appendChild(h("p", { class: "al-offnote", text: tx("下面这些不是强信号：关掉「只提醒强信号」才能勾选。", "The kinds below are not strong signals: switch off «Strong signals only» to tick them.") }));
      var grp = h("div", { class: "al-grp" + (S.nopt.strong ? " off" : "") });
      NGROUPS.forEach(function (g) {
        var box = h("div", { class: "al-g" }, [h("div", { class: "al-gh" }, [h("b", { text: g[0] }), h("span", { text: g[1] })])]);
        g[2].forEach(function (o) {
          var cb = h("input", { type: "checkbox", id: "nopt-" + o[0] }); cb.checked = !!S.nopt[o[0]]; cb.disabled = !!S.nopt.strong;
          cb.addEventListener("change", function () { S.nopt[o[0]] = cb.checked; LS.set("notifyOpts", S.nopt); });
          box.appendChild(h("label", { class: "al-o", for: "nopt-" + o[0] }, [cb, h("span", null, [o[1], o[2] ? h("small", { text: o[2] }) : null])]));
        });
        grp.appendChild(box);
      });
      t.appendChild(grp);
      t.appendChild(h("p", { class: "al-pic", text: tx("每条提醒都带一张图：那个周期的 K 线、提醒说到的价位（转折价、突破位、止损、目标）和现价；那个周期有形态时，形态也画在上面。每条也记在下面的「提醒记录」里，错过了也能回来看。", "Every alert comes with a picture: that timeframe's candles, the prices it names (turning price, break level, stop, target) and the price now, with the chart pattern drawn on it when that timeframe has one. Each is also kept in the «Alert record» below, so a missed one can still be read.") }));
      var snd = h("div", { class: "nsnd" + (soundOn() ? " on" : "") });
      if (soundOn()) snd.appendChild(document.createTextNode(tx("🔊 提示音已开", "🔊 Sound on") + (isApp() ? tx("（应用里打开：刷新后也不用点）", " (opened as an app: no tap needed after a reload)") : "") + tx("。电脑静音或勿扰模式时听不到。", ". Not heard when the computer is muted or on Do Not Disturb.")));
      else {
        snd.appendChild(document.createTextNode(tx("🔇 这次打开还没有提示音（通知照常弹出）。浏览器规定网页刷新后要点一下才能出声；", "🔇 No sound this time yet (notifications still appear). Browsers need a tap after a reload before a page can make sound; ")));
        snd.appendChild(h("b", { text: tx("把网站装成电脑上的应用（只要一次），以后从应用打开就不用再点。", "install the site as an app on your computer (once) and opening it from the app needs no tap.") }));
        if (S.installEvt) snd.appendChild(h("button", { type: "button", class: "btn sm pri", text: tx("安装成应用", "Install as app"), onclick: installApp }));
        else if (!isApp()) snd.appendChild(document.createTextNode(tx("安装方法：Chrome 地址栏右边的「安装」图标，或右上角 ⋮ → 投放、保存和分享 → 将网页安装为应用。", "To install: the «Install» icon at the right of Chrome's address bar, or ⋮ at the top right → Cast, save and share → Install page as app.")));
        snd.appendChild(h("button", { type: "button", class: "btn sm", text: tx("这次先开启", "Turn on for now"), onclick: function () { ensureAudio(); probeSound(function () { chime(); renderAlert(); soundChip(); }); } }));
      }
      t.appendChild(snd);
    }
    else if (S.notify && perm === "default") { t.appendChild(h("b", { text: tx("🔔 提醒默认开着，还差浏览器允许一次。", "🔔 Alerts are on by default; the browser still has to allow them once. ") })); t.appendChild(document.createTextNode(tx("浏览器弹出询问时点「允许」；没看到询问就点右边的按钮。允许一次以后，黄金页和比特币页都不用再点。", "Press «Allow» when the browser asks; if it does not ask, press the button on the right. Once allowed, neither the gold nor the Bitcoin page asks again."))); }
    else if (S.notify && perm === "denied") { t.appendChild(h("b", { text: tx("浏览器拒绝了通知。", "The browser blocked notifications. ") })); t.appendChild(document.createTextNode(tx("点地址栏左边的网站设置，把「通知」改成允许，再回来点「开启」。", "Open the site settings at the left of the address bar, set «Notifications» to allow, then come back and press «Turn on»."))); }
    else { t.appendChild(h("b", { text: tx("🔔 有新信号或趋势变化时提醒我", "🔔 Tell me about new signals or trend changes") })); t.appendChild(document.createTextNode(tx("：浏览器弹出通知，不用设置别的。", ": a browser notification, nothing else to set up."))); }
    // the buttons right under what the state is, not after the list of ticks
    var acts = h("div", { class: "al-acts" });
    if (on) {
      acts.appendChild(h("button", { type: "button", class: "btn sm", text: tx("试一下", "Try it"), onclick: function () { ensureAudio(); renderAlert(); testAlert(); } }));
      acts.appendChild(h("button", { type: "button", class: "btn sm ghost", text: tx("关闭提醒", "Turn off"), onclick: function () { S.notify = false; LS.set("notify", false); renderAlert(); } }));
    } else acts.appendChild(h("button", { type: "button", class: "btn sm pri", text: S.notify && Notification.permission === "default" ? tx("允许通知", "Allow notifications") : tx("开启提醒", "Turn on alerts"), onclick: function () {
      S.notify = true; LS.set("notify", true); ensureAudio(); askPermission(); renderAlert();
    } }));
    var first = t.querySelector(".al-strong") || t.querySelector(".al-grp"); if (first) t.insertBefore(acts, first); else t.appendChild(acts);
    el.appendChild(t);
  }
  // The chime. Browsers let a page make sound only after the visitor has clicked or typed on it since it was
  // loaded, so the sound is unlocked by the first click anywhere (or by 开启提示音 / 试一下); until then the
  // notification still pops up, silently, and the switch says so.
  function ensureAudio() {
    try {
      if (!S.audio && (window.AudioContext || window.webkitAudioContext)) S.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (S.audio && S.audio.state === "suspended") S.audio.resume().then(function () { if ($("v-alert")) renderAlert(); soundChip(); }, function () {});
    } catch (e) {}
    return !!(S.audio && S.audio.state === "running");
  }
  // The chime is also a short WAV made here and played by an <audio> element: Chrome lets media elements play with
  // sound without a click when the site is installed as an app (or it knows the visitor plays sound here). On load the
  // page tries it silently (volume 0) to learn whether sound is allowed; a click anywhere allows it for this load.
  function makeChimeUrl() {
    var rate = 22050, notes = M.chime.notes, end = notes[notes.length - 1][0] + 0.36, n = Math.ceil(rate * end), data = new Float32Array(n);
    notes.forEach(function (nt) {
      var start = Math.floor(nt[0] * rate), len = Math.floor(0.34 * rate);
      for (var i = 0; i < len && start + i < n; i++) { var t = i / rate, env = Math.min(1, t / 0.01) * Math.exp(-t * 9), ph = 2 * Math.PI * nt[1] * t; data[start + i] += 0.45 * env * (M.chime.wave === "triangle" ? (2 / Math.PI) * Math.asin(Math.sin(ph)) : Math.sin(ph)); }
    });
    var buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf), ws = function (o, t) { for (var i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
    ws(0, "RIFF"); v.setUint32(4, 36 + n * 2, true); ws(8, "WAVE"); ws(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); ws(36, "data"); v.setUint32(40, n * 2, true);
    for (var i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 32767, true);
    return URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
  }
  S.mediaOk = false;
  function chimeEl() { if (!S.chimeEl) { try { S.chimeEl = new Audio(makeChimeUrl()); S.chimeEl.preload = "auto"; } catch (e) { S.chimeEl = null; } } return S.chimeEl; }
  function probeSound(cb) {
    var a = chimeEl(), fin = function (ok) { S.mediaOk = ok; if (a) a.volume = 1; if (cb) cb(ok); };
    if (!a) return fin(false);
    a.volume = 0; var pr; try { pr = a.play(); } catch (e) { pr = null; }
    if (!pr || !pr.then) return fin(false);
    pr.then(function () { a.pause(); a.currentTime = 0; fin(true); }, function () { fin(false); });
  }
  function isApp() { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch (e) { return false; } }
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); S.installEvt = e; renderAlert(); });
  window.addEventListener("appinstalled", function () { S.installEvt = null; toast(tx("已装成应用：以后从应用打开，提示音不用点", "Installed as an app: open it from the app and sound needs no tap")); renderAlert(); });
  function installApp() { var e = S.installEvt; if (!e) return; e.prompt(); (e.userChoice || Promise.resolve()).then(function () { S.installEvt = null; renderAlert(); }); }
  function soundOn() { return !!(S.mediaOk || (S.audio && S.audio.state === "running")); }
  function soundChip() {
    var c = $("snd-chip");
    if (!c) { c = h("button", { type: "button", id: "snd-chip", class: "snd-chip", text: tx("🔇 点一下页面，开启提示音", "🔇 Tap the page to turn on sound") }); document.body.appendChild(c); }
    var show = !!(S.notify && NOTE_OK && !soundOn());
    // on a phone the chip floats over the text: it says its piece for a few seconds, then leaves it to the 🔔 panel
    if (show && window.matchMedia && matchMedia("(max-width:640px)").matches) {
      if (!S.chipAt) S.chipAt = Date.now();
      var left = 7000 - (Date.now() - S.chipAt);
      if (left <= 0) show = false; else if (!S.chipT) S.chipT = setTimeout(function () { S.chipT = 0; soundChip(); }, left + 100);
    }
    c.hidden = !show;
  }
  if (S.notify) setTimeout(function () { askPermission(); probeSound(function () { if ($("v-alert")) renderAlert(); soundChip(); }); }, 0);
  document.addEventListener("click", function () { if (S.notify && NOTE_OK && Notification.permission === "default") askPermission(); }, { once: false, passive: true });
  ["pointerdown", "keydown", "touchstart"].forEach(function (evn) { document.addEventListener(evn, function () { if (S.notify && !soundOn()) { ensureAudio(); probeSound(function () { renderAlert(); soundChip(); }); } }, { passive: true }); });
  function chime() {
    var el = chimeEl();
    if (el) { try { el.currentTime = 0; el.volume = 1; var pr = el.play(); if (pr && pr.then) { pr.then(function () { S.mediaOk = true; }, oscChime); return; } } catch (e) {} }
    oscChime();
  }
  function oscChime() {
    ensureAudio(); var a = S.audio; if (!a || a.state !== "running") return;
    try { M.chime.notes.forEach(function (n) { var d = n[0], o = a.createOscillator(), g = a.createGain(); o.type = M.chime.wave; o.frequency.value = n[1]; g.gain.setValueAtTime(0.0001, a.currentTime + d); g.gain.exponentialRampToValueAtTime(0.35, a.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + d + 0.32); o.connect(g); g.connect(a.destination); o.start(a.currentTime + d); o.stop(a.currentTime + d + 0.34); }); } catch (e) {}
  }
  // ---------- sending an alert: its words, its picture, the record ----------
  // Every alert goes out through AlertKit (assets/alert-kit.js) in one shape (owner, 2026-11-18: "i need to be clear for
  // user"): a title that says what and where; then what happened, what it means (the rule's signal, a heads-up that is
  // not one yet, or reference), what to do, and the chart pattern when there is one; a picture of that timeframe's
  // chart with the prices it names; and a copy in the record under the price alerts (#al-log), which a click on the
  // notification opens. own: a price alert the visitor set. It notifies whenever the browser allows it, even with the
  // page's alerts switched off; without that permission it still shows on the page and sounds.
  var AK = window.AlertKit || null;
  function sendAlert(a) {
    var own = !!a.own, granted = NOTE_OK && Notification.permission === "granted";
    if (!own && !alertsOn()) return null;
    var strongOk = STRONG && (a.kind === "signal" || (a.kind === "soon" && S.nopt.soonStrong));   // strong signals only: the rule's gold signal, its last-15-minutes heads-up,
    if (!own && a.kind !== "test" && S.nopt.strong && !strongOk) return null;                    // and the visitor's own levels and position
    var rec = null;
    if (AK) { rec = AK.send(Object.assign({ market: M.id, name: M.name }, a)); if (!rec) return null; }      // null: already sent from another tab
    else if (granted && !a.quiet) { try { var n = new Notification(a.title, { body: (a.lines || []).filter(Boolean).join("\n"), tag: a.tag, renotify: true, requireInteraction: true }); n.onclick = function () { try { window.focus(); } catch (e) {} n.close(); }; } catch (e) {} }
    if (a.quiet) return rec || {};                                              // kept in the record only
    if (!granted) toast(a.title);
    chime();
    if (document.visibilityState !== "visible") { var t0 = S.title0 || (S.title0 = document.title); document.title = "🔔 " + a.title; var back = function () { if (document.visibilityState === "visible") { document.title = t0; document.removeEventListener("visibilitychange", back); } }; document.addEventListener("visibilitychange", back); }
    return rec || {};
  }
  function testAlert() {
    var q = patFor("4H");
    sendAlert({ kind: "test", tag: M.id + "-test", title: M.sym + tx(" 提醒测试", " alert test"),
      lines: [tx("这是一条测试通知：真的提醒会像这样弹出，带一张那一刻的图。", "This is a test notification: a real alert pops up like this, with a picture of the chart at that moment."),
        patSentence(q) || tx("日线、4 小时、1 小时现在都没有清楚的形态；有形态时会画在图上。", "No clear pattern on the daily, 4-hour or 1-hour right now; when there is one, it is drawn on the picture."),
        tx("点它回到这一页，打开提醒记录里的这一条。", "Tap it to come back to this page, at this alert in the record.")],
      chart: alertChart(q ? q.tf : "4H", [], { what: tx("测试", "test") }) });
  }
  // The picture: one timeframe's candles (with the one still forming and the price now), the prices the alert names,
  // and that timeframe's chart pattern when it has one (with its break level, fail level and target when o.patLevels).
  function alertChart(tf, levels, o) {
    o = o || {}; if (!AK || !S.feed || !S.E) return null;
    var rows = (S.feed.K[tf] || []).filter(function (k) { return k[6] < Date.now(); }), L = marketOpen() ? num(S.live) : null, fb = L !== null ? formingBar(tf) : null;
    var q = o.pat !== undefined ? o.pat : patFor(tf, true), lv = (levels || []).slice();
    if (q && q.plan && o.patLevels) lv.push({ v: q.plan.done ? null : q.plan.trigger, kind: "trig", label: tx("突破位", "break level") }, { v: q.plan.stop, kind: "stop", label: tx("失效位", "fails") }, { v: q.plan.target, kind: "tgt", label: tx("目标", "target") });
    return { rows: rows, bar: fb ? [fb[0] * 1000, fb[1], fb[2], fb[3], fb[4]] : null, live: L, levels: lv, geo: q && q.tf === tf ? q.p.geo : null, dir: q ? q.dir : 0,
      title: M.name + " · " + P.TF_ZH[tf] + (o.what ? " · " + o.what : ""), tag: q && q.tf === tf ? patName(q) + tx(" · 参考", " · reference") : "",
      sub: sgt(Date.now()) + " SGT", fmt: function (v) { return fmt(v, 1); } };
  }
  // the words every page shares (assets/alert-kit.js): the chart pattern an alert names, and what the daily and 4-hour
  // say together
  var AW = AK ? AK.words : null;
  function patFor(tf, only) { return AW && S.E ? AW.pat(P, S.E, tf, only, marketOpen() && num(S.live) !== null ? S.live : S.E.price) : null; }
  function biasWord(p) { return AW ? AW.bias(p) : ""; }
  function patName(q) { return AW ? AW.patName(P, q) : ""; }
  function patSentence(q) { return AW && q ? AW.patLine(P, q, f1) : ""; }
  function d4Line(dirs) { return AW ? AW.d4(dirs) : ""; }
  function zt(tf) { var n = P.TF_ZH[tf]; return EN || !/^\d/.test(n) ? n : " " + n; }   // 「站上 4 小时」: a space before a name that starts with a figure
  function closeAt(tf) { var end = (Feed.bucket(Date.now() / 1000, tf) + Feed.DUR[tf]) * 1000; return { end: end, t: end - Date.now() > 20 * 3600000 ? sgt(end) : sgt(end, "t") }; }

  // ---------- the daily and 4-hour may turn: the earliest word ----------
  // The owner asked on 2026-11-18 for faster word when the daily and 4-hour point to a possible bullish or bearish turn.
  // A turn counts only at the close (the rule decides on closed candles), but the live price can stand beyond the close
  // that would turn it hours before the candle ends. This says so at once, once per candle and direction, with what the
  // daily and 4-hour would then say together and what the answer would become; the first refresh after that close says
  // whether it turned (the turn alert, or preResolve). A heads-up, never a signal: entering before the close did worse in
  // the replay (research/xau-replay/SPEED-PLAN.md), and the answer still waits for the close.
  var preAt = 0, preT = 0;
  function preCheck() {
    if (!S.E || !alertsOn()) return;
    var wait = preAt + 3000 - Date.now();                                        // at most every 3 s; a price inside that gap is checked when it ends
    if (wait > 0) { if (!preT) preT = setTimeout(function () { preT = 0; preCheck(); }, wait); return; }
    preAt = Date.now();
    if (!marketOpen() || (S.feed && S.feed.source === "paxg")) return;
    var px = num(S.live); if (px === null) return;
    if (S.nopt.pre) ["D", "4H"].forEach(function (tf) { preTurn(tf, px); });
    if (patTfs().length) patPre(px);
  }
  function preTurn(tf, px) {
    var E = S.E, R = P.regime(E), v = R.dirs[tf], ca = closeAt(tf);
    if (ca.end - Date.now() < 20000) return;                                     // closing now: the close itself settles it
    (v ? [-v] : [1, -1]).forEach(function (to) {
      var lvl = P.flipLevel(E, tf, to); if (lvl === null || (px - lvl) * to <= 0) return;
      var start = Feed.bucket(Date.now() / 1000, tf), up = to > 0, dirs = Object.assign({}, R.dirs), E2 = Object.assign({}, E, { tfs: Object.assign({}, E.tfs) });
      dirs[tf] = to; E2.tfs[tf] = Object.assign({}, E.tfs[tf], { trend: up ? "bullish" : "bearish", since: Date.now() });
      var V0 = P.verdict(E), V2 = P.verdict(E2);
      var rec = sendAlert({ kind: "pre", key: M.id + ":pre:" + tf + ":" + to + ":" + start, tag: M.id + "-pre-" + tf,
        title: (up ? "⏳📈 " : "⏳📉 ") + M.name + " · " + (EN ? P.TF_ZH[tf] + " may turn " + (up ? "up" : "down") + " (counts at the " + ca.t + " close)" : P.TF_ZH[tf] + "可能转" + (up ? "多" : "空") + "（" + ca.t + " 收盘才算）"),
        lines: [EN ? "Price " + f1(px) + " is already " + (up ? "above" : "below") + " the " + P.TF_ZH[tf] + " turning price " + f1(lvl) + " (the last " + (up ? "lower high, LH" : "higher low, HL") + ")." : "现价 " + f1(px) + " 已" + (up ? "站上" : "跌破") + zt(tf) + "的转折价 " + f1(lvl) + "（上一个" + (up ? "更低的高点 LH" : "更高的低点 HL") + "）。",
          (EN ? "If this candle closes " + (up ? "above" : "below") + " it at " + ca.t + " SGT, the " + P.TF_ZH[tf] + " turns " + (up ? "up" : "down") + ". Then: " : "这根 K 线 " + ca.t + " SGT 收盘还在" + (up ? "上方" : "下方") + "，" + P.TF_ZH[tf] + "就转向" + (up ? "上" : "下") + "。到时：") + d4Line(dirs),
          EN ? "The answer would " + (V2.tag === V0.tag ? "stay «" + V0.tag + "»" : "go from «" + V0.tag + "» to «" + V2.tag + "»") + ". Not a signal: the rule waits for the close, and you are told after it whether it turned."
            : "结论" + (V2.tag === V0.tag ? "仍是「" + V0.tag + "」" : "会从「" + V0.tag + "」变成「" + V2.tag + "」") + "。还不是信号：规则等收盘，收盘后会再告诉你转成了没有。",
          patSentence(patFor(tf))],
        chart: alertChart(tf, [{ v: lvl, kind: "flip", label: tx("转折价", "turning price") }], { what: EN ? "may turn " + (up ? "up" : "down") : "可能转" + (up ? "多" : "空") }) });
      if (rec) { var list = LS.get("prePend", []); if (!Array.isArray(list)) list = []; list.push({ tf: tf, to: to, start: start, lvl: lvl, px: px, at: Date.now() }); LS.set("prePend", list.slice(-20)); }
    });
  }
  // the turn alert says it itself, with the time of the heads-up
  function preTold(tf, to, ms) {
    var list = LS.get("prePend", []), hit = null; if (!Array.isArray(list)) return null;
    list.forEach(function (p) { if (!hit && p.tf === tf && p.to === to && !p.told && ms > p.start * 1000) { p.told = true; hit = p; } });
    if (hit) LS.set("prePend", list); return hit;
  }
  // after each refresh: what became of a heads-up whose candle has closed
  function preResolve(E, source) {
    var list = LS.get("prePend", []); if (!Array.isArray(list) || !list.length || source === "paxg") return;
    var now = Date.now(), keep = [];
    list.forEach(function (p) {
      var end = (p.start + Feed.DUR[p.tf]) * 1000, t = E.tfs[p.tf];
      if (now < end + 5000) { keep.push(p); return; }
      if (!t || t.error || !(Date.parse(t.barTime) >= p.start * 1000)) { if (now - end < 3 * 3600000) keep.push(p); return; }   // that candle is not in yet
      if (p.told || !S.nopt.pre) return;
      var turned = (t.trend === "bullish" ? 1 : t.trend === "bearish" ? -1 : 0) === p.to, up = p.to > 0, V = P.verdict(E), at = sgt(end, "t");
      var row = (S.feed.K[p.tf] || []).filter(function (k) { return k[0] === p.start * 1000; })[0], cl = row ? row[4] : null, beyond = cl === null ? null : (cl - p.lvl) * p.to > 0;
      sendAlert({ kind: turned ? "turn" : "pre", chip: turned ? null : tx("收盘结果 · 没有转向", "at the close · no turn"), key: M.id + ":preout:" + p.tf + ":" + p.to + ":" + p.start, tag: M.id + "-pre-" + p.tf,
        title: turned ? (up ? "📈 " : "📉 ") + M.name + " · " + (EN ? P.TF_ZH[p.tf] + " turned " + (up ? "up" : "down") + " (heads-up at " + sgt(p.at, "t") + ")" : P.TF_ZH[p.tf] + "确认转" + (up ? "多" : "空") + "（" + sgt(p.at, "t") + " 预警过）")
          : "↩️ " + M.name + " · " + (EN ? P.TF_ZH[p.tf] + " did not turn " + (up ? "up" : "down") : P.TF_ZH[p.tf] + "没有转" + (up ? "多" : "空")),
        lines: [turned ? (EN ? (beyond !== false && cl !== null ? "The " + at + " close " + f1(cl) + " was " + (up ? "above" : "below") + " the turning price " + f1(p.lvl) + ": t" : "T") + "he " + P.TF_ZH[p.tf] + " turned " + (up ? "up." : "down.")
              : (beyond !== false && cl !== null ? at + " 收盘 " + f1(cl) + "，" + (up ? "站上" : "跌破") + "转折价 " + f1(p.lvl) + "：" : "") + P.TF_ZH[p.tf] + "转向" + (up ? "上" : "下") + "。")
            : (EN ? (beyond === false ? "The " + at + " close " + f1(cl) + " was back " + (up ? "below" : "above") + " the turning price " + f1(p.lvl) + ": t" : "After the " + at + " close t") + "he " + P.TF_ZH[p.tf] + " did not turn, and the heads-up from " + sgt(p.at, "t") + " is off."
              : (beyond === false ? at + " 收盘 " + f1(cl) + "，回到转折价 " + f1(p.lvl) + (up ? " 下方" : " 上方") + "：" : at + " 收盘后") + zt(p.tf) + "没有转，" + sgt(p.at, "t") + " 的预警作废。"),
          d4Line(P.regime(E).dirs),
          tx("现在 ", "Now ") + arrowsNow() + tx(" · 结论：", " · answer: ") + V.tag + tx("。", "."),
          patSentence(patFor(p.tf))],
        chart: alertChart(p.tf, [{ v: p.lvl, kind: "flip", label: tx("转折价", "turning price") }], { what: turned ? (EN ? "turned " + (up ? "up" : "down") : "确认转" + (up ? "多" : "空")) : tx("没转成", "did not turn") }) });
    });
    LS.set("prePend", keep);
  }

  // ---------- chart patterns: new, through the break level, broken (reference) ----------
  // On the daily and 4-hour (and the 1-hour when ticked): a pattern the engine has just found, the live price through
  // its break level before the candle closes, and a close through it. Reference only: in the replay patterns had no edge
  // on their own (research/xau-replay/pattern_check.js), and each of these alerts says so and gives the answer. The same
  // pattern is told once in a while (10 days on the daily, 3 on the 4-hour), however often the engine finds it again.
  var PWIN = { D: 10 * 86400000, "4H": 3 * 86400000, "1H": 18 * 3600000 };
  function patTfs() { return (S.nopt.pattern ? ["D", "4H"] : []).concat(S.nopt.pat1h ? ["1H"] : []); }
  function patCheck(E, source) {
    var cur = {};
    ["D", "4H", "1H"].forEach(function (tf) { var t = E.tfs[tf]; if (!t || t.error) return; (t.patterns || []).forEach(function (p) { if (p.geo) cur[tf + "|" + p.name] = { tf: tf, p: p, way: P.patternWay(p) }; }); });
    var prev = S.patPrev, same = S.patSrc === source; S.patPrev = cur; S.patSrc = source;
    if (!prev || !same || source === "paxg" || !alertsOn() || !AK) return;      // the patterns the page opened with are already on screen
    var tfs = patTfs();
    Object.keys(cur).forEach(function (id) {
      var q = cur[id], was = prev[id]; if (tfs.indexOf(q.tf) < 0) return;
      if (!was) patAlert(q, q.way ? "broke" : "new");
      else if (!was.way && q.way) patAlert(q, "broke");
    });
  }
  function patAlert(q, ev) {
    var base = M.id + ":pat:" + ev + ":" + q.tf + ":" + q.p.name + (ev === "broke" ? ":" + q.way : "");
    if (AK.recent(base, PWIN[q.tf])) return; AK.mark(base);
    var px = marketOpen() && num(S.live) !== null ? S.live : S.E.price, pl = P.patternPlan(q.p, px), dir = pl ? pl.dir : q.way || (q.p.bias === "bullish" ? 1 : q.p.bias === "bearish" ? -1 : 0);
    var full = { tf: q.tf, p: q.p, plan: pl, way: q.way, dir: dir }, R = P.regime(S.E), V = P.verdict(S.E), nm = P.patternText(q.p), en = nm.charAt(0).toLowerCase() + nm.slice(1);
    var rel = !dir || !R.dir ? "" : dir === R.dir ? tx("和三大周期同向。", " It points the same way as the three big trends.") : tx("和三大周期相反。", " It points against the three big trends.");
    var lv = pl ? (EN ? (pl.done ? "From the price now: " : "Breaks on a close " + (pl.dir > 0 ? "above " : "below ") + f1(pl.trigger) + "; ") + "fails " + f1(pl.stop) + ", target " + f1(pl.target) + ", reward:risk " + pl.rr.toFixed(2) + (pl.rr < 1 ? " (below 1)" : "") + "."
        : (pl.done ? "按现价：" : "收盘" + (pl.dir > 0 ? "站上 " : "跌破 ") + f1(pl.trigger) + " 算突破；") + "失效 " + f1(pl.stop) + "，目标 " + f1(pl.target) + "，盈亏比 " + pl.rr.toFixed(2) + (pl.rr < 1 ? "（低于 1）" : "") + "。")
      : q.way ? tx("按现价，形态自己的做法已经没有了（价格已过它的目标或失效位）。", "At the price now the pattern's own trade is used up (price is past its target or where it fails).")
      : num(q.p.upper) !== null && num(q.p.lower) !== null ? (EN ? "Upper edge " + f1(q.p.upper) + ", lower edge " + f1(q.p.lower) + ": no direction until it breaks one of them." : "上沿 " + f1(q.p.upper) + "、下沿 " + f1(q.p.lower) + "：突破哪一边才有方向。") : "";
    sendAlert({ kind: "pattern", tag: M.id + "-pat-" + q.tf,
      title: "📐 " + M.name + " · " + (ev === "new" ? (EN ? P.TF_ZH[q.tf] + " " + en + " forming" + biasWord(q.p) : P.TF_ZH[q.tf] + "出现" + nm + biasWord(q.p)) : (EN ? P.TF_ZH[q.tf] + " " + en + " broke " + (dir > 0 ? "up" : "down") : P.TF_ZH[q.tf] + nm + "已向" + (dir > 0 ? "上" : "下") + "突破")),
      lines: [(EN ? "On the " + P.TF_ZH[q.tf] + " chart: " + en + ", " + P.statusText(q.p.status) + ". " : P.TF_ZH[q.tf] + "图：" + nm + "，" + P.statusText(q.p.status) + "。") + lv,
        tx("参考，不是信号：回放里形态单独做没有优势（约六成赢，平均约 0R）。", "Reference, not a signal: patterns on their own had no edge in the replay (about six in ten won, about 0R on average).") + rel,
        tx("进场仍按结论：「", "Entries still go by the answer: «") + V.tag + tx("」。", "».")],
      chart: alertChart(q.tf, [], { pat: full, patLevels: true, what: ev === "new" ? tx("新形态", "new pattern") : tx("形态突破", "pattern broke") }) });
  }
  // the live price through a pattern's break level, before the candle closes (a range or symmetrical triangle: either edge)
  function patPre(px) {
    var E = S.E;
    patTfs().forEach(function (tf) {
      var t = E.tfs[tf], ca = closeAt(tf); if (!t || t.error || ca.end - Date.now() < 20000) return;
      (t.patterns || []).forEach(function (p) {
        if (!p.geo || P.patternWay(p)) return;                                   // already broken: the close told it
        var pl = P.patternPlan(p, px), ways = [];
        if (pl && num(pl.trigger) !== null) ways.push([pl.dir, pl.trigger]);
        else if (!pl && num(p.upper) !== null && num(p.lower) !== null) ways.push([1, p.upper], [-1, p.lower]);
        ways.forEach(function (w) {
          if ((px - w[1]) * w[0] <= 0) return;
          var up = w[0] > 0, q = { tf: tf, p: p, plan: pl, way: 0, dir: w[0] }, V = P.verdict(E), nm = P.patternText(p), en = nm.charAt(0).toLowerCase() + nm.slice(1);
          sendAlert({ kind: "pattern", key: M.id + ":patpre:" + tf + ":" + p.name + ":" + w[0] + ":" + Feed.bucket(Date.now() / 1000, tf), tag: M.id + "-pat-" + tf,
            title: "⏳📐 " + M.name + " · " + (EN ? P.TF_ZH[tf] + " " + en + " may break " + (up ? "up" : "down") + " (counts at the " + ca.t + " close)" : P.TF_ZH[tf] + nm + "可能向" + (up ? "上" : "下") + "突破（" + ca.t + " 收盘才算）"),
            lines: [EN ? "Price " + f1(px) + " is " + (up ? "above" : "below") + " the " + en + "'s break level " + f1(w[1]) + "." : "现价 " + f1(px) + " 已" + (up ? "站上" : "跌破") + nm + "的突破位 " + f1(w[1]) + "。",
              EN ? "It counts only if the " + P.TF_ZH[tf] + " candle closes there at " + ca.t + " SGT." + (pl ? " Then: fails " + f1(pl.stop) + ", target " + f1(pl.target) + "." : "") : "要 " + ca.t + " SGT 这根" + zt(tf) + " K 线收在那边才算。" + (pl ? "到时：失效 " + f1(pl.stop) + "，目标 " + f1(pl.target) + "。" : ""),
              tx("参考，不是信号：回放里形态单独做没有优势。进场仍按结论：「", "Reference, not a signal: patterns on their own had no edge in the replay. Entries still go by the answer: «") + V.tag + tx("」。", "».")],
            chart: alertChart(tf, [{ v: w[1], kind: "trig", label: tx("突破位", "break level") }], { pat: q, patLevels: !!pl, what: tx("可能突破", "may break") }) });
        });
      });
    });
  }
  // ---------- price alerts: the visitor's own levels ----------
  // The owner asked on 2026-11-15 for alerts at levels they pick: one the page shows (the price that changes the answer,
  // the nearest support and resistance, the chart pattern's levels, the plan's stop and target) or a typed price, told
  // when the live price touches it or when a 15-minute candle closes beyond it. The same notification and chime as the
  // signal alerts, once per alert across open tabs: the list is kept in localStorage (`<market>palerts`) and a tab
  // reads it again before firing. Like every alert here it works while the page is open (a background tab is fine).
  // It is the visitor's own level, not a signal, and says so. Where a level came from is kept as a key (src, and the
  // pattern's timeframe and name) and worded when shown, so the words follow the page's language.
  var PAL_MAX = 20, palAt = 0;
  S.palMode = LS.get("palMode", "touch") === "close" ? "close" : "touch";
  function palList() { var l = LS.get("palerts", []); return Array.isArray(l) ? l : []; }
  function palArmed(mode) { return palList().some(function (a) { return !a.at && (!mode || a.mode === mode); }); }
  function palWord(a) {
    var pat = a.tf && a.pat ? P.TF_ZH[a.tf] + (EN ? " " : "") + P.patternText({ name: a.pat }) : "";
    return { flip: tx("会改变结论", "changes the answer"), res: tx("最近阻力", "nearest resistance"), sup: tx("最近支撑", "nearest support"), stop: tx("计划止损", "plan's stop"), tp: tx("计划目标", "plan's target"),
      ptrig: pat + tx("突破位", " break level"), pstop: pat + tx("失效位", " fail level"), ptgt: pat + tx("目标", " target") }[a.src] || "";
  }
  function palAdd(price, from) {
    price = num(price); var px = num(S.live);
    if (price === null || price <= 0) { toast(tx("先填一个价位", "Type a price first")); return false; }
    if (px === null) { toast(tx("价格还在载入，稍等再设", "Prices are still loading; try again in a moment")); return false; }
    price = Math.round(price * 100) / 100;
    if (price === px) { toast(tx("现价就在这个价位上", "The price is right there already")); return false; }
    var list = palList(), mode = S.palMode;
    if (list.some(function (a) { return !a.at && a.price === price && a.mode === mode; })) { toast(tx("这个价位已经在提醒里了", "That level is already in your alerts")); return false; }
    var a = Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), price: price, dir: price > px ? 1 : -1, mode: mode, made: Date.now(), at: null, hit: null, bar: null }, from || {});
    list.unshift(a);
    while (list.length > PAL_MAX) { var j = -1; for (var i = list.length - 1; i >= 0; i--) if (list[i].at) { j = i; break; } list.splice(j >= 0 ? j : list.length - 1, 1); }   // the oldest finished go first
    LS.set("palerts", list); palAsk();
    toast(EN ? "Alert set: " + (a.dir > 0 ? "up to " : "down to ") + fmt(price, 1) + (mode === "close" ? " on a 15-minute close" : "") : "已设提醒：" + (a.dir > 0 ? "涨到 " : "跌到 ") + fmt(price, 1) + (mode === "close" ? "（15 分钟收盘越过才算）" : ""));
    palChanged(); return true;
  }
  function palDel(id) { LS.set("palerts", palList().filter(function (a) { return a.id !== id; })); palChanged(); }
  function palRearm(id) {
    var px = num(S.live), list = palList();
    list.forEach(function (a) { if (a.id === id && px !== null && a.price !== px) { a.at = a.hit = a.bar = null; a.made = Date.now(); a.dir = a.price > px ? 1 : -1; } });
    LS.set("palerts", list); palChanged();
  }
  function palChanged() { renderPal(); renderPatPal(); paintAlBtn(); if (S.E && !busyUi()) drawChart(); }
  // the browser's permission, asked when an alert is set (the signal alerts may be switched off)
  function palAsk() {
    ensureAudio();
    if (!NOTE_OK || Notification.permission !== "default") return;
    var done = function () { renderPal(); renderAlert(); };
    try { var r = Notification.requestPermission(done); if (r && r.then) r.then(done, done); } catch (e) {}
  }
  // touch: the live price at or beyond the level; close: a 15-minute candle that finished after the alert was set and
  // closed at or beyond it. While gold is shut only the spot feed's last close counts (the backup token trades on).
  function palCheck(now) {
    if (!S.E || (!now && Date.now() - palAt < 250)) return; palAt = Date.now();
    var list = palList(), px = num(S.live), spotOk = marketOpen() || (S.feed && S.feed.source === "spot"), K = (S.feed && S.feed.K["15M"]) || [], fired = [];
    list.forEach(function (a) {
      if (a.at) return;
      if (a.mode === "close") {
        for (var i = K.length - 1; i >= 0 && K[i][6] > a.made; i--) {}
        for (i = i + 1; i < K.length; i++) if (a.dir > 0 ? K[i][4] >= a.price : K[i][4] <= a.price) { a.at = Date.now(); a.hit = K[i][4]; a.bar = K[i][6] + 1; fired.push(a); break; }
      } else if (px !== null && spotOk && (a.dir > 0 ? px >= a.price : px <= a.price)) { a.at = Date.now(); a.hit = px; fired.push(a); }
    });
    if (!fired.length) return;
    LS.set("palerts", list); fired.forEach(palFire); palChanged();
  }
  function palFire(a) {
    var up = a.dir > 0, w = palWord(a), past = Math.abs(a.hit - a.price) > a.price * 0.001;
    var title = EN ? "🔔 " + M.name + " · " + (up ? "up to" : "down to") + " your level " + fmt(a.price, 1) : "🔔 " + M.name + " · 到你的价位 " + fmt(a.price, 1);
    var what = a.bar ? (EN ? "The 15-minute candle that closed at " + sgt(a.bar, "t") + " SGT closed at " + fmt(a.hit, 1) + ", " + (up ? "above" : "below") + " your level" : sgt(a.bar, "t") + " 收盘的 15 分钟 K 线收在 " + fmt(a.hit, 1) + "，" + (up ? "站上" : "跌破") + "了你设的价位")
      : (EN ? "Price " + fmt(a.hit, 1) + " has reached your level" + (past ? " and gone past it" : "") : "现价 " + fmt(a.hit, 1) + "，已" + (up ? "涨到" : "跌到") + "你设的价位" + (past ? "并越过" : ""));
    var tf = a.bar ? "15M" : "1H";
    sendAlert({ kind: "price", own: true, tag: M.id + "-pal-" + a.id, title: title,
      lines: [what + (w ? (EN ? " (" + w + ")" : "（" + w + "）") : "") + tx("。", "."),
        tx("这是你自己设的提醒，不是信号；进场仍按页面的结论：「", "Your own alert, not a signal; entries still go by the page's answer: «") + P.verdict(S.E).tag + tx("」。", "»."),
        patSentence(patFor(tf))],
      chart: alertChart(tf, [{ v: a.price, kind: "own", label: tx("你的价位", "your level") }], { what: tx("你的价位", "your level") }) });
  }
  // the levels the page shows, for one tap (a price listed twice keeps its first name); the chart pattern's own levels
  // are offered under its chart (renderPatPal)
  function palPicks() {
    if (!S.E) return [];
    var out = [], seen = {}, add = function (v, src, more) { v = num(v); if (v === null) return; v = Math.round(v * 100) / 100; if (seen[v]) return; seen[v] = 1; out.push(Object.assign({ price: v, src: src }, more || {})); };
    (P.verdict(S.E).lines || []).forEach(function (l) { add(l.price, "flip"); });
    var nr = P.nearest(S.E); if (nr.res) add(nr.res.price, "res"); if (nr.sup) add(nr.sup.price, "sup");
    add(S.plan.stop, "stop"); add(S.plan.tp1, "tp");
    return out.slice(0, 6);
  }
  // The block under the 🔔 panel. Its frame (mode, the typed price) is built once so typing is never interrupted;
  // the one-tap levels and the list are drawn again on every change, the distances on every price (paintPal).
  function renderPal() {
    var el = $("v-palert"); if (!el || !S.E) return;
    if (!el.firstChild) {
      el.hidden = false;
      el.appendChild(h("div", { class: "pa-h" }, [h("b", { text: tx("🔔 价格提醒", "🔔 Price alerts") }), h("span", { class: "chip gold", id: "pa-n", hidden: true })]));
      el.appendChild(h("p", { class: "pa-s", text: tx("价格到你设的价位时弹通知、响提示音（这一页开着就行，放在后台也可以）。价位是你自己定的，不是信号。", "A notification and the chime when price reaches a level you set (with this page open; in the background is fine). The levels are yours, not signals.") }));
      el.appendChild(h("div", { class: "pa-mode", id: "pa-mode", role: "group", "aria-label": tx("什么时候提醒", "When to alert") }, [["touch", tx("一碰到就提醒", "As soon as touched")], ["close", tx("15 分钟收盘越过才提醒", "On a 15-minute close beyond")]].map(function (m) {
        return h("button", { type: "button", "data-m": m[0], text: m[1], onclick: function () { S.palMode = m[0]; LS.set("palMode", m[0]); renderPal(); renderPatPal(); } });
      })));
      var inp = h("input", { type: "text", inputmode: "decimal", id: "pa-in", autocomplete: "off", "aria-label": tx("提醒价位", "Alert price") });
      var add = function () { if (palAdd(parseFloat(String(inp.value).replace(/[,\s]/g, "")), { src: "own" })) inp.value = ""; };
      inp.addEventListener("keydown", function (ev) { if (ev.key === "Enter") add(); });
      el.appendChild(h("div", { class: "pa-add" }, [inp, h("button", { type: "button", class: "btn sm pri", text: tx("添加提醒", "Add alert"), onclick: add })]));
      el.appendChild(h("div", { class: "pa-picks", id: "pa-picks" }));
      el.appendChild(h("ul", { class: "pa-list", id: "pa-list" }));
      el.appendChild(h("div", { class: "pa-warn", id: "pa-warn", hidden: true }));
    }
    var list = palList(), wait = list.filter(function (a) { return !a.at; }), px = num(S.live);
    var n = $("pa-n"); n.hidden = !wait.length; n.textContent = EN ? wait.length + " waiting" : wait.length + " 个在等";
    all("#pa-mode button").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-m") === S.palMode)); });
    $("pa-in").placeholder = px !== null ? tx("输入价位，例如 ", "Type a price, e.g. ") + String(Math.round(px)) : tx("输入价位", "Type a price");
    var pk = clear($("pa-picks")), picks = palPicks();
    if (picks.length) pk.appendChild(h("span", { class: "pa-pl", text: tx("一键设：", "One tap: ") }));
    picks.forEach(function (p) {
      var have = wait.some(function (a) { return a.price === p.price && a.mode === S.palMode; });
      pk.appendChild(h("button", { type: "button", class: "pa-pick" + (have ? " on" : ""), "aria-pressed": String(have), text: (have ? "✓ " : "") + palWord(p) + " " + fmt(p.price, 1), onclick: function () { if (!have) palAdd(p.price, { src: p.src, tf: p.tf, pat: p.pat }); } }));
    });
    var ul = clear($("pa-list"));
    list.slice().sort(function (a, b) { return (a.at ? 1 : 0) - (b.at ? 1 : 0) || (a.at ? b.at - a.at : px === null ? 0 : Math.abs(a.price - px) - Math.abs(b.price - px)); }).forEach(function (a) {
      var w = palWord(a);
      ul.appendChild(h("li", { class: a.at ? "done" : "" }, [
        h("span", { class: "pa-dir " + (a.at ? "ok" : a.dir > 0 ? "up" : "dn"), text: a.at ? "✓" : a.dir > 0 ? "▲" : "▼", "aria-label": a.at ? tx("已到", "went off") : a.dir > 0 ? tx("涨到", "up to") : tx("跌到", "down to") }),
        h("b", { text: fmt(a.price, 1) }),
        h("span", { class: "pa-m" }, [[a.mode === "close" ? tx("15 分钟收盘", "15-min close") : tx("碰到", "touch"), w].filter(Boolean).join(" · ") + " · ", h("span", { class: "pa-d", "data-p": a.at ? "" : a.price, text: a.at ? (EN ? (a.bar ? "closed beyond " : "went off ") + palWhen(a.bar || a.at) + " at " + fmt(a.hit, 1) : palWhen(a.bar || a.at) + (a.bar ? " 收盘越过，收在 " : " 已到，当时 ") + fmt(a.hit, 1)) : "" })]),
        a.at ? h("button", { type: "button", class: "btn sm ghost", text: tx("再提醒", "Re-arm"), onclick: function () { palRearm(a.id); } }) : null,
        h("button", { type: "button", class: "pa-x", "aria-label": tx("删除这个提醒", "Delete this alert"), text: "×", onclick: function () { palDel(a.id); } })
      ]));
    });
    ul.hidden = !list.length;
    var wn = clear($("pa-warn")), perm = NOTE_OK ? Notification.permission : "denied";
    wn.hidden = !list.length || perm === "granted";
    if (!wn.hidden) {
      wn.appendChild(document.createTextNode(perm === "denied" ? tx("浏览器不让这一页弹通知：到价时只在这一页上提示和响铃。要弹通知：点地址栏左边的网站设置 → 通知 → 允许。", "This browser does not let the page show notifications: an alert only shows on this page and sounds. For notifications: site settings at the left of the address bar → Notifications → Allow.") : tx("浏览器还没允许通知：到价时只在这一页上提示和响铃。", "The browser has not allowed notifications yet: an alert only shows on this page and sounds. ")));
      if (perm === "default") wn.appendChild(h("button", { type: "button", class: "btn sm", text: tx("允许通知", "Allow notifications"), onclick: palAsk }));
    }
    paintPal();
  }
  function palWhen(ms) { return sgt(ms, "d") === sgt(Date.now(), "d") ? sgt(ms, "t") : sgt(ms); }   // today: the time only
  function paintPal() {
    var px = num(S.live); if (px === null) return;
    all("#pa-list .pa-d").forEach(function (d) { var p = num(parseFloat(d.getAttribute("data-p"))); if (p !== null) d.textContent = EN ? fmt(Math.abs(p - px), 1) + " away" : "还差 " + fmt(Math.abs(p - px), 1); });
  }
  // the same, from the chart pattern: its break level, fail level and target under the chart
  function renderPatPal() {
    var el = $("vp-pal"); if (!el) return; clear(el);
    var p = S.patP, pl = S.patPlan; el.hidden = !p; if (!p) return;
    var wait = palList().filter(function (a) { return !a.at; });
    el.appendChild(h("span", { class: "pa-pl", text: tx("🔔 到价提醒我：", "🔔 Alert me at: ") }));
    [[pl ? pl.trigger : p.level, "ptrig", tx("突破位", "break")], [pl ? pl.stop : p.invalid, "pstop", tx("失效位", "fails")], [pl ? pl.target : p.target, "ptgt", tx("目标", "target")]].forEach(function (x) {
      var v = num(x[0]); if (v === null) return; v = Math.round(v * 100) / 100;
      var have = wait.some(function (a) { return a.price === v && a.mode === S.palMode; });
      el.appendChild(h("button", { type: "button", class: "pa-pick" + (have ? " on" : ""), "aria-pressed": String(have), text: (have ? "✓ " : "") + x[2] + " " + fmt(v, 1), onclick: function () { if (!have) palAdd(v, { src: x[1], tf: S.patTf, pat: p.name }); } }));
    });
    if (POP) el.appendChild(h("button", { type: "button", class: "pa-more", text: tx("全部提醒 →", "All alerts →"), onclick: function () { window.AlertPopup.open("price"); } }));
  }

  // called with every new answer: alert when it has just become "go"
  function alertCheck(V, unconfirmed) {
    levelCheck(V, unconfirmed);
    var R = V.regime || {}, key = V.level === "go" && !V.closed && !unconfirmed ? "go:" + R.dir + ":" + (R.since5 || "") : null;
    var prev = S.alertKey; S.alertKey = key;
    if (prev === undefined) { if (key) LS.set("notified", key); return; }      // the answer the page opened with: already on screen
    if (!key || key === prev || LS.get("notified", "") === key) return;
    LS.set("notified", key);
    if (!S.nopt.signal) return;
    var k = sysPlanNow(false), nw = newsCheck(), buy = R.dir > 0, wd = P.words();
    // A position already on this way (我的持仓): the replay takes one trade at a time, so this is not a new trade. In
    // strong-signals-only mode it is kept in the record without a notification.
    var held = !!(S.pos && (S.pos.side === "short" ? -1 : 1) === R.dir);
    sendAlert({ kind: "signal", key: M.id + ":" + key, tag: M.id + "-signal", quiet: held && S.nopt.strong,
      chip: wd.observe ? tx("规则的信号 · 仅观察，不用真钱", "the rule's signal · watch only, no real money") : held ? tx("规则的信号 · 你已经有这一边的持仓", "the rule's signal · you already hold this side") : null,
      title: (buy ? "🟢 " : "🔴 ") + M.name + " · " + (EN ? (buy ? "buy" : "sell") + " signal" + (wd.observe ? " (watch only)" : "") : (buy ? "买入" : "卖出") + "信号" + (wd.observe ? "（仅观察）" : "")),
      lines: [EN ? "All five timeframes are " + (buy ? "up" : "down") + " (weekly, daily, 4-hour, 1-hour, 15-min): the rule's " + (buy ? "buy" : "sell") + " signal." : "五个周期都" + (buy ? "向上" : "向下") + "（周线、日线、4 小时、1 小时、15 分钟）：规则的" + (buy ? "买入" : "卖出") + "信号。",
        held ? tx("你已经有一笔同方向的持仓（我的持仓）：回放一次只做一笔，这次不加仓，照持仓卡继续拿着。", "You already hold a position this way (My position): the replay takes one trade at a time, so there is nothing to add; keep following the position card.")
        : k ? (EN ? (buy ? "Buy" : "Sell") + " about " + f1(S.live) + ", stop " + f1(k.stop) + ", target " + f1(k.tp1) + " (3R); or no target, moving the stop each day to " + fmt(k.trailDist, 0) + " behind the best price." : (buy ? "买入" : "卖出") + "约 " + f1(S.live) + "，止损 " + f1(k.stop) + "，目标 " + f1(k.tp1) + "（3R）；或不设目标，每天把止损挪到最好价格后面 " + fmt(k.trailDist, 0) + "。") : "",
        !held && k && !wd.observe ? lotLine(buy ? "long" : "short", num(S.live), k.stop, k.tp1) : "",
        (wd.exitNote ? wd.exitNote + (EN ? " " : "") : "") + (nw && nw.ok === false ? tx("注意：", "Note: ") + nw.detail + tx("。", ". ") : "") + tx("点开看计划和手数。", "Open the page for the plan and the lot size."),
        strongLine(), patSentence(patFor("1H"))],
      chart: alertChart("1H", k ? [{ v: k.stop, kind: "stop", label: tx("止损", "stop") }, { v: k.tp1, kind: "tgt", label: tx("目标 3R", "target 3R") }] : [], { what: EN ? (buy ? "buy" : "sell") + " signal" : (buy ? "买入" : "卖出") + "信号" }) });
  }

  // The lots for the visitor's own balance and risk (the planner's step 3, kept in this browser), written into the signal
  // alert and its heads-up so it can be acted on from the notification (owner, 2026-11-28). Sizing, not advice.
  function lotLine(side, entry, stop, tp) {
    var a = S.acct, bal = num(a.balance), sz = P.size({ side: side, entry: entry, stop: stop, tp1: tp, balance: a.balance, riskPct: a.riskPct, contract: a.contract, lotStep: a.lotStep, spread: a.spread });
    if (!sz.valid) return "";
    if (!(bal > 0) || !(num(a.riskPct) > 0)) return tx("在页面第 3 步填上账户余额和每笔最多亏多少，提醒里就会直接写手数。", "Fill in your balance and risk in step 3 on the page and alerts will give the lot size.");
    if (!(sz.lots > 0)) return EN ? "Lots: even " + a.lotStep + " lot loses " + P.usd(sz.minLotRisk) + " at the stop (" + pctTxt(sz.minLotPct) + " of " + P.usd(bal) + "), more than the " + a.riskPct + "% you set." : "手数：" + a.lotStep + " 手到止损就亏 " + P.usd(sz.minLotRisk) + "（余额 " + P.usd(bal) + " 的 " + pctTxt(sz.minLotPct) + "），超过你设的 " + a.riskPct + "%。";
    return EN ? "Lots: " + sz.lots + " (" + P.usd(bal) + " at " + a.riskPct + "% risk): about " + P.usd(sz.actualRisk) + " lost at the stop" + (sz.pnl1 ? ", " + P.usd(sz.pnl1) + " made at the target" : "") + "."
      : "手数：" + sz.lots + " 手（余额 " + P.usd(bal) + "，每笔最多亏 " + a.riskPct + "%）：到止损亏约 " + P.usd(sz.actualRisk) + (sz.pnl1 ? "，到目标赚约 " + P.usd(sz.pnl1) : "") + "。";
  }
  // what a strong signal has done before: the replay's win rate and its winners against its losers
  function strongLine() {
    var m = STRONG && go3r(); if (!m) return "";
    return EN ? "Strong signal: in the replay such signals won " + Math.round(m.win) + "%, " + sgn(m.avgR, 2) + "R a trade on average (winners " + sgn(m.avgWin, 1) + "R, losers " + sgn(m.avgLoss, 1) + "R)."
      : "强信号：回放里这种信号 " + Math.round(m.win) + "% 赚，平均每笔 " + sgn(m.avgR, 2) + "R（赢的单 " + sgn(m.avgWin, 1) + "R，输的单 " + sgn(m.avgLoss, 1) + "R）。";
  }
  // The answer moving from one state to another (a new "go" has its own alert above): e.g. the signal fading to
  // "wait for the small timeframes", or the big three falling out of line.
  function levelCheck(V, unconfirmed) {
    if (V.closed || unconfirmed) return;
    var R = V.regime || {}, key = V.level + ":" + (R.dir || 0), prev = S.levelKey; S.levelKey = key;
    if (prev === undefined || prev === key || V.level === "go") return;
    var stamp = key + ":" + Math.floor(Date.now() / 900000);                    // once per quarter hour across tabs
    if (LS.get("notifiedLevel", "") === stamp) return; LS.set("notifiedLevel", stamp);
    if (!S.nopt.verdict) return;
    sendAlert({ kind: "answer", key: M.id + ":lvl:" + stamp, tag: M.id + "-level", title: "🔄 " + M.name + tx(" · 结论变了：", " · answer changed: ") + V.tag,
      lines: [V.title + tx("。", "."), tx("现在 ", "Now ") + arrowsNow() + tx("。", ".") + (V.lines && V.lines[0] ? (EN ? " What changes it next: " : "接下来改变结论的价位：") + V.lines.slice(0, 2).map(function (l) { return f1(l.price); }).join(tx("、", ", ")) + tx("。", ".") : ""),
        S.pos ? tx("你有持仓：看「我的持仓」里写的做法。", "You have a position: see what «My position» says.") : "", patSentence(patFor("4H"))],
      chart: alertChart("4H", (V.lines || []).slice(0, 2).map(function (l) { return { v: l.price, kind: "flip", label: tx("改变结论", "changes it") }; }), { what: tx("结论变了", "answer changed") }) });
  }
  var TW = EN ? { bullish: "up", bearish: "down", unclear: "unclear", mixed: "unclear" } : { bullish: "向上", bearish: "向下", unclear: "不明", mixed: "不明" };
  // HH→LL only when it really came from the opposite structure; out of an unclear stretch there was no HH to lose
  function structWord(to, from) { return EN ? (to === "bearish" ? " structure turns bearish " + (from === "bullish" ? "HH→LL" : "LL") : to === "bullish" ? " structure turns bullish " + (from === "bearish" ? "LL→HH" : "HH") : " structure unclear") : to === "bearish" ? "结构转空 " + (from === "bullish" ? "HH→LL" : "LL") : to === "bullish" ? "结构转多 " + (from === "bearish" ? "LL→HH" : "HH") : "结构不明"; }
  function arrowsNow() { return S.E ? P.votes(S.E).map(function (v) { return P.TF_S[v.tf] + (v.v > 0 ? "↑" : v.v < 0 ? "↓" : "–"); }).join(" ") : ""; }
  // ---------- trend changes ----------
  // Each recompute is compared with the one before (on the same data source): a timeframe whose trend has flipped
  // is listed, and alerted if wanted. The server's record (S.rec.changes, every 15-minute close, also while no page
  // is open) gives the history before this page was opened.
  S.liveChanges = [];
  function trendCheck(E, source) {
    var cur = {}; ["W", "D", "4H", "1H", "15M"].forEach(function (tf) { var t = E.tfs[tf]; cur[tf] = t && !t.error ? t.trend : null; });
    var prev = S.prevTrends, same = S.prevSource === source; S.prevTrends = cur; S.prevSource = source;
    if (!prev || !same || source === "paxg") return;
    var m15 = E.tfs["15M"], closeMs = m15 && m15.barTime ? Date.parse(m15.barTime) + 900000 : Date.now();
    Object.keys(cur).forEach(function (tf) {
      var a = prev[tf], b = cur[tf]; if (!a || !b || a === b) return;
      var t = E.tfs[tf], ch = { ms: num(t.since) !== null ? t.since : closeMs, tf: tf, from: a, to: b, price: S.feed ? S.feed.price : null, level: t.lastEvent ? t.lastEvent.level : null,
        a3: E.overall.agree3, a5: E.overall.agree5, live: true };
      S.liveChanges.push(ch);
      var big = tf === "W" || tf === "D" || tf === "4H";
      if (big ? !S.nopt.big : tf === "1H" ? !S.nopt.h1 : !S.nopt.small) return;
      var V = P.verdict(E), R = P.regime(E), dn = b === "bearish", to = dn ? -1 : b === "bullish" ? 1 : 0, warned = to ? preTold(tf, to, ch.ms) : null, at = Date.now() - ch.ms > 20 * 3600000 ? sgt(ch.ms) : sgt(ch.ms, "t");
      var cl = Date.parse(t.barTime) + Feed.DUR[tf] * 1000 === ch.ms ? num(t.close) : null;   // the close that turned it, when it is the latest
      var what = EN ? "The " + at + " close" + (cl !== null ? " " + f1(cl) : "") + (ch.level !== null ? (dn ? " broke below the last higher low (HL) " : " broke above the last lower high (LH) ") + f1(ch.level) : "") + ": the " + P.TF_ZH[tf] + (dn ? (a === "bullish" ? " went from HH/HL to LL, turning down." : " made an LL, turning down.") : to > 0 ? (a === "bearish" ? " went from LH/LL to HH, turning up." : " made an HH, turning up.") : " structure is unclear.")
        : at + " 收盘" + (cl !== null ? " " + f1(cl) : "") + (ch.level !== null ? (dn ? "，跌破上一个更高的低点（HL）" : "，站上上一个更低的高点（LH）") + f1(ch.level) : "") + "：" + P.TF_ZH[tf] + (dn ? (a === "bullish" ? "从 HH/HL 变成 LL，转向下。" : "走出 LL，转向下。") : to > 0 ? (a === "bearish" ? "从 LH/LL 变成 HH，转向上。" : "走出 HH，转向上。") : "结构不明。");
      var mean = big ? d4Line(R.dirs) : !R.dir ? tx("三大周期不一致：小周期转向不会出信号。", "The three big trends do not agree: a small-timeframe turn gives no signal.")
        : to === R.dir ? (EN ? "Same way as the three big trends (" + (R.dir > 0 ? "up" : "down") + "): the small timeframes are coming round." : "和三大周期（" + (R.dir > 0 ? "向上" : "向下") + "）同向：小周期正在转过来。")
        : (EN ? "Against the three big trends (" + (R.dir > 0 ? "up" : "down") + "): a " + (R.dir > 0 ? "pullback" : "bounce") + ", no trade that way." : "和三大周期（" + (R.dir > 0 ? "向上" : "向下") + "）相反：" + (R.dir > 0 ? "回调" : "反弹") + "，不往这边做。");
      sendAlert({ kind: "turn", key: M.id + ":chg:" + tf + ":" + ch.ms, tag: M.id + "-trend-" + tf,
        title: (dn ? "📉 " : to > 0 ? "📈 " : "") + M.name + " · " + P.TF_ZH[tf] + structWord(b, a) + (warned ? (EN ? " (heads-up at " + sgt(warned.at, "t") + ")" : "（" + sgt(warned.at, "t") + " 预警过）") : ""),
        lines: [what, mean, tx("现在 ", "Now ") + arrowsNow() + tx(" · 结论：", " · answer: ") + V.tag + tx("。", ".") + (V.level === "go" ? tx("点开看计划。", " Open the page for the plan.") : ""), patSentence(patFor(tf))],
        chart: alertChart(tf, ch.level !== null ? [{ v: ch.level, kind: "flip", label: dn ? tx("跌破的 HL", "HL broken") : tx("站上的 LH", "LH broken") }] : [], { what: structWord(b, a).trim() }) });
    });
    renderChanges();
  }
  // the list: the server's record, plus any flip it has not seen yet (each timeframe's start time is newer than the
  // record's last check), plus what this page saw itself
  function allChanges() {
    var r = S.rec, out = (r && r.changes ? r.changes.slice() : []), seen = {}, last = r && num(r.lastChecked) !== null ? r.lastChecked : 0;
    var keyOf = function (c) { return c.tf + ":" + Math.round(c.ms / 900000); };
    out.forEach(function (c) { seen[keyOf(c)] = 1; });
    S.liveChanges.forEach(function (c) { if (!seen[keyOf(c)]) { seen[keyOf(c)] = 1; out.push(c); } });
    if (S.E) ["W", "D", "4H", "1H", "15M"].forEach(function (tf) {
      var t = S.E.tfs[tf]; if (!t || t.error || num(t.since) === null || t.since <= last || (t.trend !== "bullish" && t.trend !== "bearish")) return;
      var c = { ms: t.since, tf: tf, from: t.trend === "bullish" ? "bearish" : "bullish", to: t.trend, price: null, level: t.lastEvent ? t.lastEvent.level : null, a3: S.E.overall.agree3, a5: S.E.overall.agree5, live: true };
      if (!seen[keyOf(c)]) { seen[keyOf(c)] = 1; out.push(c); }
    });
    return out.sort(function (a, b) { return b.ms - a.ms; });
  }
  function renderChanges() {
    var box = $("chg-body"); if (!box) return;
    var list = allChanges(), bigOnly = !!S.chgBig, shown = list.filter(function (c) { return !bigOnly || c.tf === "W" || c.tf === "D" || c.tf === "4H"; });
    clear(box);
    $("chg-span").textContent = S.rec && S.rec.changes ? (EN ? "Checked after every 15-minute close · record since " : "每根 15 分钟 K 线收盘后检查 · 记录从 ") + sgt(S.rec.changes.length ? S.rec.changes[0].ms : S.rec.lastChecked, "d") + tx(" 起", "") : tx("记录读取中", "Loading the record");
    var head = h("div", { class: "cg-now" }); head.appendChild(h("b", { text: tx("现在 ", "Now ") + arrowsNow() })); 
    if (list[0]) head.appendChild(document.createTextNode(tx(" · 最近一次：", " · latest: ") + P.TF_ZH[list[0].tf] + structWord(list[0].to, list[0].from) + (EN ? " (" + sgt(list[0].ms) + ", " + ago(list[0].ms) + ")" : "（" + sgt(list[0].ms) + "，" + ago(list[0].ms) + "）")));
    var tg = h("button", { type: "button", class: "btn sm ghost", text: bigOnly ? tx("显示全部周期", "Show all timeframes") : tx("只看周线、日线、4 小时", "Weekly, daily and 4-hour only"), onclick: function () { S.chgBig = !S.chgBig; LS.set("chgBig", S.chgBig); renderChanges(); } });
    head.appendChild(tg); box.appendChild(head);
    if (!shown.length) { box.appendChild(h("p", { class: "note", text: bigOnly ? tx("这段时间周线、日线、4 小时都没有转向。", "No weekly, daily or 4-hour turn in this period.") : tx("这段时间没有周期转向。", "No timeframe turned in this period.") })); return; }
    var ol = h("ol", { class: "cg-list" }), limit = S.chgAll ? shown.length : 8;
    shown.slice(0, limit).forEach(function (c) {
      var big = c.tf === "W" || c.tf === "D" || c.tf === "4H", up = c.to === "bullish", fresh = Date.now() - c.ms < 4 * 3600000;
      var after = EN ? (c.a5 ? "all five " + (c.a5 > 0 ? "up: long signal" : "down: short signal") : c.a3 ? "the big three " + (c.a3 > 0 ? "up" : "down") + ", waiting for the small timeframes" : "") : c.a5 ? "五个周期同向" + (c.a5 > 0 ? "向上：做多信号" : "向下：做空信号") : c.a3 ? "三大周期同向" + (c.a3 > 0 ? "向上" : "向下") + "，等小周期" : "";
      ol.appendChild(h("li", { class: "cg" + (big ? " big" : "") }, [
        h("span", { class: "cg-t", text: sgt(c.ms) }),
        h("span", { class: "cg-tf " + (up ? "up" : "dn"), text: P.TF_S[c.tf] }),
        h("span", { class: "cg-d " + (up ? "up" : "dn"), text: structWord(c.to, c.from).trim() + (fresh ? tx(" · 新", " · new") : "") }),
        h("span", { class: "cg-p", text: (c.price !== null && c.price !== undefined ? tx("收盘 ", "close ") + fmt(c.price, 1) : "") + (c.level !== null && c.level !== undefined ? (c.price !== null && c.price !== undefined ? tx("，", ", ") : "") + (up ? tx("站上上一个 LH ", "above the last LH ") : tx("跌破上一个 HL ", "below the last HL ")) + fmt(c.level, 1) : "") }),
        after ? h("span", { class: "cg-a" + (c.a5 ? " sig" : ""), text: after }) : null
      ]));
    });
    box.appendChild(ol);
    if (shown.length > 8) box.appendChild(h("button", { type: "button", class: "btn sm ghost", text: S.chgAll ? tx("收起", "Show fewer") : (EN ? "Show all " + shown.length : "显示全部 " + shown.length + " 条"), onclick: function () { S.chgAll = !S.chgAll; renderChanges(); } }));
  }
  S.chgBig = !!LS.get("chgBig", false);
  (function () {
    var st = document.createElement("style");
    st.textContent = ".v-pre{margin:10px 0 0;padding:10px 13px;border:1px dashed rgba(240,185,58,.45);border-radius:6px;background:rgba(240,185,58,.06);font-size:12.5px;line-height:1.7;color:var(--text)}.v-pre b{color:var(--gold-lt)}" +
      ".snd-chip{position:fixed;right:16px;bottom:16px;z-index:60;border:1px solid rgba(240,185,58,.5);background:rgba(13,24,40,.95);color:var(--gold-lt);font:600 12.5px/1 var(--f-d);padding:11px 15px;border-radius:3px;box-shadow:0 6px 24px rgba(0,0,0,.5);cursor:pointer}@media(max-width:640px){.snd-chip{right:10px;bottom:calc(10px + env(safe-area-inset-bottom));font-size:11.5px;padding:8px 12px}}" +
      ".nsnd{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-top:10px;font-size:12.5px;color:var(--gold-lt)}.nsnd.on{color:var(--dim)}.nopts{display:flex;flex-direction:column;gap:6px;margin-top:10px}.nopt{display:flex;gap:8px;align-items:center;font-size:12.5px;color:var(--text);cursor:pointer}" +
      ".hc{display:grid;gap:4px;margin:0 0 16px;padding:12px 14px;border-radius:var(--r-md);border:1px solid var(--border);background:var(--bg3);font-size:13px;line-height:1.7;color:var(--text)}.hc b{color:var(--ink)}.hc.ok{border-color:rgba(47,224,162,.35)}.hc.low{border-color:rgba(240,185,58,.55);background:rgba(240,185,58,.06)}.hc.stop{border-color:rgba(255,111,128,.6);background:rgba(255,111,128,.07)}.hc-w.low{color:var(--gold-lt)}.hc-w.stop{color:var(--bear);font-weight:700}" +
      ".sh-tiles{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px;margin-bottom:16px}.sh-t{background:var(--bg3);border:1px solid var(--border);border-radius:var(--r-md);padding:12px 14px;min-width:0}.sh-t .k{font-size:11.5px;color:var(--dim)}.sh-t .v{font-size:16px;font-weight:700;color:var(--ink);margin-top:3px}.sh-t .d{font-size:11.5px;color:var(--dim);margin-top:2px}" +
      ".sh-sub{font-size:12px;font-weight:700;color:var(--gold-lt);margin:4px 0 8px}.sh-lv{list-style:none;margin:0 0 10px;padding:0}.sh-lv li{display:grid;grid-template-columns:86px minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 6px;border-top:1px solid var(--border);font-size:12.5px;color:var(--text)}.sh-lv li b{color:var(--ink)}.sh-lv li.res b{color:var(--bear)}.sh-lv li.sup b{color:var(--bull)}.sh-lv li.now{background:rgba(240,185,58,.08);border-radius:4px}.sh-lv li.now b{color:var(--gold-lt)}.sh-lv .dd{color:var(--dim);font-size:11.5px}" +
      ".sh-tf{font-size:12.5px;color:var(--text);margin:0 0 14px;line-height:1.7}.sh-ref{border:1px solid rgba(240,185,58,.35);border-radius:var(--r-md);padding:14px 16px;background:rgba(240,185,58,.05)}.sh-ref.off{border-color:var(--border);background:var(--bg3)}.sh-rh{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;margin-bottom:8px}.sh-rh b{font-size:13px;color:var(--ink)}.sh-ref p{margin:6px 0 0;font-size:13px;line-height:1.75;color:var(--text)}.sh-ref .sh-note{font-size:12px;color:var(--dim)}" +
      ".sh-cols{display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:18px;align-items:start}@media(max-width:860px){.sh-cols{grid-template-columns:minmax(0,1fr)}}" +
      "@media(max-width:640px){.sh-tiles{grid-template-columns:1fr 1fr}.sh-t:nth-child(2){grid-column:1/-1;order:3}.sh-lv li{grid-template-columns:72px minmax(0,1fr) auto;gap:8px;padding:8px 2px}}" +
      ".cg-now{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;font-size:13px;color:var(--text);margin-bottom:12px}.cg-now b{color:var(--ink)}.cg-now .btn{margin-left:auto}" +
      ".cg-list{list-style:none;margin:0 0 10px;padding:0;display:grid;gap:0}" +
      ".cg{display:grid;grid-template-columns:96px 64px " + (EN ? "206px" : "118px") + " minmax(0,1fr) auto;gap:4px 12px;align-items:center;padding:9px 4px;border-top:1px solid var(--border);font-size:12.5px;color:var(--dim)}" +
      ".cg.big{color:var(--text)}.cg.big .cg-tf{font-weight:700}" +
      ".cg-t{font-family:var(--f-m);font-size:11.5px;white-space:nowrap}.cg-tf{font-family:var(--f-m);font-size:11.5px;padding:3px 8px;border-radius:6px;text-align:center;background:var(--bg3)}" +
      ".cg-tf.up,.cg-d.up{color:var(--bull)}.cg-tf.dn,.cg-d.dn{color:var(--bear)}.cg-d{font-weight:600;white-space:nowrap}.cg-p{font-family:var(--f-m);font-size:11.5px;min-width:0}" +
      ".cg-a{font-size:11.5px;padding:3px 9px;border-radius:3px;background:var(--bg3);white-space:nowrap}.cg-a.sig{color:var(--gold-lt);background:rgba(240,185,58,.12)}" +
      "@media(max-width:700px){.cg{grid-template-columns:auto auto minmax(0,1fr)}.cg-p,.cg-a{grid-column:1/-1}.cg-a{justify-self:start}}";
    document.head.appendChild(st);
  })();

  // ---------- the written brief inside this page ----------
  // daily.html, news.html and risk.html load in frames only when their tab is first opened (or the section scrolls
  // into view); assets/embed.js inside them hides their own navbar and reports their height.
  function showRead(id, scroll) {
    if (!$("rf-" + id)) id = "daily";
    all("#rtabs [data-read]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-read") === id)); });
    all("#read-box .rf").forEach(function (f) { var on = f.id === "rf-" + id; f.hidden = !on; if (on && !f.getAttribute("src")) { f.setAttribute("src", f.getAttribute("data-src")); $("read-wait").hidden = false; } });
    S.readTab = id;
    if (scroll) $("read").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  window.addEventListener("message", function (e) {
    if (e.origin !== location.origin || !e.data || !e.data.embedH) return;
    all("#read-box .rf").forEach(function (f) { if (f.contentWindow === e.source) { f.style.height = Math.min(e.data.embedH + 4, 30000) + "px"; if (!f.hidden) $("read-wait").hidden = true; } });
  });
  all("#rtabs [data-read]").forEach(function (b) { b.addEventListener("click", function () { showRead(b.getAttribute("data-read")); }); });
  all("#gnav a").forEach(function (a) { a.addEventListener("click", function (ev) {
    var r = a.getAttribute("data-read"), t = a.getAttribute("data-tab");
    if (r) { ev.preventDefault(); showRead(r, true); history.replaceState(null, "", "#read-" + r); }
    if (t) { showTab(t); }
  }); });
  // the home page's record card links here (2026-11-29): open the 成绩记录 tab and go to it
  if (location.hash === "#record" && $("dtabs")) setTimeout(function () { showTab("proof"); $("dtabs").scrollIntoView({ block: "start" }); }, 600);
  (function () {
    if (!$("read")) return;                                                     // btc.html has no written brief
    var m = location.hash.match(/^#read-(daily|news|risk)$/);
    if (m) { showRead(m[1]); setTimeout(function () { $("read").scrollIntoView({ block: "start" }); }, 600); return; }
    if ("IntersectionObserver" in window) { var io = new IntersectionObserver(function (es) { if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); if (!S.readTab) showRead("daily"); } }, { rootMargin: "400px 0px" }); io.observe($("read")); }
    else showRead("daily");
  })();
  // phones: trend changes, intraday, drivers and statistics fold to one line (site.css, 640px and below); a link opens its own
  ["changes", "short", "drivers", "mstats"].forEach(function (id) {
    var sec = $(id), hd = sec && sec.querySelector(".card-head"), t = hd && hd.querySelector("h2"); if (!t) return;
    sec.classList.add("mf");
    var b = h("button", { type: "button", class: "mf-b", "aria-expanded": "false", "aria-label": t.textContent.trim() }), open = function (on) { sec.classList.toggle("open", on); b.setAttribute("aria-expanded", String(on)); };
    b.addEventListener("click", function () { open(!sec.classList.contains("open")); }); hd.appendChild(b);
    all('#gnav a[href="#' + id + '"]').forEach(function (a) { a.addEventListener("click", function () { open(true); }); });
    if (location.hash === "#" + id) open(true);
  });
  // the section in view lights up in the quick links
  if ("IntersectionObserver" in window) {
    var gnLinks = all("#gnav a"), seen = {};
    var gio = new IntersectionObserver(function (es) {
      es.forEach(function (x) { seen[x.target.id] = x.isIntersecting; });
      var cur = ["verdict", "changes", "short", "drivers", "mstats", "ask", "chart-sec", "plan", "read", "replay", "dtabs"].filter(function (id) { return seen[id]; })[0];
      gnLinks.forEach(function (a) { var href = a.getAttribute("href").slice(1), id = /^read-/.test(href) ? "read" : href; if (!cur) return; var on = id === cur && (id !== "read" || a.getAttribute("data-read") === S.readTab); if (on && !a.classList.contains("on")) { var g = $("gnav"); g.scrollTo({ left: a.offsetLeft - g.clientWidth / 2 + a.offsetWidth / 2 }); } a.classList.toggle("on", on); });
    }, { rootMargin: "-25% 0px -60% 0px" });
    ["verdict", "changes", "short", "drivers", "mstats", "ask", "chart-sec", "plan", "read", "replay", "dtabs"].forEach(function (id) { var el = $(id); if (el) gio.observe(el); });
  }
  (function navH() { var nb = document.querySelector(".navbar"); document.documentElement.style.setProperty("--navh", (nb ? nb.offsetHeight : 54) + "px"); window.addEventListener("resize", function () { document.documentElement.style.setProperty("--navh", (nb ? nb.offsetHeight : 54) + "px"); }); })();

  // ---------- ask Claude ----------
  // The question goes to claude.ai with this page's live state written out as plain facts, so the answer is about
  // the situation now. Nothing leaves the page until the button is pressed; the visitor's own Claude account answers.
  // claude.ai/new?q= fills in the message; the same text is also copied, in case the app opens without it.
  // Which of the two levels tends to come first while the 1-hour runs against the big three (gold only): the odds from
  // data/xau-scenarios.json, for how far this bounce has already gone (XauPlan.bounceOdds). History, not a forecast.
  function loadOdds() { if (!M.scenarios) return; fetch(M.scenarios, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { S.odds = d; if (S.E) renderOdds(); }).catch(function () {}); }
  function oddsNow() { return M.scenarios && S.odds && S.E && S.feed ? P.bounceOdds(S.E, S.feed.K["15M"], S.feed.K["1H"], S.odds) : null; }
  function renderOdds() {
    var box = $("v-odds"); if (!box) return;
    var o = oddsNow(); box.hidden = !o; if (!o) return;
    clear(box);
    var dn = o.dir < 0, word = dn ? tx("反弹", "bounce") : tx("回调", "pullback"), w = dn ? "down" : "up", ag = dn ? "up" : "down";
    box.appendChild(h("div", { class: "oh" }, EN ? ["Which comes first? The " + word + " has run ", h("b", { text: o.extAtr.toFixed(2) }), " daily ATRs; of " + o.n + (o.atLeast ? " past ones that ran ≥" + o.atLeast + " daily ATRs:" : " like it:")] : ["哪个先到？" + word + "已走 ", h("b", { text: o.extAtr.toFixed(2) }), " 个日波幅；以前" + (o.atLeast ? "走过 ≥" + o.atLeast + " 个日波幅的 " : "同样的 ") + o.n + " 次里："]));
    box.appendChild(h("div", { class: "ob", role: "img", "aria-label": EN ? "the " + word + " ended first " + Math.round(o.back) + "%, the big trend broke first " + Math.round(o.brk) + "%" : word + "先结束 " + Math.round(o.back) + "%，大方向先转折 " + Math.round(o.brk) + "%" }, [
      h("span", { class: w, style: "flex:" + o.back, text: Math.round(o.back) + "%" }), h("span", { class: ag, style: "flex:" + o.brk, text: Math.round(o.brk) + "%" })]));
    box.appendChild(h("div", { class: "ol" }, [
      h("span", { text: (dn ? "▼ " : "▲ ") + (o.backAt !== null ? fmt(o.backAt, 1) + " " : "") + (EN ? word + " ends, " + (dn ? "short" : "long") + " signal" : word + "结束，出" + (dn ? "做空" : "做多") + "信号") }),
      h("span", { text: tx("大方向转折，观望", "big trend breaks, wait") + (o.breakAt !== null ? " " + fmt(o.breakAt, 1) : "") + (dn ? " ▲" : " ▼") })]));
    box.appendChild(h("p", { class: "oc", text: tx("2011–2026 年回放里的比例，不是预测；规则照样等收盘确认。", "Shares from the 2011–2026 replay, not a forecast; the rule still waits for the close.") }));
  }
  function loadNews() { if (!M.news) return; fetch(M.news, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).then(function (d) { if (d && d.items) S.news = d.items; }).catch(function () {}); }
  var EN_TF = { W: "Weekly", D: "Daily", "4H": "4-hour", "1H": "1-hour", "15M": "15-min" };
  function f1(v) { return num(v) === null ? "—" : fmt(v, 1); }
  function askContext(withMe) {
    var E = S.E, L = [], now = Date.now();
    if (!E) return tx("（行情还在载入，资料暂时不完整）", "(prices still loading; the facts are not complete yet)");
    var V = P.verdict(E), R = V.regime || P.regime(E), open = marketOpen(), K = S.feed && S.feed.K, D = K && K.D, prev = D && D.length ? D[D.length - 1][4] : null;
    L.push("LIVE DATA from the trading page at " + sgt(now, "full") + " (" + (S.feed && S.feed.source === "paxg" ? M.liveDataBackup : M.liveData) + ")");
    L.push("Market: " + (open ? "open" : "closed for the weekend (reopens " + sgt(nextOpen(), "full") + ")"));
    var gp = gapInfo(); if (gp) L.push("Monday's gap: Friday close " + f1(gp.fri) + ", Monday open " + f1(gp.open) + " (" + (gp.gap >= 0 ? "+" : "") + fmt(gp.gap, 1) + ")" + (gp.filled !== null ? ", filled at " + sgt(gp.filled, "t") + " SGT" : ", not filled"));
    L.push("Price (bid, live): " + f1(S.live) + (prev !== null && num(S.live) !== null ? " | previous day close " + f1(prev) + " (" + (S.live >= prev ? "+" : "") + fmt(S.live - prev, 1) + ", " + (S.live >= prev ? "+" : "") + fmt((S.live - prev) / prev * 100, 2) + "%)" : ""));
    L.push("Rule's answer now: " + V.tag + " / " + V.title + " (level: " + V.level + ")");
    if (V.signal) L.push("Signal: appeared " + sgt(V.signal.at) + " SGT at " + f1(V.signal.price) + (num(V.signal.movedR) !== null ? ", price has moved " + V.signal.movedR.toFixed(1) + "R in its favour since" : ""));
    L.push("Timeframes (structure trend; weights W3 D3 4H2 1H1 15M1; score " + P.votes(E).reduce(function (a, v) { return a + (v.v || 0) * v.w; }, 0) + " of -10..+10):");
    P.votes(E).forEach(function (v) {
      var t = E.tfs[v.tf] || {}, flip = v.v ? P.flipLevel(E, v.tf, -v.v) : null, opp = v.v > 0 ? "bearish" : "bullish";
      var against = !!(v.v && (t.internal === opp || (t.ema && t.ema.stack === opp && num(t.rsi) !== null && (v.v > 0 ? t.rsi < 50 : t.rsi > 50))));
      L.push("- " + EN_TF[v.tf] + ": " + (v.v > 0 ? "UP" : v.v < 0 ? "DOWN" : "unclear") + (num(t.since) !== null ? " since " + sgt(t.since) : "") + ", RSI " + (num(t.rsi) !== null ? Math.round(t.rsi) : "—") + ", ATR " + f1(t.atr) +
        (against ? ", but moving against it lately (" + (v.v > 0 ? "pullback" : "bounce") + ")" : "") + (flip !== null ? "; turns " + (v.v > 0 ? "down on a close below " : "up on a close above ") + f1(flip) : ""));
    });
    var cx = E.context || {};
    L.push("Intraday: yesterday's high " + f1(cx.prevDayHigh) + ", low " + f1(cx.prevDayLow) + ". The page's short-term reference (yesterday's high/low broken with the daily and 4-hour trend, stop 1.5x 1-hour ATR, target 2R, out by day's end) had no reliable edge in its replay, nor did 15-minute trend turns or the Asian-range breakout; it is shown as reference only.");
    var pats = P.patternsNow(E);
    L.push("Chart patterns finished on the daily, 4-hour and 1-hour charts: " + (pats.length ? pats.map(function (p) { return EN_TF[p.tf] + " " + p.name + " (broke " + (p.dir > 0 ? "up" : "down") + ")"; }).join("; ") : "none") +
      ". In the page's replay, patterns on their own showed no edge, and a pattern agreeing with a signal did not make it better.");
    var k = R.dir ? P.systemPlan(E, R.dir) : null;
    if (k) L.push("Plan at the live price: " + (k.side === "short" ? "SELL" : "BUY") + " " + f1(k.entry) + ", stop " + f1(k.stop) + " (" + fmt(k.dist, 1) + " away = 3x 1-hour ATR), target 3R " + f1(k.tp1) + "; trailing-stop alternative keeps the stop " + fmt(k.trailDist, 0) + " behind the best price" + (R.full ? "" : " (not valid yet: the small timeframes have not turned)"));
    V.lines.forEach(function (l) { L.push("Level that changes the answer: " + f1(l.price) + " (" + l.text + ")"); });
    var bo = oddsNow(); if (bo) L.push("History (2011-2026 replay, descriptive, not a forecast): the " + (bo.dir < 0 ? "bounce" : "pullback") + " has gone " + bo.extAtr.toFixed(2) + " daily ATR against the big trend; of " + bo.n + " similar cases" + (bo.atLeast ? " (at least " + bo.atLeast + " daily ATR)" : "") + ", the big three broke first " + bo.brk + "% and the 1-hour turned back first (the rule's signal) " + bo.back + "%. Price 1-10 days later moved with the trend about half the time.");
    var nr = P.nearest(E);
    if (nr.sup || nr.res) L.push("Nearest support " + (nr.sup ? f1(nr.sup.price) + " (" + (nr.sup.labels || []).slice(0, 2).join(", ") + ")" : "—") + " | nearest resistance " + (nr.res ? f1(nr.res.price) + " (" + (nr.res.labels || []).slice(0, 2).join(", ") + ")" : "—"));
    var ev = (S.events || []).filter(function (e) { return e.ms > now - 3600000; }).slice(0, 4);
    L.push("US calendar ahead (SGT): " + (ev.length ? ev.map(function (e) { return e.date + " " + e.time + " " + e.name + " [" + (e.imp || "") + "]" + (e.extra ? " " + e.extra : ""); }).join(" ; ") : "nothing medium or high impact left this week"));
    if (open) { var sd = new Date((now / 1000 + Feed.serverOff(now / 1000)) * 1000); if (sd.getUTCDay() === 5) L.push("It is Friday: gold shuts Saturday about 05:00 SGT, a trade opened now is held over the weekend."); }
    var nw = (S.news || []).slice(0, 6);
    if (nw.length) { L.push("Latest gold headlines:"); nw.forEach(function (x) { L.push("- " + x.t + " (" + x.src + ", " + ago(x.ms) + ")"); }); }
    // what gold is moving with (data/drivers.json, the gold page's drivers card): daily closes, as context
    var dv = M.id === "xau" && window.GoldDrivers && window.GoldDrivers.series;
    if (dv && dv.length) {
      var DN = { gold: "gold futures", dxy: "US dollar index", us10y: "US 10-year yield", real10y: "US 10-year real yield", oil: "WTI crude", silver: "silver", spx: "S&P 500" };
      var dc = function (s, v) { return typeof v !== "number" ? "n/a" : s.kind === "pp" ? (v >= 0 ? "+" : "") + Math.round(v * 100) + "bp" : (v >= 0 ? "+" : "") + v + "%"; };
      L.push("Drivers, daily closes and, where a market was trading at the data job's last run, its intraday price (context, not a signal; the replay found no gain from filtering the rule by real yields):");
      dv.forEach(function (s) { if (DN[s.id]) L.push("- " + DN[s.id] + " " + s.last + (s.kind === "pp" ? "%" : "") + " (close " + s.date + "): 1 day " + dc(s, s.chg1d) + ", 1 week " + dc(s, s.chg1w) + ", 1 month " + dc(s, s.chg1m) + (typeof s.corr60 === "number" ? "; 60-day correlation of daily moves with gold " + s.corr60 : "") + (s.now && typeof s.now.price === "number" ? "; intraday " + s.now.price + (s.kind === "pp" ? "%" : "") + " at " + s.now.at + " (" + dc(s, s.now.chg) + " since that close)" : "")); });
    }
    var r = S.rec;
    if (r && r.summary) {
      var op = (r.signals || []).filter(function (x) { return x.status === "open"; })[0], oR = openR(op);
      L.push("Rule's paper record since " + r.since + ": signals " + r.summary.signals + ", closed " + r.summary.closed + (r.summary.closed ? ", total " + sgn(r.summary.totalR, 1) + "R" : "") + (op ? "; open " + (op.side === "做空" ? "short" : "long") + " #" + op.id + " from " + f1(op.entry) + ", stop " + f1(op.stop) + ", target " + f1(op.target) + (oR !== null ? ", now " + sgn(oR) + "R" : "") : ""));
    }
    if (withMe) {
      var pm = posState(), p = S.pos;
      if (p) L.push("MY POSITION (tracked on the page): " + (p.side === "short" ? "short" : "long") + (p.lots ? " " + p.lots + " lots" : "") + " from " + f1(p.entry) + " (" + sgt(p.at) + " SGT), stop now " + f1(p.stop) + " (first stop " + f1(p.initStop) + "), " + (p.mode === "trail" ? "trailing-stop method" : "fixed target " + f1(p.tp1)) + (pm && pm.pnlR !== null ? ", now " + sgn(pm.pnlR) + "R" : "") + (pm && pm.moveStop ? ", rule says move the stop to " + f1(pm.trailStop) + " today" : ""));
      else L.push("MY POSITION: none tracked on the page.");
      if (num(S.acct.balance) !== null) L.push("MY ACCOUNT: balance " + P.usd(S.acct.balance) + ", risk per trade " + S.acct.riskPct + "%, contract " + (S.acct.contract || 100) + " oz per lot, minimum lot " + (S.acct.lotStep || 0.01));
    }
    return L.join("\n");
  }
  function askPrompt(q, withMe) {
    return M.askIntro + " Answer in Simplified Chinese, plainly and briefly: the direct answer first, then the reasons, then the main risk. " +
      "Use the live data below from my trading page; you may search the web for news after that time. " +
      "My page's rule: trade only when the weekly, daily and 4-hour structure trends agree, enter when the 1-hour and 15-minute agree too; stop 3x the 1-hour ATR; " +
      "exit either with a fixed 3R target (stop and target never move) or with a trailing stop (moved once a day at 08:00 SGT to 2R behind the best price, exit when the big three stop agreeing); risk 0.5% of the account per trade, never above 1%. " +
      M.askReplay + " If you disagree with the rule's answer, say why, but do not suggest entries that break it.\n\n" +
      "MY QUESTION: " + q + "\n\n" + askContext(withMe);
  }
  function askNow(open) {
    var q = $("ask-q").value.trim();
    if (!q) { $("ask-msg").textContent = tx("先选一个问题，或者自己写一个。", "Pick a question first, or write your own."); $("ask-q").focus(); return; }
    var text = askPrompt(q, $("ask-me").checked), url = "https://claude.ai/new?q=" + encodeURIComponent(text);
    $("ask-pre").textContent = text;
    var copied = function (ok) { $("ask-msg").textContent = open ? (ok ? tx("已在新窗口打开 Claude，问题和资料已填好；如果没有填好，在输入框里粘贴即可（已复制）。", "Claude opened in a new window with the question and facts filled in; if not, paste them in the box (they are copied).") : tx("已在新窗口打开 Claude。如果问题没有填好，点「只复制」再粘贴。", "Claude opened in a new window. If the question is not filled in, press «Copy only» and paste.")) : ok ? tx("已复制，到 Claude 里粘贴即可。", "Copied: paste it into Claude.") : tx("复制失败：打开下面的「Claude 会看到的资料」，手动复制。", "Copy failed: open «What Claude will see» below and copy it by hand."); };
    if (open) {
      if (url.length > 12000) url = "https://claude.ai/new";                   // too long for a link: the copied text carries it
      var a = document.createElement("a"); a.href = url; a.target = "_blank"; a.rel = "noopener"; document.body.appendChild(a); a.click(); a.remove();
    }
    try { navigator.clipboard.writeText(text).then(function () { copied(true); }, function () { copied(false); }); } catch (e) { copied(false); }
  }
  all("#ask-qs button").forEach(function (b) { b.addEventListener("click", function () { all("#ask-qs button").forEach(function (x) { x.classList.toggle("on", x === b); }); $("ask-q").value = b.getAttribute("data-q"); $("ask-msg").textContent = ""; if (!$("ask-ctx").open) return; $("ask-pre").textContent = askPrompt($("ask-q").value, $("ask-me").checked); }); });
  $("ask-go").addEventListener("click", function () { askNow(true); });
  $("ask-copy").addEventListener("click", function () { askNow(false); });
  $("ask-ctx").addEventListener("toggle", function () { if ($("ask-ctx").open) $("ask-pre").textContent = askPrompt($("ask-q").value.trim() || tx("（还没写问题）", "(no question yet)"), $("ask-me").checked); });

  // ---------- tabs ----------
  function showTab(id) {
    if (!document.querySelector('[data-panel="' + id + '"]') || (id === "ai" && !S.hasAi)) id = "levels"; else { S.tab = id; LS.set("tab", id); }
    all("#dtabs [data-tab]").forEach(function (b) { b.setAttribute("aria-selected", String(b.getAttribute("data-tab") === id)); });
    all("[data-panel]").forEach(function (p) { p.hidden = p.getAttribute("data-panel") !== id; });
  }

  // ---------- data ----------
  function fetchSpot() {
    if (!M.spotUrl) return Promise.resolve();
    return fetch(M.spotUrl, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      var at = d && Date.parse(d.updatedAt);
      if (d && num(d.price) !== null && d.price > 0 && (!isFinite(at) || Date.now() - at < 3 * 60000)) { S.spot = d.price; S.spotAt = Date.now(); }   // a quote older than 3 minutes is not used
    }).catch(function () {});
  }
  // A PAXG tick: kept raw, shown after the gap to spot is added. While gold is shut the ticks are ignored.
  function livePrice(p) { S.raw = p; setLive(); }
  function fetchTick() { return fetch("https://data-api.binance.vision/api/v3/ticker/price?symbol=" + M.tick, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) { var p = d && parseFloat(d.price); if (isFinite(p) && p > 0) livePrice(p); }).catch(function () {}); }
  function setStamp() {
    var on = streamOn(); $("ldot").className = "ldot" + (on ? " on" : "");
    $("stamp").textContent = EN ? (on ? "Live price stream" : "Price every 30 s") + " · candles updated " + (S.lastRun ? sgt(S.lastRun, "t") : "--:--") + ", recomputed after every 15-minute close" : (on ? "报价实时推送" : "报价每 30 秒更新") + " · K 线于 " + (S.lastRun ? sgt(S.lastRun, "t") : "--:--") + " 更新，每 15 分钟收线后重算";
    var src = $("src"), px = S.feed && S.feed.source === "paxg";
    src.className = "chip " + (px ? "gold" : "neut"); src.textContent = !S.feed ? tx("数据载入中", "Loading data") : px ? M.srcBackup : M.srcSpot;
  }
  function busyUi() { return !!S.armed || S.overLadder || $("chart").querySelector(".tip:not([hidden])") !== null; }

  // The gold page's live price, read by daily, news and risk when they are shown inside it (assets/gold-live.js), so a
  // frame does not open a second price stream or calibrate again.
  if (M.id === "xau") window.MarketLive = { now: function () {
    var p = num(S.live); if (p === null) return null; var shut = !marketOpen();
    return { price: p, at: Date.now(), how: shut ? "closed" : S.gapOk && S.feed && S.feed.source !== "paxg" ? "spot" : "gold-api", closed: shut };
  } };
  // ---------- live price stream ----------
  // Binance pushes every trade and best bid/ask change, so the price is live to the second.
  // The polling loop below stays as the fallback when the socket is down or silent.
  var WS = null, wsBack = 0, wsAt = 0, paintT = null, slowN = 0;
  function streamOn() { return !!WS && WS.readyState === 1 && Date.now() - wsAt < 90000; }
  function onPrice() {
    checkVerdict(); soonCheck(); preCheck(); palCheck(); posCheck(); paintRadar();
    if (document.visibilityState !== "visible" || paintT) return;
    paintT = setTimeout(function () {                                           // repaint at most once a second
      paintT = null; if (document.visibilityState !== "visible") return;
      paintLive(); if (S.pos && !S.posForm) renderPos(); if (++slowN % 5 === 0) renderShort(); if (slowN % 10 === 0 && !busyUi()) { renderLevels(); drawChart(); }
    }, 1000);
  }
  function connectStream() {
    if (!("WebSocket" in window) || WS) return;
    var ws; try { ws = new WebSocket("wss://data-stream.binance.vision/stream?streams=" + (M.streams || M.ws + "@aggTrade/" + M.ws + "@bookTicker")); } catch (e) { return; }
    WS = ws;
    ws.onopen = function () { wsBack = 0; wsAt = Date.now(); setStamp(); };
    ws.onmessage = function (m) {
      var d; try { d = JSON.parse(m.data).data; } catch (e) { return; }
      var p = d && d.p ? parseFloat(d.p) : d && d.c ? parseFloat(d.c) : d && d.b && d.a ? (parseFloat(d.b) + parseFloat(d.a)) / 2 : NaN;   // last trade, the 1-second ticker's last price, or the mid of the best quotes
      if (!isFinite(p) || p <= 0) return;
      wsAt = Date.now(); if (p === S.raw || !S.E) return;
      livePrice(p); onPrice();
    };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
    ws.onclose = function () { if (WS === ws) WS = null; wsBack = Math.min(wsBack + 1, 6); setTimeout(connectStream, 3000 * wsBack); setStamp(); };
  }
  // ---------- 短线: today's map, and the one intraday rule worth a look ----------
  // The replay (research/xau-replay/short_check.js, costs included) tested three common intraday rules: 15-minute
  // turns with the 4-hour and 1-hour trend, the Asian-range breakout, and yesterday's high / low taken out with the
  // daily and 4-hour trend. None had a reliable edge, so this card is a map plus the best of the three as a reference
  // with its prices. It is never alerted and never called a signal.
  function renderShort() {
    var box = $("short-body"); if (!box || !S.E || !S.feed) return;
    var E = S.E, K = S.feed.K || {}, m15 = K["15M"] || [], px = num(S.live), H = 3600, nowS = Date.now() / 1000, open = marketOpen();
    var ds = Feed.bucket(nowS, "D"), asiaA = ds + (M.weekend ? H : 0), asiaB = asiaA + 8 * H, lastNew = ds + 20 * H, outAt = ds + 22 * H;
    var today = m15.filter(function (k) { return k[0] / 1000 >= ds; });
    var ctx = E.context || {}, pdh = num(ctx.prevDayHigh), pdl = num(ctx.prevDayLow), D = (E.tfs || {}).D || {}, H1 = (E.tfs || {})["1H"] || {};
    var hi = null, lo = null, op = today.length ? today[0][1] : null;
    today.forEach(function (k) { hi = hi === null ? k[2] : Math.max(hi, k[2]); lo = lo === null ? k[3] : Math.min(lo, k[3]); });
    if (open && px !== null && today.length) { [px, S.tHi, S.tLo].forEach(function (v) { v = num(v); if (v !== null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }); }
    var aH = null, aL = null; today.forEach(function (k) { var t = k[0] / 1000; if (t >= asiaA && t < asiaB) { aH = aH === null ? k[2] : Math.max(aH, k[2]); aL = aL === null ? k[3] : Math.min(aL, k[3]); } });
    var R = P.regime(E), dD = R.dirs.D, d4 = R.dirs["4H"], want = dD && dD === d4 ? dD : 0, way = function (d) { return d > 0 ? tx("向上", "up") : d < 0 ? tx("向下", "down") : tx("不明", "unclear"); };
    var dist = function (p) { return px === null || p === null ? "" : (p >= px ? tx("高 ", "+") : tx("低 ", "−")) + fmt(Math.abs(p - px), 1); };
    clear(box);
    // 1. today in numbers
    var range = hi !== null ? hi - lo : null, used = range !== null && num(D.atr) ? Math.round(range / D.atr * 100) : null;
    var tiles = h("div", { class: "sh-tiles" }), tile = function (k, v, d) { tiles.appendChild(h("div", { class: "sh-t" }, [h("div", { class: "k", text: k }), h("div", { class: "v mono", text: v }), d ? h("div", { class: "d", text: d }) : null])); };
    if (!today.length) tile(open ? tx("今天", "Today") : tx("休市中", "Market closed"), open ? tx("还没有收盘的 15 分钟 K 线", "No closed 15-minute candle yet") : tx("下个交易日开盘后更新", "Updated after the next trading day opens"), "");
    else {
      tile(tx("今日开盘", "Today's open"), fmt(op, 1), EN ? "the trading day starts " + sgt(ds * 1000, "t") + " SGT" : "交易日从 " + sgt(ds * 1000, "t") + " SGT 起");
      tile(tx("今日最高 / 最低", "Today's high / low"), fmt(hi, 1) + " / " + fmt(lo, 1), tx("区间 ", "range ") + fmt(range, 1));
      tile(tx("已走平均日波幅", "Share of an average day used"), used === null ? "—" : used + "%", num(D.atr) ? (EN ? "an average day moves " + fmt(D.atr, 0) + " (daily ATR)" : "平均一天走 " + fmt(D.atr, 0) + "（日线 ATR）") : "");
    }
    box.appendChild(tiles);
    // 2. the prices an intraday trader watches today, highest first
    var lv = [];
    if (pdh !== null) lv.push([tx("昨日高点", "Yesterday's high"), pdh]); if (pdl !== null) lv.push([tx("昨日低点", "Yesterday's low"), pdl]);
    if (aH !== null) lv.push([tx("亚洲盘高点", "Asian session high") + (nowS < asiaB ? tx("（还在形成）", " (still forming)") : ""), aH], [tx("亚洲盘低点", "Asian session low") + (nowS < asiaB ? tx("（还在形成）", " (still forming)") : ""), aL]);
    if (op !== null) lv.push([tx("今日开盘", "Today's open"), op]);
    var t1 = P.flipLevel(E, "1H", -R.dirs["1H"]), t15 = P.flipLevel(E, "15M", -R.dirs["15M"]);
    if (t1 !== null && R.dirs["1H"]) lv.push([EN ? "A 1-hour close " + (R.dirs["1H"] > 0 ? "below here turns it down" : "above here turns it up") : "1 小时收盘" + (R.dirs["1H"] > 0 ? "跌破这里转向下" : "站上这里转向上"), t1]);
    if (t15 !== null && R.dirs["15M"]) lv.push([EN ? "A 15-min close " + (R.dirs["15M"] > 0 ? "below here turns it down" : "above here turns it up") : "15 分钟收盘" + (R.dirs["15M"] > 0 ? "跌破这里转向下" : "站上这里转向上"), t15]);
    lv.sort(function (a, b) { return b[1] - a[1]; });
    var ul = h("ul", { class: "sh-lv" }), nowDone = false;
    lv.forEach(function (x) {
      if (!nowDone && px !== null && x[1] < px) { nowDone = true; ul.appendChild(h("li", { class: "now" }, [h("b", { class: "mono", text: fmt(px, 1) }), h("span", { text: tx("现价", "Price now") }), h("span")])); }
      ul.appendChild(h("li", { class: px !== null && x[1] >= px ? "res" : "sup" }, [h("b", { class: "mono", text: fmt(x[1], 1) }), h("span", { text: x[0] }), h("span", { class: "dd mono", text: dist(x[1]) })]));
    });
    if (!nowDone && px !== null) ul.appendChild(h("li", { class: "now" }, [h("b", { class: "mono", text: fmt(px, 1) }), h("span", { text: tx("现价", "Price now") }), h("span")]));
    var cols = h("div", { class: "sh-cols" }), left = h("div"); cols.appendChild(left); box.appendChild(cols);
    left.appendChild(h("div", { class: "sh-sub", text: tx("今天要看的价位", "Levels to watch today") })); left.appendChild(ul);
    left.appendChild(h("p", { class: "sh-tf", text: EN ? "1-hour " + way(R.dirs["1H"]) + " (RSI " + (num(H1.rsi) !== null ? Math.round(H1.rsi) : "—") + "), 15-min " + way(R.dirs["15M"]) + " (RSI " + (num(((E.tfs || {})["15M"] || {}).rsi) !== null ? Math.round(E.tfs["15M"].rsi) : "—") + "). The Asian session is the trading day's first 8 hours (" + sgt(asiaA * 1000, "t") + "–" + sgt(asiaB * 1000, "t") + " SGT)." : "1 小时" + way(R.dirs["1H"]) + "（RSI " + (num(H1.rsi) !== null ? Math.round(H1.rsi) : "—") + "）、15 分钟" + way(R.dirs["15M"]) + "（RSI " + (num(((E.tfs || {})["15M"] || {}).rsi) !== null ? Math.round(E.tfs["15M"].rsi) : "—") + "）。亚洲盘按交易日开盘后 8 小时算（" + sgt(asiaA * 1000, "t") + "–" + sgt(asiaB * 1000, "t") + " SGT）。" }));
    // 3. the reference setup: yesterday's high or low taken out, with the daily and 4-hour trend
    var ref = h("div", { class: "sh-ref" + (want ? "" : " off") }), lines = [], atr = num(H1.atr), Rd = atr ? 1.5 * atr : null;
    var first = null;
    if (pdh !== null && pdl !== null) {
      for (var i = 0; i < today.length; i++) { var k = today[i], t = k[0] / 1000; if (t < asiaA || t >= lastNew) continue; var up = k[2] > pdh, dn = k[3] < pdl; if (up || dn) { first = { dir: up && dn ? 0 : up ? 1 : -1, t: k[6] + 1, i: i }; break; } }
      if (!first && open && px !== null && nowS >= asiaA && nowS < lastNew) { if (px > pdh) first = { dir: 1, t: Date.now(), live: true }; else if (px < pdl) first = { dir: -1, t: Date.now(), live: true }; }
    }
    var head = tx("昨日高低点突破（顺日线和 4 小时）", "Yesterday's high/low break (with the daily and 4-hour)");
    if (!want) lines.push(EN ? "Daily " + way(dD) + ", 4-hour " + way(d4) + ": not agreeing, so this rule has no short-term direction today." : "日线" + way(dD) + "、4 小时" + way(d4) + "，不一致：按这条规则今天没有短线方向。");
    else if (!Rd) lines.push(tx("暂时算不出小时波幅。", "The 1-hour ATR cannot be worked out yet."));
    else {
      var lvl = want > 0 ? pdh : pdl, other = want > 0 ? pdl : pdh, act = want > 0 ? tx("做多", "long") : tx("做空", "short"), cross = want > 0 ? tx("突破", "breaks above") : tx("跌破", "breaks below");
      var e = lvl, st = e - want * Rd, tg = e + want * 2 * Rd, plan = EN ? "entry " + fmt(e, 1) + ", stop " + fmt(st, 1) + " (1.5 × the 1-hour ATR, " + fmt(Rd, 1) + "), target " + fmt(tg, 1) + " (2R), out by " + sgt(outAt * 1000, "t") + " SGT. " : "入场 " + fmt(e, 1) + "，止损 " + fmt(st, 1) + "（1.5 倍小时波幅，" + fmt(Rd, 1) + "），目标 " + fmt(tg, 1) + "（2R），" + sgt(outAt * 1000, "t") + " SGT 前离场。";
      if (!open && !today.length) lines.push(EN ? "Market closed. Next trading day: daily and 4-hour both " + way(want) + "; if after the open price first " + cross + " yesterday's " + (want > 0 ? "high " : "low ") + fmt(lvl, 1) + ", that is the short-term " + act + " reference: " + plan : "休市中。下个交易日：日线和 4 小时都" + way(want) + "，开盘后先" + cross + "昨日" + (want > 0 ? "高点 " : "低点 ") + fmt(lvl, 1) + " 就是短线" + act + "参考：" + plan);
      else if (!first && nowS >= lastNew) lines.push(EN ? "Not triggered today, and past the time for new trades (none in the last 2 hours before the exit)." : "今天没有触发，已过开新单的时段（离场前 2 小时不再开新单）。");
      else if (!first) lines.push(EN ? "Wait: price " + cross + " yesterday's " + (want > 0 ? "high " : "low ") + fmt(lvl, 1) + " (" + (dist(lvl) || "—") + ") → short-term " + act + " reference: " + plan + "If it first " + (want > 0 ? "breaks below yesterday's low " : "breaks above yesterday's high ") + fmt(other, 1) + ", no trade today." : "等：价格" + cross + "昨日" + (want > 0 ? "高点 " : "低点 ") + fmt(lvl, 1) + "（" + (dist(lvl) || "—") + "）→ 短线" + act + "参考：" + plan + "如果先" + (want > 0 ? "跌破昨日低点 " : "突破昨日高点 ") + fmt(other, 1) + "，今天就不做。");
      else if (first.dir !== want) lines.push(EN ? "Today it first " + (first.dir > 0 ? "broke yesterday's high" : first.dir < 0 ? "broke yesterday's low" : "touched both sides") + " (" + sgt(first.t, "t") + "), against the daily and 4-hour: by this rule, no trade today." : "今天先" + (first.dir > 0 ? "突破的是昨日高点" : first.dir < 0 ? "跌破的是昨日低点" : "两边都碰了") + "（" + sgt(first.t, "t") + "），和日线、4 小时的方向不符：按这条规则今天不做。");
      else {
        // follow the reference trade through the candles since it triggered, then the live price
        var res = null, after = first.live ? [] : today.slice(first.i + (first.live ? 0 : 1));
        after.forEach(function (k) { if (res) return; if (want > 0 ? k[3] <= st : k[2] >= st) res = "stop"; else if (want > 0 ? k[2] >= tg : k[3] <= tg) res = "target"; });
        if (!res && px !== null) { if ((px - st) * want <= 0) res = "stop"; else if ((px - tg) * want >= 0) res = "target"; }
        var nowR = px !== null ? (px - e) * want / Rd : null;
        lines.push(EN ? (first.live ? "Just now" : "At " + sgt(first.t, "t") + " SGT") + " price " + cross + " yesterday's " + (want > 0 ? "high" : "low") + ": the short-term " + act + " reference has triggered: " + plan +
            (res === "stop" ? "It has since hit the stop (−1R)." : res === "target" ? "It has since reached the target (+2R)." : nowOut(outAt) ? "Exit time has come." : nowR !== null ? "Now " + (nowR >= 0 ? "+" : "−") + Math.abs(nowR).toFixed(2) + "R." : "")
          : (first.live ? "刚刚" : sgt(first.t, "t") + " SGT ") + cross + "昨日" + (want > 0 ? "高点" : "低点") + "，短线" + act + "参考已触发：" + plan +
          (res === "stop" ? "之后已经碰到止损（−1R）。" : res === "target" ? "之后已经到目标（+2R）。" : nowOut(outAt) ? "已到离场时间。" : nowR !== null ? "现在 " + (nowR >= 0 ? "+" : "−") + Math.abs(nowR).toFixed(2) + "R。" : ""));
      }
      if (R.dir && R.dir === want) lines.push(R.full ? (EN ? "Same direction as the main signal, which says «Go " + (R.dir > 0 ? "long" : "short") + " with the trend»." : "和主信号同方向：主信号是「" + (R.dir > 0 ? "可以顺势做多" : "可以顺势做空") + "」。") : tx("和三个大周期同方向；主信号还在等小周期。", "Same direction as the three big trends; the main signal is still waiting for the small timeframes."));
      else if (!R.dir) lines.push(tx("周线和日线、4 小时不一致，主结论是观望：短线单只是日内的，不要拿过夜。", "The weekly does not agree with the daily and 4-hour, so the main answer is wait: a short-term trade is intraday only; do not hold it overnight."));
    }
    ref.appendChild(h("div", { class: "sh-rh" }, [h("b", { text: tx("短线参考 · ", "Short-term reference · ") + head }), h("span", { class: "chip neut", text: tx("参考，不是信号 · 不提醒", "reference, not a signal · no alerts") })]));
    lines.forEach(function (x) { ref.appendChild(h("p", { text: x })); });
    var wd = P.words(); if (wd.shortText) ref.appendChild(h("p", { class: "sh-note", text: wd.shortText }));
    cols.appendChild(ref);
  }
  function nowOut(t) { return Date.now() / 1000 >= t; }
  function renderAll() { renderShort(); renderPos(); renderVerdict(); renderPatChart(); renderTfTabs(); renderMatrix(); renderCands(); renderLevels(); renderPlan(); drawChart(); fillTable(); renderPal(); }
  // ---------- 统计 (2026-11-30, owner: "more statistics chart and accurate details"): the page's own daily and hourly
  // candles described by assets/market-stats.js: returns by period, the 52-week range, volatility and ATR with their rank
  // in the year, drawdowns, the spread of daily moves, months, weekdays and hours of the day. Worked out again when a new
  // daily candle closes and each hour (the hour now is marked); reference only, never part of the rule.
  function renderStats() {
    var box = $("stats-body"); if (!box || !window.MStats || !S.feed) return;
    var K = S.feed.K || {}, D = K.D || [], key = S.feed.source + ":" + D.length + ":" + (D.length ? D[D.length - 1][0] : 0) + ":" + Math.floor(Date.now() / 3600000);
    if (S.statsKey === key) return; S.statsKey = key;
    var btc = M.id === "btc", st = MStats.compute(D, { annual: btc ? 365 : 252 });
    var src = btc ? tx("币安 BTC/USDT 的 UTC 日线", "Binance BTC/USDT, UTC days") : S.feed.source === "spot" ? tx("Dukascopy 现货金的经纪商日线（纽约 17:00 换日）", "Dukascopy spot gold, broker days rolling at 17:00 New York") : tx("备用数据 PAXG（已移到现货价位）", "the backup feed, PAXG moved onto spot");
    MStats.render(box, st, { dec: M.pxDec, cur: btc ? "$" : "", hourly: MStats.hourly(K["1H"], 90), src: src });
    var at = $("stats-at"); if (at && st) at.textContent = tx("日线到 ", "Daily to ") + st.date + tx(" · 参考，不是信号", " · reference, not a signal");
  }
  function refresh() {
    if (S.busy) return; S.busy = true; S.lastTry = Date.now(); document.body.classList.add("refreshing");
    XAU_TFS.forEach(function (c) { c.bars = CHART_BARS[c.tf]; });
    // The candles decide the answer; a quote only fine-tunes the live price. A slow quote service must not hold the
    // answer back (it did, for as long as it took to reply): after 1.5 s the answer goes out, and the quote joins when it comes.
    var quotes = Promise.all([fetchSpot(), num(S.raw) === null ? fetchTick() : null]), wait = new Promise(function (ok) { setTimeout(ok, 1500); });
    Promise.all([Feed.load(), Promise.race([quotes, wait])]).then(function (res) {
      quotes.then(function () { if (S.E) { calibrate(); setLive(); paintLive(); } }, function () {});
      var feed = res[0], E = runXauEngine(feed); if (!E || num(E.price) === null) throw new Error(tx("行情接口没有返回数据", "the price feed returned no data"));
      S.feed = feed; S.E = E; if (quietNow() && E.overall) E.overall.marketOpen = false; S.lastRun = Date.now(); S.lastQ = Math.floor((Date.now() - 25000) / 900000);
      calibrate(); setLive();
      // the finished minutes since the last quarter-hour: they complete the candle that is still forming, and stand
      // in for the price service when it has given no fresh quote
      S.tHi = S.tLo = null; if (feed.source !== "spot") S.mins = [];
      if (feed.source === "spot" && marketOpen()) Feed.minutes(20).then(function (rows) {
        S.mins = rows; var m = rows[rows.length - 1];
        minuteBasis(rows).then(function (b) { if (!b || Math.abs(b.gap) > 80) return; S.gap = Math.round(b.gap * 100) / 100; S.gapOk = true; S.basisAt = Date.now(); S.basisN = b.n; setLive(); paintLive(); });
        if (m && Date.now() - S.spotAt > 3 * 60000 && Date.now() - (m[0] + 60) * 1000 < 3 * 60000 && num(S.raw) !== null) { S.spot = m[4]; S.spotAt = Date.now(); calibrate(); }
        paintLive(); if (!busyUi()) drawChart();
      }).catch(function () {});
      if (!S.hadPlan) { S.hadPlan = true; var k0 = sysPlanNow(false); if (k0 && P.regime(E).full) { S.plan.side = k0.side; S.plan.entry = k0.entry; S.plan.stop = k0.stop; S.plan.tp1 = k0.tp1; S.plan.tp2 = null; touched(); syncInputs(); } }
      $("err").hidden = true; $("feed-warn").hidden = !feed.warn; $("feed-warn-t").textContent = feed.warn || "";
      renderAll(); setStamp(); palCheck(true); posCheck(); paintRadar(true); renderStats();
      renderProof(); trendCheck(E, feed.source); preResolve(E, feed.source); patCheck(E, feed.source); renderChanges();
      if (location.hash === "#ask" && !S.askJumped) { S.askJumped = true; setTimeout(function () { $("ask").scrollIntoView({ block: "start" }); $("ask-q").focus({ preventScroll: true }); }, 300); }   // arrived from another page's "问 Claude" link
    }).catch(function (e) {
      $("err").hidden = false; $("err-t").textContent = (e && e.message ? e.message : tx("网络异常", "network problem")) + tx("。", ". ") + (S.E ? tx("页面保留上一次的结果。", "The page keeps the last result.") : "");
    }).then(function () { S.busy = false; document.body.classList.remove("refreshing"); });
  }
  function tick() {
    if (!S.E || S.busy) return;
    var vis = document.visibilityState === "visible";
    if (!vis) { if (!streamOn() && (palArmed("touch") || alertsOn() || (S.pos && S.nopt.pos))) fetchTick().then(function () { palCheck(true); soonCheck(); preCheck(); posCheck(); }); return; }   // no stream: the alerts still follow the price
    Promise.all([streamOn() ? null : fetchTick(), marketOpen() ? fetchSpot() : null]).then(function () {
      calibrate(); checkVerdict(); setStamp(); palCheck(true); soonCheck(); preCheck(); posCheck(); paintRadar();
      if (vis) { renderVerdict(); if (!busyUi()) { renderLevels(); drawChart(); } }
    });
  }
  function loop() { tick(); setTimeout(loop, 30000); }

  // ---------- wiring ----------
  all("[data-cmode]").forEach(function (b) { b.addEventListener("click", function () { S.cmode = b.getAttribute("data-cmode"); LS.set("cmode", S.cmode); renderTfTabs(); drawChart(); }); });
  // Switching direction turns a plan that was right for the old direction round, so the stop and targets follow
  // instead of becoming errors. Prices that only make sense for the new direction are left as they are.
  all("[data-side]").forEach(function (b) { b.addEventListener("click", function () {
    var side = b.getAttribute("data-side"); if (side === S.plan.side) return;
    var was = currentSize(), m = P.mirror(S.plan, side); S.plan.side = side;
    if (was.valid && m.changed) { S.plan.stop = m.plan.stop; S.plan.tp1 = m.plan.tp1; S.plan.tp2 = m.plan.tp2; touched(); toast(EN ? "Switched to " + (side === "short" ? "short" : "long") + ": the stop and target flipped to the other side, same distance" : "已换成" + (side === "short" ? "做空" : "做多") + "：止损和目标翻到了另一边，距离不变"); }
    replan();
  }); });
  all("[data-pick]").forEach(function (b) { b.addEventListener("click", function () { var f = b.getAttribute("data-pick"); S.armed = S.armed === f ? null : f; renderArm(); if (S.armed) { var r = $("chart").getBoundingClientRect(); if (r.bottom < 120 || r.top > window.innerHeight - 120) $("chart").scrollIntoView({ behavior: "smooth", block: "center" }); } }); });
  FIELDS.forEach(function (f) { $("in-" + f).addEventListener("input", function () { var v = parseFloat(this.value); S.plan[f] = isFinite(v) ? v : null; touched(); persistPlan(); if (S.E) renderCands(); renderPlan(); drawChart(); }); });
  [["in-bal", "balance"], ["in-risk", "riskPct"], ["in-contract", "contract"], ["in-step", "lotStep"], ["in-spread", "spread"], ["in-lev", "leverage"]].forEach(function (m) {
    $(m[0]).addEventListener("input", function () { var v = parseFloat(this.value); S.acct[m[1]] = isFinite(v) && v >= 0 ? v : null; persistPlan(); renderPlan(); });
  });
  all("#riskq button").forEach(function (b) { b.addEventListener("click", function () { S.acct.riskPct = parseFloat(b.getAttribute("data-r")); persistPlan(); syncInputs(); renderPlan(); }); });
  all("#helpers button[data-h]").forEach(function (b) { b.addEventListener("click", function () { helper(b.getAttribute("data-h")); }); });
  all("#dtabs [data-tab]").forEach(function (b) { b.addEventListener("click", function () { showTab(b.getAttribute("data-tab")); }); });
  $("in-note").addEventListener("input", function () { S.plan.note = this.value; persistPlan(); });
  $("copy").addEventListener("click", function () { if (num(S.plan.entry) === null || num(S.plan.stop) === null) { toast(tx("先填入场价和止损价", "Fill in the entry and stop first")); return; } copyText(planAsText()); });
  $("save").addEventListener("click", function () {
    if (num(S.plan.entry) === null || num(S.plan.stop) === null) { toast(tx("先填入场价和止损价", "Fill in the entry and stop first")); return; }
    var sz = currentSize();
    S.saved.unshift({ side: S.plan.side, entry: S.plan.entry, stop: S.plan.stop, tp1: S.plan.tp1, tp2: S.plan.tp2, note: S.plan.note || "", lots: sz.lots, when: sgt(Date.now(), "full"), basis: basisName(), status: "计划中" });
    S.saved = S.saved.slice(0, 20); LS.set("saved", S.saved); renderSaved(); toast(tx("已保存，在下方「已保存」里", "Saved: see «Saved» below"));
  });
  $("reset").addEventListener("click", clearPlan);
  $("enter").addEventListener("click", enterPos);
  $("stale-clear").addEventListener("click", clearPlan);
  $("stale-new").addEventListener("click", function () { var c = sysPlanNow(false); if (c) loadCandidate(c, tx("按现在的行情重算", "Worked out again from the market now")); });
  $("retry").addEventListener("click", refresh);
  $("refresh-now").addEventListener("click", function () { refresh(); loadContext(); loadSnapshot(); loadProof(); loadNews(); loadOdds(); });
  $("ladder").addEventListener("mouseenter", function () { S.overLadder = true; }); $("ladder").addEventListener("mouseleave", function () { S.overLadder = false; });
  $("howto-b").addEventListener("click", function () { var o = $("howto").hidden; $("howto").hidden = !o; this.setAttribute("aria-expanded", String(o)); });
  $("howto-x").addEventListener("click", function () { $("howto").hidden = true; $("howto-b").setAttribute("aria-expanded", "false"); });
  $("tbl").addEventListener("toggle", fillTable);
  window.addEventListener("storage", function (e) { if (e.key === "pnl.v1") renderProof(); if (e.key === M.ls + "palerts") palChanged(); });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Escape") { closePop(); if (S.armed) { S.armed = null; renderArm(); } } });
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible" && Date.now() - S.lastRun > 5 * 60000) refresh(); });
  var rz; window.addEventListener("resize", function () { clearTimeout(rz); closePop(); rz = setTimeout(function () { if (S.E) drawChart(); }, 150); });

  var gl = $("gloss"); Object.keys(GLOSS).forEach(function (k) { gl.appendChild(h("div", null, [h("b", { text: GLOSS[k][0] }), h("span", { text: GLOSS[k][1] })])); });
  // ---------- everything about alerts behind one button ----------
  // Owner, 2026-11-18: "can make the alert related into one popup page? like one button for user to click and view so
  // that will not make the page so confuse and need scroll down", then "fir all not only gold". The 🔔 in the navbar
  // (assets/site.js, the same on every page) opens this page's popup (AlertKit.popup) with three tabs: what to be told
  // about (#v-alert), the price alerts (#v-palert) and the record of alerts sent (#al-log). The bell shows a green dot when
  // this page's alerts are on and a red number of alerts not yet seen; a click on a notification opens the record at that
  // alert. The page also says every minute that it is open and checking, which the home page's alerts card shows.
  var POP = null;
  // ---------- what the next signal still needs: the top of the alerts popup (owner, 2026-11-28: "more ez to see") ----------
  // The five trends as chips, which way the next signal would be, and each close still missing: the price it has to
  // close beyond, how far the price is from it, and when that candle closes. Prices are the engine's turning closes on
  // the last closed candles (the small timeframes' move with every new candle). Reference: the rule decides on closes.
  var RADAR = h("div", { class: "al-rd", id: "al-radar", "aria-live": "polite" }), rdAt = 0;
  function radarDir(R, E) {
    if (R.dir) return R.dir;
    var score = function (d) { var miss = P.TF_ORDER.filter(function (tf) { return R.dirs[tf] !== d; }); return miss.filter(function (tf) { return tf === "W" || tf === "D" || tf === "4H"; }).length * 10 + miss.length; };
    var up = score(1), dn = score(-1); return up < dn ? 1 : dn < up ? -1 : R.lean || -1;
  }
  function paintRadar(force) {
    if (!POP || (!force && !POP.dlg.open)) return;
    if (!force && Date.now() - rdAt < 1000) return; rdAt = Date.now();
    clear(RADAR);
    var obs = P.words().observe, head = h("div", { class: "al-rd-h" }, [h("b", { text: tx("📡 下一个信号还差什么", "📡 What the next signal needs") + (obs ? tx("（仅观察）", " (watch only)") : "") })]);
    RADAR.appendChild(head);
    if (!S.E) { RADAR.appendChild(h("p", { class: "al-rd-s", text: tx("正在读 K 线…", "Reading the candles…") })); return; }
    var E = S.E, R = P.regime(E), open = marketOpen(), px = open && num(S.live) !== null ? S.live : E.price, dir = radarDir(R, E), buy = dir > 0, sideW = buy ? tx("买入", "buy") : tx("卖出", "sell");
    head.appendChild(h("span", { class: "al-rd-px", text: (open ? tx("现价 ", "Price ") : tx("收盘价 ", "Last close ")) + f1(px) }));
    RADAR.appendChild(h("div", { class: "al-rd-cs" }, P.TF_ORDER.map(function (tf) {
      var d = R.dirs[tf]; return h("span", { class: "al-rd-c " + (d === dir ? (buy ? "up" : "dn") : "no"), title: P.TF_ZH[tf], text: tf + " " + (d > 0 ? "↑" : d < 0 ? "↓" : "–") });
    })));
    var miss = P.TF_ORDER.filter(function (tf) { return R.dirs[tf] !== dir; });
    var lead = R.full ? (EN ? "All five point " + (buy ? "up" : "down") + ": the rule's " + sideW + " signal is on. The plan is on the page under the answer card." : "五个周期都" + (buy ? "向上" : "向下") + "：规则的" + sideW + "信号正在生效。计划就在页面最上面的结论卡里。")
      : R.dir ? (EN ? "The big three point " + (buy ? "up" : "down") + ", so the next signal would be a " + sideW + ". Still missing " + miss.length + (miss.length > 1 ? " closes:" : " close:") : "大方向" + (buy ? "向上" : "向下") + "，下一个信号会是" + sideW + "。还差 " + miss.length + " 个收盘：")
      : (EN ? "The weekly, daily and 4-hour do not agree yet. The nearer signal is a " + sideW + "; it still needs " + miss.length + " closes:" : "周线、日线、4 小时还不同向。离得近的信号是" + sideW + "，还差 " + miss.length + " 个收盘：");
    RADAR.appendChild(h("p", { class: "al-rd-s", text: lead }));
    if (miss.length) {
      var ul = h("ul", { class: "al-rd-l" });
      miss.forEach(function (tf) {
        var lv = P.flipLevel(E, tf, dir), ca = closeAt(tf), gap = lv === null ? null : (px - lv) * dir;
        ul.appendChild(h("li", null, [h("b", { text: EN ? P.TF_ZH[tf] + " close " + (buy ? "above " : "below ") + (lv === null ? "—" : f1(lv)) : P.TF_ZH[tf] + "收盘" + (buy ? "站上 " : "跌破 ") + (lv === null ? "—" : f1(lv)) }),
          gap === null ? null : h("span", { class: "al-rd-g" + (gap > 0 ? " ok" : ""), text: gap > 0 ? tx("✓ 现价已在这边", "✓ price already there") : tx("差 ", "") + "$" + fmt(-gap, 1) + tx("", " to go") }),
          h("span", { class: "al-rd-t", text: (EN ? "closes " + ca.t + (open ? ", " + (ca.end - Date.now() < 60000 ? "under a minute" : "in " + left(ca.end - Date.now())) : "") : ca.t + " 收盘" + (open ? "，" + (ca.end - Date.now() < 60000 ? "不到 1 分钟" : "还有 " + left(ca.end - Date.now())) : "")) })]));
      });
      RADAR.appendChild(ul);
    }
    var sn = open ? P.soonNeed(E, px) : null;
    if (sn && sn.dir === dir) {
      var end = (Feed.bucket(Date.now() / 1000, sn.tf) + TF_SEC[sn.tf]) * 1000;
      RADAR.appendChild(h("p", { class: "al-rd-hot", text: (EN ? "⏳ Price is already past every close still needed: if it is still there at the " + closeAt(sn.tf).t + " " + P.TF_ZH[sn.tf] + " close, that is the signal. Not a signal before the close." : "⏳ 现价已经过了所有还差的价位：" + closeAt(sn.tf).t + " " + P.TF_ZH[sn.tf] + "收盘时还在，就是信号。收盘前还不是信号。") + (sn.tf !== "15M" && end - Date.now() <= 15 * 60000 ? (EN ? " " : "") + hsLine(sn.tf) : "") }));
    }
    RADAR.appendChild(h("p", { class: "al-rd-n", text: (open ? "" : tx("休市中，", "Market closed; opens ") + (EN ? openWords() + ". " : openWords() + "开盘。")) + tx("价位按最近收好的 K 线算，小周期的价位每根新 K 线后会变。参考，不是信号：规则只按收盘算。", "Prices come from the last closed candles; the small timeframes' prices change with each new candle. Reference, not a signal: the rule goes by closes.") }));
  }
  setInterval(function () { paintRadar(); }, 15000);
  function setupPopup() {
    var home = $("al-home");
    if (!AK || !AK.popup) { if (home) home.hidden = false; return; }               // without the alert file the panels stay on the page
    var log = h("div", { class: "al-log", id: "al-log" });
    POP = AK.popup({ id: "al-dlg", title: tx("🔔 提醒", "🔔 Alerts") + " · " + M.name, markets: [M.id], head: RADAR, tabs: [
      { id: "set", label: tx("提醒设置", "Settings"), el: $("v-alert") },
      { id: "price", label: tx("价格提醒", "Price alerts"), el: $("v-palert") },
      { id: "log", label: tx("提醒记录", "Record"), el: log }] });
    if (home && home.parentNode) home.parentNode.removeChild(home);
    AK.view(log, { markets: [M.id] });
    window.AlertPopup = { open: function (tab) { ensureAudio(); askPermission(); paintRadar(true); POP.open(tab || (AK.unread([M.id]) ? "log" : null)); }, state: function () { return { on: alertsOn() && (STRONG || !S.nopt.strong), n: AK.unread([M.id]) }; } };
    AK.onOpen(function () { paintRadar(true); POP.open("log"); });
    AK.onChange(paintAlBtn); paintAlBtn(); setInterval(paintAlBtn, 60000);
  }
  // the navbar's bell (assets/site.js) and the record tab's count follow the switch, the price alerts and the record
  function paintAlBtn() {
    if (!AK || !AK.unread) return;
    if (POP) POP.badge("log", AK.unread([M.id]));
    try { document.dispatchEvent(new CustomEvent("alerts:change")); } catch (e) {}
  }
  function beat() { if (AK) AK.watching(M.id, { on: alertsOn() && (STRONG || !S.nopt.strong), perm: NOTE_OK ? Notification.permission : "none", own: palList().filter(function (a) { return !a.at; }).length }); }
  syncInputs(); renderArm(); renderPlan(); renderSaved(); renderSessions(); renderProof(); renderPos(); showTab(S.tab); renderAlert(); setupPopup(); beat(); setInterval(beat, 60000);
  refresh(); loadContext(); loadSnapshot(); loadProof(); loadNews(); loadOdds();
  connectStream(); setTimeout(loop, 30000);
  // The answer can only change when a 15-minute candle closes: recompute just after each quarter hour. The feed
  // needs a few seconds to publish the candle; if it is not there yet, look again a minute later, three times at
  // most. Nothing is fetched in between, so an open tab asks the price feed for candles about 16 times an hour.
  var qSeen = null, qTries = 0;
  setInterval(function () {
    if (document.visibilityState !== "visible" && !alertsOn() && !palArmed("close") && !(S.pos && S.nopt.pos)) return;   // a hidden tab keeps checking only for the reminders
    var now = Date.now(), q = Math.floor((now - 25000) / 900000);
    if (now - S.lastTry < 55000) return;
    if (q !== qSeen) { qSeen = q; qTries = 0; if (q !== S.lastQ) { refresh(); return; } }
    var K = S.feed && S.feed.K["15M"], have = K && K.length ? K[K.length - 1][6] + 1 : 0;
    if (q !== S.lastQ || (marketOpen() && have < q * 900000)) { if (qTries < 3) { qTries++; refresh(); } }
  }, 20000);
  document.addEventListener("market:words", function () { if (S.E) { renderVerdict(); renderPlan(); renderLevels(); renderShort(); } });   // btc.html: its replay's words arrived
  setInterval(function () { renderSessions(); renderPlan(); if (S.E) renderVerdict(); if (S.rec && S.tab === "proof") renderProof(); }, 60000);
})();

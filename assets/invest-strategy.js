/* Investment Office: the free, code-only Strategist brief and signals (no AI). Rules: .claude/team/review/invest-strategist-rules.md
   (Market Strategist, 2026-12-12) with the owner's decisions of 2026-12-12: short signals for gold and crypto only, labelled
   "only if your platform allows shorting"; risk 1% (0.5% at low confidence), capped at 2% in code.
   Pure: no DOM, no network. The gold page's indicator and pattern code is passed in (assets/xau-engine.js: xRsi, xAtr, xIsPH,
   xIsPL, xPatterns), so both use one definition. Used by scripts/invest/strategist-core.js and the tests.
   Bars: [{ d: 'YYYY-MM-DD', o, h, l, c, v }] oldest first, completed sessions only. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.InvestStrategy = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var NEED = 220, N_TIME = { S2: 40, S1: 20, S3: 20 };
  // P1 (signals review F1): the bars are raw closes (back-fill and Finnhub), so a share split or consolidation inside the
  // window reads as a crash or a breakout. The figures module's own split test (R6 v3, F.splitRatio) finds it. Stocks only
  // (US, SG, MY), as R6 v3 itself (CR 2026-12-29 T1): coins and gold never split, and their real ±50% days (DOGE 2021-04-16,
  // XRP, SOL) are moves the tested S2 rule must see.
  var FIG = (function () { try { return typeof module === 'object' && module.exports ? require('./invest-figures.js') : (typeof self !== 'undefined' ? self.InvestFigures : null); } catch (e) { return null; } })();
  var SPLIT_MARKETS = { US: 1, SG: 1, MY: 1 };
  function splitJump(bars, from, market) {
    if (!FIG || !FIG.splitRatio || !SPLIT_MARKETS[market]) return null;
    for (var k = Math.max(1, from); k < bars.length; k++) {
      var r = null; try { r = FIG.splitRatio(String(bars[k].c), String(bars[k - 1].c)); } catch (e) { r = null; }
      if (r) return { d: bars[k].d, ratio: r };
    }
    return null;
  }
  // P2 (signals review F2): Watch markets and gold never get trade-like words (W1–W4, W6, exactly as written there)
  var WATCH_NONE = 'No signal: this market is Watch only (S2 has no proven edge here). Breakout level to watch: a close above ';
  var ADD_NO_SIGNAL = 'If you add, use your own plan and a stop (this market has no tested signal)';
  var LABELS = ['For your own decisions; not financial advice. Markets can move against any signal.',
    'Rule-based brief made by code (no AI). Nothing trades automatically: you decide and place any order.'];
  var SHORT_NOTE = 'only if your platform allows shorting';
  var FORBIDDEN = ['buy now', 'sell now', 'must buy', 'must sell', 'guaranteed', 'sure win', 'risk-free'];
  var RELIABILITY = 'Reliability: in our gold replay, patterns traded alone averaged +0.01R (1-hour, 2,637) and -0.015R (4-hour, 487): no edge (data/xau-backtest.json). Teaching only.';
  // §2 back-test (2026-12-12), S2 at 2R and 3R: n, hit %, average R and its 95% half-width
  var TESTED = {
    gold: { group: 'Gold', from: '2010-11', to: '2026-10', n: 113, hit2: 37, avg2: 0.25, ci2: 0.26, hit3: 27, avg3: 0.39, ci3: 0.32 },
    btc: { group: 'BTC', from: '2018-03', to: '2026-10', n: 75, hit2: 43, avg2: 0.46, ci2: 0.32, hit3: 32, avg3: 0.70, ci3: 0.40 },
    coins: { group: '7 coins', from: '2018-03', to: '2026-10', n: 486, hit2: 35, avg2: 0.19, ci2: 0.12, hit3: 24, avg3: 0.29, ci3: 0.15 },
    us_index: { group: 'US index x4 (long)', from: '2017-09', to: '2026-11', n: 185, hit2: 29, avg2: 0.19, ci2: 0.20, hit3: 15, avg3: 0.26, ci3: 0.23 },
  };
  var NO_EDGE = { S1: { gold: [87, 0.09], btc: [72, -0.10], coins: [453, 0.04], us_index: [198, 0.10] }, S3: { gold: [65, -0.17], btc: [50, 0.12], coins: [314, -0.05], us_index: [121, 0.09] } };
  var COINS = ['ETH', 'BNB', 'LTC', 'XRP', 'ADA', 'DOGE', 'SOL'];
  var GRADES = ['none', 'low', 'medium', 'high'];
  // The grade from the table (a constant rule, re-run each quarter): high n>=100 and both lower bounds > 0; medium n>=50 and one;
  // a tested market without that is 'none' (no edge: never a signal, no-trade reason 4); 'low' is only for an untested market.
  function gradeOf(t) {
    if (!t) return 'low';
    var b2 = t.avg2 - t.ci2 > 0, b3 = t.avg3 - t.ci3 > 0;
    return t.n >= 100 && b2 && b3 ? 'high' : t.n >= 50 && (b2 || b3) ? 'medium' : 'none';
  }
  function groupOf(market, symbol, benchmark) {
    if (market === 'GOLD') return 'gold';
    if (market === 'CRYPTO') return symbol === 'BTC' ? 'btc' : COINS.indexOf(symbol) >= 0 ? 'coins' : 'new_coin';
    if (market === 'US') return benchmark ? 'us_index' : 'us_stock';
    return market.toLowerCase();       // sg, my: untested
  }
  var canShort = function (market) { return market === 'GOLD' || market === 'CRYPTO'; };
  // The owner's settings per market (data/invest-markets.json, passed in each instrument):
  // - shorts: off unless set to true (shorts showed no edge of their own); even then only where canShort allows.
  // - holdingType: 'cash' or 'financed'. Unset: gold is financed (until the owner says how gold is held), the rest cash.
  //   Financed gold has no edge (§2 financing table at 5% a year).
  // Signal or Watch (CEO ruling 2026-12-15, review/invest-alerts.md §5): the ONLY Signal is an S2 long on the 7 tested coins
  // bought spot (holdingType cash). Every other S2 today (BTC, other coins, coins via perpetuals, the US index, single US
  // stocks, SG, MY, any short) is Watch: a line saying "no proven edge", with no trade levels. Gold (traded leveraged,
  // owner) shows GOLD_LINE instead.
  function settingsOf(inst) {
    var v = inst.holdingType != null ? inst.holdingType : inst.holding, h = v === 'cash' || v === 'financed' ? v : inst.market === 'GOLD' ? 'financed' : 'cash';
    return { shorts: inst.shorts === true && canShort(inst.market), holdingType: h };
  }
  var NO_EDGE_FINANCED = { gold: true };
  // The long/short split (rules §2 "By direction", at 3R) was made after seeing the results, so it may lower a grade, never
  // raise it (Accountant Q5): grade = the lower of the pooled grade and the long-only grade. The 2R long-only figures are not
  // published, so each cap is the Accountant's ruling on these figures; re-run each quarter. US index: long only already.
  var LONG_ONLY = { gold: { n: 71, avg3: 0.56, lo3: 0.12, cap: 'medium' }, btc: { n: 46, avg3: 0.90, lo3: 0.36, cap: 'none' }, coins: { n: 274, avg3: 0.46, lo3: 0.24, cap: 'high' } };
  // The grade a long S2 signal gets: 'low' untested; 'none' (never a signal) when gold is held financed or the table has no edge.
  function gradeFor(grp, holdingType) {
    var t = TESTED[grp];
    if (!t) return 'low';
    if (NO_EDGE_FINANCED[grp] && holdingType === 'financed') return 'none';
    var g = gradeOf(t), c = LONG_ONLY[grp] ? LONG_ONLY[grp].cap : g;
    return GRADES[Math.min(GRADES.indexOf(g), GRADES.indexOf(c))];
  }
  var GOLD_LINE = 'Gold: trend facts only; no signal rule passed testing for how you trade gold.';
  var SIGNAL_GROUPS = { coins: true };
  // a Watch fact: what was seen and why it isn't a Signal; never an entry, stop, target or risk
  function watchLine(dir, grp, set) {
    var lo = LONG_ONLY[grp], tn = TESTED[grp], why = dir !== 'LONG' ? '' : SIGNAL_GROUPS[grp] && set.holdingType !== 'cash' ? ' when bought through perpetuals or margin'
      : tn && lo && lo.n < 50 ? ' here (' + lo.n + ' long trades tested, under 50)' : tn ? ' here' : ' here (not tested on this market)';
    return 'Watch: S2 ' + (dir === 'LONG' ? 'breakout above the 20-day high' : 'breakdown below the 20-day low') + '; no proven edge' + (why || ' here') + ', so no signal.';
  }
  function riskPct(grade) { return Math.min(2, grade === 'low' ? 0.5 : 1.0); }   // owner: 1%, 0.5% at low; code cap 2%

  function create(E, opt) {
    opt = opt || {};
    var fmt = opt.fmt || function (x) { return x == null || !isFinite(x) ? '-' : (Math.abs(x) >= 1000 ? x.toFixed(2) : Math.abs(x) >= 1 ? x.toFixed(2) : x.toFixed(4)).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
    var pct = function (x, dp) { return x == null || !isFinite(x) ? '-' : (x >= 0 ? '+' : '') + (x * 100).toFixed(dp == null ? 1 : dp) + '%'; };
    var r1 = function (x) { return Math.round(x * 10) / 10; };

    // ---------------------------------------------------------------- §0 indicators on bars (index-aligned arrays)
    function ind(bars) {
      var c = bars.map(function (b) { return b.c; }), h = bars.map(function (b) { return b.h; }), l = bars.map(function (b) { return b.l; });
      var sma = function (n) { var o = [], s = 0; for (var i = 0; i < c.length; i++) { s += c[i]; if (i >= n) s -= c[i - n]; o.push(i >= n - 1 ? s / n : null); } return o; };
      var atr = E.xAtr(h, l, c, 14);
      return { bars: bars, c: c, h: h, l: l, v: bars.map(function (b) { return b.v == null ? null : b.v; }), o: bars.map(function (b) { return b.o; }),
        s20: sma(20), s50: sma(50), s200: sma(200), rsi: E.xRsi(c, 14), atr: atr, atrp: atr.map(function (a, i) { return a / c[i]; }) };
    }
    function trendAt(I, i) {
      var C = I.c[i], a = I.s20[i], b = I.s50[i], d = I.s200[i];
      if (d == null) {                                    // under 200 bars: short-term only, never a signal
        if (a == null || b == null) return 'short-term: not enough data';
        return C > a && a > b ? 'short-term uptrend' : C < a && a < b ? 'short-term downtrend' : 'short-term mixed';
      }
      if (C > a && a > b && b > d) return 'strong uptrend';
      if (C > d && b > d) return 'uptrend';
      if (C < a && a < b && b < d) return 'strong downtrend';
      if (C < d && b < d) return 'downtrend';
      return 'mixed';
    }
    // RSI bands; an edge takes the higher band (70 -> stretched high, 60 -> strong, 40 -> neutral, 30 -> weak)
    function rsiBand(r) { return r == null ? 'n/a' : r >= 70 ? 'stretched high' : r >= 60 ? 'strong' : r >= 40 ? 'neutral' : r >= 30 ? 'weak' : 'stretched low'; }
    // Volatility: ATR%'s rank in its last 250 values = share of those values strictly below today's
    function volBand(I, i) {
      var w = I.atrp.slice(Math.max(0, i - 249), i + 1), x = I.atrp[i], below = w.filter(function (v) { return v < x; }).length, rk = below / w.length;
      return { rank: rk, band: rk < 0.25 ? 'low' : rk < 0.75 ? 'normal' : rk < 0.9 ? 'high' : 'very high' };
    }
    function hh(I, from, to) { var m = -Infinity; for (var k = Math.max(0, from); k <= to; k++) m = Math.max(m, I.h[k]); return m; }
    function ll(I, from, to) { var m = Infinity; for (var k = Math.max(0, from); k <= to; k++) m = Math.min(m, I.l[k]); return m; }
    // Levels: swing highs/lows (len 3) over 120 bars; the 2 nearest above/below; within 0.5 ATR merge; 52-week fallback
    function levels(I, i) {
      var A = I.atr[i], C = I.c[i], hs = [], ls = [];
      for (var j = Math.max(3, i - 119); j <= i - 3; j++) { if (E.xIsPH(I.h, j, 3)) hs.push(I.h[j]); if (E.xIsPL(I.l, j, 3)) ls.push(I.l[j]); }
      var pick = function (arr, above) {
        var cand = arr.filter(function (p) { return above ? p > C : p < C; }).sort(function (a, b) { return above ? a - b : b - a; }), out = [];
        cand.forEach(function (p) { if (out.length < 2 && out.every(function (q) { return Math.abs(q - p) > 0.5 * A; })) out.push(p); });
        return out;
      };
      var res = pick(hs, true), sup = pick(ls, false);
      if (!res.length) { var y = hh(I, i - 251, i); if (y > C) res = [y]; }
      if (!sup.length) { var z = ll(I, i - 251, i); if (z < C) sup = [z]; }
      var H = I.h[i], L = I.l[i], P = (H + L + C) / 3;
      return { res: res, sup: sup, P: P, R1: 2 * P - L, S1: 2 * P - H, hh20: hh(I, i - 19, i), ll20: ll(I, i - 19, i) };
    }

    // ---------------------------------------------------------------- §2 S2: triggers, and every signal re-run from the bars
    function s2At(I, i, market, shorts) {
      if (i < NEED - 1 || I.s200[i] == null) return null;
      var C = I.c[i], up = hh(I, i - 20, i - 1), dn = ll(I, i - 20, i - 1), dir = C > up && C > I.s200[i] ? 'LONG' : C < dn && C < I.s200[i] ? 'SHORT' : null;
      if (!dir) return null;
      var vol = null;
      if (I.v[i] != null && I.v.slice(i - 20, i).every(function (x) { return x != null; })) { var m = I.v.slice(i - 20, i).reduce(function (s, x) { return s + x; }, 0) / 20; vol = I.v[i] >= 1.5 * m; }
      return { setup: 'S2', dir: dir, i: i, level: dir === 'LONG' ? up : dn, vol: vol, allowed: dir === 'LONG' || (shorts === true && canShort(market)) };
    }
    // Every S2 signal on these bars, followed bar by bar: fill at the next open inside the zone (else missed), stop and
    // targets move with the fill, a bar touching stop and target counts as the stop, a gap past the stop exits at the open,
    // a time stop at the close of session N. One open signal per setup and symbol.
    function history(I, market, shorts) {
      var out = [], cur = null;
      for (var i = NEED - 1; i < I.c.length; i++) {
        if (cur && cur.state === 'open') step(cur, I, i);
        if (cur && cur.state === 'open') continue;
        var t = s2At(I, i, market, shorts);
        if (t && t.allowed) {
          var A = I.atr[i], E0 = I.c[i], s = t.dir === 'LONG' ? 1 : -1;
          cur = { setup: 'S2', dir: t.dir, i: i, date: I.bars[i].d, E: E0, A: A, zone: [E0 - 0.5 * A, E0 + 0.5 * A], stop: E0 - s * 2 * A, t1: E0 + s * 4 * A, t2: E0 + s * 6 * A,
            vol: t.vol, level: t.level, state: 'open', filled: false, t1Hit: false, status: 'new' };
          out.push(cur);
        }
      }
      return out;
    }
    function step(sg, I, j) {
      var s = sg.dir === 'LONG' ? 1 : -1, O = I.o[j], H = I.h[j], L = I.l[j];
      if (!sg.filled) {
        if (j !== sg.i + 1) return;
        if (O < sg.zone[0] || O > sg.zone[1]) { sg.state = 'closed'; sg.status = 'missed: opened past the entry zone'; sg.exitDate = I.bars[j].d; return; }
        sg.filled = true; sg.fill = O; var d = O - sg.E; sg.stop += d; sg.t1 += d; sg.t2 += d; sg.status = 'filled at ' + fmt(O);
      }
      var lo = s > 0 ? L : -H, stopX = s * sg.stop, openX = s * O, hiX = s > 0 ? H : -L;
      if (j > sg.i + 1 && openX <= stopX) { sg.state = 'closed'; sg.status = 'stopped (gap past the stop) at ' + fmt(O); sg.exitDate = I.bars[j].d; return; }
      if (lo <= stopX) { sg.state = 'closed'; sg.status = 'stopped at ' + fmt(sg.stop); sg.exitDate = I.bars[j].d; return; }
      if (hiX >= s * sg.t2) { sg.state = 'closed'; sg.status = 'T2 reached'; sg.exitDate = I.bars[j].d; return; }
      if (hiX >= s * sg.t1) { sg.t1Hit = true; sg.status = 'T1 reached; running to T2'; }
      if (j >= sg.i + N_TIME.S2) { sg.state = 'closed'; sg.status = 'time stop at ' + fmt(I.c[j]); sg.exitDate = I.bars[j].d; }
    }
    // S1 and S3 (teaching lines only: no edge in testing)
    function s1At(I, i) { var a = I.s20[i], b = I.s50[i], d = I.s200[i]; return d != null && a > b && b > d && I.l[i] <= a && a < I.c[i]; }
    function s3At(I, i) { var d = I.s200[i], b = I.s50[i]; return d != null && I.c[i] > d && b > d && I.rsi[i - 1] < 40 && I.rsi[i] >= 40; }

    // ---------------------------------------------------------------- one instrument's brief (§1), signal and no-trade (§2)
    // inst: { market, symbol, name, bars, benchmark, data: { last, asOf (ms), source, delayMin, state: '' | 'DELAYED' | 'STALE' }, sessionsAhead(date, n) }
    function analyse(inst, now, newBar) {
      var bars = inst.bars || [], n = bars.length, out = { market: inst.market, symbol: inst.symbol, lines: [], signal: null, alsoSeen: [] };
      // data.before (C1): the price is from that earlier session's day; from a near-live source, today's first price is not in yet
      // (an end-of-day source has no price of today until after the close: it keeps its age)
      var notYet = inst.data && inst.data.before && !inst.data.eod;
      var dataLine = inst.data ? 'Data: ' + fmt(inst.data.last) + ' at ' + (inst.data.before ? inst.data.before + ' ' : '') + (inst.data.timeSgt || '') + ' (' + (notYet ? 'today\'s first price not in yet' : Math.max(0, Math.round((now - inst.data.asOf) / 60000)) + ' min old') + '; ' + inst.data.source + ', ' + inst.data.delay + ').' + (inst.data.state === 'DELAYED' ? ' Warning: the price is DELAYED.' : inst.data.state === 'STALE' ? ' Warning: the last bar is STALE.' : '') : 'Data: no price yet.';
      var stale = inst.data && (inst.data.state === 'DELAYED' || inst.data.state === 'STALE');   // no-trade 1 wins, whatever the bar count
      if (n < 60) { out.trend = 'not enough data'; out.lines = [(inst.name || inst.symbol) + ': not enough data.', dataLine, stale ? 'No trade: data not current.' : 'No trade: needs ' + NEED + ' bars, has ' + n + '.']; out.noTrade = stale ? 1 : 2; return out; }
      var name0 = inst.name || inst.symbol, sp = splitJump(bars, n - NEED, inst.market);
      if (sp) {   // P1: no trend view, no Watch or Signal, until the bars are adjusted
        out.trend = 'split in the bars'; out.split = sp; out.isSignal = false; out.noTrade = 8;
        out.lines = [name0 + ': No trend view: the daily closes jump like a share split or consolidation on ' + sp.d + ' (about ' + sp.ratio + '); the bars are not adjusted yet.', dataLine, 'No signal: no trend view until the bars are adjusted.'];
        return out;
      }
      var I = ind(bars), i = n - 1, C = I.c[i], A = I.atr[i], tr = trendAt(I, i), vb = volBand(I, i), lv = levels(I, i), name = inst.name || inst.symbol;
      out.trend = tr; out.rsi = r1(I.rsi[i]); out.rsiBand = rsiBand(I.rsi[i]); out.volBand = vb.band; out.levels = lv; out.atr = A; out.close = C; out.barDate = bars[i].d; out.sma = [I.s20[i], I.s50[i], I.s200[i]];
      var dev = I.s200[i] != null ? (C - I.s200[i]) / A : null;
      var L1 = name + ': ' + tr + '. Close ' + fmt(C) + ' on ' + bars[i].d + '; 20/50/200-day averages ' + fmt(I.s20[i]) + '/' + fmt(I.s50[i]) + '/' + fmt(I.s200[i]) +
        (dev == null ? '.' : '; ' + Math.abs(dev).toFixed(1) + ' ATR ' + (dev >= 0 ? 'above' : 'below') + ' the 200-day.');
      var L2 = 'Momentum: RSI14 ' + r1(I.rsi[i]) + ' (' + rsiBand(I.rsi[i]) + '); 20-day change ' + pct(C / I.c[i - 20] - 1) + '.';
      var L3 = 'Volatility: ATR14 ' + fmt(A) + ' (' + (I.atrp[i] * 100).toFixed(1) + '% of price), ' + vb.band + ' for the past year.';
      var L4 = 'Levels: resistance ' + (lv.res.map(fmt).join(', ') || 'none') + '; support ' + (lv.sup.map(fmt).join(', ') || 'none') + '; pivot ' + fmt(lv.P) + ' (R1 ' + fmt(lv.R1) + ', S1 ' + fmt(lv.S1) + '); 20-day range ' + fmt(lv.ll20) + '-' + fmt(lv.hh20) + '.';
      // line 5: since the last brief (the previous bar), re-run from the bars
      // the owner's settings and the grade a long S2 signal would get here ('none' = never a signal)
      var set = settingsOf(inst), grp = groupOf(inst.market, inst.symbol, inst.benchmark), grade0 = gradeFor(grp, set.holdingType),
        isSignal = !!SIGNAL_GROUPS[grp] && set.holdingType === 'cash' && grade0 !== 'none';
      var ev = [], p = i - 1, hist = history(I, inst.market, set.shorts);
      if (trendAt(I, p) !== tr) ev.push('trend ' + trendAt(I, p) + ' -> ' + tr);
      if (rsiBand(I.rsi[p]) !== rsiBand(I.rsi[i])) ev.push('RSI ' + rsiBand(I.rsi[p]) + ' -> ' + rsiBand(I.rsi[i]));
      [[I.s50, '50-day'], [I.s200, '200-day']].forEach(function (x) { if (x[0][p] != null && (I.c[p] - x[0][p]) * (C - x[0][i]) < 0) ev.push('closed ' + (C > x[0][i] ? 'above' : 'below') + ' the ' + x[1]); });
      if (I.h[i] > hh(I, i - 20, i - 1)) ev.push('new 20-day high'); if (I.l[i] < ll(I, i - 20, i - 1)) ev.push('new 20-day low');
      hist.forEach(function (s) {
        if (s.state !== 'open' && s.exitDate !== bars[i].d) return;
        ev.push(isSignal ? s.dir + ' ' + inst.symbol + ' (S2) from ' + s.date + ': ' + s.status : 'Watch breakout from ' + s.date + ': ' + (s.state === 'open' ? 'still running' : 'ended'));   // W4: no prices
      });
      var L5 = 'Since the last brief (' + bars[p].d + '): ' + pct(C / I.c[p] - 1, 2) + '; ' + (ev.length ? ev.join('; ') : 'unchanged') + '.';
      // line 7: a new S2 signal today, else the first matching no-trade reason
      var t = s2At(I, i, inst.market, set.shorts), todays = hist.filter(function (s) { return s.i === i; })[0], open = hist.filter(function (s) { return s.state === 'open' && s.i < i; })[0];
      var L7, nt = null;
      if (stale) nt = [1, 'data not current'];
      else if (n < NEED) nt = [2, 'needs ' + NEED + ' bars, has ' + n];
      else if (grp === 'gold') { nt = [4, null]; L7 = GOLD_LINE; }                                 // W2: gold, every brief (the us_open one too, no new bar): trend facts only
      else if (newBar === false) nt = [0, 'no new completed bar since the last brief; signals come with the next bar'];
      else if (todays && !(isSignal && todays.dir === 'LONG')) { nt = [4, null]; L7 = watchLine(todays.dir, grp, set); }   // Watch
      else if (todays) {
        var tested = TESTED[grp] || null, g = grade0, gradeWhy = tested ? 'tested on ' + tested.group + ': ' + tested.n + ' trades' : 'untested on ' + inst.market + '; S2 had an edge on other markets';
        if (todays.vol === false && g !== 'low') { g = GRADES[Math.max(1, GRADES.indexOf(g) - 1)]; gradeWhy += '; volume under 1.5x its 20-day mean (one grade lower)'; }
        var rp = riskPct(g), s = todays.dir === 'LONG' ? 1 : -1;
        out.signal = { symbol: inst.symbol, market: inst.market, setup: 'S2', direction: todays.dir, entry: C, entry_zone: todays.zone, stop: todays.stop, target: todays.t1, targets: [todays.t1, todays.t2],
          rr: 2, risk_pct: rp, risk_per_unit: 2 * A, atr14: A, time_stop_date: inst.sessionsAhead ? inst.sessionsAhead(bars[i].d, N_TIME.S2) : null, confidence: g, confidence_why: gradeWhy,
          reason: 'close ' + fmt(C) + ' ' + (s > 0 ? 'above the highest high' : 'below the lowest low') + ' of the last 20 sessions (' + fmt(todays.level) + '), ' + (s > 0 ? 'above' : 'below') + ' the 200-day',
          invalidation: (s > 0 ? 'a low at or below ' : 'a high at or above ') + fmt(todays.stop) + ' (early warning: a close back ' + (s > 0 ? 'below ' : 'above ') + fmt(todays.level) + ')',
          tested: tested ? { group: tested.group, from: tested.from, to: tested.to, n: tested.n, hit2: tested.hit2, avg2: tested.avg2, hit3: tested.hit3, avg3: tested.avg3 } : null,
          data: inst.data ? { as_of: new Date(inst.data.asOf).toISOString(), source: inst.data.source, delay_min: inst.data.delayMin, bar_date: bars[i].d } : { bar_date: bars[i].d },
          short_note: s < 0 ? SHORT_NOTE : null, label: LABELS[0], rank3: tested ? tested.avg3 : -1 };
        var sg = out.signal;
        L7 = 'Signal: ' + sg.direction + ' ' + inst.symbol + ' (S2)' + (s < 0 ? ' (' + SHORT_NOTE + ')' : '') + ': entry ' + fmt(C) + ' (' + fmt(sg.entry_zone[0]) + '-' + fmt(sg.entry_zone[1]) + '), stop ' + fmt(sg.stop) +
          ', T1 ' + fmt(sg.targets[0]) + ', T2 ' + fmt(sg.targets[1]) + ', risk ' + rp + '%, <=' + N_TIME.S2 + ' sessions. Confidence ' + g + ': ' + gradeWhy + '. Reason: ' + sg.reason + '. Wrong if ' + sg.invalidation + '.' +
          (tested ? ' Tested: ' + tested.n + ' trades ' + tested.from + ' to ' + tested.to + ', hit ' + tested.hit2 + '% at 2R, ' + (tested.avg3 >= 0 ? '+' : '') + tested.avg3 + 'R at 3R; past results don\'t promise future ones.' : '');
      } else if (t && !t.allowed) nt = [5, 'breakdown below the 20-day low; long signals only'];
      else if (s1At(I, i) || s3At(I, i)) { var su = s1At(I, i) ? 'S1' : 'S3', ne = NO_EDGE[su][grp]; nt = [4, su + ' ' + (su === 'S1' ? 'pullback to the 20-day' : 'RSI turn') + ' seen, but no edge in testing (' + (ne ? ne[0] + ', ' + (ne[1] >= 0 ? '+' : '') + ne[1] + 'R' : 'not tested on this market') + ')']; }
      else if (hist.some(function (x) { return x.i === i - 1 && /missed/.test(x.status); })) nt = [6, 'price past the entry zone; don\'t chase'];
      else if (open && !isSignal) { nt = [7, null]; L7 = 'No signal: a Watch breakout from ' + open.date + ' is still running (no trade levels).'; }   // W3
      else if (open) nt = [7, 'signal from ' + open.date + ' still open'];
      else if (!isSignal) { nt = [3, null]; L7 = WATCH_NONE + fmt(hh(I, i - 19, i)) + '.'; }   // W1
      else nt = [3, 'no setup; a long needs a close above ' + fmt(hh(I, i - 19, i))];
      if (nt) { out.noTrade = nt[0]; if (nt[1]) L7 = 'No trade: ' + nt[1] + '.'; }
      out.lines = [L1, L2, L3, L4, L5, dataLine, L7];
      out.history = hist; out.I = I; out.isSignal = isSignal;
      return out;
    }
    // At most 3 signals: by grade, the 3R average, market, symbol; the rest are "also seen"
    var MORDER = ['US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX'];
    function rank(sigs) {
      var s = sigs.slice().sort(function (a, b) { return GRADES.indexOf(b.confidence) - GRADES.indexOf(a.confidence) || b.rank3 - a.rank3 || MORDER.indexOf(a.market) - MORDER.indexOf(b.market) || (a.symbol < b.symbol ? -1 : 1); });
      return { top: s.slice(0, 3), also: s.slice(3) };
    }
    // Crypto breadth
    function breadth(results) { var k = results.filter(function (r) { return r.sma && r.sma[2] != null && r.close > r.sma[2]; }).length; return 'Breadth: ' + k + ' of ' + results.length + ' coins above their 200-day.'; }

    // ---------------------------------------------------------------- §3 pattern of the day (teaching, never a signal)
    function candle(I, i) {
      var O = I.o[i], H = I.h[i], L = I.l[i], C = I.c[i], A = I.atr[i], b = Math.abs(C - O), r = H - L, u = H - Math.max(O, C), w = Math.min(O, C) - L, out = [];
      var pb = Math.abs(I.c[i - 1] - I.o[i - 1]);
      if ((C - O) * (I.c[i - 1] - I.o[i - 1]) < 0 && Math.max(O, C) >= Math.max(I.o[i - 1], I.c[i - 1]) && Math.min(O, C) <= Math.min(I.o[i - 1], I.c[i - 1]) && b > pb && b >= 0.3 * A) out.push(C > O ? 'Bullish engulfing' : 'Bearish engulfing');
      if (w >= 2 * b && u <= 0.25 * r && r >= A && C < I.s20[i]) out.push('Hammer');
      if (u >= 2 * b && w <= 0.25 * r && r >= A && C > I.s20[i]) out.push('Shooting star');
      if (b <= 0.1 * r && r >= 0.5 * A) out.push('Doji');
      if (H < I.h[i - 1] && L > I.l[i - 1]) out.push('Inside bar');
      return out.map(function (nm) { return { name: nm, kind: 'candle', size: r / A }; });
    }
    // results: analyse() outputs (with .I); prev: the last 5 picks' keys ("name|symbol")
    function patternOfDay(results, prev) {
      prev = prev || [];
      var cands = [];
      results.forEach(function (res) {
        if (!res.I) return; var I = res.I, i = I.c.length - 1, B = { o: I.o, h: I.h, l: I.l, c: I.c };
        (E.xPatterns(B, I.atr, { pat: 3, win: 90 }) || []).forEach(function (p) { cands.push({ tier: /^confirmed/.test(p.status || '') ? 0 : 1, name: p.name, symbol: res.symbol, market: res.market, size: (p.height || 0) / I.atr[i], status: p.status }); });
        candle(I, i).forEach(function (c) { var near = res.levels && res.levels.res.concat(res.levels.sup).some(function (lv) { return Math.abs(lv - I.c[i]) <= 0.5 * I.atr[i]; }); cands.push({ tier: near ? 2 : 3, name: c.name, symbol: res.symbol, market: res.market, size: c.size }); });
      });
      cands = cands.filter(function (c) { return prev.indexOf(c.name + '|' + c.symbol) < 0; });
      cands.sort(function (a, b) { return a.tier - b.tier || b.size - a.size || MORDER.indexOf(a.market) - MORDER.indexOf(b.market) || (a.symbol < b.symbol ? -1 : 1); });
      var c = cands[0];
      return c ? { key: c.name + '|' + c.symbol, text: 'Pattern of the day: ' + c.name + ' on ' + c.symbol + (c.status ? ' (' + c.status + ')' : '') + '.', reliability: RELIABILITY } : { key: null, text: 'No clear pattern today.', reliability: RELIABILITY };
    }

    // ---------------------------------------------------------------- §6 holdings options (never orders)
    function holding(res, pnlPct) {
      var own = 'Your position: ' + (pnlPct || '-') + ' against your average cost. Trend is one input; for an income holding, the dividend and your plan matter more.';
      if (res && res.split) return { state: 'none', options: [], text: 'No trend view: the daily closes jump like a share split on ' + res.split.d + '; the bars are not adjusted yet.', own: own };   // P1
      if (!res || !res.I || (res.I.c.length < NEED) || res.stale) return { state: 'none', options: [], text: 'No trend view: ' + (!res || !res.I ? 'no price' : res.stale ? 'data not current' : 'needs ' + NEED + ' bars, has ' + res.I.c.length) + '.', own: own };
      var I = res.I, i = I.c.length - 1, d20 = (I.c[i] - I.s20[i]) / I.atr[i], up = /uptrend/.test(res.trend), down = /downtrend/.test(res.trend);
      if (up && (res.rsi >= 70 || d20 >= 3)) return { state: 'stretched', options: ['Hold', 'Trim part, if it\'s large for you'], text: 'Up but stretched (RSI ' + res.rsi + '). Strong trends can stay stretched; trimming early can miss gains.', own: own };
      if (up) return { state: 'up', options: ['Hold', res.isSignal ? 'Add only on an S2 signal, with its stop' : ADD_NO_SIGNAL], text: 'Trend up. A close below the 50-day ' + fmt(I.s50[i]) + ' would weaken it.', own: own };
      if (down) return { state: 'down', options: ['Hold if your reason still stands', 'Trim to cut risk', 'Don\'t add'], text: 'Trend down. Downtrends can last; a close above the 50-day ' + fmt(I.s50[i]) + ' is the first sign of a turn.', own: own };
      return { state: 'mixed', options: ['Hold and watch', 'Don\'t add yet'], text: 'No clear trend. Support ' + fmt(res.levels.S1) + '; a close below the 200-day ' + fmt(I.s200[i]) + ' turns it down.', own: own };
    }

    // ---------------------------------------------------------------- §4 news (classify only; fetching is the job's)
    var CLASSES = [['Fed/rates', /\b(fed|fomc|powell|rate|rates|yield|yields)\b/i, 'moves the dollar and yields, so gold and US stocks'], ['US data', /\b(cpi|inflation|payrolls|pce)\b/i, 'can swing gold, the dollar and stocks in minutes'],
      ['Gold', /\b(gold|bullion)\b/i, 'about gold\'s drivers'], ['Crypto', /\b(bitcoin|ether|etf|sec|stablecoin|hack)\b/i, 'moves crypto']];
    function classify(headline, symbols) {
      var hit = (symbols || []).filter(function (s) { return new RegExp('\\b' + s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(headline); })[0];
      if (hit) return { cls: 'Holding', score: 3, why: 'mentions ' + hit + ', which you hold' };
      for (var k = 0; k < CLASSES.length; k++) if (CLASSES[k][1].test(headline)) return { cls: CLASSES[k][0], score: 2, why: CLASSES[k][2] };
      return null;
    }
    function forbidden(text) { var t = String(text).toLowerCase(); return FORBIDDEN.filter(function (w) { return t.indexOf(w) >= 0; }); }

    return { ind: ind, trendAt: trendAt, rsiBand: rsiBand, volBand: volBand, levels: levels, s2At: s2At, history: history, analyse: analyse, rank: rank, breadth: breadth,
      candle: candle, patternOfDay: patternOfDay, holding: holding, classify: classify, forbidden: forbidden };
  }
  return { create: create, NEED: NEED, LABELS: LABELS, SHORT_NOTE: SHORT_NOTE, GOLD_LINE: GOLD_LINE, SIGNAL_GROUPS: SIGNAL_GROUPS, settingsOf: settingsOf, gradeFor: gradeFor, LONG_ONLY: LONG_ONLY, FORBIDDEN: FORBIDDEN, TESTED: TESTED, gradeOf: gradeOf, groupOf: groupOf, riskPct: riskPct, canShort: canShort, RELIABILITY: RELIABILITY };
});

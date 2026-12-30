/* Investment Office: the one figure module (design §3; Finance rule 6). The 2D page, the price job's daily
   snapshots and the tests all use this file, so every figure has one definition.
   The Accountant's book checks it: node .claude/team/qa/acct-kit/invest-office-book.mjs assets/invest-figures.js

   Rules it keeps (Accountant's rulings R1-R8, 2026-12-10):
   - R1 One block per market + currency; never adds across currencies. A price in another currency is left out.
   - R2 Money is integer cents. Numbers arrive as text and are worked as exact decimals (BigInt), rounded once per
        row, half away from zero (1 x RM 1.005 = RM 1.01). Gold held in grams: round(grams x price per oz / 31.1034768).
   - R3 avg_cost is per the holding's unit, buying fees included.
   - R4 Day change = round(qty x last) - round(qty x previous close). A previous value of 0 is a value, not missing.
   - R5 No price: left out, never valued at cost. DELAYED: market OPEN and the price older than its delay + 20 min.
   - R6 v3 (Accountant, 2026-12-26; replaces R6 v2): a US/SG/MY price the job marked 'suspect' is left out, "split?",
        with or without a previous close. With a previous close, m = min(price/prev, prev/price) is split-like when
        m <= 17/100 (about 5.9x either way: 7:1, 20:1, 50:1, 1:100 ...) or m is within 3/100 of 1/2, 1/3, 2/3, 1/4 or 1/5:
        left out, "split?", flags.splitRatio = the nearest of 2/3 and 1/N (N >= 2), an exact tie showing the larger.
        Any other move over 20% stays in every total with flags.bigMove ("Big move: check").
   - R7 Allocation in a block: tenths by largest remainder, adding to 100.0; ties: larger value, then symbol A-Z.
   - R8 Percent: 2 dp, half away from zero, sign shown, never "-0.00%". PnL is "price PnL (excl. dividends)".
   Across markets (Accountant, 2026-12-24), approx():
   - A  ≈ Today: a block counts only when inToday() (its day date is the market's latest session, and that session is
        open, crypto, or ended on today's SGT date). Day = sum of round(day change x rate); base = sum of round(previous
        value x rate) of the same blocks; none -> null ("—"), never 0.
   - B  ≈ unrealised = ≈ value - ≈ cost (each block converted once, never the PnL on its own); % on ≈ cost.
   - S1 riskSize(): the sizer in the account's own currency (S$, US$, RM) at the shown rates, exact; no currency, no size.
   No DOM, no network. Plain text out; the page sets it with textContent. */
(function (root, factory) {
  var F = factory();
  if (typeof module === 'object' && module.exports) module.exports = F;
  else root.InvestFigures = F;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.2.0';   // 1.2.0: R6 v3 (split-like out, big moves in), ≈ Today, ≈ unrealised, riskSize. 1.1.0: oneDay
  var OZ_G = '31.1034768';                       // grams in a troy ounce, exact
  var PNL_LABEL = 'price PnL (excl. dividends)';
  var CHECK_MARKETS = { US: 1, SG: 1, MY: 1 };   // R6 v3 applies to stocks
  var SPLIT_RATIOS = [[1n, 2n], [1n, 3n], [2n, 3n], [1n, 4n], [1n, 5n]];   // R6 v3 windows (1/10 is inside the catch-all)
  var SPLIT_ALL = { n: 17n, d: 100n };            // R6 v3 catch-all: m <= 17/100 is split-like
  var SPLIT_TOL = { n: 3n, d: 100n };              // within 3/100 of a ratio, inclusive
  var DELAY_GRACE_MIN = 20;                      // R5: DELAYED when older than the source's delay + 20 min
  var MARKET_ORDER = ['US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX'];
  var SYMBOLS = { USD: 'US$', SGD: 'S$', MYR: 'RM' };   // never a bare "$" (Analyst §3)

  // ---------------------------------------------------------------- exact decimals: { n: BigInt, d: BigInt > 0 }
  var DEC = /^([+-])?(\d+)(?:\.(\d+))?$/;
  function D(x) {
    if (x && typeof x === 'object' && typeof x.n === 'bigint') return x;
    var s = typeof x === 'number'
      ? (isFinite(x) ? x.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 }) : 'bad')
      : typeof x === 'bigint' ? x.toString() : String(x == null ? '' : x).trim();
    var m = DEC.exec(s);
    if (!m) throw new Error('not a number: ' + (s.length > 20 ? s.slice(0, 20) + '...' : s));
    var f = m[3] || '';
    var n = BigInt(m[2] + f);
    return { n: m[1] === '-' ? -n : n, d: 10n ** BigInt(f.length) };
  }
  function mul(a, b) { return { n: a.n * b.n, d: a.d * b.d }; }
  function div(a, b) {
    if (b.n === 0n) throw new Error('divide by zero');
    var n = a.n * b.d, d = a.d * b.n;
    return d < 0n ? { n: -n, d: -d } : { n: n, d: d };
  }
  function sub(a, b) { return { n: a.n * b.d - b.n * a.d, d: a.d * b.d }; }
  var abs = function (v) { return v < 0n ? -v : v; };
  // r rounded to `scale` decimals, half away from zero, as a BigInt count of 10^-scale
  function roundHalfAway(r, scale) {
    var x = r.n * 10n ** BigInt(scale), q = x / r.d, rem = x % r.d;
    if (abs(rem) * 2n >= r.d) q += x < 0n ? -1n : 1n;
    return q;
  }
  function toCents(r) { return Number(roundHalfAway(r, 2)); }
  function isBlank(v) { return v == null || v === ''; }

  // ---------------------------------------------------------------- one holding
  // h: { symbol, market, currency, shares, avg_cost, unit, account }   (numbers as text)
  // p: { price, prev_close, currency, unit, as_of, delayed_by, status, price_date } or null
  // A source's delay (minutes) and its words, for one market: Yahoo serves SG (~10 min) and MY (~15 min), measured 28-29 Dec
  // 2026 (data fix 6). delayByMarket / labels win over the source's own delayMin / label.
  function srcDelayMin(src, market) { return src && src.delayByMarket && src.delayByMarket[market] != null ? Number(src.delayByMarket[market]) || 0 : Number(src && src.delayMin) || 0; }
  function srcLabel(src, market) { return src ? (src.labels && src.labels[market]) || src.label || src.name || '' : ''; }
  // c: { state: OPEN | LUNCH | CLOSED, now, as_of, delayMin }            (lineCtx() builds it from the calendar)
  function line(h, p, c) {
    h = h || {}; c = c || {};
    var base = { symbol: h.symbol, market: h.market, currency: h.currency, unit: h.unit || 'unit', account: h.account || '' };
    var res = function (o) {
      var r = { status: o.status, reason: o.reason || null, symbol: base.symbol, market: base.market, currency: base.currency,
        unit: base.unit, account: base.account, value: null, cost: null, pnl: null, pnlPct: null, prevV: null, dayChg: null,
        flags: { delayed: false, suspect: !!(p && p.status === 'suspect'), closed: c.state !== 'OPEN', date: p && p.price_date ? String(p.price_date) : null,
          bigMove: false, splitRatio: null } };
      for (var k in o) if (k !== 'flags') r[k] = o[k];
      if (o.flags) for (var f in o.flags) r.flags[f] = o.flags[f];
      return r;
    };
    var shares = D(h.shares);
    if (shares.n === 0n) return res({ status: 'WATCH', reason: 'watch only' });   // not in totals, not "left out"
    if (shares.n < 0n) return res({ status: 'LEFT_OUT', reason: 'check holding' });
    if (isBlank(h.avg_cost)) return res({ status: 'LEFT_OUT', reason: 'no cost' });
    var cost = toCents(mul(shares, D(h.avg_cost)));
    if (!p || isBlank(p.price)) return res({ status: 'LEFT_OUT', reason: 'no price', cost: cost });
    if (p.currency !== h.currency) return res({ status: 'LEFT_OUT', reason: 'currency mismatch', cost: cost });
    var q = shares, hu = h.unit || 'unit', pu = p.unit || 'unit';
    if (hu !== pu) {
      if (hu === 'g' && pu === 'oz') q = div(shares, D(OZ_G));
      else return res({ status: 'LEFT_OUT', reason: 'unit', cost: cost });
    }
    var price = D(p.price), prev = isBlank(p.prev_close) ? null : D(p.prev_close);
    if (price.n <= 0n || (prev && prev.n <= 0n)) return res({ status: 'LEFT_OUT', reason: 'bad price', cost: cost });
    var big = false;
    if (CHECK_MARKETS[h.market] && (prev || p.status === 'suspect')) {
      // R6 v3: the job's 'suspect' is left out with or without a previous close (code review must-fix 1); with one, a
      // split-like move is left out with its ratio; any other move over 20% is counted, flagged
      var ratio = prev ? splitRatio(price, prev) : null;
      if (ratio || p.status === 'suspect') return res({ status: 'LEFT_OUT', reason: 'split?', cost: cost, flags: { splitRatio: ratio } });
      var diff = sub(price, prev);                 // |last - prev| > 20% of prev  <=>  5|diff| > prev
      big = 5n * abs(diff.n) * prev.d > prev.n * diff.d;
    }
    var value = toCents(mul(q, price)), prevV = prev ? toCents(mul(q, prev)) : null;
    var pnl = value - cost;
    return res({ status: 'OK', value: value, cost: cost, pnl: pnl, pnlPct: cost > 0 ? { num: pnl, den: cost } : null,
      prevV: prevV, dayChg: prevV != null ? value - prevV : null, flags: { delayed: isDelayed(c), quiet: isQuiet(c), bigMove: big } });
  }
  // R6 v3: m = min(price / prev, prev / price). Split-like when m <= 17/100, or m is within 3/100 (inclusive) of 1/2, 1/3,
  // 2/3, 1/4 or 1/5; else null. The ratio shown is the nearest of 2/3 and 1/N (N >= 2) by exact distance, an exact tie
  // showing the larger (0.225 -> '1/4'; 0.221 -> '1/5'; 0.05 -> '1/20'; 0.1428 -> '1/7').
  function splitRatio(price, prev) {
    var m = div(price, prev);
    if (m.n > m.d) m = div(prev, price);
    var like = m.n * SPLIT_ALL.d <= SPLIT_ALL.n * m.d;
    for (var i = 0; !like && i < SPLIT_RATIOS.length; i++) {
      var w = SPLIT_RATIOS[i], d = sub(m, { n: w[0], d: w[1] });
      if (abs(d.n) * SPLIT_TOL.d <= SPLIT_TOL.n * d.d) like = true;
    }
    if (!like) return null;
    // the nearest 1/N lies at N = floor(1/m) or floor(1/m) + 1 (N >= 2); with 2/3, the three candidates
    var k = m.d / m.n, cands = [[2n, 3n], [1n, k + 1n < 2n ? 2n : k + 1n]];
    if (k >= 2n) cands.push([1n, k]);
    var best = null, bn = 0n, bd = 1n;
    cands.forEach(function (c) {
      var num = abs(m.n * c[1] - c[0] * m.d), den = m.d * c[1];   // |m - a/b| = num / den, den > 0
      var nearer = !best || num * bd < bn * den, tie = best && num * bd === bn * den;
      if (nearer || (tie && c[0] * best[1] > best[0] * c[1])) { best = c; bn = num; bd = den; }
    });
    return best[0] + '/' + best[1];
  }

  // R5: OPEN and older than delay + 20 min. An unknown time while open counts as delayed.
  // Data fix 5 (2026-12-29; the Accountant's R5 on 2026-12-30): the age is measured from the later of the source's own time and
  // the last open or reopen (c.reopen), as the feed's S7 rule does (now − max(newest, last reopen)): no trade happens in a
  // break, so just after 09:00 or 14:30 the price is the last trade before it, not a late feed. The delay is allowed once,
  // in the limit (delay + 20), never also in the age. And a quiet name (no trade while its market's feed is fresh: c.newest, the newest price in that market, is not
  // delayed) is not DELAYED: it has had no trade since its time (isQuiet; the page says "no trade since HH:MM").
  function ageFrom(c, at) { return Math.max(at, Number(c.reopen) || 0); }
  function tooOld(c, at, now) { return (now - ageFrom(c, at)) / 60000 > (Number(c.delayMin) || 0) + DELAY_GRACE_MIN; }
  function isDelayed(c) {
    if (!c || c.state !== 'OPEN') return false;
    var now = typeof c.now === 'number' ? c.now : Date.parse(c.now), at = typeof c.as_of === 'number' ? c.as_of : Date.parse(c.as_of);
    if (!isFinite(at) || !isFinite(now)) return true;
    return tooOld(c, at, now) && !isQuiet(c);
  }
  // quiet only when the job fetched this row in its latest run for the market (fetched_at within RUN_SLACK of that run) and the
  // source's own time is older: a row the run skipped (the 25-a-run trim) or failed, or one with no fetched_at, stays DELAYED
  // (CR 2026-12-30 M1: "not fetched" must never read "no trade since").
  var RUN_SLACK_MS = 5 * 60000;
  function fetchedThisRun(c) { return !!(c.fetched && c.newestFetch && c.fetched >= c.newestFetch - RUN_SLACK_MS); }
  function isQuiet(c) {
    if (!c || c.state !== 'OPEN' || !c.newest || !fetchedThisRun(c)) return false;
    var now = typeof c.now === 'number' ? c.now : Date.parse(c.now), at = typeof c.as_of === 'number' ? c.as_of : Date.parse(c.as_of), nw = Number(c.newest);
    return isFinite(at) && isFinite(now) && nw > at && tooOld(c, at, now) && !tooOld(c, nw, now);
  }

  // ---------------------------------------------------------------- one block: one market + currency
  // opt.oneDay (the page's totals and the snapshots): the day change counts only the lines priced on the block's latest price date.
  function block(lines, opt) {
    lines = lines || []; opt = opt || {};
    var key = null, ok = [], out = [], watch = 0, reasons = {};
    lines.forEach(function (l) {
      var k = l.market + '/' + l.currency;
      if (key && k !== key) throw new Error('a block holds one market and currency');
      key = k;
      if (l.status === 'OK') ok.push(l);
      else if (l.status === 'LEFT_OUT') { out.push(l); reasons[l.reason] = (reasons[l.reason] || 0) + 1; }
      else watch++;
    });
    var sum = function (arr, f) { return arr.reduce(function (s, l) { return s + (l[f] == null ? 0 : l[f]); }, 0); };
    var value = sum(ok, 'value'), cost = sum(ok, 'cost'), pnl = value - cost;
    var priced = ok.filter(function (l) { return l.prevV != null; });
    // oneDay (the page and the stored snapshots): the day change is one day's: only the lines priced on the block's latest
    // price date (flags.date) count; the others are listed (dayOthers), never mixed in. Lines with no date count only when
    // no line has one. Without oneDay: every priced line counts (figures 1.0.0).
    var dayDate = !opt.oneDay ? null : priced.reduce(function (m, l) { var d = l.flags && l.flags.date; return d && (!m || d > m) ? d : m; }, null);
    var withPrev = dayDate ? priced.filter(function (l) { return l.flags.date === dayDate; }) : priced;
    var dayOthers = dayDate ? priced.filter(function (l) { return l.flags.date !== dayDate; }).map(function (l) { return { symbol: l.symbol, account: l.account || '', date: (l.flags && l.flags.date) || null }; }) : [];
    var dayChange = sum(withPrev, 'dayChg'), prevValue = sum(withPrev, 'prevV');
    var first = lines[0] || {};
    return {
      market: first.market || null, currency: first.currency || null,
      value: value, cost: cost, pnl: pnl, pnlPct: cost > 0 ? { num: pnl, den: cost } : null,
      dayChange: withPrev.length ? dayChange : null, prevValue: withPrev.length ? prevValue : null,
      dayReturn: prevValue > 0 ? { num: dayChange, den: prevValue } : null, dayDate: dayDate, dayOthers: dayOthers,
      alloc: allocate(ok),
      leftOut: { count: out.length, cost: sum(out, 'cost'), reasons: reasons },
      delayedCount: ok.filter(function (l) { return l.flags && l.flags.delayed; }).length,
      suspectCount: ok.filter(function (l) { return l.flags && l.flags.suspect; }).length,
      bigMoveCount: ok.filter(function (l) { return l.flags && l.flags.bigMove; }).length,
      count: ok.length, watchCount: watch,
    };
  }

  // R7: each priced line's share of the block, in tenths of a percent, by largest remainder.
  function allocate(ok) {
    var total = ok.reduce(function (s, l) { return s + BigInt(l.value); }, 0n);
    var rows = ok.map(function (l) {
      var v = BigInt(l.value), x = v * 1000n;
      return { symbol: l.symbol, account: l.account || '', v: v, t: total > 0n ? x / total : 0n, r: total > 0n ? x % total : 0n };
    });
    var left = total > 0n ? 1000n - rows.reduce(function (s, x) { return s + x.t; }, 0n) : 0n;
    var cmpSym = function (a, b) { return a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : a.account < b.account ? -1 : a.account > b.account ? 1 : 0; };
    rows.slice().sort(function (a, b) { return a.r !== b.r ? (b.r > a.r ? 1 : -1) : a.v !== b.v ? (b.v > a.v ? 1 : -1) : cmpSym(a, b); })
      .forEach(function (x) { if (left > 0n) { x.t += 1n; left -= 1n; } });
    return rows.sort(function (a, b) { return a.v !== b.v ? (b.v > a.v ? 1 : -1) : cmpSym(a, b); })
      .map(function (x) { return { symbol: x.symbol, account: x.account, pct: (Number(x.t) / 10).toFixed(1) }; });
  }

  // Group lines into blocks (market + currency of the holding), in the office's market order.
  function blocks(lines) {
    var groups = {};
    (lines || []).forEach(function (l) { var k = l.market + '/' + l.currency; (groups[k] = groups[k] || []).push(l); });
    return Object.keys(groups).sort(function (a, b) {
      var ma = MARKET_ORDER.indexOf(a.split('/')[0]), mb = MARKET_ORDER.indexOf(b.split('/')[0]);
      return ma !== mb ? ma - mb : a < b ? -1 : 1;
    }).map(function (k) { var b = block(groups[k]); b.lines = groups[k]; return b; });
  }

  // ---------------------------------------------------------------- an approximate total in one currency
  // Only for views across markets (owner's default: S$). Each block figure x the FX row's rate, rounded to cents once
  // (exact, half away from zero: a direct pair multiplies, an inverse pair divides); a block with no rate is listed as
  // missing and is in no figure, never guessed. rates: inv_prices rows of market FX (symbol USDSGD, currency SGD).
  // Shares across blocks use the same largest-remainder rule.
  //   B: ≈ value and ≈ cost of the same blocks; ≈ unrealised = ≈ value - ≈ cost (derived); % on ≈ cost.
  //   A: ≈ Today from the blocks with b.inToday (see inToday()) and a day change: day, base and %; none -> null.
  function approx(blockList, rates, target) {
    var parts = [], missing = [];
    (blockList || []).forEach(function (b) {
      var conv = convFn(b.currency, rates, target);
      if (!conv) { missing.push({ market: b.market, currency: b.currency, value: b.value }); return; }
      var today = !!b.inToday && b.dayChange != null;
      parts.push({ market: b.market, currency: b.currency, value: b.value, approx: conv.cents(b.value), cost: conv.cents(b.cost || 0),
        inToday: today, day: today ? conv.cents(b.dayChange) : null, dayBase: today ? conv.cents(b.prevValue || 0) : null,
        pair: conv.pair, rate: conv.rate, as_of: conv.as_of, source: conv.source });
    });
    var sum = function (f) { return parts.reduce(function (s, x) { return s + (x[f] == null ? 0 : x[f]); }, 0); };
    var total = sum('approx'), cost = sum('cost'), pnl = total - cost;
    var counted = parts.filter(function (x) { return x.inToday; }), day = counted.length ? sum('day') : null, dayBase = counted.length ? sum('dayBase') : null;
    var shares = allocate(parts.map(function (x) { return { symbol: x.market + '/' + x.currency, value: x.approx }; }));
    return { currency: target, total: total, cost: cost, pnl: pnl, pnlPct: cost > 0 ? { num: pnl, den: cost } : null,
      day: day, dayBase: dayBase, dayReturn: counted.length && dayBase > 0 ? { num: day, den: dayBase } : null, todayCount: counted.length,
      parts: parts, missing: missing, shares: shares, label: APPROX_LABEL };
  }
  var APPROX_LABEL = "at today's rates; currency moves not included";
  // cents in `from` -> cents in `to` at the FX rows, or null when no rate (same currency: as is)
  function convFn(from, rates, to) {
    if (from === to) return { pair: null, rate: null, as_of: null, source: null, cents: function (c) { return c == null ? null : Number(c); } };
    // a rate must read as a number above 0 (code review should-fix b): a row priced 0 or unreadable is no rate
    var dRow = findRate(rates, from + to), dv = posRate(dRow), iRow = dv ? null : findRate(rates, to + from), iv = dv ? null : posRate(iRow);
    var direct = !!dv, r = dv ? dRow : iv ? iRow : null, R = dv || iv;
    if (!r) return null;
    return { pair: r.symbol, rate: String(r.price), as_of: r.as_of || null, source: r.source || null,
      cents: function (c) { if (c == null) return null; var v = { n: BigInt(c), d: 1n }; return Number(roundHalfAway(direct ? mul(v, R) : div(v, R), 0)); } };
  }
  function posRate(row) {
    if (!row) return null;
    try { var v = D(row.price); return v.n > 0n ? v : null; } catch (e) { return null; }
  }
  function findRate(rates, pair) {
    var hit = null;
    (rates || []).forEach(function (r) { if (r.market === 'FX' && r.symbol === pair && !isBlank(r.price)) hit = r; });
    return hit;
  }

  // ---------------------------------------------------------------- trades (Release 2: T4/T5; the Accountant's rulings
  // T1-T5, 2026-12-16; book: .claude/team/qa/acct-kit/invest-trades-book.mjs). A trade's money is in its own quote
  // currency (owner, 16 Dec), in integer cents, rounded once, half away from zero. Inputs as text (numeric(24,8)).
  //   T1 money = size x contract x (price - entry) x (+1 long, -1 short); contract: lot -> contract_size, unit -> 1.
  //   T2 1R = size x contract x |entry - SL| (cents); open R = move / |entry - SL| (no fees yet). No SL: no R, no risk.
  //   T3 distances = SL - last and TP - last (signed text); SL->TP bar = (price - SL) / (TP - SL), clamped to 0..1.
  //   T4 close: net = gross - fees + swap; R = net / 1R (costs count); the journal row 'ro-<id>' (SGT day, net amount
  //      only when the quote currency is USD: any other asks the owner for the amount, never converted).
  //   T5 totals: one box per quote currency, the sum of the rounded rows; never across currencies. No partial closes.
  var has = function (v) { return v != null && String(v).trim() !== ''; };
  function tradeUnits(t) { return t.size_unit === 'lot' ? mul(D(t.size), D(t.contract_size)) : D(t.size); }
  function tradeMove(t, price) { var m = sub(D(price), D(t.entry)); return t.direction === 'long' ? m : { n: -m.n, d: m.d }; }
  function absR(r) { return { n: abs(r.n), d: r.d }; }
  function ratioOf(r) { return r == null ? null : { num: r.n, den: r.d }; }
  function dpOf(v) { return has(v) ? (String(v).trim().split('.')[1] || '').length : 0; }
  // r as fixed text with dp decimals, ASCII minus, no grouping ("-50.00"); never "-0.00"
  function fixed(r, dp) {
    var q = roundHalfAway(r, dp), a = abs(q), p = 10n ** BigInt(dp);
    return (q < 0n ? '-' : '') + (a / p).toString() + (dp ? '.' + (a % p).toString().padStart(dp, '0') : '');
  }
  function sgtDay(ms) { return new Date(ms + 8 * 3600000).toISOString().slice(0, 10); }
  // opt.dp: the decimals for the distances (default: the most any of entry, last, SL, TP is written with)
  function tradeOpen(t, last, opt) {
    opt = opt || {};
    var q = tradeUnits(t), mv = tradeMove(t, last), hasSl = has(t.sl), hasTp = has(t.tp);
    var slGap = hasSl ? absR(sub(D(t.entry), D(t.sl))) : null, tpGap = hasTp ? absR(sub(D(t.tp), D(t.entry))) : null;
    if (slGap && slGap.n === 0n) { slGap = null; hasSl = false; }
    var dp = opt.dp != null ? opt.dp : Math.max(dpOf(t.entry), dpOf(last), dpOf(t.sl), dpOf(t.tp));
    var bar = function (p) {
      if (!hasSl || !hasTp) return null;
      var v = div(sub(D(p), D(t.sl)), sub(D(t.tp), D(t.sl)));
      return v.n < 0n ? { num: 0n, den: 1n } : v.n > v.d ? { num: 1n, den: 1n } : ratioOf(v);
    };
    return {
      pnl: toCents(mul(q, mv)), r: hasSl ? ratioOf(div(mv, slGap)) : null,
      risk: hasSl ? toCents(mul(q, slGap)) : null, reward: hasSl && hasTp ? toCents(mul(q, tpGap)) : null,
      rTp: hasSl && hasTp ? ratioOf(div(tpGap, slGap)) : null,
      slDist: hasSl ? fixed(sub(D(t.sl), D(last)), dp) : null, tpDist: hasTp ? fixed(sub(D(t.tp), D(last)), dp) : null,
      barEntry: bar(t.entry), barLast: bar(last),
    };
  }
  // c: { close_price, closed_at (ISO), fees (>= 0, paid), swap (+ received, - paid) }
  function tradeClose(t, c) {
    var q = tradeUnits(t), gross = toCents(mul(q, tradeMove(t, c.close_price)));
    var net = gross - toCents(D(has(c.fees) ? c.fees : '0')) + toCents(D(has(c.swap) ? c.swap : '0'));
    var risk = has(t.sl) && D(t.sl).n !== 0n ? toCents(mul(q, absR(sub(D(t.entry), D(t.sl))))) : null;
    if (risk === 0) risk = null;
    var usd = t.quote_currency === 'USD', ms = Date.parse(c.closed_at);
    return {
      gross: gross, net: net, r: risk ? fixed(div({ n: BigInt(net), d: 1n }, { n: BigInt(risk), d: 1n }), 4) : null,   // stored to 4 dp
      needsJournalAmount: !usd,
      journal: { id: 'ro-' + t.id, d: sgtDay(ms), amt: usd ? net : null, sym: t.symbol, side: t.direction, lots: t.size_unit === 'lot' ? t.size : null,
        risk: risk, plat: t.platform || '', note: 'Office trade', t: ms },
    };
  }
  // rows: [{ trade, last }] (open trades with a price) -> { <quote currency>: { pnl (cents), count } }
  function tradeTotals(rows) {
    var o = {};
    (rows || []).forEach(function (x) {
      if (!x || !x.trade || !has(x.last)) return;
      var cur = x.trade.quote_currency, b = o[cur] || (o[cur] = { pnl: 0, count: 0 });
      b.pnl += tradeOpen(x.trade, x.last).pnl; b.count++;
    });
    return o;
  }
  // A trade before it is saved: wrong sides and missing numbers in plain words (the database refuses the same).
  function tradeCheck(t) {
    var errs = [], num = function (v) { try { return has(v) && D(v).n > 0n; } catch (e) { return false; } };
    if (!num(t.entry)) errs.push('Entry: a price above 0');
    if (!num(t.size)) errs.push('Size: a number above 0');
    if (t.size_unit === 'lot' && !num(t.contract_size)) errs.push('Contract size: needed for lots');
    if (has(t.sl) && !num(t.sl)) errs.push('Stop: a price above 0, or empty');
    if (has(t.tp) && !num(t.tp)) errs.push('Target: a price above 0, or empty');
    if (errs.length) return errs;
    var e = D(t.entry), cmp = function (a, b) { var x = sub(a, b).n; return x < 0n ? -1 : x > 0n ? 1 : 0; }, long = t.direction === 'long';
    if (has(t.sl) && cmp(D(t.sl), e) !== (long ? -1 : 1)) errs.push(long ? 'For a long, the stop must be below the entry' : 'For a short, the stop must be above the entry');
    if (has(t.tp) && cmp(D(t.tp), e) !== (long ? 1 : -1)) errs.push(long ? 'For a long, the target must be above the entry' : 'For a short, the target must be below the entry');
    return errs;
  }
  // R as text, 2 dp, half away from zero, sign shown, never "-0.00R": "+0.25R", "-0.39R"
  function fmtR(r) {
    if (r == null) return null;
    var x = typeof r === 'object' && 'num' in r ? { n: BigInt(r.num), d: BigInt(r.den) } : D(r);
    var q = roundHalfAway(x, 2), a = abs(q);
    return (q > 0n ? '+' : q < 0n ? '-' : '') + (a / 100n).toString() + '.' + (a % 100n).toString().padStart(2, '0') + 'R';
  }

  // ---------------------------------------------------------------- display (plain text)
  // R8: a ratio { num, den } (or a number) as "+5.91%"; null stays null.
  function fmtPct(r) {
    if (r == null) return null;
    var num, den;
    if (typeof r === 'object' && 'num' in r) {
      num = typeof r.num === 'bigint' ? r.num : D(r.num); den = typeof r.den === 'bigint' ? r.den : D(r.den);
      if (typeof num === 'bigint') num = { n: num, d: 1n };
      if (typeof den === 'bigint') den = { n: den, d: 1n };
      if (den.n === 0n) return null;
    } else { num = D(r); den = { n: 1n, d: 1n }; }
    var bp = roundHalfAway(div(num, den), 4);     // hundredths of a percent
    if (bp === 0n) return '0.00%';
    var a = abs(bp);
    return (bp < 0n ? '-' : '+') + (a / 100n).toString() + '.' + (a % 100n).toString().padStart(2, '0') + '%';
  }
  function group(intStr) { return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  // Integer cents as "RM 16,310.00"; with { sign: true }: "+RM 910.00", "-US$ 50.00" style "-US$50.00". Never "-0.00".
  function fmtMoney(cents, currency, opt) {
    if (cents == null) return '';
    var c = BigInt(cents), neg = c < 0n, a = neg ? -c : c;
    var sym = SYMBOLS[currency] ? SYMBOLS[currency] + (currency === 'MYR' ? ' ' : '') : (currency || '') + ' ';
    var s = sym + group((a / 100n).toString()) + '.' + (a % 100n).toString().padStart(2, '0');
    if (a === 0n) return s;
    return (neg ? '-' : opt && opt.sign ? '+' : '') + s;
  }
  // A quantity as typed (up to 8 dp), trailing zeros dropped: "1,000", "0.12345678".
  function fmtQty(text) {
    var r = D(text), neg = r.n < 0n, a = abs(r.n), digits = r.d.toString().length - 1;
    var i = (a / r.d).toString(), f = digits ? (a % r.d).toString().padStart(digits, '0').replace(/0+$/, '') : '';
    return (neg ? '-' : '') + group(i) + (f ? '.' + f : '');
  }
  // A price: 2 dp, more where the market quotes more (Analyst §3): US below $1: 4; SG: 3 for half cents; MY below
  // RM1: 3; crypto below $1: 6; FX: 4.
  function fmtPrice(text, market) {
    if (isBlank(text)) return '';
    var r = D(text), small = r.n < r.d;
    var maxDp = market === 'FX' ? 5 : market === 'CRYPTO' ? (small ? 6 : 2) : market === 'US' ? (small ? 4 : 2) : market === 'GOLD' ? 2 : 3;
    var minDp = market === 'FX' ? 4 : market === 'MY' && small ? 3 : 2;
    var q = roundHalfAway(r, maxDp), neg = q < 0n, a = abs(q), p = 10n ** BigInt(maxDp);
    var f = (a % p).toString().padStart(maxDp, '0');
    while (f.length > minDp && f.endsWith('0')) f = f.slice(0, -1);
    return (neg ? '-' : '') + group((a / p).toString()) + (f ? '.' + f : '');
  }

  // ---------------------------------------------------------------- the holdings form's checks (mirror the database's)
  var QTY = /^\d{1,16}(\.\d{1,8})?$/;
  function parseNum(text, what) {
    var s = String(text == null ? '' : text).trim().replace(/,/g, '');
    if (/^\.\d/.test(s)) s = '0' + s;
    if (!QTY.test(s)) return { error: what + ': a number like 1000 or 0.12345678 (up to 8 decimals)' };
    return { value: fmtQty(s).replace(/,/g, '') };
  }
  // SG and MY are counted in units, not board lots: a small count gets a question, not a refusal.
  function unitsHint(market, shares) {
    if ((market !== 'SG' && market !== 'MY') || isBlank(shares)) return '';
    var r = D(shares);
    if (r.n <= 0n || r.n * 1n >= 100n * r.d) return '';
    return fmtQty(shares) + ' units: did you mean ' + fmtQty(shares) + ' lots? ' + (market === 'MY' ? 'Bursa' : 'SGX') + ' holdings are typed in units (shares).';
  }

  // ---------------------------------------------------------------- market hours (data/invest-markets.json)
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  var fmtCache = {};
  function wall(ms, tz) {   // the local date, weekday and minutes in a time zone
    var f = fmtCache[tz] || (fmtCache[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit' }));
    var p = {}; f.formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, wd: WD[p.weekday], min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
  }
  function hm(s) { var m = /^(\d{1,2}):(\d{2})$/.exec(s); return Number(m[1]) * 60 + Number(m[2]); }
  function addDays(date, n) { var t = Date.parse(date + 'T12:00:00Z') + n * 864e5; return new Date(t).toISOString().slice(0, 10); }
  function weekday(date) { return new Date(Date.parse(date + 'T12:00:00Z')).getUTCDay(); }
  function tradingDay(m, date) { var w = weekday(date); return w !== 0 && w !== 6 && !(m.closed && m.closed[date]); }
  function sessionsOn(m, date) { return (m.half && m.half[date]) || m.sessions; }
  function lastTradingDay(m, date) { for (var i = 0; i < 15; i++) { if (tradingDay(m, date)) return date; date = addDays(date, -1); } return date; }

  // { state: OPEN | LUNCH | CLOSED, session: the session's date (today's, or the last one), why, calendarOld }
  // calendarOld: true on a market's day after its holidaysThrough (data/invest-markets.json; the exchanges and gold): its
  // holidays are not listed yet, so the state is from the hours only and the page says CALENDAR_OLD next to it.
  var CALENDAR_OLD = 'holiday calendar needs updating';
  function marketState(cal, market, nowMs) {
    var r = stateOf(cal, market, nowMs), m = cal && cal.markets && cal.markets[market];
    if (m && (m.kind === 'exchange' || m.kind === 'weekly') && m.holidaysThrough && wall(nowMs, m.tz).date > m.holidaysThrough) r.calendarOld = true;
    return r;
  }
  function stateOf(cal, market, nowMs) {
    var m = cal && cal.markets && cal.markets[market];
    if (!m) return { state: 'CLOSED', session: null, why: 'unknown market' };
    if (m.kind === 'always') return { state: 'OPEN', session: new Date(nowMs).toISOString().slice(0, 10), why: '' };
    var w = wall(nowMs, m.tz);
    if (m.kind === 'weekly') {
      var roll = hm(m.dayRoll || '17:00'), tradeDate = w.min >= roll ? addDays(w.date, 1) : w.date;
      var open = hm(m.open[1]), close = hm(m.close[1]);
      var shut = (w.wd === WD[m.close[0]] && w.min >= close) || w.wd === 6 || (w.wd === WD[m.open[0]] && w.min < open);
      if (shut) return { state: 'CLOSED', session: lastTradingDay(m, addDays(w.date, w.wd === 5 ? 0 : -1)), why: 'weekend' };
      // a holiday, listed by trade date (gold): shut from the evening that would open it until the next session
      if (m.closed && m.closed[tradeDate]) return { state: 'CLOSED', session: lastTradingDay(m, addDays(tradeDate, -1)), why: 'holiday' };
      if (m.dailyBreak && w.min >= hm(m.dailyBreak[0]) && w.min < hm(m.dailyBreak[1])) return { state: 'CLOSED', session: w.date, why: 'daily break' };
      return { state: 'OPEN', session: tradeDate, why: '' };
    }
    if (!tradingDay(m, w.date)) return { state: 'CLOSED', session: lastTradingDay(m, addDays(w.date, -1)), why: m.closed && m.closed[w.date] ? 'holiday' : 'weekend' };
    var ss = sessionsOn(m, w.date);
    for (var i = 0; i < ss.length; i++) {
      var a = hm(ss[i][0]), b = hm(ss[i][1]);
      if (w.min >= a && w.min < b) return { state: 'OPEN', session: w.date, why: m.half && m.half[w.date] ? 'half day' : '' };
      if (i + 1 < ss.length && w.min >= b && w.min < hm(ss[i + 1][0])) return { state: 'LUNCH', session: w.date, why: '' };
    }
    if (w.min < hm(ss[0][0])) return { state: 'CLOSED', session: lastTradingDay(m, addDays(w.date, -1)), why: 'before the open' };
    return { state: 'CLOSED', session: w.date, why: 'after the close' };
  }

  // A daily bar's date is a trading day of its market: gold's bars (EODHD's FOREX bars are UTC days) never fall on a Saturday,
  // a Sunday or one of gold's closed days (data/invest-markets.json GOLD.closed); other markets' sources give trading days only.
  // One rule for the job's and the back-fill's writes, the brief's reads and the charts.
  function barDayOk(cal, market, date) {
    if (market !== 'GOLD') return true;
    var m = cal && cal.markets && cal.markets.GOLD, wd = weekday(String(date).slice(0, 10));
    return wd !== 0 && wd !== 6 && !(m && m.closed && m.closed[String(date).slice(0, 10)]);
  }

  // The context for line(): the market's state now, the price's own time and its source's delay.
  // newest (optional): the newest price time in this market (ms), so a quiet name is told from a late feed (data fix 5).
  // newest: the market's newest price time; newestFetch: when the job last fetched any of that market's prices (its latest
  // run). p.fetched_at: when the job last fetched this row (CR 2026-12-30 M1: only then can an old as_of mean "no trade").
  function lineCtx(cal, market, nowMs, p, newest, newestFetch) {
    var s = marketState(cal, market, nowMs), f = p && p.fetched_at ? Date.parse(p.fetched_at) : 0;
    return { state: s.state, now: nowMs, as_of: p ? p.as_of : null, delayMin: p ? Number(p.delayed_by) || 0 : 0, session: s.session, why: s.why,
      reopen: s.state === 'OPEN' ? lastOpen(cal, market, nowMs, s.session) : 0, newest: newest || 0, fetched: isFinite(f) ? f : 0, newestFetch: newestFetch || 0 };
  }
  // When an exchange's current trading part began (09:00, or 13:00 after lunch), in ms; 0 for crypto, gold and FX.
  function lastOpen(cal, market, nowMs, session) {
    var m = cal && cal.markets && cal.markets[market];
    if (!m || m.kind !== 'exchange' || !session) return 0;
    return sessionsOn(m, session).map(function (pt) { return zonedMs(session, pt[0], m.tz); }).filter(function (t) { return t <= nowMs; }).reduce(function (a, b) { return Math.max(a, b); }, 0);
  }
  // The date a price belongs to, in its market's own day (US: New York; SG, MY: local; crypto: UTC; gold, FX: the
  // New York 17:00 roll).
  function priceDate(cal, market, asOf) {
    var t = Date.parse(asOf); if (!isFinite(t)) return null;
    var m = cal && cal.markets && cal.markets[market];
    if (!m || m.kind === 'always') return new Date(t).toISOString().slice(0, 10);
    var w = wall(t, m.tz);
    return m.kind === 'weekly' && w.min >= hm(m.dayRoll || '17:00') ? addDays(w.date, 1) : w.date;
  }
  // A: does a block's day change count in the cross-market "Today" (Accountant, 2026-12-24)? Only when its day date is the
  // market's latest session and that session is open (or at lunch), or the market is crypto (since 08:00 SGT), or the
  // session ended on today's SGT date (a US Wed session ends Thu morning SGT: it counts on Thu; SG's Thu session does not
  // count on Fri, Sat or Sun).
  function inToday(cal, market, nowMs, dayDate) {
    var m = cal && cal.markets && cal.markets[market];
    if (!m || !dayDate) return false;
    var s = marketState(cal, market, nowMs);
    if (dayDate !== s.session) return false;
    if (m.kind === 'always' || s.state === 'OPEN' || s.state === 'LUNCH') return true;
    var endHm = m.kind === 'weekly' ? (s.why === 'daily break' ? m.dailyBreak[0] : m.close[1]) : sessionsOn(m, s.session).slice(-1)[0][1];
    return sgtDay(zonedMs(s.session, endHm, m.tz)) === sgtDay(nowMs);
  }
  // a wall time (date + "HH:MM") in a time zone -> UTC ms
  function zonedMs(date, hhmm, tz) {
    var want = Date.parse(date + 'T' + hhmm + ':00Z'), g = want;
    for (var i = 0; i < 3; i++) { var w = wall(g, tz); g += want - (Date.parse(w.date + 'T00:00:00Z') + w.min * 60000); }
    return g;
  }

  // S1: the risk sizer (Accountant's M3 ruling, 2026-12-24). o: { account (text, "10,000.00" ok), accountCur (SGD | USD |
  // MYR, null when a number was stored before the currency was asked), riskPct (capped at 2; missing -> 1), share (same-day
  // signals sharing it), perUnit (1R per unit, quote currency), quoteCur, step (the trading step), rates (FX rows) }.
  // Budget = account x pct / (100 x share), in the account currency; in the quote currency at the shown rates via S$
  // (x rate(account->S$) / rate(quote->S$)); size = floor(budget / perUnit / step) x step, so the loss never exceeds it.
  // Exact decimals; each amount rounded once to cents for display. No currency, rate or amount -> { error }, never US$.
  function riskSize(o) {
    o = o || {};
    if (!o.accountCur) return { error: 'currency' };
    var acct; try { acct = D(String(o.account == null ? '' : o.account).trim().replace(/,/g, '')); } catch (e) { return { error: 'account' }; }
    if (acct.n <= 0n) return { error: 'account' };
    var per, st; try { per = D(o.perUnit); st = D(o.step == null ? '0.0001' : o.step); } catch (e) { return { error: 'risk' }; }
    if (per.n <= 0n || st.n <= 0n) return { error: 'risk' };
    var k = { n: 1n, d: 1n }, pairs = [];
    if (o.accountCur !== o.quoteCur) {
      var ra = toSgd(o.accountCur, o.rates), rq = toSgd(o.quoteCur, o.rates);
      if (!ra.rate) return { error: 'no rate', pair: ra.pair };
      if (!rq.rate) return { error: 'no rate', pair: rq.pair };
      k = div(ra.rate, rq.rate); pairs = [ra, rq].filter(function (x) { return x.row; }).map(function (x) { return { pair: x.row.symbol, rate: String(x.row.price), as_of: x.row.as_of || null }; });
    }
    var rp = Number(o.riskPct), pct, share = BigInt(Math.max(1, Math.floor(Number(o.share) || 1)));
    try { pct = !(rp > 0) ? D('1') : rp > 2 ? D('2') : D(o.riskPct); } catch (e) { return { error: 'risk' }; }   // "1e0": not exact decimal text
    var budget = div(mul(acct, pct), { n: 100n * share, d: 1n }), bq = mul(budget, k);
    var units = (bq.n * per.d * st.d) / (bq.d * per.n * st.n), size = mul({ n: units, d: 1n }, st), loss = mul(size, per);
    var dp = st.d.toString().length - 1;
    return { budget: toCents(budget), budgetQuote: toCents(bq), size: fixed(size, dp), loss: toCents(loss), lossAcct: toCents(div(loss, k)),
      pct: fixed(pct, dpOf(fixed(pct, 4).replace(/0+$/, ''))), each: fixed(div(pct, { n: share, d: 1n }), 2), share: Number(share),
      accountCur: o.accountCur, quoteCur: o.quoteCur, rates: pairs };
  }
  // a currency's rate to S$ from the FX rows (direct XXXSGD, or 1 / SGDXXX); S$ is 1
  function toSgd(cur, rates) {
    if (cur === 'SGD') return { rate: { n: 1n, d: 1n }, row: null, pair: null };
    var r = findRate(rates, cur + 'SGD'), rv = posRate(r);   // a rate above 0 only (code review should-fix b)
    if (rv) return { rate: rv, row: r, pair: r.symbol };
    var inv = findRate(rates, 'SGD' + cur), iv = posRate(inv);
    if (iv) return { rate: div({ n: 1n, d: 1n }, iv), row: inv, pair: inv.symbol };
    return { rate: null, row: null, pair: cur + 'SGD' };
  }

  // Plain words for a left-out 'split?' row (code review should-fix a, 2026-12-26): which way and about how far the price
  // moved. '1/20' with the price under the last close -> 'about 1/20 of the last close (split?)'; over it -> 'about 20x
  // the last close (split?)'; no ratio (the job's 'suspect') -> 'price marked suspect by the price job (split?)'. { en, zh }
  function splitWords(ratio, price, prev) {
    if (!ratio) return { en: 'price marked suspect by the price job (split?)', zh: '价格被价格任务标记为可疑（拆股？）' };
    var ab = String(ratio).split('/'), up = false;
    try { up = !isBlank(prev) && !isBlank(price) && sub(D(price), D(prev)).n > 0n; } catch (e) { up = false; }
    if (!up) return { en: 'about ' + ratio + ' of the last close (split?)', zh: '约为上次收盘价的 ' + ratio + '（拆股？）' };
    var x = fixed(div(D(ab[1]), D(ab[0])), 2).replace(/0+$/, '').replace(/\.$/, '');
    return { en: 'about ' + x + '× the last close (split?)', zh: '约为上次收盘价的 ' + x + ' 倍（拆股？）' };
  }

  // A ratio as fixed decimal text for the database (snapshots' day_return), rounded half away from zero.
  function ratioText(r, dp) {
    if (r == null) return null;
    var q = roundHalfAway(div(D(r.num), D(r.den)), dp), neg = q < 0n, a = abs(q), p = 10n ** BigInt(dp);
    return (neg ? '-' : '') + (a / p).toString() + '.' + (a % p).toString().padStart(dp, '0');
  }

  return {
    VERSION: VERSION, isQuiet: isQuiet, srcDelayMin: srcDelayMin, srcLabel: srcLabel, OZ_G: OZ_G, PNL_LABEL: PNL_LABEL, MARKET_ORDER: MARKET_ORDER, DELAY_GRACE_MIN: DELAY_GRACE_MIN,
    line: line, block: block, blocks: blocks, allocate: allocate, approx: approx, isDelayed: isDelayed,
    fmtPct: fmtPct, fmtMoney: fmtMoney, fmtQty: fmtQty, fmtPrice: fmtPrice, parseNum: parseNum, unitsHint: unitsHint,
    marketState: marketState, CALENDAR_OLD: CALENDAR_OLD, barDayOk: barDayOk, lineCtx: lineCtx, priceDate: priceDate, ratioText: ratioText,
    inToday: inToday, riskSize: riskSize, splitRatio: function (price, prev) { return splitRatio(D(price), D(prev)); }, splitWords: splitWords, APPROX_LABEL: APPROX_LABEL,
    tradeOpen: tradeOpen, tradeClose: tradeClose, tradeTotals: tradeTotals, tradeCheck: tradeCheck, fmtR: fmtR,
    _exact: { D: D, mul: mul, div: div, sub: sub, roundHalfAway: roundHalfAway },
  };
});

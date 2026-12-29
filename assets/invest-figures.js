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
   - R6 A US/SG/MY price more than 20% away from the previous close: left out, "check holding" (a split or bonus issue).
   - R7 Allocation in a block: tenths by largest remainder, adding to 100.0; ties: larger value, then symbol A-Z.
   - R8 Percent: 2 dp, half away from zero, sign shown, never "-0.00%". PnL is "price PnL (excl. dividends)".
   No DOM, no network. Plain text out; the page sets it with textContent. */
(function (root, factory) {
  var F = factory();
  if (typeof module === 'object' && module.exports) module.exports = F;
  else root.InvestFigures = F;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '1.1.0';   // 1.1.0: a block's day change counts only the lines on its latest price date (oneDay; page and snapshots)
  var OZ_G = '31.1034768';                       // grams in a troy ounce, exact
  var PNL_LABEL = 'price PnL (excl. dividends)';
  var CHECK_MARKETS = { US: 1, SG: 1, MY: 1 };   // R6 applies to stocks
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
  // c: { state: OPEN | LUNCH | CLOSED, now, as_of, delayMin }            (lineCtx() builds it from the calendar)
  function line(h, p, c) {
    h = h || {}; c = c || {};
    var base = { symbol: h.symbol, market: h.market, currency: h.currency, unit: h.unit || 'unit', account: h.account || '' };
    var res = function (o) {
      var r = { status: o.status, reason: o.reason || null, symbol: base.symbol, market: base.market, currency: base.currency,
        unit: base.unit, account: base.account, value: null, cost: null, pnl: null, pnlPct: null, prevV: null, dayChg: null,
        flags: { delayed: false, suspect: !!(p && p.status === 'suspect'), closed: c.state !== 'OPEN', date: p && p.price_date ? String(p.price_date) : null } };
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
    if (CHECK_MARKETS[h.market] && prev) {
      var diff = sub(price, prev);                 // |last - prev| > 20% of prev  <=>  5|diff| > prev
      if (5n * abs(diff.n) * prev.d > prev.n * diff.d) return res({ status: 'LEFT_OUT', reason: 'check holding', cost: cost });
    }
    var value = toCents(mul(q, price)), prevV = prev ? toCents(mul(q, prev)) : null;
    var pnl = value - cost;
    return res({ status: 'OK', value: value, cost: cost, pnl: pnl, pnlPct: cost > 0 ? { num: pnl, den: cost } : null,
      prevV: prevV, dayChg: prevV != null ? value - prevV : null, flags: { delayed: isDelayed(c) } });
  }

  // R5: OPEN and older than delay + 20 min, from the source's own time. An unknown time while open counts as delayed.
  function isDelayed(c) {
    if (!c || c.state !== 'OPEN') return false;
    var now = typeof c.now === 'number' ? c.now : Date.parse(c.now), at = typeof c.as_of === 'number' ? c.as_of : Date.parse(c.as_of);
    if (!isFinite(at) || !isFinite(now)) return true;
    return (now - at) / 60000 > (Number(c.delayMin) || 0) + DELAY_GRACE_MIN;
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
  // Only for views across markets (owner's default: S$). Each block value x the FX row's rate, rounded to cents;
  // a block with no rate is listed as missing, never guessed. rates: inv_prices rows of market FX (symbol USDSGD,
  // currency SGD). Shares across blocks use the same largest-remainder rule.
  function approx(blockList, rates, target) {
    var parts = [], missing = [];
    (blockList || []).forEach(function (b) {
      if (b.currency === target) { parts.push({ market: b.market, currency: b.currency, value: b.value, approx: b.value, pair: null, rate: null, as_of: null, source: null }); return; }
      var direct = findRate(rates, b.currency + target), inverse = direct ? null : findRate(rates, target + b.currency);
      if (!direct && !inverse) { missing.push({ market: b.market, currency: b.currency, value: b.value }); return; }
      var v = { n: BigInt(b.value), d: 1n };
      var a = direct ? Number(roundHalfAway(mul(v, D(direct.price)), 0)) : Number(roundHalfAway(div(v, D(inverse.price)), 0));
      var r = direct || inverse;
      parts.push({ market: b.market, currency: b.currency, value: b.value, approx: a, pair: r.symbol, rate: String(r.price), as_of: r.as_of || null, source: r.source || null });
    });
    var total = parts.reduce(function (s, x) { return s + x.approx; }, 0);
    var shares = allocate(parts.map(function (x) { return { symbol: x.market + '/' + x.currency, value: x.approx }; }));
    return { currency: target, total: total, parts: parts, missing: missing, shares: shares };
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
  function lineCtx(cal, market, nowMs, p) {
    var s = marketState(cal, market, nowMs);
    return { state: s.state, now: nowMs, as_of: p ? p.as_of : null, delayMin: p ? Number(p.delayed_by) || 0 : 0, session: s.session, why: s.why };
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
  // A ratio as fixed decimal text for the database (snapshots' day_return), rounded half away from zero.
  function ratioText(r, dp) {
    if (r == null) return null;
    var q = roundHalfAway(div(D(r.num), D(r.den)), dp), neg = q < 0n, a = abs(q), p = 10n ** BigInt(dp);
    return (neg ? '-' : '') + (a / p).toString() + '.' + (a % p).toString().padStart(dp, '0');
  }

  return {
    VERSION: VERSION, OZ_G: OZ_G, PNL_LABEL: PNL_LABEL, MARKET_ORDER: MARKET_ORDER, DELAY_GRACE_MIN: DELAY_GRACE_MIN,
    line: line, block: block, blocks: blocks, allocate: allocate, approx: approx, isDelayed: isDelayed,
    fmtPct: fmtPct, fmtMoney: fmtMoney, fmtQty: fmtQty, fmtPrice: fmtPrice, parseNum: parseNum, unitsHint: unitsHint,
    marketState: marketState, CALENDAR_OLD: CALENDAR_OLD, barDayOk: barDayOk, lineCtx: lineCtx, priceDate: priceDate, ratioText: ratioText,
    tradeOpen: tradeOpen, tradeClose: tradeClose, tradeTotals: tradeTotals, tradeCheck: tradeCheck, fmtR: fmtR,
    _exact: { D: D, mul: mul, div: div, sub: sub, roundHalfAway: roundHalfAway },
  };
});

/* Investment Office, Release 2, T2: the Signals board, its analytics panel and the 2F wall (spec
   review/invest-trading-ux-spec.md §1, §5; levels review/invest-alerts.md; plan review/invest-finish-plan.md #9).
   Rows come from the Strategist's own brief rows (005 inv_briefs, kind 'signal' / 'watch'), one per instrument the owner
   holds or watches. The CEO's ruling: only a spot LONG on the 7 tested coins (ETH BNB LTC XRP ADA DOGE SOL) is a SIGNAL,
   with entry, SL and TP; everything else that fires is WATCH, with its analytics and no trade levels (a 'signal' row for
   another market or direction is shown as WATCH and its levels are not shown). Nothing trades: the owner decides.
   No sample rows on the real page: with no brief yet the board says so, and with briefs but no signal, why, per market. */
(function (root, factory) {
  var S = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = S;
  else root.InvestSignals = S;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var COINS7 = ['ETH', 'BNB', 'LTC', 'XRP', 'ADA', 'DOGE', 'SOL'];
  var MK = { US: ['US', '美股'], SG: ['SG', '新加坡'], MY: ['MY', '马股'], CRYPTO: ['Crypto', '加密'], GOLD: ['XAUUSD', 'XAUUSD'], FX: ['Forex', '外汇'] };
  var GROUP = { US: 'stocks', SG: 'stocks', MY: 'stocks', CRYPTO: 'crypto', GOLD: 'xauusd', FX: 'forex' };
  var LABEL = ['For your own decisions, not financial advice. Nothing trades automatically.', '仅供你自行决策，并非投资建议。不会自动交易。'];
  var WINRATE = ['High win rate ≠ profit: on gold, taking profit at 0.33R won 73% of trades and still lost money after costs.', '高胜率 ≠ 盈利：黄金在 0.33R 止盈胜率 73%，扣除成本后仍然亏损。'];
  var up = function (s) { return String(s || '').toUpperCase(); };
  var base = function (s) { return up(s).replace(/[-/ ]?USDT?$/, ''); };

  // SIGNAL only for a spot coin LONG on the 7 tested coins; any other fired row is WATCH
  function levelOf(b) {
    if (!b || (b.kind !== 'signal' && b.kind !== 'watch')) return 'quiet';
    var p = b.payload || {}, m = p.market || b.market;
    return b.kind === 'signal' && m === 'CRYPTO' && up(p.direction) === 'LONG' && COINS7.indexOf(base(p.symbol)) >= 0 ? 'SIGNAL' : 'WATCH';
  }
  var same = function (m, s, b) { var p = (b && b.payload) || {}; return (p.market || b.market) === m && (base(p.symbol) === base(s) || up(p.symbol) === up(s)); };
  // one row per instrument held or watched: its newest brief row of the last 2 days (signal or watch), its price
  function board(d, now) {
    d = d || {}; now = now || Date.now();
    var seen = {}, list = [];
    (d.holdings || []).concat(d.watch || []).forEach(function (x) { var k = x.market + '/' + up(x.symbol); if (!seen[k]) { seen[k] = 1; list.push({ market: x.market, symbol: up(x.symbol) }); } });
    var fresh = (d.briefs || []).filter(function (b) { return (b.kind === 'signal' || b.kind === 'watch') && Date.parse(b.created_at) > now - 2 * 864e5; })
      .sort(function (a, b) { return Date.parse(b.created_at) - Date.parse(a.created_at); });
    fresh.forEach(function (b) { var p = b.payload || {}, m = p.market || b.market, s = up(p.symbol), k = m + '/' + s; if (m && s && !seen[k] && !list.some(function (x) { return x.market === m && base(x.symbol) === base(s); })) { seen[k] = 1; list.push({ market: m, symbol: s }); } });   // a fresh signal, even if not held or watched
    var rows = list.map(function (x) {
      var b = fresh.filter(function (r) { return same(x.market, x.symbol, r); })[0] || null, p = (b && b.payload) || {};
      var px = (d.prices || []).filter(function (r) { return r.market === x.market && up(r.symbol) === x.symbol; })[0] || null;
      var level = levelOf(b);
      return { market: x.market, symbol: x.symbol, level: level, brief: b, dir: b ? (up(p.direction) === 'SHORT' ? 'short' : 'long') : null, price: px,
        plan: level === 'SIGNAL' ? { entry: p.entry, zone: p.entry_zone, sl: p.stop, tp1: (p.targets || [])[0] || p.target, tp2: (p.targets || [])[1] || null, timeStop: p.time_stop_date || null } : null };
    });
    var order = { SIGNAL: 0, WATCH: 1, quiet: 2 };
    return rows.sort(function (a, b) { return order[a.level] - order[b.level] || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0); });
  }
  // the stats line for the fired direction: "Win 35% · avg +0.19R · n 486 · 2R"; WATCH adds "· no trade levels"
  function statLine(r, tr) {
    tr = tr || function (en) { return en; };
    var L = r.level === 'SIGNAL' && r.brief && r.brief.payload && r.brief.payload.tested_long;
    if (L && L.n) return tr('Win ', '胜率 ') + L.win2 + '% · ' + tr('avg ', '平均 ') + (L.avg2 > 0 ? '+' : '') + Number(L.avg2).toFixed(2) + 'R · n ' + L.n + ' · 2R · ' + tr('long only', '仅做多');   // fix B
    var t = r.brief && r.brief.payload && r.brief.payload.tested;
    var s = !t || !t.n ? tr('Not tested yet', '尚未测试') : (t.hit2 != null ? tr('Win ', '胜率 ') + t.hit2 + '% · ' : '') + tr('avg ', '平均 ') + (isFinite(Number(t.avg2)) && t.avg2 != null ? (t.avg2 > 0 ? '+' : '') + Number(t.avg2).toFixed(2) : '—') + 'R · n ' + t.n + ' · 2R';
    return r.level === 'WATCH' ? s + tr(' · no trade levels', ' · 无交易价位') : s;
  }
  // The live check of a fired coin SIGNAL (review/invest-brief-fix.md §3): the price the page already streams (invest-live.js,
  // Binance) against the plan, until the entry window closes at the next coin daily close (08:00 SGT). The signal itself stays
  // on completed daily bars; this only says where the price is now. Inside the zone, the levels move with the fill (as tested).
  function liveCheck(r, now) {
    if (!r || r.level !== 'SIGNAL' || !r.plan || !r.brief) return null;
    var p = r.brief.payload || {}, bar = (p.data && p.data.bar_date) || null, tr2 = function (en, zh) { return [en, zh]; };
    var closeAt = bar ? Date.parse(bar + 'T00:00:00Z') + 2 * 864e5 : null;       // bar D closes 00:00 UTC D+1; the window runs to the next close
    if (closeAt && now >= closeAt) return { state: 'closed', words: tr2('Entry window closed: the next daily close (08:00 SGT) has passed.', '入场时段已结束：下一个日收盘（新加坡时间 08:00）已过。') };
    var px = r.price && r.price.live ? Number(r.price.price) : null;
    if (!(px > 0)) return { state: 'nolive', words: tr2('No live price now: the check needs the streamed coin price.', '暂无实时价格：此检查需要实时币价。') };
    var z = r.plan.zone || [r.plan.entry, r.plan.entry], sl = Number(r.plan.sl), t1 = Number(r.plan.tp1), atr = Number(p.atr14);
    // the rule was tested with the fill at the 08:00 SGT open (the day's Binance open, the live layer's base for this coin):
    // an open outside the zone means the rule skipped it, whatever the price does later in the window
    var o = r.price.base === 'binance-open' && !r.price.base_wait && Number(r.price.prev_close) > 0 ? Number(r.price.prev_close) : null;
    var fo = function (v) { var F = root.InvestFigures; return F && F.fmtPrice ? F.fmtPrice(String(Number(Number(v).toFixed(8))), r.market) : String(v); };
    if (o != null && (o > Number(z[1]) || o < Number(z[0]))) return { state: 'missed', px: px, open: o, words: tr2('Missed at the 08:00 open (it opened outside the entry zone): the rule skips this one.', '在 08:00 开盘时已错过（开盘价不在入场区间）：规则跳过此信号。') };
    if (px <= sl) return { state: 'stop', px: px, words: tr2('Stop reached: the signal is void.', '已触及止损：信号作废。') };
    if (t1 > 0 && px >= t1) return { state: 't1', px: px, words: tr2('T1 reached: the move is missed.', '已到目标 1：已错过。') };
    if (px > Number(z[1])) return { state: 'above', px: px, words: tr2('Above the entry zone: the rule doesn\'t chase.', '高于入场区间：规则不追价。') };
    if (px < Number(z[0])) return { state: 'below', px: px, words: tr2('Below the entry zone (above the stop).', '低于入场区间（高于止损）。') };
    if (o != null) return { state: 'near', px: px, open: o, words: tr2('Close to, but not, the tested entry (the 08:00 open, ' + fo(o) + ').', '接近但不是测试的入场价（08:00 开盘价 ' + fo(o) + '）。'), levels: atr > 0 ? { sl: o - 2 * atr, tp1: o + 4 * atr, tp2: o + 6 * atr } : null };   // the levels of the tested fill
    return { state: 'zone', px: px, words: tr2('Inside the entry zone (the 08:00 open is not known here).', '在入场区间内（此处未知 08:00 开盘价）。'), levels: atr > 0 ? { sl: px - 2 * atr, tp1: px + 4 * atr, tp2: px + 6 * atr } : null };
  }
  // What "Add a trade" may pre-fill (the reviewer, 17 Dec): only a fill the rule allows now, at the live price, with the stop and
  // target moved with it (-2 ATR, +4 ATR, as tested), so the size from the sizer never risks more than the cap. That is the live
  // check's in-zone state with the 08:00 open inside the zone. Otherwise no levels, and why.
  function prefillFor(r, now) {
    var c = liveCheck(r, now), atr = r.brief && r.brief.payload ? Number(r.brief.payload.atr14) : NaN, n = function (v) { return String(Number(v.toFixed(8))); };
    if (c && c.state === 'near' && atr > 0 && c.px > 0) return { levels: { entry: n(c.px), sl: n(c.px - 2 * atr), tp: n(c.px + 4 * atr) } };
    if (!c) return { why: ['a WATCH has no trade levels', '观察信号没有交易价位'] };
    if (c.state === 'zone') return { why: ['the 08:00 open is not known here, so the tested entry can\'t be checked', '此处未知 08:00 开盘价，无法核对测试的入场'] };
    return { why: [c.words[0], c.words[1]] };
  }
  function counts(rows) { var c = { SIGNAL: 0, WATCH: 0, quiet: 0 }; rows.forEach(function (r) { c[r.level]++; }); return c; }
  // No signal today: why, one line per market (the Market Strategist, 2026-12-30). Only a spot coin long can be a Signal
  // (CEO ruling 15 Dec); the other markets have no tested signal rule, so they are Watch only. No live figure in these words.
  var NO_SIGNAL = [
    ['CRYPTO', 'Crypto', '加密', 'No signal today. A signal needs one of the 7 tested coins to close above its 20-day high and its 200-day average.', '今日无信号。需要 7 个测试过的币种之一收盘高于其 20 日高点和 200 日均线。'],
    ['GOLD', 'XAUUSD', 'XAUUSD', 'No signal: trend facts only. The tested rule fits gold held without leverage: tell us how you hold gold.', '无信号：只列走势事实。测试过的规则适用于不加杠杆持有的黄金：请告诉我们你如何持有黄金。'],
    ['US', 'US', '美股', 'No signal: no tested signal rule for US stocks yet. Watch only.', '无信号：美股还没有通过测试的信号规则。仅观察。'],
    ['SG', 'SG', '新股', 'No signal: no tested signal rule yet. The breakout rule lost after costs.', '无信号：还没有通过测试的信号规则。突破规则扣除成本后亏损。'],
    ['MY', 'MY', '马股', 'No signal: no tested signal rule yet. The breakout rule lost after costs.', '无信号：还没有通过测试的信号规则。突破规则扣除成本后亏损。']];
  function noSignal(lang) { return NO_SIGNAL.map(function (x) { return { market: x[0], name: lang === 'zh' ? x[2] : x[1], text: lang === 'zh' ? x[4] : x[3] }; }); }
  var NO_BRIEF = ['No brief yet.', '还没有简报。'];

  // text over at most n lines of maxW px (at spaces, or anywhere for 中文); "…" ends the last line only when text is left
  function wrapText(g, text, maxW, n) {
    var out = [], rest = String(text).trim();
    while (rest && out.length < n) {
      if (g.measureText(rest).width <= maxW) { out.push(rest); rest = ''; break; }
      var cut = rest.length; while (cut > 1 && g.measureText(rest.slice(0, cut)).width > maxW) cut--;
      var sp = rest.lastIndexOf(' ', cut), at = sp > cut / 2 ? sp : cut; out.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
    }
    if (rest) { var last = out[out.length - 1] + ' ' + rest; while (last.length > 1 && g.measureText(last + '…').width > maxW) last = last.slice(0, -1); out[out.length - 1] = last.trim() + '…'; }
    return out;
  }

  // ---------------------------------------------------------------- the 2F wall (a canvas the 3D office draws on a board)
  // the same rows in the same order, the top 10; far: title and counts; the label and the ruling at the foot
  function drawWall(g, W, H, rows, opt) {
    opt = opt || {}; var tr = function (en, zh) { return opt.lang === 'zh' ? zh : en; }, c = counts(rows), px = function (n) { return Math.round(n * W / 1600); };
    g.save(); g.fillStyle = '#0b1220'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#e8edf4'; g.font = '800 ' + px(64) + 'px sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.fillText(tr('Signals', '信号'), px(40), px(90));
    g.font = '600 ' + px(34) + 'px sans-serif'; g.fillStyle = '#9aa7b8';
    g.fillText(c.SIGNAL + tr(' Signal · ', ' 个信号 · ') + c.WATCH + tr(' Watch · ', ' 个观察 · ') + c.quiet + tr(' quiet', ' 个无'), px(40), px(140));
    var shown = rows.filter(function (r) { return r.level !== 'quiet'; }).slice(0, 10), y = px(210);
    if (!shown.length && (opt.empty || !opt.briefs)) { g.fillStyle = '#9aa7b8'; g.font = '600 ' + px(38) + 'px sans-serif'; g.fillText(opt.empty || tr(NO_BRIEF[0], NO_BRIEF[1]), px(40), y); }
    else if (!shown.length) noSignal(opt.lang).forEach(function (m) {
      g.fillStyle = '#e8edf4'; g.font = '800 ' + px(30) + 'px sans-serif'; g.fillText(m.name, px(40), y);
      g.fillStyle = '#9aa7b8'; g.font = '600 ' + px(26) + 'px sans-serif';
      wrapText(g, m.text, W - px(300), 2).forEach(function (l, i) { g.fillText(l, px(260), y + i * px(34)); }); y += px(96);
    });
    shown.forEach(function (r) {
      var sig = r.level === 'SIGNAL';
      g.fillStyle = sig ? '#22d3ee' : 'rgba(0,0,0,0)'; g.strokeStyle = sig ? '#22d3ee' : '#ffbf47'; g.lineWidth = px(4);
      g.beginPath(); g.rect(px(40), y - px(38), px(190), px(50)); if (sig) g.fill(); g.stroke();
      g.fillStyle = sig ? '#0b1220' : '#ffbf47'; g.font = '800 ' + px(30) + 'px sans-serif'; g.fillText(sig ? tr('SIGNAL', '信号') : tr('WATCH', '观察'), px(56), y);
      g.fillStyle = '#e8edf4'; g.font = '800 ' + px(38) + 'px sans-serif'; g.fillText(r.symbol, px(260), y);
      g.fillStyle = r.dir === 'short' ? '#ff7a7a' : '#3ecf8e'; g.font = '700 ' + px(32) + 'px sans-serif'; g.fillText(r.dir === 'short' ? tr('▼ Short', '▼ 做空') : tr('▲ Long', '▲ 做多'), px(500), y);
      g.fillStyle = '#9aa7b8'; g.font = '600 ' + px(28) + 'px sans-serif'; g.fillText(statLine(r, tr), px(720), y);
      y += px(74);
    });
    g.fillStyle = '#9aa7b8'; g.font = '600 ' + px(26) + 'px sans-serif';
    g.fillText(tr(LABEL[0], LABEL[1]), px(40), H - px(70));
    g.fillText(tr('Only spot coin longs are SIGNAL (with entry, SL and TP); the rest is WATCH, with no trade levels.', '只有现货币多单为信号（含入场、止损、止盈）；其余为观察，无交易价位。'), px(40), H - px(30));
    g.restore();
  }

  // ---------------------------------------------------------------- the board screen
  // ctx: { lang, cal, F, now(), data: { holdings, watch, prices, briefs }, series(market, symbol) -> Promise<{ bars }>, onAddTrade(prefill), fake }
  function render(host, ctx) {
    var U = root.InvestUI, el = U.el, ap = U.ap, btn = U.btn, tr = U.trOf(ctx.lang), now = ctx.now ? ctx.now() : Date.now(), F = ctx.F || root.InvestFigures;
    var rows = board(ctx.data, now), c = counts(rows), filter = 'all', showQuiet = false;
    var newest = (ctx.data.briefs || []).reduce(function (m, b) { return Math.max(m, Date.parse(b.created_at) || 0); }, 0);
    host.textContent = '';
    var head = ap(el('div', 'tr-head'), el('h2', null, tr('Signals', '信号')), newest ? el('span', 'tr-meta', tr('updated ', '更新于 ') + U.sgt(newest, true) + ' SGT') : null);
    var counts$ = el('p', 'tr-counts', c.SIGNAL + tr(' Signal · ', ' 个信号 · ') + c.WATCH + tr(' Watch · ', ' 个观察 · ') + c.quiet + tr(' quiet', ' 个无'));
    var filters = el('div', 'tr-filters'); filters.setAttribute('role', 'group'); filters.setAttribute('aria-label', tr('Filter', '筛选'));
    [['all', 'All', '全部'], ['stocks', 'Stocks', '股票'], ['forex', 'Forex', '外汇'], ['crypto', 'Crypto', '加密'], ['xauusd', 'XAUUSD', 'XAUUSD']].forEach(function (f) {
      var b = btn('tr-chip', tr(f[1], f[2]), function () { filter = f[0]; draw(); }); b.dataset.f = f[0]; filters.appendChild(b);
    });
    var ul = el('ul', 'tr-list');
    function draw() {
      filters.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.f === filter)); });
      ul.textContent = '';
      var list = rows.filter(function (r) { return filter === 'all' || GROUP[r.market] === filter; }), quiet = list.filter(function (r) { return r.level === 'quiet'; });
      if (!(ctx.data.briefs || []).some(function (b) { return b.kind === 'signal' || b.kind === 'watch'; })) {
        if (!(ctx.data.briefs || []).length) ul.appendChild(el('li', 'tr-empty', tr(NO_BRIEF[0], NO_BRIEF[1])));
        else noSignal(ctx.lang).forEach(function (m) { ul.appendChild(ap(el('li', 'tr-empty'), el('b', null, m.name + ' · '), document.createTextNode(m.text))); });
      }
      list.filter(function (r) { return r.level !== 'quiet' || showQuiet; }).forEach(function (r) { ul.appendChild(rowNode(r)); });
      if (quiet.length && !showQuiet) ul.appendChild(ap(el('li', 'tr-more'), btn('link', tr('Show ' + quiet.length + ' quiet', '显示 ' + quiet.length + ' 个无信号'), function () { showQuiet = true; draw(); })));
    }
    function priceWords(r) {
      var p = r.price; if (!p || !p.price) return tr('no price yet', '尚无价格');
      var at = Date.parse(p.as_of);
      return F.fmtPrice(p.price, r.market) + ' · ' + (p.live && root.InvestLive ? root.InvestLive.label(p, ctx.lang) : U.sgt(at, true) + ' SGT · ' + U.ago(at, now, tr));
    }
    function rowNode(r) {
      var li = el('li', 'tr-row sig ' + r.level.toLowerCase()), b = btn('tr-open', null, function () { panel(r); }, r.symbol + ' ' + r.level);
      var lvl = el('span', 'tr-lvl ' + r.level.toLowerCase(), r.level === 'SIGNAL' ? '● ' + tr('SIGNAL', '信号') : r.level === 'WATCH' ? '◐ ' + tr('WATCH', '观察') : tr('quiet', '无'));
      var dir = r.dir ? el('span', 'tr-dir ' + (r.dir === 'long' ? 'up' : 'down'), r.dir === 'long' ? tr('▲ Long', '▲ 做多') : tr('▼ Short', '▼ 做空')) : null;
      ap(b, ap(el('div', 'tr-l1'), lvl, el('b', null, r.symbol), dir, el('span', 'tr-mk', tr(MK[r.market][0], MK[r.market][1]))),
        el('div', 'tr-l2', priceWords(r)),
        r.brief ? el('div', 'tr-l3', String((r.brief.payload || {}).reason || '')) : null,
        r.brief ? el('div', 'tr-l4', statLine(r, tr)) : null, (function () { var c = liveCheck(r, now); return c ? el('div', 'tr-l5 live-' + c.state, '◉ ' + tr(c.words[0], c.words[1])) : null; })());
      return ap(li, b);
    }
    function panel(r) {
      var p = (r.brief && r.brief.payload) || {}, body = el('div', 'tr-stack');
      ap(body, el('p', 'tr-meta', (r.level === 'SIGNAL' ? tr('SIGNAL', '信号') : r.level === 'WATCH' ? tr('WATCH', '观察') : tr('quiet', '无')) + (r.dir ? ' · ' + (r.dir === 'long' ? tr('▲ Long', '▲ 做多') : tr('▼ Short', '▼ 做空')) : '') +
        (p.data && p.data.source ? ' · ' + p.data.source : '') + ' · ' + priceWords(r)));
      var chart = el('div', 'tr-chart'); ap(body, chart); drawChart(chart, r);
      if (r.plan) {
        var dl = el('dl', 'tr-plan'), dp = function (v) { return v == null ? '—' : F.fmtPrice(String(Number(v).toFixed(8)), r.market); };
        [[tr('Entry zone', '入场区间'), r.plan.zone ? dp(r.plan.zone[0]) + ' – ' + dp(r.plan.zone[1]) : dp(r.plan.entry)], [tr('Stop (SL)', '止损'), dp(r.plan.sl)], [tr('Target 1 (2R)', '目标 1（2R）'), dp(r.plan.tp1)],
          [tr('Target 2 (3R)', '目标 2（3R）'), dp(r.plan.tp2)], [tr('Time stop', '时间止损'), r.plan.timeStop || '—']].forEach(function (x) { ap(dl, el('dt', null, x[0]), el('dd', null, x[1])); });
        ap(body, el('h3', null, tr('Trade plan', '交易计划')), dl);
        var lc = liveCheck(r, now);
        if (lc) ap(body, el('h3', null, tr('Live check', '实时检查')), el('p', 'tr-l5 live-' + lc.state, (lc.px ? F.fmtPrice(String(lc.px), r.market) + ' (' + tr('live', '实时') + ') · ' : '') + tr(lc.words[0], lc.words[1])),
          lc.levels ? el('p', 'tr-note', (lc.open != null ? tr('At the 08:00 open (the tested fill): stop ', '按 08:00 开盘价（测试的成交价）：止损 ') : tr('At today\'s price: stop ', '按当前价：止损 ')) + dp(lc.levels.sl) + ' · T1 ' + dp(lc.levels.tp1) + ' · T2 ' + dp(lc.levels.tp2) + tr(' (the levels move with the fill, as tested)', '（价位随成交价移动，与测试一致）')) : null);
        var acct = el('input'); acct.type = 'text'; acct.setAttribute('inputmode', 'decimal'); acct.id = 'tr-acct'; acct.value = localStore('inv.account') || '';
        // M3 (Accountant, 2026-12-24): the account's own currency, asked once and kept; a number stored before this has
        // none, so the size waits for the pick: never read as US$
        var cur = el('select'); cur.id = 'tr-acctcur'; cur.setAttribute('aria-label', tr('Account currency', '账户货币'));
        var saved = localStore('inv.accountCur'); if (!ACCT_CUR.some(function (c) { return c[0] === saved; })) saved = '';
        if (!saved) { var o0 = el('option', null, tr('Currency?', '货币？')); o0.value = ''; cur.appendChild(o0); }
        ACCT_CUR.forEach(function (c) { var o = el('option', null, c[1]); o.value = c[0]; cur.appendChild(o); }); cur.value = saved;
        var out = el('p', 'tr-note tr-size'), lab = el('label', null, tr('Account size (kept on this device only)', '账户规模（只保存在本设备）')); lab.htmlFor = 'tr-acct';
        var calc = function () {
          // fix C: the signal's own risk (risk_pct, risk_per_unit), not a hard-coded 1%; D: same-day coin signals share it
          localStore('inv.account', acct.value);
          // 1R per unit as exact text (176.03 - 172.70 = 3.33, never the float 3.3299999999999983); none -> riskSize says so
          var X = F._exact, per = null;
          try { if (Number(p.risk_per_unit) > 0) per = Number(p.risk_per_unit); else { var dist = X.sub(X.D(String(r.plan.entry)), X.D(String(r.plan.sl))); per = { n: dist.n < 0n ? -dist.n : dist.n, d: dist.d }; } } catch (e) { per = null; }
          var day = function (x) { return x && x.brief ? String(x.brief.created_at).slice(0, 10) : ''; }, k = (localStore('inv.coinRisk') || 'shared') === 'shared' ? rows.filter(function (x) { return x.level === 'SIGNAL' && day(x) === day(r); }).length || 1 : 1;
          var z = String(acct.value || '').trim() ? F.riskSize({ account: acct.value, accountCur: cur.value || null, riskPct: p.risk_pct, share: k, perUnit: per, quoteCur: 'USD',
            step: stepOf(r.symbol), rates: (ctx.data.prices || []).filter(function (x) { return x.market === 'FX'; }) }) : null;
          out.textContent = sizeWords(z, k, r.symbol, F, tr);
        };
        acct.addEventListener('input', calc);
        cur.addEventListener('change', function () { if (cur.value) { localStore('inv.accountCur', cur.value); var blank = cur.querySelector('option[value=""]'); if (blank) cur.removeChild(blank); } calc(); });
        calc();
        var mode = el('select'); mode.id = 'tr-riskmode'; [['shared', tr('Same-day coin signals share one risk (recommended)', '同日币信号共用一份风险（推荐）')], ['each', tr('Each signal its own risk', '每个信号各自风险')]].forEach(function (o) { var x = el('option', null, o[1]); x.value = o[0]; mode.appendChild(x); });
        mode.value = localStore('inv.coinRisk') || 'shared'; mode.setAttribute('aria-label', tr('How same-day coin signals share the risk', '同日币信号如何分配风险'));
        mode.addEventListener('change', function () { localStore('inv.coinRisk', mode.value); calc(); });
        ap(body, el('h3', null, tr('Risk', '风险')), lab, ap(el('div', 'tr-acctrow'), acct, cur), mode, out);
      } else if (r.brief) ap(body, el('p', 'tr-note', tr('No trade levels: this direction has no proven edge (see the track record).', '无交易价位：此方向没有经过验证的优势（见历史记录）。')));
      var t = p.tested, L = r.level === 'SIGNAL' ? p.tested_long : null;   // the long-only record: SIGNAL rows only
      ap(body, el('h3', null, tr('Track record', '历史记录')), L && L.n ? el('p', null, L.group + ' · n ' + L.n + ' · ' + tr('2R: win ', '2R：胜率 ') + dash(L.win2, '%') + ', avg ' + dash(L.avg2, 'R') + ' · ' + tr('3R: win ', '3R：胜率 ') + dash(L.win3, '%') + ', avg ' + dash(L.avg3, 'R') + ' (' + L.source + ')') : null, L && L.n ? null : el('p', null, t && t.n ? (t.group || '—') + ' · ' + (t.from || '—') + '–' + (t.to || '—') + ' · n ' + t.n + ' · ' + tr('2R: win ', '2R：胜率 ') + dash(t.hit2, '%') + ', avg ' + dash(t.avg2, 'R') + ' · ' + tr('3R: win ', '3R：胜率 ') + dash(t.hit3, '%') + ', avg ' + dash(t.avg3, 'R') : tr('Not tested yet (one year of bars on disk).', '尚未测试（仅有一年数据）。')),
        el('p', 'tr-note', tr(WINRATE[0], WINRATE[1])));
      if (p.reason || p.invalidation) ap(body, el('h3', null, tr('Why now', '为何现在')), p.reason ? el('p', null, p.reason) : null, p.invalidation ? el('p', 'tr-note', tr('Invalidated by ', '失效条件：') + p.invalidation) : null);
      ap(body, el('p', 'tr-label', tr('For your own decisions; not financial advice. Markets can move against any signal. Nothing trades automatically: you decide and place any order yourself.', '仅供你自行决策，并非投资建议。市场可能与任何信号相反。不会自动交易：由你决定并自行下单。')));
      var foot = [btn(null, tr('Close', '关闭'), U.closeSheet)];
      if (ctx.onAddTrade && r.dir) {
        var pf = prefillFor(r, now);
        if (!pf.levels) ap(body, el('p', 'tr-note', tr('Levels not pre-filled: ', '未预填价位：') + tr(pf.why[0], pf.why[1])));
        else ap(body, el('p', 'tr-note prefill', tr('Pre-filled at the live price: entry ', '按实时价预填：入场 ') + F.fmtPrice(pf.levels.entry, r.market) + tr(', stop ', '，止损 ') + F.fmtPrice(pf.levels.sl, r.market) + tr(', target ', '，目标 ') + F.fmtPrice(pf.levels.tp, r.market) + tr(' (moved with the fill, as tested).', '（随成交价移动，与测试一致）。')));
        foot.push(btn('primary', pf.levels ? tr('Add a trade at the live price', '按实时价添加交易') : tr('Add a trade (no levels)', '添加交易（无价位）'), function () {
          U.closeSheet(); ctx.onAddTrade(Object.assign({ market: r.market, symbol: r.symbol, direction: r.dir }, pf.levels || { entry: null, sl: null, tp: null }));
        }));
      }
      U.openSheet(r.symbol + ' · ' + tr(MK[r.market][0], MK[r.market][1]), body, foot, tr('Close', '关闭'));
    }
    function drawChart(box, r) {           // our own daily closes (the page's series loader), SMA 20/50, and the plan's levels (SIGNAL only)
      if (!ctx.series) { box.appendChild(el('p', 'tr-note', tr('Chart: not available here.', '图表：此处不可用。'))); return; }
      box.appendChild(el('p', 'tr-note', tr('Loading the chart…', '图表加载中…')));
      Promise.resolve(ctx.series(r.market, r.symbol)).then(function (s) {
        box.textContent = '';
        var bars = ((s && s.bars) || []).slice(-120).map(function (b) { return Number(b.close != null ? b.close : b.c); }).filter(function (v) { return v > 0; });
        if (bars.length < 5) { box.appendChild(el('p', 'tr-note', tr('No daily history yet: it starts with the back-fill run.', '尚无日线历史：回补运行后开始。'))); return; }
        var lv = r.plan ? [r.plan.entry, r.plan.sl, r.plan.tp1, r.plan.tp2].map(Number).filter(function (v) { return v > 0; }) : [];
        var all = bars.concat(lv), lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), W = 320, H = 150, NS = 'http://www.w3.org/2000/svg';
        var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', r.symbol + tr(' daily closes', ' 每日收盘'));
        var y = function (v) { return (H - 8) - (v - lo) / ((hi - lo) || 1) * (H - 16); }, x = function (i) { return i * (W / Math.max(1, bars.length - 1)); };
        var line = function (pts, color, w, dash) { var l = document.createElementNS(NS, 'polyline'); l.setAttribute('points', pts); l.setAttribute('fill', 'none'); l.setAttribute('stroke', color); l.setAttribute('stroke-width', w); if (dash) l.setAttribute('stroke-dasharray', dash); svg.appendChild(l); };
        var sma = function (n) { var o = []; bars.forEach(function (v, i) { if (i + 1 >= n) { var a = 0; for (var k = i + 1 - n; k <= i; k++) a += bars[k]; o.push(x(i) + ',' + y(a / n)); } }); return o.join(' '); };
        line(bars.map(function (v, i) { return x(i) + ',' + y(v); }).join(' '), '#e8edf4', 1.6);
        line(sma(20), '#6aa8ff', 1); line(sma(50), '#ffbf47', 1);
        if (r.plan) [[r.plan.entry, '#22d3ee'], [r.plan.sl, '#ff7a7a'], [r.plan.tp1, '#3ecf8e'], [r.plan.tp2, '#3ecf8e']].forEach(function (z) { if (Number(z[0]) > 0) line('0,' + y(Number(z[0])) + ' ' + W + ',' + y(Number(z[0])), z[1], 1, '4 3'); });
        ap(box, svg, el('p', 'tr-note', tr('Our daily closes · SMA 20 (blue), 50 (amber)', '我们的每日收盘 · SMA 20（蓝）、50（琥珀）') + (r.plan ? tr(' · entry, SL, TP dashed', ' · 入场、止损、止盈为虚线') : '')));
      }, function () { box.textContent = ''; box.appendChild(el('p', 'tr-note', tr('The chart did not load.', '图表未能加载。'))); });
    }
    ap(host, head, ctx.fake ? el('p', 'tr-practice', tr('PRACTICE: made-up signals', '练习：虚构信号')) : null, el('p', 'tr-label', tr(LABEL[0], LABEL[1])), counts$, filters, ul);
    draw();
  }
  function dash(v, unit) { return v == null || v === '' || !isFinite(Number(v)) ? '—' : v + unit; }   // a missing figure: "—", never "undefined"
  // The sizer's words (M3): the figures come from InvestFigures.riskSize (exact, in the account's currency); every error says
  // what is missing, never a size from a guess. The coins' plans are in USDT, read as US$ (USDT ≈ US$).
  var ACCT_CUR = [['SGD', 'S$'], ['USD', 'US$'], ['MYR', 'RM']];
  function sizeWords(z, k, symbol, F, tr) {
    if (!z) return tr('Type the account size and pick its currency to see the size for this risk.', '输入账户规模并选择货币，计算此风险的数量。');
    if (z.error === 'currency') return tr('Which currency is this account size in? Pick S$, US$ or RM: the size waits for it (never assumed US$).', '这个账户规模是什么货币？请选择 S$、US$ 或 RM：选好后才计算数量（不会默认 US$）。');
    if (z.error === 'no rate') return tr('No ' + z.pair + ' rate yet: the size needs it to convert the account to US$.', '尚无 ' + z.pair + ' 汇率：需要它把账户换算成 US$ 才能计算数量。');
    if (z.error === 'account') return tr('Type the account size as a number, e.g. 10,000.00.', '请输入数字形式的账户规模，例如 10,000.00。');
    if (z.error) return tr('No stop distance for this signal: no size.', '此信号没有止损距离：无法计算数量。');
    var conv = z.accountCur !== z.quoteCur ? ' (≈ ' + F.fmtMoney(z.lossAcct, z.accountCur) + tr(' at ', '，汇率 ') + z.rates.map(function (x) { return x.pair + ' ' + F.fmtPrice(x.rate, 'FX'); }).join(', ') + ')' : '';
    return tr('Risk ', '风险 ') + z.pct + '%' + (k > 1 ? tr(' shared by ' + k + ' coin signals today → ' + z.each + '% each', '，今日 ' + k + ' 个币信号共用 → 每个 ' + z.each + '%') : '') +
      tr(': loss at SL = ', '：止损亏损 = ') + F.fmtMoney(z.loss, z.quoteCur) + conv + tr(' → size ', ' → 数量 ') + z.size + ' ' + symbol;
  }
  function stepOf(symbol) { return STEP[String(symbol || '').toUpperCase().replace(/[-/ ]?USDT?$/, '')] || 0.0001; }
  // The old US$-only size (before M3): kept as the reference for the tests' US$ regression check; the panel uses riskSize.
  // risk_pct capped at 2% on the page (the database allows 5%), shared by k same-day coin signals, and the size rounded
  // DOWN to the coin's trading step, so the loss at the stop never exceeds the chosen risk. null without inputs.
  var STEP = { BTC: 0.00001, ETH: 0.0001, BNB: 0.001, LTC: 0.001, SOL: 0.001, XRP: 0.1, ADA: 0.1, DOGE: 1 };
  function sizeFor(account, riskPct, perUnit, symbol, k) {
    var a = Number(account), per = Number(perUnit); if (!(a > 0) || !(per > 0)) return null;
    var pct = Math.min(2, Number(riskPct) > 0 ? Number(riskPct) : 1), each = pct / Math.max(1, k || 1), budget = a * each / 100;
    var step = STEP[String(symbol || '').toUpperCase().replace(/[-/ ]?USDT?$/, '')] || 0.0001, dp = Math.max(0, Math.round(-Math.log10(step)));
    var units = Math.floor(budget / per / step + 1e-9), size = units * step;
    if (size * per > budget + 1e-9) { units -= 1; size = units * step; }     // never over the risk, even by a float hair
    return { pct: pct, each: each, budget: budget, size: size.toFixed(dp), loss: size * per };
  }
  function localStore(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }
  return { render: render, board: board, levelOf: levelOf, statLine: statLine, counts: counts, drawWall: drawWall, noSignal: noSignal, wrapText: wrapText, sizeFor: sizeFor, sizeWords: sizeWords, stepOf: stepOf, liveCheck: liveCheck, prefillFor: prefillFor, COINS7: COINS7 };
});

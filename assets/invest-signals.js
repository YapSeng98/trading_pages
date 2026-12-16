/* Investment Office, Release 2, T2: the Signals board, its analytics panel and the 2F wall (spec
   review/invest-trading-ux-spec.md §1, §5; levels review/invest-alerts.md; plan review/invest-finish-plan.md #9).
   Rows come from the Strategist's own brief rows (005 inv_briefs, kind 'signal' / 'watch'), one per instrument the owner
   holds or watches. The CEO's ruling: only a spot LONG on the 7 tested coins (ETH BNB LTC XRP ADA DOGE SOL) is a SIGNAL,
   with entry, SL and TP; everything else that fires is WATCH, with its analytics and no trade levels (a 'signal' row for
   another market or direction is shown as WATCH and its levels are not shown). Nothing trades: the owner decides.
   No sample rows on the real page: with no brief yet the board says when the first comes. */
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
    var t = r.brief && r.brief.payload && r.brief.payload.tested;
    var s = !t || !t.n ? tr('Not tested yet', '尚未测试') : (t.hit2 != null ? tr('Win ', '胜率 ') + t.hit2 + '% · ' : '') + tr('avg ', '平均 ') + (isFinite(Number(t.avg2)) && t.avg2 != null ? (t.avg2 > 0 ? '+' : '') + Number(t.avg2).toFixed(2) : '—') + 'R · n ' + t.n + ' · 2R';
    return r.level === 'WATCH' ? s + tr(' · no trade levels', ' · 无交易价位') : s;
  }
  function counts(rows) { var c = { SIGNAL: 0, WATCH: 0, quiet: 0 }; rows.forEach(function (r) { c[r.level]++; }); return c; }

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
    if (!shown.length) { g.fillStyle = '#9aa7b8'; g.font = '600 ' + px(38) + 'px sans-serif'; g.fillText(opt.empty || tr('No signals yet: the first comes at the next market open.', '暂无信号：第一个在下次开市时出现。'), px(40), y); }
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
      if (!(ctx.data.briefs || []).some(function (b) { return b.kind === 'signal' || b.kind === 'watch'; })) ul.appendChild(el('li', 'tr-empty', tr('No signals yet: the first comes at the next market open.', '暂无信号：第一个在下次开市时出现。')));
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
        r.brief ? el('div', 'tr-l4', statLine(r, tr)) : null);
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
        var acct = el('input'); acct.type = 'text'; acct.setAttribute('inputmode', 'decimal'); acct.id = 'tr-acct'; acct.value = localStore('inv.account') || '';
        var out = el('p', 'tr-note'), lab = el('label', null, tr('Account size (kept on this device only)', '账户规模（只保存在本设备）')); lab.htmlFor = 'tr-acct';
        var calc = function () {
          var a = Number(acct.value), e = Number(r.plan.entry), sl = Number(r.plan.sl); localStore('inv.account', acct.value);
          out.textContent = a > 0 && e > 0 && sl > 0 && e !== sl ? tr('Loss at SL = 1% = ', '止损亏损 = 1% = ') + (a / 100).toFixed(2) + tr(' → size ', ' → 数量 ') + (a / 100 / Math.abs(e - sl)).toFixed(4) + ' ' + r.symbol : tr('Type the account size to see the size for a 1% risk.', '输入账户规模，计算 1% 风险的数量。');
        };
        acct.addEventListener('input', calc); calc();
        ap(body, el('h3', null, tr('Risk at 1%', '1% 风险')), lab, acct, out);
      } else if (r.brief) ap(body, el('p', 'tr-note', tr('No trade levels: this direction has no proven edge (see the track record).', '无交易价位：此方向没有经过验证的优势（见历史记录）。')));
      var t = p.tested;
      ap(body, el('h3', null, tr('Track record', '历史记录')), el('p', null, t && t.n ? (t.group || '—') + ' · ' + (t.from || '—') + '–' + (t.to || '—') + ' · n ' + t.n + ' · ' + tr('2R: win ', '2R：胜率 ') + dash(t.hit2, '%') + ', avg ' + dash(t.avg2, 'R') + ' · ' + tr('3R: win ', '3R：胜率 ') + dash(t.hit3, '%') + ', avg ' + dash(t.avg3, 'R') : tr('Not tested yet (one year of bars on disk).', '尚未测试（仅有一年数据）。')),
        el('p', 'tr-note', tr(WINRATE[0], WINRATE[1])));
      if (p.reason || p.invalidation) ap(body, el('h3', null, tr('Why now', '为何现在')), p.reason ? el('p', null, p.reason) : null, p.invalidation ? el('p', 'tr-note', tr('Invalidated by ', '失效条件：') + p.invalidation) : null);
      ap(body, el('p', 'tr-label', tr('For your own decisions; not financial advice. Markets can move against any signal. Nothing trades automatically: you decide and place any order yourself.', '仅供你自行决策，并非投资建议。市场可能与任何信号相反。不会自动交易：由你决定并自行下单。')));
      var foot = [btn(null, tr('Close', '关闭'), U.closeSheet)];
      if (ctx.onAddTrade && r.dir) foot.push(btn('primary', tr('Add a trade from this', '据此添加交易'), function () {
        U.closeSheet(); ctx.onAddTrade({ market: r.market, symbol: r.symbol, direction: r.dir, entry: r.plan ? r.plan.entry : r.price && r.price.price, sl: r.plan ? r.plan.sl : null, tp: r.plan ? r.plan.tp1 : null });
      }));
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
  function localStore(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } return null; }
  return { render: render, board: board, levelOf: levelOf, statLine: statLine, counts: counts, drawWall: drawWall, COINS7: COINS7 };
});

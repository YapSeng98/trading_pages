/* Investment Office, Release 2, T4/T5: positions and trades (spec review/invest-trading-ux-spec.md §3; design
   review/invest-trades-design.md; plan review/invest-finish-plan.md #10-11). Figures: assets/invest-figures.js tradeOpen,
   tradeClose, tradeTotals (the Accountant's T4 book). Owner, 16 Dec: each trade is in its instrument's own currency (never
   converted); totals are one box per currency. Closing writes exactly one journal row (007 inv_close_trade, 'ro-<id>'),
   after a clear confirm (no Undo: two calls are not atomic); another quote currency than US$ asks the owner for the journal
   amount. No partial closes.
   A matching MT5 import offers Link (007 inv_link_mt5), never a duplicate. No sample trades on the real page. */
(function (root, factory) {
  var T = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = T;
  else root.InvestTrades = T;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var DP = { FX: 5, GOLD: 2, CRYPTO: 2, US: 2, SG: 3, MY: 3 };
  var up = function (s) { return String(s || '').toUpperCase(); };
  var trim0 = function (s) { if (s == null) return s; var t = String(s); return /\./.test(t) ? t.replace(/0+$/, '').replace(/\.$/, '') : t; };   // numeric(24,8) text -> as typed
  // the instrument's own quote currency (owner, 16 Dec): every money figure of the trade is in it
  function quoteFor(market, symbol) {
    var s = up(symbol);
    if (market === 'FX' && /^[A-Z]{6}$/.test(s)) return s.slice(3);
    return { US: 'USD', SG: 'SGD', MY: 'MYR', CRYPTO: 'USD', GOLD: 'USD' }[market] || 'USD';
  }
  function contractFor(market) { return market === 'GOLD' ? '100' : market === 'FX' ? '100000' : null; }
  function unitFor(market) { return market === 'GOLD' || market === 'FX' ? 'lot' : 'unit'; }
  // the price row a trade is valued at: gold -> the XAU row (US$ per oz), coins by their base (BTCUSD -> BTC), others as is
  function lastFor(t, prices) {
    var s = up(t.symbol), list = prices || [], pick = function (m, sym) { return list.filter(function (p) { return p.market === m && up(p.symbol) === sym && p.price; })[0] || null; };
    if (t.market === 'GOLD') return pick('GOLD', 'XAU') || list.filter(function (p) { return p.market === 'GOLD' && p.unit === 'oz' && p.price; })[0] || null;
    if (t.market === 'CRYPTO') return pick('CRYPTO', s.replace(/[-/ ]?USDT?$/, ''));
    return pick(t.market, s);
  }
  // the page's trade object from an inv_trades row (numbers as text, trailing zeros dropped)
  function norm(r) {
    var t = {}; for (var k in r) t[k] = r[k];
    ['entry', 'sl', 'tp', 'size', 'contract_size', 'close_price', 'fees', 'swap', 'result_money', 'result_r'].forEach(function (k) { if (t[k] != null) t[k] = trim0(t[k]); });
    return t;
  }
  // open and closed rows, with their figures; open: { trade, last, f: tradeOpen() }, closed: { trade }
  function rowsOf(trades, prices, F) {
    var open = [], closed = [];
    (trades || []).map(norm).forEach(function (t) {
      if (t.closed_at) { closed.push({ trade: t }); return; }
      var p = lastFor(t, prices), last = p ? trim0(p.price) : null;
      open.push({ trade: t, price: p, last: last, f: last ? F.tradeOpen(t, last, { dp: DP[t.market] || 2 }) : null });
    });
    closed.sort(function (a, b) { return Date.parse(b.trade.closed_at) - Date.parse(a.trade.closed_at); });
    return { open: open, closed: closed, totals: F.tradeTotals(open.filter(function (x) { return x.last; }).map(function (x) { return { trade: x.trade, last: x.last }; })) };
  }
  // inv_close_trade's arguments from the figure module's close (net in cents -> text; R to 4 dp; the journal day in SGT)
  function closeArgs(t, c, F, journalAmount) {
    var r = F.tradeClose(t, c), cents = function (n) { return n == null ? null : (n < 0 ? '-' : '') + String(Math.floor(Math.abs(n) / 100)) + '.' + String(Math.abs(n) % 100).padStart(2, '0'); };
    if (r.needsJournalAmount && (journalAmount == null || !/^-?\d+(\.\d{1,2})?$/.test(String(journalAmount).trim()))) return { error: 'journal amount', result: r };
    return { result: r, args: { p_trade: t.id, p_close_price: String(c.close_price), p_closed_at: c.closed_at, p_fees: String(c.fees || '0'), p_swap: String(c.swap || '0'),
      p_result_money: cents(r.net), p_result_r: r.r, p_journal_day: r.journal.d, p_journal_amount: r.needsJournalAmount ? String(journalAmount).trim() : cents(r.net), p_risk_money: cents(r.journal.risk) } };
  }
  // MT5 rows in the journal that are this closed trade: same symbol (XAUUSD.m -> XAUUSD), side and lots, closed within 120 s
  function mt5Candidates(t, journal) {
    if (!t.closed_at) return [];
    var at = Date.parse(t.closed_at), sym = up(t.symbol);
    return (journal || []).filter(function (j) {
      return /^rm5/.test(j.id) && up(String(j.sym).split('.')[0]) === sym && j.side === t.direction && Math.abs(Number(j.t) - at) <= 120000 &&
        (t.size_unit !== 'lot' || Number(j.lots) === Number(t.size));
    });
  }

  // ---------------------------------------------------------------- the screen
  // ctx: { lang, F, now(), data: { trades, prices }, store: { save(row), close(args), reopen(trade), link(tradeId, mt5Id), journal() }, refresh(), fake, prefill }
  function render(host, ctx) {
    var U = root.InvestUI, el = U.el, ap = U.ap, btn = U.btn, tr = U.trOf(ctx.lang), F = ctx.F || root.InvestFigures, now = ctx.now ? ctx.now() : Date.now();
    var R = rowsOf(ctx.data.trades, ctx.data.prices, F);
    var money = function (cents, cur, sign) { return U.minus(F.fmtMoney(cents, cur, { sign: !!sign })); };
    var dirW = function (d) { return d === 'long' ? tr('▲ Long', '▲ 做多') : tr('▼ Short', '▼ 做空'); };
    host.textContent = '';
    var head = ap(el('div', 'tr-head'), el('h2', null, tr('Trades', '交易')), btn('tr-plus', '+', function () { form(null, null); }, tr('Add a trade', '添加交易')));
    var tot = el('div', 'tr-totals');
    Object.keys(R.totals).sort().forEach(function (cur) { var b = R.totals[cur]; ap(tot, ap(el('div', 'tr-box'), el('span', 'k', tr('Open PnL · ', '未平仓盈亏 · ') + cur), el('b', b.pnl < 0 ? 'down' : b.pnl > 0 ? 'up' : '', money(b.pnl, cur, true)), el('small', null, b.count + tr(' trade' + (b.count > 1 ? 's' : ''), ' 笔')), el('small', 'tr-when', pricesWhen(R.open.filter(function (x) { return x.last && x.trade.quote_currency === cur; }))))); });
    if (!Object.keys(R.totals).length) tot.appendChild(el('p', 'tr-note', R.open.length ? tr('No price yet for the open trades.', '未平仓交易尚无价格。') : tr('No open trades. Add one with +, or from a signal.', '没有未平仓交易。用 + 添加，或从信号添加。')));
    var ul = el('ul', 'tr-list');
    R.open.forEach(function (x) {
      var t = x.trade, f = x.f, li = el('li', 'tr-row trade'), b = btn('tr-open', null, function () { sheet(x); }, t.symbol);
      var rTxt = f && f.r ? F.fmtR(f.r) : '—';
      ap(b, ap(el('div', 'tr-l1'), el('b', null, t.symbol), el('span', 'tr-dir ' + (t.direction === 'long' ? 'up' : 'down'), dirW(t.direction)), el('span', 'tr-mk', sizeWords(t))),
        ap(el('div', 'tr-big ' + (f && f.pnl < 0 ? 'down' : 'up')), el('b', null, U.minus(rTxt)), el('span', null, f ? money(f.pnl, t.quote_currency, true) : tr('no price yet', '尚无价格'))),
        el('div', 'tr-l2', F.fmtPrice(t.entry, t.market) + ' → ' + (x.last ? F.fmtPrice(x.last, t.market) + ' · ' + priceTime(x.price) : '—')),
        f && f.barLast ? bar(f) : null,
        f ? el('div', 'tr-l3', (t.sl ? 'SL ' + F.fmtPrice(t.sl, t.market) + ' (' + U.minus(signed(f.slDist)) + ')' : tr('no SL: no R', '无止损：无 R')) + (t.tp ? ' · TP ' + F.fmtPrice(t.tp, t.market) + ' (' + U.minus(signed(f.tpDist)) + ')' : '')) : null);
      ul.appendChild(ap(li, b));
    });
    var cl = el('ul', 'tr-list closed');
    R.closed.slice(0, 20).forEach(function (x) {
      var t = x.trade, li = el('li', 'tr-row closed');
      ap(li, ap(el('div', 'tr-main'), ap(el('div', 'tr-l1'), el('b', null, t.symbol), el('span', 'tr-dir ' + (t.direction === 'long' ? 'up' : 'down'), dirW(t.direction)), el('span', 'tr-mk', tr('closed ', '平仓 ') + U.sgt(Date.parse(t.closed_at), true))),
        el('div', 'tr-l2', (t.result_r != null ? U.minus(F.fmtR(t.result_r)) + ' · ' : '') + money(Math.round(Number(t.result_money) * 100), t.quote_currency, true) + (t.mt5_id ? tr(' · linked to MT5', ' · 已关联 MT5') : t.journal_id ? tr(' · in the journal', ' · 已记入日志') : ''))),
        ap(el('div', 'tr-acts'), btn(null, tr('Journal', '日志'), function () { linkSheet(t); })));
      cl.appendChild(li);
    });
    ap(host, head, ctx.fake ? el('p', 'tr-practice', tr('PRACTICE: made-up trades, kept in this browser only', '练习：虚构交易，只保存在本浏览器')) : null, tot,
      el('h3', null, tr('Open', '未平仓')), ul, R.closed.length ? el('h3', null, tr('Closed', '已平仓')) : null, cl,
      el('p', 'tr-note', tr('Each trade is in its own currency (XAUUSD, EURUSD and coins in US$); totals never add across currencies. Prices for coins and gold are live in this page; others are the price job\'s, with their time.', '每笔交易使用其自身货币（XAUUSD、EURUSD 和加密币为美元）；合计不跨币种。加密币和黄金的价格在本页实时；其他为价格任务的价格并注明时间。')));
    if (ctx.prefill) { var p = ctx.prefill; ctx.prefill = null; form(null, p); }

    function signed(s) { return s == null ? '' : /^-/.test(s) ? s : '+' + s; }
    function priceTime(p) {
      if (!p) return '';
      if (p.live && root.InvestLive) return root.InvestLive.label(p, ctx.lang);
      if (p.market === 'FX') return tr('daily reference rate (' + U.sgt(Date.parse(p.as_of), true).replace(/,? \d\d:\d\d$/, '') + '), not a dealing price', '每日参考汇率（' + U.sgt(Date.parse(p.as_of), true).replace(/,? \d\d:\d\d$/, '') + '），非成交价');
      return U.sgt(Date.parse(p.as_of), true) + ' SGT';
    }
    // a total's prices: all live, live + stored (the oldest stored), or stored (the oldest): never one time for a mix
    function pricesWhen(list) {
      var live = list.filter(function (x) { return x.price && x.price.live; }).length, old = list.filter(function (x) { return x.price && !x.price.live; }).map(function (x) { return Date.parse(x.price.as_of); }).filter(isFinite);
      var o = old.length ? U.sgt(Math.min.apply(null, old), true) + ' SGT' : '';
      return live && old.length ? tr('Live + stored (oldest ' + o + ')', '实时 + 已保存（最早 ' + o + '）') : live ? tr('Live', '实时') : old.length ? tr('Prices as at ' + o + (old.length > 1 ? ' (oldest)' : ''), '价格截至 ' + o + (old.length > 1 ? '（最早）' : '')) : '';
    }
    function sizeWords(t) { return t.size_unit === 'lot' ? t.size + tr(' lot', ' 手') + (t.market === 'GOLD' ? ' · ' + trim0(String(Number(t.size) * Number(t.contract_size || 100))) + ' oz' : '') : t.size + ' ' + (t.market === 'CRYPTO' ? up(t.symbol).replace(/USDT?$/, '') : tr('units', '单位')); }
    function bar(f) {      // SL -> TP, the entry and the last price marked
      var b = el('div', 'tr-bar'), pos = function (r) { return Math.max(0, Math.min(100, Number(r.num) / Number(r.den) * 100)); };
      b.setAttribute('role', 'img'); b.setAttribute('aria-label', tr('From the stop to the target: last price at ', '从止损到目标：现价在 ') + Math.round(pos(f.barLast)) + '%');
      var e = el('i', 'entry'), l = el('i', 'last'); e.style.left = pos(f.barEntry) + '%'; l.style.left = pos(f.barLast) + '%';
      return ap(b, el('span', 'sl', 'SL'), e, l, el('span', 'tp', 'TP'));
    }
    function sheet(x) {
      var t = x.trade, f = x.f, dl = el('dl', 'tr-plan');
      [[tr('Direction', '方向'), dirW(t.direction)], [tr('Size', '数量'), sizeWords(t)], [tr('Entry', '入场'), F.fmtPrice(t.entry, t.market)], [tr('Last', '现价'), x.last ? F.fmtPrice(x.last, t.market) + ' · ' + priceTime(x.price) : '—'],
        [tr('PnL', '盈亏'), f ? U.minus(F.fmtR(f.r) || '—') + ' · ' + money(f.pnl, t.quote_currency, true) : '—'], [tr('Risk at SL (1R)', '止损风险（1R）'), f && f.risk != null ? money(f.risk, t.quote_currency) : tr('no SL', '无止损')],
        [tr('Reward at TP', '目标收益'), f && f.reward != null ? money(f.reward, t.quote_currency) + (f.rTp ? ' (' + U.minus(F.fmtR(f.rTp)) + ')' : '') : '—'], [tr('Platform', '平台'), t.platform || '—'],
        [tr('Opened', '开仓'), U.sgt(Date.parse(t.opened_at), true) + ' SGT']].forEach(function (r) { ap(dl, el('dt', null, r[0]), el('dd', null, r[1])); });
      U.openSheet(t.symbol + ' · ' + dirW(t.direction), dl, [btn(null, tr('Edit', '编辑'), function () { form(t, null); }), btn('primary', tr('Close trade', '平仓'), function () { closeForm(x); })], tr('Close', '关闭'));
    }
    function form(t, pre) {               // add or edit: Save stays on screen; wrong sides refused in words
      t = t || {}; pre = pre || {};
      var market = t.market || pre.market || 'GOLD', body = el('div', 'tr-stack tr-form'), errs = el('ul', 'tr-errs'), prev = el('p', 'tr-note');
      var mk = U.field('tf-market', tr('Market', '市场'), { select: [['GOLD', 'XAUUSD'], ['FX', tr('Forex', '外汇')], ['CRYPTO', tr('Crypto (spot)', '加密（现货）')], ['US', 'US'], ['SG', 'SG'], ['MY', 'MY']], value: market });
      var sym = U.field('tf-symbol', tr('Instrument', '品种'), { value: t.symbol || pre.symbol || (market === 'GOLD' ? 'XAUUSD' : ''), hint: tr('As traded: XAUUSD, EURUSD, BTCUSD, ETH', '按交易代码：XAUUSD、EURUSD、BTCUSD、ETH') });
      var dir = U.field('tf-dir', tr('Direction', '方向'), { select: [['long', tr('▲ Long', '▲ 做多')], ['short', tr('▼ Short', '▼ 做空')]], value: t.direction || pre.direction || 'long' });
      var num = function (id, label, v, hint) { return U.field(id, label, { inputmode: 'decimal', value: v == null ? '' : trim0(String(v)), hint: hint }); };
      var entry = num('tf-entry', tr('Entry', '入场价'), t.entry || pre.entry), sl = num('tf-sl', tr('Stop (SL)', '止损'), t.sl || pre.sl), tp = num('tf-tp', tr('Target (TP)', '目标'), t.tp || pre.tp);
      var size = num('tf-size', tr('Size', '数量'), t.size), contract = el('p', 'tr-note'), plat = U.field('tf-plat', tr('Platform (broker)', '平台（券商）'), { value: t.platform || '' });
      var opened = U.field('tf-open', tr('Opened (SGT)', '开仓时间（SGT）'), { type: 'datetime-local', value: sgtLocal(t.opened_at ? Date.parse(t.opened_at) : now) });
      var v = function (f) { return f.querySelector('input, select').value.trim(); };
      function row() {
        var m = v(mk), s = up(v(sym)), unit = unitFor(m);
        return { id: t.id, market: m, symbol: s, direction: v(dir), entry: v(entry), sl: v(sl) || null, tp: v(tp) || null, size: v(size), size_unit: unit, contract_size: contractFor(m),
          quote_currency: quoteFor(m, s), platform: v(plat), opened_at: localSgt(v(opened)) };
      }
      function preview() {
        var r = row(), e = F.tradeCheck(r);
        contract.textContent = r.market === 'GOLD' ? tr('1 lot = 100 oz · money in US$', '1 手 = 100 盎司 · 以美元计') : r.market === 'FX' ? tr('1 lot = 100,000 units of the base currency · money in ', '1 手 = 100,000 基础货币 · 以 ') + r.quote_currency + tr('', ' 计') : tr('Size in units (coins or shares) · money in ', '数量按单位（币或股）· 以 ') + r.quote_currency + tr('', ' 计');
        errs.textContent = ''; e.forEach(function (x) { errs.appendChild(el('li', null, x)); });
        if (e.length || !r.entry) { prev.textContent = ''; return; }
        var f = F.tradeOpen(r, r.entry, { dp: DP[r.market] || 2 });
        prev.textContent = (f.risk != null ? tr('Loss at SL (1R): ', '止损亏损（1R）：') + money(f.risk, r.quote_currency) : tr('No SL: no R and no risk figure.', '无止损：无 R 和风险数字。')) + (f.reward != null ? tr(' · gain at TP: ', ' · 目标收益：') + money(f.reward, r.quote_currency) + ' (' + U.minus(F.fmtR(f.rTp)) + ')' : '');
      }
      [mk, sym, dir, entry, sl, tp, size].forEach(function (x) { x.querySelector('input, select').addEventListener('input', preview); x.querySelector('input, select').addEventListener('change', preview); });
      ap(body, mk, sym, dir, entry, sl, tp, size, contract, plat, opened, prev, errs);
      var save = btn('primary', tr('Save', '保存'), function () {
        var r = row(), e = F.tradeCheck(r); if (!r.symbol) e.unshift(tr('Instrument: type the symbol as traded', '品种：请输入交易代码'));
        if (e.length) { preview(); errs.textContent = ''; e.forEach(function (x) { errs.appendChild(el('li', null, x)); }); return; }
        save.disabled = true;
        ctx.store.save(r).then(function () { U.closeSheet(); U.toast(tr('Trade saved.', '交易已保存。')); ctx.refresh(); }, function (er) { save.disabled = false; errs.textContent = ''; errs.appendChild(el('li', null, (er && er.message) || 'error')); });
      });
      U.openSheet(t.id ? tr('Edit ', '编辑 ') + t.symbol : tr('Add a trade', '添加交易'), body, [btn(null, tr('Cancel', '取消'), U.closeSheet), save], tr('Close', '关闭'));
      preview();
    }
    function closeForm(x) {
      var t = x.trade, body = el('div', 'tr-stack tr-form'), out = el('p', 'tr-note'), err = el('p', 'tr-errs');
      var price = U.field('tc-price', tr('Close price', '平仓价'), { inputmode: 'decimal', value: x.last || '' }), when = U.field('tc-time', tr('Closed (SGT)', '平仓时间（SGT）'), { type: 'datetime-local', value: sgtLocal(now) });
      var fees = U.field('tc-fees', tr('Fees paid', '手续费'), { inputmode: 'decimal', value: '0' }), swap = U.field('tc-swap', tr('Swap (+ received, − paid)', '隔夜利息（+收、−付）'), { inputmode: 'decimal', value: '0' });
      var usd = t.quote_currency === 'USD', jam = usd ? null : U.field('tc-jamt', tr('Journal amount (your journal\'s currency)', '日志金额（你日志的货币）'), { inputmode: 'decimal', hint: tr('This trade is in ' + t.quote_currency + '; the journal holds one currency, so type the amount: nothing is converted.', '此交易以 ' + t.quote_currency + ' 计；日志只有一种货币，请输入金额：不做换算。') });
      var v = function (f) { return f ? f.querySelector('input').value.trim() : null; };
      function c() { return { close_price: v(price), closed_at: localSgt(v(when)), fees: v(fees) || '0', swap: (v(swap) || '0').replace('−', '-') }; }
      function preview() {
        err.textContent = ''; var cc = c();
        if (!/^\d+(\.\d+)?$/.test(cc.close_price) || !(Number(cc.close_price) > 0)) { out.textContent = tr('Type the close price.', '请输入平仓价。'); return null; }
        if (!/^\d+(\.\d{1,2})?$/.test(cc.fees) || !/^-?\d+(\.\d{1,2})?$/.test(cc.swap)) { out.textContent = tr('Fees and swap: money with up to 2 decimals.', '手续费和隔夜利息：最多两位小数。'); return null; }
        if (!cc.closed_at || Date.parse(cc.closed_at) < Date.parse(t.opened_at)) { out.textContent = tr('The close time is before the open time.', '平仓时间早于开仓时间。'); return null; }
        var a = closeArgs(t, cc, F, v(jam)), r = a.result;
        out.textContent = tr('Result: ', '结果：') + (r.r != null ? U.minus(F.fmtR(r.r)) + ' · ' : '') + money(r.net, t.quote_currency, true) + tr(' (net of fees and swap)', '（扣除手续费与隔夜利息）') +
          tr(' · journal row: ', ' · 日志记录：') + r.journal.d + ', ' + (r.journal.amt != null ? money(r.journal.amt, 'USD', true) : tr('the amount you type', '你输入的金额')) + ', ' + t.symbol + ' ' + t.direction + (r.journal.lots ? ', ' + r.journal.lots + tr(' lots', ' 手') : '') +
          (r.journal.risk != null ? tr(', risk ', '，风险 ') + money(r.journal.risk, t.quote_currency) : tr(', no risk (no SL)', '，无风险（无止损）'));
        return a;
      }
      [price, when, fees, swap, jam].forEach(function (f) { if (f) f.querySelector('input').addEventListener('input', preview); });
      var asked = false, ask = el('p', 'tr-ask');      // the one confirm before the journal row is written
      [price, when, fees, swap, jam].forEach(function (f) { if (f) f.querySelector('input').addEventListener('input', function () { if (asked) { asked = false; ask.textContent = ''; go.textContent = tr('Close trade', '平仓'); } }); });
      ap(body, price, when, fees, swap, jam, out, ask, el('p', 'tr-note', tr('One journal row is written and linked; if your MT5 import brings the same trade, the journal offers Link, never a duplicate. No partial closes.', '会写入并关联一条日志；若 MT5 导入同一交易，日志会提供"关联"，不会重复。不支持部分平仓。')), err);
      // No Undo after a close: reopening is two calls (the trade, then its ro- journal row), not atomic, so the owner confirms
      // first instead. An atomic undo needs a database function (a later migration: inv_reopen_trade).
      var go = btn('primary', tr('Close trade', '平仓'), function () {
        var a = preview(); if (!a) return;
        if (a.error) { err.textContent = tr('Type the journal amount: nothing is converted.', '请输入日志金额：不做换算。'); return; }
        if (!asked) { asked = true; ask.textContent = tr('Close this trade? This writes the result to your journal.', '平仓此交易？结果将写入你的日志。'); go.textContent = tr('Yes, close it', '确定平仓'); go.focus(); return; }
        go.disabled = true;
        ctx.store.close(a.args).then(function () { U.closeSheet(); U.toast(tr('Trade closed; one journal row written.', '已平仓；写入一条日志。')); ctx.refresh(); },
          function (er) { go.disabled = false; err.textContent = (er && er.message) || 'error'; });
      });
      U.openSheet(tr('Close ', '平仓 ') + t.symbol, body, [btn(null, tr('Cancel', '取消'), U.closeSheet), go], tr('Close', '关闭'));
      preview();
    }
    function linkSheet(t) {               // a matching MT5 import: Link (the broker's row stays; the Office's copy goes)
      var body = el('div', 'tr-stack');
      ap(body, el('p', null, t.mt5_id ? tr('Linked to the MT5 row ', '已关联 MT5 记录 ') + t.mt5_id + '.' : tr('Journal row: ', '日志记录：') + (t.journal_id || '—')));
      if (!t.mt5_id && ctx.store.journal) {
        body.appendChild(el('p', 'tr-note', tr('Looking for a matching MT5 import…', '正在查找匹配的 MT5 导入…')));
        ctx.store.journal().then(function (rows) {
          body.lastChild.remove();
          var m = mt5Candidates(t, rows);
          if (!m.length) { body.appendChild(el('p', 'tr-note', tr('No matching MT5 row (same symbol, side and lots, closed within 2 minutes).', '没有匹配的 MT5 记录（同品种、方向和手数，2 分钟内平仓）。'))); return; }
          body.appendChild(el('p', 'tr-note', tr('Open the journal page once before linking, so it holds no unsaved change of this row.', '关联前请先打开一次日志页面，确保没有未保存的修改。')));
          m.forEach(function (j) { ap(body, ap(el('div', 'tr-row'), el('span', null, j.id + ' · ' + j.sym + ' · ' + U.sgt(Number(j.t), true)), btn('primary', tr('Link', '关联'), function () {
            ctx.store.link(t.id, j.id).then(function () { U.closeSheet(); U.toast(tr('Linked: the MT5 row stays, the Office copy is removed.', '已关联：保留 MT5 记录，移除办公室副本。')); ctx.refresh(); }, function (er) { U.toast((er && er.message) || 'error'); });
          }))); });
        }, function () { body.lastChild.textContent = tr('The journal did not load.', '日志未能加载。'); });
      }
      U.openSheet(t.symbol + tr(' · journal', ' · 日志'), body, [btn(null, tr('Close', '关闭'), U.closeSheet)], tr('Close', '关闭'));
    }
  }
  // SGT wall time for <input type="datetime-local"> and back
  function sgtLocal(ms) { return new Date(ms + 8 * 3600000).toISOString().slice(0, 16); }
  function localSgt(v) { return /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(v || '') ? new Date(Date.parse(v + ':00+08:00')).toISOString() : null; }
  return { render: render, rowsOf: rowsOf, lastFor: lastFor, closeArgs: closeArgs, mt5Candidates: mt5Candidates, quoteFor: quoteFor, contractFor: contractFor, unitFor: unitFor, norm: norm, sgtLocal: sgtLocal, localSgt: localSgt };
});

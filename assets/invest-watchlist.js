/* Investment Office, Release 2, T3: the watchlist editor (spec review/invest-trading-ux-spec.md §2; plan
   review/invest-finish-plan.md #8). Add in 3 taps (search -> pick -> Add); remove in 2, with Undo for 6 s; a held symbol
   can't be removed. No caps (owner: no limit; 010): the pace line says how often each market's prices come instead.
   The price job prices the watchlist (sync-core.js) and writes each MY name's Bursa-number state (008 inv_symbol_status):
   until its next run a new item says "checking…". Data: 007 inv_watchlist (owner-only). No sample data on the real page.
   Pure parts (items, pace, search) are exported for the tests; render() draws into a host element. */
(function (root, factory) {
  var W = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = W;
  else root.InvestWatchlist = W;
})(typeof self !== 'undefined' ? self : this, function (root) {
  'use strict';
  var MK = { US: ['US', '美股'], SG: ['SG', '新加坡'], MY: ['MY', '马股'], CRYPTO: ['Crypto', '加密'], GOLD: ['XAUUSD', 'XAUUSD'], FX: ['Forex', '外汇'] };
  var CUR = { US: 'USD', SG: 'SGD', MY: 'MYR', CRYPTO: 'USD', GOLD: 'USD', FX: null };
  // a source's words for one market (the figures module's rule: Yahoo says ~10 min for SG, ~15 min for MY; data fix 6)
  var F = typeof module === 'object' && module.exports ? require('./invest-figures.js') : root.InvestFigures;
  var srcWords = function (src, m) { return F && F.srcLabel ? F.srcLabel(src, m) : src.label || src.name; };
  var PER_DAY = { MY: 14, SG: 4 };       // the free plans' pace (sync-core.js rotation; invest-app.js planLine)
  var SYM = /^[A-Z0-9][A-Z0-9./_-]{0,19}$/;
  // what search offers besides the owner's own symbols: names only, no prices
  var UNIVERSE = [['BTC', 'Bitcoin', 'CRYPTO'], ['ETH', 'Ether', 'CRYPTO'], ['SOL', 'Solana', 'CRYPTO'], ['BNB', 'BNB', 'CRYPTO'], ['XRP', 'XRP', 'CRYPTO'], ['ADA', 'Cardano', 'CRYPTO'],
    ['LTC', 'Litecoin', 'CRYPTO'], ['DOGE', 'Dogecoin', 'CRYPTO'], ['XAU', 'Gold spot · US$ per troy oz (XAUUSD)', 'GOLD'], ['USDSGD', 'US dollar / Singapore dollar', 'FX'],
    ['USDMYR', 'US dollar / ringgit', 'FX'], ['MYRSGD', 'Ringgit / Singapore dollar', 'FX'], ['SPY', 'S&P 500 ETF', 'US'], ['AAPL', 'Apple', 'US'], ['MSFT', 'Microsoft', 'US'],
    ['NVDA', 'Nvidia', 'US'], ['ES3', 'STI ETF', 'SG'], ['D05', 'DBS Group', 'SG'], ['O39', 'OCBC', 'SG'], ['U11', 'UOB', 'SG'], ['Z74', 'Singtel', 'SG'], ['C38U', 'CapitaLand Integrated Commercial Trust', 'SG']]
    .map(function (x) { return { s: x[0], name: x[1], m: x[2] }; });

  var key = function (m, s) { return m + '/' + String(s).toUpperCase(); };
  // every watched or held instrument, once: { market, symbol, id (watch row) | null, held, added_at, state, price }
  function items(d) {
    d = d || {}; var out = new Map(), now = d.now || Date.now();
    (d.holdings || []).forEach(function (h) {
      var k = key(h.market, h.symbol); if (out.has(k)) return;
      out.set(k, { market: h.market, symbol: h.symbol, id: null, held: Number(h.shares) > 0, added_at: null, quote_code: h.quote_code || null });
    });
    (d.watch || []).forEach(function (w) {
      var k = key(w.market, w.symbol), x = out.get(k);
      if (x) { x.id = w.id; x.added_at = w.added_at; if (!x.held) x.quote_code = w.quote_code || x.quote_code; return; }
      out.set(k, { market: w.market, symbol: w.symbol, id: w.id, held: false, added_at: w.added_at, quote_code: w.quote_code || null });
    });
    var jobAt = 0; (d.sync || []).forEach(function (s) { if (s.source === '_job' && s.last_ok_at) jobAt = Date.parse(s.last_ok_at); });
    return Array.from(out.values()).map(function (x) {
      var p = (d.prices || []).filter(function (r) { return r.market === x.market && String(r.symbol).toUpperCase() === String(x.symbol).toUpperCase(); })[0] || null;
      var st = (d.symbols || []).filter(function (r) { return r.market === x.market && String(r.symbol).toUpperCase() === String(x.symbol).toUpperCase(); })[0] || null;
      var added = x.added_at ? Date.parse(x.added_at) : 0;
      x.price = p;
      x.state = st && st.state !== 'ok' && st.state !== 'auto' && !x.quote_code ? st.state : p ? 'priced' : added && added > jobAt ? 'checking' : 'no price';
      return x;
    }).sort(function (a, b) { var o = ['US', 'SG', 'MY', 'CRYPTO', 'GOLD', 'FX']; return o.indexOf(a.market) - o.indexOf(b.market) || (a.symbol < b.symbol ? -1 : a.symbol > b.symbol ? 1 : 0); });
  }
  // the pace line per rotating market: "20 MY stocks -> each updates every 2 trading days (the close, about 20:45 SGT)"
  // cal (data/invest-markets.json), when given: a near-live source for the market (Yahoo) is named first, by its own label,
  // and the free plan's pace is its fallback's
  function liveSource(cal, m) {
    var S = (cal && cal.sources) || {};
    return Object.keys(S).map(function (id) { return S[id]; }).filter(function (x) { return x && !x.eod && (x.markets || []).indexOf(m) >= 0; })[0] || null;
  }
  function pace(list, tr, cal) {
    tr = tr || function (en) { return en; };
    var out = [];
    ['MY', 'SG'].forEach(function (m) {
      var n = list.filter(function (x) { return x.market === m; }).length; if (!n) return;
      var S = (cal && cal.sources) || {}, fb = S[((cal && cal.markets) || {})[m] ? cal.markets[m].source : ''] || {}, live = liveSource(cal, m), name = live && srcWords(live, m);
      var every = Math.ceil(n / PER_DAY[m]), slot = fb.mode === 'eod' && fb.slots ? fb.slots[0] : '';
      var when = slot ? tr(' (the close, about ' + slot + ' SGT)', '（收盘价，约新加坡时间 ' + slot + '）') : fb.eod ? tr(' (end of day)', '（收盘数据）') : '';
      var plan = tr(every <= 1 ? 'each updates every trading day' : 'each updates every ' + every + ' trading days', every <= 1 ? '每个交易日更新' : '每 ' + every + ' 个交易日更新一次');
      out.push(tr(n + ' ' + m + ' stock' + (n > 1 ? 's' : '') + ' → ', n + ' 只' + MK[m][1] + ' → ') +
        (live ? tr(name + ': every price run (30 min) while it trades; if it fails, ' + (fb.name || m) + ': ', name + '：交易时段每次价格任务（30 分钟）更新；若失败，' + (fb.name || m) + '：') : '') + plan + when);
    });
    out.push(tr('US, forex, crypto and XAUUSD: every price run (30 min) while they trade; no limit on how many.', '美股、外汇、加密和 XAUUSD：交易时段每次价格任务（30 分钟）更新；数量不限。'));
    return out;
  }
  // search: the owner's words against the names and symbols; a symbol-like word can be added as itself in a chosen market
  function search(q, list, cal) {
    var t = String(q || '').trim(), up = t.toUpperCase(); if (!t) return [];
    var short = (cal && cal.bursaShortNames) || {}, seen = {}, out = [];
    var push = function (x) { var k = key(x.m, x.s); if (seen[k]) return; seen[k] = 1; out.push(x); };
    var word = function (name) { return (' ' + String(name).toUpperCase()).indexOf(' ' + up) >= 0; };   // a word's start, never mid-word
    UNIVERSE.forEach(function (u) { if (u.s.indexOf(up) === 0 || word(u.name)) push(u); });
    Object.keys(short).forEach(function (s) { if (s.indexOf(up) === 0 || word(short[s])) push({ s: s, name: short[s] + ' (Bursa)', m: 'MY' }); });
    if (SYM.test(up) && !out.some(function (x) { return x.s === up; })) ['US', 'SG', 'MY'].forEach(function (m) { push({ s: up, name: null, m: m, typed: true }); });
    return out.slice(0, 10).map(function (x) { x.watched = (list || []).some(function (i) { return key(i.market, i.symbol) === key(x.m, x.s); }); return x; });
  }
  function stateWords(x, tr, sgt) {
    if (x.state === 'priced') return tr('priced', '已有价格') + (x.price && x.price.as_of ? ' · ' + sgt(Date.parse(x.price.as_of), true) + ' SGT' : '');
    if (x.state === 'checking') return tr('checking… (from the next price run)', '检查中…（下次价格任务）');
    if (x.state === 'needs_code') return tr('several Bursa numbers match: edit it in the holdings form and pick one', '多个大马交易所代码符合：在持仓表单中选择一个');
    if (x.state === 'unknown') return tr('not found at the source. Try the name or the exchange code, e.g. 1155 for Maybank, D05 for DBS', '来源中找不到。试试名称或交易所代码，例如 Maybank 为 1155，DBS 为 D05');
    return tr('no price yet', '尚无价格');
  }
  function sourceWords(cal, m, tr) {
    var id = cal && cal.markets && cal.markets[m] && cal.markets[m].source, s = id && cal.sources[id];
    if (!s) return '';
    var when = s.slots ? tr('at ' + s.slots.join(' and ') + ' SGT', s.slots.join('、') + ' SGT') : s.every === 'run' ? tr('every price run (30 min) while it trades', '交易时段每次价格任务（30 分钟）') : s.everyHours ? tr('every ' + s.everyHours + ' h', '每 ' + s.everyHours + ' 小时') : '';
    var live = liveSource(cal, m);
    return (live ? srcWords(live, m) + ' · ' + tr('every price run (30 min) while it trades; if it fails, ', '交易时段每次价格任务（30 分钟）；若失败，') : '') + String(s.name || id) + ' · ' + when;
  }

  // ---------------------------------------------------------------- the screen
  // ctx: { lang, cal, now(), data: { watch, holdings, symbols, prices, sync }, store: { add(row), remove(id), restore(row) } -> Promise,
  //        refresh(), fake }
  function render(host, ctx) {
    var U = root.InvestUI, el = U.el, ap = U.ap, btn = U.btn, tr = U.trOf(ctx.lang), now = ctx.now ? ctx.now() : Date.now();
    var list = items(Object.assign({ now: now }, ctx.data)), confirmId = null;
    host.textContent = '';
    var head = ap(el('div', 'tr-head'), el('h2', null, tr('Watchlist', '关注列表')), btn('tr-plus', '+', function () { q.focus(); }, tr('Add to the watchlist', '添加关注')));
    var q = el('input', 'tr-search'); q.type = 'search'; q.setAttribute('inputmode', 'search'); q.placeholder = tr('Search: name or symbol (e.g. Maybank, D05, SOL, XAUUSD)', '搜索：名称或代码（如 Maybank、D05、SOL、XAUUSD）');
    q.setAttribute('aria-label', tr('Search to add', '搜索添加')); q.autocomplete = 'off';
    var results = el('ul', 'tr-results'); results.setAttribute('aria-live', 'polite');
    var why = el('p', 'tr-note');
    q.addEventListener('input', function () { draw(); });
    function draw() {
      results.textContent = ''; why.textContent = '';
      var r = search(q.value, list, ctx.cal);
      if (q.value.trim() && !r.length) why.textContent = tr('Nothing found. Try the name or the exchange code, e.g. 1155 for Maybank, D05 for DBS.', '找不到。试试名称或交易所代码，例如 Maybank 为 1155，DBS 为 D05。');
      r.forEach(function (x) {
        var li = el('li'), b = btn('tr-pick', null, function () { confirmAdd(x); });
        ap(b, el('b', null, x.s), el('span', 'tr-mk', tr(MK[x.m][0], MK[x.m][1])), el('span', 'tr-name', x.name || tr('add as ' + MK[x.m][0] + ' symbol', '作为' + MK[x.m][1] + '代码添加')));
        if (x.watched) { b.disabled = true; b.title = tr('Already on the list', '已在列表中'); ap(b, el('span', 'tr-tag', tr('on the list', '已关注'))); }
        results.appendChild(ap(li, b));
      });
    }
    function confirmAdd(x) {
      var body = el('div', 'tr-stack');
      ap(body, el('p', null, tr('Market: ', '市场：') + tr(MK[x.m][0], MK[x.m][1])), el('p', null, tr('Source: ', '来源：') + sourceWords(ctx.cal, x.m, tr)),
        el('p', 'tr-note', tr('The price comes from the next price run; until then it says "checking…". No limit on how many you watch.', '价格来自下次价格任务；在此之前显示"检查中…"。关注数量不限。')),
        x.m === 'MY' ? el('p', 'tr-note', tr('Bursa: the job finds its number by name; if several match, you pick one.', '马股：任务按名称查找代码；若有多个符合，由你选择。')) : null);
      var add = btn('primary', tr('Add ', '添加 ') + x.s, function () {
        add.disabled = true;
        ctx.store.add({ market: x.m, symbol: x.s, quote_code: null }).then(function () { U.closeSheet(); U.toast(tr(x.s + ' added: its price comes with the next run.', x.s + ' 已添加：价格随下次任务更新。')); q.value = ''; ctx.refresh(); },
          function (e) { add.disabled = false; why.textContent = tr('Could not add: ', '无法添加：') + ((e && e.message) || 'error'); U.closeSheet(); });
      });
      U.openSheet(tr('Add ', '添加 ') + x.s, body, [btn(null, tr('Cancel', '取消'), U.closeSheet), add], tr('Close', '关闭'));
    }
    var paceBox = ap(el('div', 'tr-pace'), pace(list, tr, ctx.cal).map(function (t) { return el('p', null, t); }));
    var ul = el('ul', 'tr-list');
    function rows() {
      ul.textContent = '';
      if (!list.length) ul.appendChild(el('li', 'tr-empty', tr('Nothing watched yet: search above to add a stock, a coin, XAUUSD or a currency pair.', '尚未关注：在上方搜索添加股票、加密币、XAUUSD 或货币对。')));
      list.forEach(function (x) {
        var li = el('li', 'tr-row'), main = el('div', 'tr-main');
        ap(main, ap(el('div', 'tr-l1'), el('b', null, x.symbol), el('span', 'tr-mk', tr(MK[x.market][0], MK[x.market][1])), x.held ? el('span', 'tr-tag held', tr('HELD', '持有')) : null),
          el('div', 'tr-l2 ' + (x.state === 'priced' ? '' : x.state === 'checking' ? 'muted' : 'warn'), U.minus(stateWords(x, tr, U.sgt))));
        var acts = el('div', 'tr-acts');
        if (x.held) { var hb = btn(null, tr('Held', '持有')); hb.disabled = true; hb.title = tr('Held: remove the holding first; a held symbol is always watched.', '持有中：请先删除持仓；持有的代码始终关注。'); ap(acts, hb); }
        else if (confirmId === x.id) {
          ap(acts, el('span', 'tr-ask', tr('Remove ' + x.symbol + '? Its alerts stop from the next run.', '移除 ' + x.symbol + '？其提醒自下次任务起停止。')),
            btn('danger', tr('Remove', '移除'), function () { remove(x); }), btn(null, tr('Keep', '保留'), function () { confirmId = null; rows(); }));
        } else if (x.id) ap(acts, btn(null, tr('Remove', '移除'), function () { confirmId = x.id; rows(); }, tr('Remove ', '移除 ') + x.symbol));
        ul.appendChild(ap(li, main, acts));
      });
    }
    function remove(x) {
      var row = { id: x.id, market: x.market, symbol: x.symbol, quote_code: x.quote_code, added_at: x.added_at };
      ctx.store.remove(x.id).then(function () {
        list = list.filter(function (i) { return i !== x; }); confirmId = null; rows();
        U.toast(tr(x.symbol + ' removed.', x.symbol + ' 已移除。'), function () { ctx.store.restore(row).then(ctx.refresh, function (e) { U.toast(tr('Could not put ' + x.symbol + ' back: ', '无法恢复 ' + x.symbol + '：') + ((e && e.message) || 'error')); ctx.refresh(); }); }, tr('Undo', '撤销'));
        ctx.refresh();
      }, function (e) { U.toast(tr('Could not remove: ', '无法移除：') + ((e && e.message) || 'error')); });
    }
    ap(host, head, ctx.fake ? el('p', 'tr-practice', tr('PRACTICE: made-up list, kept in this browser only', '练习：虚构列表，只保存在本浏览器')) : null, q, why, results, paceBox, ul);
    draw(); rows();
  }
  return { render: render, items: items, pace: pace, search: search, UNIVERSE: UNIVERSE, PER_DAY: PER_DAY };
});

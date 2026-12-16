// Test harness for the Release 2 screens (not the real page): made-up rows in memory, a stand-in store that records every
// call (what the page will send to Supabase: inv_watchlist, inv_trades, inv_close_trade, inv_link_mt5), and the three screens.
(function () {
  'use strict';
  var NOW = Date.parse('2026-12-16T10:00:00+08:00'), calls = [], n = 0;
  var D = {
    holdings: [{ market: 'MY', symbol: 'MAYBANK', shares: '1000', quote_code: '1155' }, { market: 'CRYPTO', symbol: 'BTC', shares: '0.1' }],
    watch: [{ id: 'w1', market: 'CRYPTO', symbol: 'ETH', added_at: '2026-12-01T00:00:00Z' }, { id: 'w2', market: 'FX', symbol: 'EURUSD', added_at: '2026-12-01T00:00:00Z' }],
    prices: [{ market: 'CRYPTO', symbol: 'ETH', price: '176.50', as_of: '2026-12-16T01:50:00Z' }, { market: 'CRYPTO', symbol: 'BTC', price: '97123.45', as_of: '2026-12-16T01:59:58Z', live: true, live_source: 'Binance (USDT ≈ US$)' },
      { market: 'GOLD', symbol: 'XAU', price: '4000.00', unit: 'oz', as_of: '2026-12-16T01:30:00Z' }, { market: 'FX', symbol: 'EURUSD', price: '1.08200', as_of: '2026-12-15T15:00:00Z' }, { market: 'MY', symbol: 'MAYBANK', price: '10.36', as_of: '2026-12-15T09:00:00Z' }],
    symbols: [], sync: [{ source: '_job', last_ok_at: '2026-12-16T01:30:00Z' }],
    briefs: [{ id: 'b1', kind: 'signal', market: 'CRYPTO', created_at: '2026-12-16T01:05:00Z', payload: { market: 'CRYPTO', symbol: 'ETH', direction: 'LONG', entry: 176.03, stop: 172.7, targets: [182.68, 186.01], entry_zone: [175.2, 176.86],
      reason: 'close 176.03 above the 20-day high 173.94', invalidation: 'a low at or below 172.70', tested: { n: 486, hit2: 35, avg2: 0.19, hit3: 24, avg3: 0.29, group: '7 coins', from: '2018-03', to: '2026-10' }, data: { source: 'Coinbase' } } },
      { id: 'b2', kind: 'signal', market: 'CRYPTO', created_at: '2026-12-16T01:05:00Z', payload: { market: 'CRYPTO', symbol: 'BTC', direction: 'LONG', entry: 97000, stop: 94000, targets: [103000], reason: 'close above the 20-day high', tested: { n: 46, hit2: 54, avg2: 0.81 } } }],
    trades: [{ id: 't-eur1', market: 'FX', symbol: 'EURUSD', direction: 'short', entry: '1.08500', sl: '1.09000', tp: '1.07500', size: '0.50', size_unit: 'lot', contract_size: '100000', quote_currency: 'USD', platform: 'TestBroker', opened_at: '2026-12-14T08:30:00Z' },
      { id: 't-btc1', market: 'CRYPTO', symbol: 'BTCUSD', direction: 'long', entry: '98500.00', sl: '95000.00', tp: '105500.00', size: '0.01', size_unit: 'unit', contract_size: null, quote_currency: 'USD', platform: 'TestBroker', opened_at: '2026-12-14T15:00:00Z' },
      { id: 't-xau1', market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '3990.00000000', sl: '3950.00000000', tp: '4070.00000000', size: '0.10000000', size_unit: 'lot', contract_size: '100.00000000', quote_currency: 'USD', platform: 'TestBroker', opened_at: '2026-12-15T02:00:00Z' }],
    journal: [] };
  var ok = function (v) { return Promise.resolve(v); };
  var store = {
    add: function (r) { calls.push(['POST inv_watchlist', r]); D.watch.push(Object.assign({ id: 'w' + (++n + 10), added_at: new Date(NOW).toISOString() }, r)); return ok(); },
    remove: function (id) { calls.push(['DELETE inv_watchlist', id]); D.watch = D.watch.filter(function (w) { return w.id !== id; }); return ok(); },
    restore: function (r) { calls.push(['POST inv_watchlist (undo)', r]); D.watch.push(r); return ok(); },
    save: function (r) { calls.push([r.id ? 'PATCH inv_trades' : 'POST inv_trades', r]); if (!r.id) D.trades.push(Object.assign({}, r, { id: 't-new' + (++n) })); return ok(); },
    close: function (a) { calls.push(['rpc inv_close_trade', a]); var t = D.trades.filter(function (x) { return x.id === a.p_trade; })[0];
      Object.assign(t, { closed_at: a.p_closed_at, close_price: a.p_close_price, result_money: a.p_result_money, result_r: a.p_result_r, journal_id: 'ro-' + t.id });
      D.journal.push({ id: 'ro-' + t.id, d: a.p_journal_day, amt: a.p_journal_amount, risk: a.p_risk_money }); return ok('ro-' + t.id); },
    reopen: function (t) { calls.push(['undo close', t.id]); var x = D.trades.filter(function (y) { return y.id === t.id; })[0]; ['closed_at', 'close_price', 'result_money', 'result_r', 'journal_id'].forEach(function (k) { delete x[k]; });
      D.journal = D.journal.filter(function (j) { return j.id !== 'ro-' + t.id; }); return ok(); },
    link: function (id, mt5) { calls.push(['rpc inv_link_mt5', id, mt5]); return ok(); },
    journal: function () { return ok(D.journal); } };
  var lang = new URLSearchParams(location.search).get('lang') === 'zh' ? 'zh' : 'en', pre = null;
  fetch('/data/invest-markets.json').then(function (r) { return r.json(); }).then(function (cal) {
    function all() {
      var base = { lang: lang, cal: cal, F: window.InvestFigures, now: function () { return NOW; }, refresh: all };
      window.InvestSignals.render(document.getElementById('sig'), Object.assign({}, base, { data: D, series: function () { var bars = []; for (var i = 0; i < 130; i++) bars.push({ close: String(150 + i * 0.2) }); return ok({ bars: bars }); },
        onAddTrade: function (p) { pre = p; all(); } }));
      window.InvestWatchlist.render(document.getElementById('wl'), Object.assign({}, base, { data: D, store: store }));
      window.InvestTrades.render(document.getElementById('trd'), Object.assign({}, base, { data: D, store: store, prefill: pre })); pre = null;
    }
    all();
    window.__h = { D: D, calls: calls, ready: true };
  });
})();

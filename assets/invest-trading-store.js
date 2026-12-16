/* Investment Office, Release 2: the stores behind the trading screens (invest-watchlist.js, invest-trades.js).
   cloud(): the real page's calls to Supabase (007: inv_watchlist, inv_trades, inv_close_trade, inv_link_mt5; the journal's
   pnl_trades), with the page's own call() and token() (assets/invest-app.js), so the sign-in stays in one place.
   practice(): the same in this browser's memory for practice mode only (?fake=1); the screens label it PRACTICE.
   Every column is named: never a select *, never a filter from typed text without encoding. */
(function (root, factory) {
  var S = factory();
  if (typeof module === 'object' && module.exports) module.exports = S;
  else root.InvestTradingStore = S;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var TRADE_COLS = 'id,market,symbol,direction,entry::text,sl::text,tp::text,size::text,size_unit,contract_size::text,quote_currency,platform,opened_at,closed_at,close_price::text,fees::text,swap::text,result_money::text,result_r::text,journal_id,mt5_id,note';
  var WRITE = ['market', 'symbol', 'direction', 'entry', 'sl', 'tp', 'size', 'size_unit', 'contract_size', 'quote_currency', 'platform', 'opened_at'];
  var pickTrade = function (r) { var o = {}; WRITE.forEach(function (k) { o[k] = r[k] == null || r[k] === '' ? null : r[k]; }); o.platform = o.platform || ''; return o; };
  var q = encodeURIComponent;

  // api: { call(path, { method, token, body, prefer }) -> Promise<json>, token() -> Promise<string> }
  function cloud(api) {
    var go = function (path, o) { return api.token().then(function (t) { return api.call('/rest/v1/' + path, Object.assign({ token: t }, o || {})); }); };
    var none = function () { return []; };
    return {
      loadWatch: function () { return go('inv_watchlist?select=id,market,symbol,quote_code,added_at&order=market,symbol').catch(none); },
      loadTrades: function () { return go('inv_trades?select=' + TRADE_COLS + '&order=opened_at.desc&limit=200').catch(none); },
      add: function (r) { return go('inv_watchlist', { method: 'POST', body: { market: r.market, symbol: r.symbol, quote_code: r.quote_code || null }, prefer: 'return=minimal' }); },
      remove: function (id) { return go('inv_watchlist?id=eq.' + q(id), { method: 'DELETE', prefer: 'return=minimal' }); },
      // Undo a remove: the same 3 columns 007 lets the owner write (a new row: its id and time are the database's)
      restore: function (r) { return go('inv_watchlist', { method: 'POST', body: { market: r.market, symbol: r.symbol, quote_code: r.quote_code || null }, prefer: 'return=minimal' }); },
      save: function (r) {
        var body = pickTrade(r);
        return r.id ? go('inv_trades?id=eq.' + q(r.id), { method: 'PATCH', body: body, prefer: 'return=minimal' }) : go('inv_trades', { method: 'POST', body: body, prefer: 'return=minimal' });
      },
      close: function (args) { return go('rpc/inv_close_trade', { method: 'POST', body: args }); },
      // no reopen (Undo of a close) until an atomic database function exists (a later migration: inv_reopen_trade)
      link: function (tradeId, mt5Id) { return go('rpc/inv_link_mt5', { method: 'POST', body: { p_trade: tradeId, p_mt5_id: mt5Id } }); },
      journal: function () { return go('pnl_trades?select=id,sym,side,lots,t&id=like.rm5*&order=t.desc&limit=200'); },
    };
  }

  // practice mode: the same calls on rows kept in memory (gone on reload); the made-up rows are the screens' practice set
  function practice(seed) {
    var D = { watch: (seed && seed.watch) || [], trades: (seed && seed.trades) || [], journal: [] }, n = 0, ok = function (v) { return Promise.resolve(v); };
    return {
      data: D,
      loadWatch: function () { return ok(D.watch.slice()); }, loadTrades: function () { return ok(D.trades.slice()); },
      add: function (r) { D.watch.push({ id: 'p-w' + (++n), market: r.market, symbol: r.symbol, quote_code: r.quote_code || null, added_at: new Date().toISOString() }); return ok(); },
      remove: function (id) { D.watch = D.watch.filter(function (w) { return w.id !== id; }); return ok(); },
      restore: function (r) { D.watch.push({ id: 'p-w' + (++n), market: r.market, symbol: r.symbol, quote_code: r.quote_code || null, added_at: new Date().toISOString() }); return ok(); },
      save: function (r) { if (r.id) { D.trades = D.trades.map(function (t) { return t.id === r.id ? Object.assign({}, t, pickTrade(r)) : t; }); } else D.trades.unshift(Object.assign({ id: 'p-t' + (++n) }, pickTrade(r))); return ok(); },
      close: function (a) {
        var t = D.trades.filter(function (x) { return x.id === a.p_trade; })[0]; if (!t) return Promise.reject(new Error('trade not found'));
        Object.assign(t, { closed_at: a.p_closed_at, close_price: a.p_close_price, fees: a.p_fees, swap: a.p_swap, result_money: a.p_result_money, result_r: a.p_result_r, journal_id: 'ro-' + t.id });
        D.journal = D.journal.filter(function (j) { return j.id !== 'ro-' + t.id; }).concat([{ id: 'ro-' + t.id, d: a.p_journal_day, amt: a.p_journal_amount, risk: a.p_risk_money }]);
        return ok('ro-' + t.id);
      },
      link: function () { return Promise.reject(new Error('practice mode: no MT5 import to link')); },
      journal: function () { return ok([]); },
    };
  }
  return { cloud: cloud, practice: practice, TRADE_COLS: TRADE_COLS };
});

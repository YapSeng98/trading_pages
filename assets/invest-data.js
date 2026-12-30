/* Investment Office: the data both pages read (invest.html, the 2D view, and invest-3d.html, the 3D office).
   - fake: made-up holdings and prices kept in this browser only (localStorage inv.fake.v1), the same for both pages,
     so a ticker added on one shows on the other. The Accountant's test-book holdings, not the owner's.
   - compute(cal, data, now): every holding priced, grouped into market + currency blocks, and the approximate
     cross-market total, all with assets/invest-figures.js (window.InvestFigures). No figure is worked out here.
   Text only: nothing here touches the page. */
(function (root) {
  'use strict';
  var F = root.InvestFigures;
  var FAKEKEY = 'inv.fake.v1', SEENKEY = 'inv.fake.briefs.seen.v1';
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  var FAKE_SEED = [
    ['MY', 'MAYBANK', '1155', '1000', 'unit', '9.80', 'MYR'], ['MY', 'YTLREIT', '5109', '5000', 'unit', '1.12', 'MYR'], ['MY', 'TENAGA', '5347', '100', 'unit', '13.50', 'MYR'],
    ['SG', 'D05', null, '200', 'unit', '38.00', 'SGD'], ['SG', 'C38U', null, '2000', 'unit', '1.80', 'SGD'], ['SG', 'OXMU', null, '10000', 'unit', '0.20', 'USD'],
    ['US', 'FRAC', null, '0.25', 'unit', '90.00', 'USD'], ['US', 'WATCH', null, '0', 'unit', null, 'USD'],
    ['CRYPTO', 'BTC', null, '0.12345678', 'unit', '60000.00', 'USD'],
    ['GOLD', 'XAU-G', null, '50', 'g', '100.00', 'USD'], ['GOLD', 'XAU-OZ', null, '2', 'oz', '3000.00', 'USD']];
  var FAKE_PRICES = [ // market, symbol, price, prev, currency, unit, minutes old, delay
    ['MY', 'MAYBANK', '10.36', '10.30', 'MYR', 'unit', 180, 20], ['MY', 'YTLREIT', '1.19', '1.20', 'MYR', 'unit', 180, 20],
    ['SG', 'D05', '42.50', '42.80', 'SGD', 'unit', 30, 0], ['SG', 'C38U', '1.50', '1.49', 'SGD', 'unit', 30, 0], ['SG', 'OXMU', '0.155', '0.160', 'USD', 'unit', 30, 0],
    ['US', 'FRAC', '100.01', '99.83', 'USD', 'unit', 10, 15], ['US', 'WATCH', '50.00', '49.00', 'USD', 'unit', 10, 15],
    ['CRYPTO', 'BTC', '97123.45', '96500.04', 'USD', 'unit', 1, 0],
    ['GOLD', 'XAU-G', '4000.00', '3980.01', 'USD', 'oz', 60, 0], ['GOLD', 'XAU-OZ', '4000.00', '3980.01', 'USD', 'oz', 60, 0],
    ['FX', 'USDSGD', '1.3000', '1.3010', 'SGD', 'unit', 60, 0], ['FX', 'MYRSGD', '0.3000', '0.3001', 'SGD', 'unit', 60, 0]];
  var fake = {
    rows: function () {
      var raw = ls(FAKEKEY), list = null;
      try { list = raw ? JSON.parse(raw) : null; } catch (e) { list = null; }
      if (!Array.isArray(list)) {
        list = FAKE_SEED.map(function (s, i) { return { id: 'f' + (i + 1), market: s[0], symbol: s[1], quote_code: s[2], shares: s[3], unit: s[4], avg_cost: s[5], currency: s[6], account: '', note: '' }; });
        ls(FAKEKEY, JSON.stringify(list));
      }
      return list;
    },
    load: function (t) {
      return ({ owner: true, userId: 'fake', holdings: this.rows(),
        prices: FAKE_PRICES.map(function (p) { return { market: p[0], symbol: p[1], price: p[2], prev_close: p[3], currency: p[4], unit: p[5], as_of: new Date(t - p[6] * 60000).toISOString(), source: 'FAKE', delayed_by: p[7], status: 'ok' }; }),
        sync: [{ source: '_job', last_ok_at: new Date(t - 5 * 60000).toISOString() }] });
    },
    save: function (row) {
      var list = this.rows(), i = -1;
      list.forEach(function (x, j) { if (row.id ? x.id === row.id : x.market === row.market && x.symbol === row.symbol && x.account === row.account) i = j; });
      if (i >= 0) { row.id = list[i].id; list[i] = row; } else { row.id = 'f' + Date.now().toString(36); list.push(row); }
      ls(FAKEKEY, JSON.stringify(list));
    },
    remove: function (id) { ls(FAKEKEY, JSON.stringify(this.rows().filter(function (x) { return x.id !== id; }))); },
    // what the owner typed in practice mode in this browser: the stored rows that are not the untouched made-up seed
    // (read without seeding, so an empty browser has none)
    practiceRows: function () {
      var list = []; try { list = JSON.parse(ls(FAKEKEY) || '[]') || []; } catch (e) { list = []; }
      var K = ['market', 'symbol', 'quote_code', 'shares', 'unit', 'avg_cost', 'currency', 'account', 'note'], str = function (v) { return v == null ? '' : String(v); };
      var seed = FAKE_SEED.map(function (s) { return { market: s[0], symbol: s[1], quote_code: s[2], shares: s[3], unit: s[4], avg_cost: s[5], currency: s[6], account: '', note: '' }; });
      return (Array.isArray(list) ? list : []).filter(function (r) { return r && !seed.some(function (x) { return K.every(function (k) { return str(x[k]) === str(r[k]); }); }); });
    },
    reset: function () { ls(FAKEKEY, null); ls(SEENKEY, null); },
    // the Strategist's briefs in fake mode: assets/invest-sample-briefs.js (made by the real job from made-up bars), dated today
    briefs: function (t) {
      var seen = []; try { seen = JSON.parse(ls(SEENKEY) || '[]'); } catch (e) { seen = []; }
      var day = new Date(t + 8 * 36e5).toISOString().slice(0, 10);
      return (root.INVEST_SAMPLE_BRIEFS || []).map(function (r) { return Object.assign({}, r, { session_date: day, created_at: new Date(t - (r.minutesAgo || 5) * 60000).toISOString(), seen_at: seen.indexOf(r.id) >= 0 ? new Date(t).toISOString() : null }); });
    },
    markSeen: function (id) { var s = []; try { s = JSON.parse(ls(SEENKEY) || '[]'); } catch (e) { s = []; } if (s.indexOf(id) < 0) s.push(id); ls(SEENKEY, JSON.stringify(s)); },
  };
  function compute(cal, d, t) {
    var priceOf = {}, newest = {}, fetchedAt = {};   // per market: the newest price time, and the job's latest fetch (CR M1)
    d.prices.forEach(function (p) { priceOf[p.market + '/' + p.symbol] = p; var t = Date.parse(p.as_of), f = Date.parse(p.fetched_at);
      if (isFinite(t) && p.source !== 'YOUR' && t > (newest[p.market] || 0)) newest[p.market] = t;
      if (isFinite(f) && p.source !== 'YOUR' && f > (fetchedAt[p.market] || 0)) fetchedAt[p.market] = f; });
    var groups = {};
    d.holdings.forEach(function (hd) {
      var p0 = priceOf[hd.market + '/' + hd.symbol] || null;
      var p = p0 ? Object.assign({}, p0, { price_date: F.priceDate(cal, hd.market, p0.as_of) }) : null;
      var c = F.lineCtx(cal, hd.market, t, p, newest[hd.market], fetchedAt[hd.market]);
      var item = { h: hd, p: p, c: c, l: F.line(hd, p, c) };
      var k = hd.market + '/' + hd.currency;
      (groups[k] = groups[k] || []).push(item);
    });
    var keys = Object.keys(groups).sort(function (a, b) {
      var ma = F.MARKET_ORDER.indexOf(a.split('/')[0]), mb = F.MARKET_ORDER.indexOf(b.split('/')[0]);
      return ma !== mb ? ma - mb : a < b ? -1 : 1;
    });
    var blocks = keys.map(function (k) {
      var items = groups[k], b = F.block(items.map(function (x) { return x.l; }), { oneDay: true });   // the totals: one price date's day change
      b.key = k; b.items = items; b.state = F.marketState(cal, items[0].h.market, t);
      b.inToday = F.inToday ? F.inToday(cal, items[0].h.market, t, b.dayDate) : false;   // rule A: the block's day change counts in ≈ Today
      return b;
    });
    var fx = d.prices.filter(function (p) { return p.market === 'FX'; });
    var target = (cal.defaults && cal.defaults.approxCurrency) || 'SGD';
    var withValue = blocks.filter(function (b) { return b.count > 0; });
    var cross = withValue.length > 1 ? F.approx(withValue, fx, target) : null;
    return { blocks: blocks, cross: cross, fx: fx };
  }

  // Gold is shown as "XAUUSD" everywhere (owner, 2026-12-15; review/invest-trading-ux-requirements.md T1). Display text
  // only: the market code GOLD and the stored symbol XAU stay, so briefs already written read the same way.
  // XAU-G / XAU-OZ (the owner's own holding symbols) are left as typed.
  function showGold(text) {
    return String(text == null ? '' : text).replace(/\bGold \(XAU\/USD\)/g, 'XAUUSD').replace(/\bXAU(?![-\w])(?:\/USD)?/g, 'XAUUSD')
      .replace(/(^|[.;:]\s*)Gold(?=:| signals| desk\b)/g, '$1XAUUSD');
  }

  root.InvestData = { FAKEKEY: FAKEKEY, fake: fake, compute: compute, showGold: showGold };
})(typeof self !== 'undefined' ? self : this);

/* Investment Office: a TradingView chart in a card (display only; design review/invest-live-layer.md §1).
   - A plain iframe of TradingView's free embed page (s.tradingview.com/embed-widget/...), only while a card is open:
     never their script on our page (it holds the sign-in), never inside WebGL, nothing read from it (no API, no scraping).
   - TradingView sees the symbol shown (never amounts or costs); our page's address is not sent (no-referrer).
   - Free widgets may not show every market. Tested 2026-12-16 (headless Chrome, .claude/team/qa/tv-symbols/result.json):
     shown: AMEX:SPY, NASDAQ:AAPL, FOREXCOM:SPXUSD, OANDA:XAUUSD, BINANCE:BTCUSDT, BINANCE:ETHUSDT, FX:EURUSD,
     OANDA:USDSGD, FX_IDC:USDMYR; refused ("This symbol is only available on TradingView"): Bursa (MYX:MAYBANK,
     MYX:TENAGA, the KLCI as MYX:FBMKLCI and FTSEMYX:FBMKLCI), SGX (SGX:ES3, SGX:D05), the STI (TVC:STI) and the
     S&P 500 index (SP:SPX). So MY, SG, the KLCI and the STI keep our own chart, and the card says why.
   - Honest labels: US stocks and SPY "delayed ~15 min"; coins, gold and FX "real time". PnL never comes from the chart:
     stocks keep our stored, timed prices; coins and gold the live browser price (assets/invest-live.js).
   CSP: frame-src https://s.tradingview.com (script-src stays 'self'). No DOM here but what frame() builds. */
(function (root, factory) {
  var T = factory();
  if (typeof module === 'object' && module.exports) module.exports = T;
  else root.InvestTV = T;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var HOST = 'https://s.tradingview.com', PATH = '/embed-widget/mini-symbol-overview/';
  var FX = { USDSGD: 'OANDA:USDSGD', USDMYR: 'FX_IDC:USDMYR', EURUSD: 'FX:EURUSD' };
  var NO = {
    MY: ['Chart: our own daily closes. TradingView does not allow Bursa Malaysia charts in free widgets.', '图表：我们自己的每日收盘。TradingView 免费小部件不提供马股图表。'],
    SG: ['Chart: our own daily closes. TradingView does not allow SGX charts in free widgets.', '图表：我们自己的每日收盘。TradingView 免费小部件不提供新加坡交易所图表。'],
  };

  // the TradingView symbol for one of ours, and how honest its chart is; { tv: null, why } where free widgets refuse it
  function symbolFor(market, symbol) {
    var s = String(symbol || '').toUpperCase();
    if (market === 'MY' || s === 'KLCI') return { tv: null, why: NO.MY };
    if (market === 'SG' || s === 'STI' || s === 'ES3') return { tv: null, why: NO.SG };
    if (market === 'US') {
      if (!/^[A-Z][A-Z0-9.]{0,9}$/.test(s)) return { tv: null, why: ['Chart: our own daily closes.', '图表：我们自己的每日收盘。'] };
      return { tv: s === 'SPY' ? 'AMEX:SPY' : s, label: ['Chart: TradingView · delayed ~15 min', '图表：TradingView · 延迟约 15 分钟'] };
    }
    if (market === 'CRYPTO') {
      var base = s.replace(/[-/ ]?USDT?$/, '');
      if (!/^[A-Z0-9]{2,10}$/.test(base)) return { tv: null, why: ['Chart: our own daily closes.', '图表：我们自己的每日收盘。'] };
      return { tv: 'BINANCE:' + base + 'USDT', label: ['Chart: TradingView · real time (Binance, USDT ≈ US$)', '图表：TradingView · 实时（币安，USDT ≈ 美元）'] };
    }
    if (market === 'GOLD') return { tv: 'OANDA:XAUUSD', label: ['Chart: TradingView · real time (OANDA XAUUSD)', '图表：TradingView · 实时（OANDA XAUUSD）'] };
    if (market === 'FX' && /^[A-Z]{6}$/.test(s)) return { tv: FX[s] || 'FX_IDC:' + s, label: ['Chart: TradingView · real time', '图表：TradingView · 实时'] };
    return { tv: null, why: ['Chart: our own daily closes.', '图表：我们自己的每日收盘。'] };
  }
  function url(tv, lang) {
    var cfg = { symbol: tv, width: '100%', height: '100%', locale: lang === 'zh' ? 'zh_CN' : 'en', dateRange: '1M', colorTheme: 'dark', isTransparent: true, autosize: true, largeChartUrl: '' };
    return HOST + PATH + '?locale=' + cfg.locale + '#' + encodeURIComponent(JSON.stringify(cfg));
  }
  // The chart block for a card: the iframe and its label, or null where TradingView refuses the symbol (the page keeps
  // its own chart and shows why: symbolFor().why). opt: { doc, lang, height (CSS px), pnlNote: "PnL uses RM 10.12 · as of 20:45" }
  function frame(market, symbol, opt) {
    opt = opt || {};
    var doc = opt.doc || (typeof document !== 'undefined' ? document : null), m = symbolFor(market, symbol), zh = opt.lang === 'zh';
    if (!doc || !m.tv) return null;
    var box = doc.createElement('div'); box.className = 'tvchart';
    var f = doc.createElement('iframe');
    f.src = url(m.tv, opt.lang);
    f.title = (zh ? 'TradingView 图表：' : 'TradingView chart: ') + m.tv;
    f.setAttribute('loading', 'lazy');
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');   // their own frame, never ours
    f.setAttribute('allow', '');
    f.style.width = '100%'; f.style.height = (opt.height || 190) + 'px'; f.style.border = '0';
    var cap = doc.createElement('p'); cap.className = 'meta tvlabel';
    cap.textContent = (zh ? m.label[1] : m.label[0]) + (opt.pnlNote ? ' · ' + opt.pnlNote : '');
    box.appendChild(f); box.appendChild(cap);
    return box;
  }
  return { symbolFor: symbolFor, url: url, frame: frame, HOST: HOST, TESTED: '2026-12-16' };
});

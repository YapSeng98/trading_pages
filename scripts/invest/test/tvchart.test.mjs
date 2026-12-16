// The cards' TradingView chart (assets/invest-tvchart.js): a plain iframe of the free embed page, only for symbols the free
// widget showed in the 2026-12-16 test; honest labels; never their script. No network: a fake document.
//   node --test scripts/invest/test/tvchart.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TV = createRequire(import.meta.url)(path.join(ROOT, 'assets', 'invest-tvchart.js'));
const RESULT = path.join(ROOT, '.claude', 'team', 'qa', 'tv-symbols', 'result.json');
const doc = { createElement: (t) => ({ tag: t, attrs: {}, style: {}, kids: [], setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.kids.push(c); } }) };

test('TV-1: each market maps to a symbol the free widget showed; Bursa, SGX, the KLCI and the STI keep our own chart and say why', () => {
  const m = (mk, s) => TV.symbolFor(mk, s).tv;
  assert.deepEqual([m('US', 'SPY'), m('US', 'AAPL'), m('CRYPTO', 'BTC'), m('CRYPTO', 'ETH-USD'), m('GOLD', 'XAU-G'), m('FX', 'USDSGD'), m('FX', 'USDMYR'), m('FX', 'EURUSD')],
    ['AMEX:SPY', 'AAPL', 'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'OANDA:XAUUSD', 'OANDA:USDSGD', 'FX_IDC:USDMYR', 'FX:EURUSD']);
  for (const [mk, s] of [['MY', 'MAYBANK'], ['MY', 'KLCI'], ['SG', 'D05'], ['SG', 'ES3'], ['US', 'B@D'], ['CRYPTO', '']]) assert.equal(m(mk, s), null, mk + ' ' + s);
  assert.match(TV.symbolFor('MY', 'MAYBANK').why[0], /TradingView does not allow Bursa Malaysia charts in free widgets/);
  assert.match(TV.symbolFor('SG', 'ES3').why[0], /does not allow SGX charts/);
  if (fs.existsSync(RESULT)) {                                     // agrees with the recorded browser test, where it was run
    const r = JSON.parse(fs.readFileSync(RESULT, 'utf8'));
    for (const s of ['AMEX:SPY', 'OANDA:XAUUSD', 'BINANCE:BTCUSDT', 'BINANCE:ETHUSDT', 'OANDA:USDSGD', 'FX_IDC:USDMYR', 'FX:EURUSD']) assert.match(r[s], /^SHOWN/, s);
    for (const s of ['MYX:MAYBANK', 'MYX:FBMKLCI', 'SGX:ES3', 'TVC:STI', 'SP:SPX']) assert.match(r[s], /^(DENIED|INVALID)/, s);
  }
});

test('TV-2: a plain iframe of s.tradingview.com (never their script), sandboxed, lazy, no referrer; the label says how live it is and what PnL uses', () => {
  const f = TV.frame('US', 'SPY', { doc, pnlNote: 'PnL uses US$600.12 · as of 22:40 SGT' });
  const ifr = f.kids[0], cap = f.kids[1];
  assert.equal(ifr.tag, 'iframe');
  assert.match(ifr.src, /^https:\/\/s\.tradingview\.com\/embed-widget\/mini-symbol-overview\/\?locale=en#/);
  assert.equal(JSON.parse(decodeURIComponent(ifr.src.split('#')[1])).symbol, 'AMEX:SPY');
  assert.deepEqual([ifr.attrs.loading, ifr.attrs.referrerpolicy, ifr.attrs.sandbox], ['lazy', 'no-referrer', 'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox']);
  assert.equal(cap.textContent, 'Chart: TradingView · delayed ~15 min · PnL uses US$600.12 · as of 22:40 SGT');
  assert.equal(TV.frame('GOLD', 'XAU', { doc }).kids[1].textContent, 'Chart: TradingView · real time (OANDA XAUUSD)');
  assert.match(TV.frame('CRYPTO', 'BTC', { doc, lang: 'zh' }).kids[0].src, /locale=zh_CN/);
  assert.equal(TV.frame('MY', 'MAYBANK', { doc }), null, 'refused: the page keeps its own chart');
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'invest-tvchart.js'), 'utf8');
  assert.ok(!/s3\.tradingview\.com|createElement\(['"]script/.test(src), 'never their embed script');
});

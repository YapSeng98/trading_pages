// Signals review 2026-12-28 (signals-deep-review-2026-12-28.md): P1 the split guard (F1) and P2 the Watch and gold words
// W1–W4, W6 (F2), exactly as written there. The real assets/invest-strategy.js with the gold page's engine; made-up bars.
//   node --test scripts/invest/test/signals-words.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const E = require(path.join(ROOT, 'scripts', 'invest', 'xau-engine-node.js'));
const SR = require(path.join(ROOT, 'assets', 'invest-strategy.js'));
const S = SR.create(E);
const NOW = Date.parse('2026-12-10T15:30:00+08:00');
// as strategy.test.mjs: a trend for 180 bars, then a flat range; (brk) the last bar breaks the 20-day high
function series(n, step, r = 0.005, start = 100, brk = step !== 0) {
  const out = []; let p = start;
  for (let i = 0; i < n; i++) {
    const o = p;
    p = i < 180 ? p * (1 + step + 0.004 * Math.sin(i / 3)) : out[179].c * (1 + 0.003 * Math.sin(i / 2));
    if (i === n - 1 && brk) { const w = out.slice(-20); p = step > 0 ? Math.max(...w.map((x) => x.h)) * 1.01 : Math.min(...w.map((x) => x.l)) * 0.99; }
    out.push({ d: new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10), o, h: Math.max(o, p) * (1 + r), l: Math.min(o, p) * (1 - r), c: p, v: 1000 });
  }
  return out;
}
const inst = (market, symbol, bars) => ({ market, symbol, bars, data: { last: bars[bars.length - 1].c, asOf: NOW, source: 'test', delay: 'delayed ~0 min', delayMin: 0, state: '' } });
const nextDate = (bars) => new Date(Date.parse(bars[bars.length - 1].d) + 864e5).toISOString().slice(0, 10);
const quiet = series(240, 0.002, 0.005, 100, false);          // no setup on the last bar
const running = (() => { const b = series(240, 0.002), C = b[b.length - 1].c; b.push({ d: nextDate(b), o: C, h: C * 1.001, l: C * 0.999, c: C, v: 1000 }); return b; })();   // an S2 from yesterday, still open
const HH = (b) => Math.max(...b.slice(-20).map((x) => x.h));

test('W1: a Watch-only market with no setup says it is Watch only, with the breakout level to watch', () => {
  const r = S.analyse(inst('US', 'AAPL', quiet), NOW, true);
  assert.match(r.lines[6], /^No signal: this market is Watch only \(S2 has no proven edge here\)\. Breakout level to watch: a close above [\d,.]+\.$/, r.lines[6]);
  const s = S.analyse(inst('CRYPTO', 'ETH', quiet), NOW, true);
  assert.match(s.lines[6], /^No trade: no setup; a long needs a close above [\d,.]+\.$/, 'a Signal market keeps its words: ' + s.lines[6]);
});

test('W2: gold, every brief: trend facts only (not only on an S2 day)', () => {
  for (const b of [quiet, running]) assert.equal(S.analyse(inst('GOLD', 'XAU', b), NOW, true).lines[6], 'Gold: trend facts only; no signal rule passed testing for how you trade gold.');
});

test('W2b (CR 2026-12-29 T2): the us_open gold brief (no new completed bar) still gives the gold line, never "no new completed bar"', () => {
  for (const b of [quiet, running]) assert.equal(S.analyse(inst('GOLD', 'XAU', b), NOW, false).lines[6], 'Gold: trend facts only; no signal rule passed testing for how you trade gold.');
  assert.equal(S.analyse(inst('CRYPTO', 'ETH', quiet), NOW, false).lines[6], 'No trade: no new completed bar since the last brief; signals come with the next bar.', 'other markets keep the no-new-bar line');
});

test('W3 + W4: a Watch breakout still running: line 7 has no trade levels, and line 5 names it without prices', () => {
  const r = S.analyse(inst('US', 'AAPL', running), NOW, true), d = r.history.find((x) => x.state === 'open').date;
  assert.equal(r.lines[6], `No signal: a Watch breakout from ${d} is still running (no trade levels).`);
  assert.ok(r.lines[4].includes(`Watch breakout from ${d}: still running`), r.lines[4]);
  assert.ok(!/\(S2\) from|time stop|stop at|filled at|T1|T2/.test(r.lines[4]), 'no trade words or prices in line 5: ' + r.lines[4]);
  const s = S.analyse(inst('CRYPTO', 'ETH', running), NOW, true);
  assert.match(s.lines[6], /^No trade: signal from \d{4}-\d\d-\d\d still open\.$/, 'a Signal market keeps its words: ' + s.lines[6]);
});

test('W6: holdings on a market with no Signal: "If you add, use your own plan and a stop (this market has no tested signal)"', () => {
  const up = series(240, 0.002, 0.005, 100, false).map((x, i, a) => i < 230 ? x : { ...x, c: x.c * 1.01 });
  const w = S.holding(S.analyse(inst('US', 'AAPL', up), NOW, true), '+10.00%'), s = S.holding(S.analyse(inst('CRYPTO', 'ETH', up), NOW, true), '+10.00%');
  if (w.state === 'up') assert.deepEqual(w.options, ['Hold', 'If you add, use your own plan and a stop (this market has no tested signal)']);
  if (s.state === 'up') assert.deepEqual(s.options, ['Hold', 'Add only on an S2 signal, with its stop']);
  assert.ok(w.state === 'up' && s.state === 'up', `both in an uptrend: ${w.state}, ${s.state}`);
});

const split = (b, back, k) => b.map((x, i) => (i >= b.length - back ? { ...x, o: x.o / k, h: x.h / k, l: x.l / k, c: x.c / k } : x));
test('P1: a split-like jump in the last 220 bars of a stock (US, SG, MY): "No trend view", no signal and no Watch line; one older than that is ignored', () => {
  for (const [m, s] of [['US', 'AAPL'], ['SG', 'D05'], ['MY', 'MAYBANK']]) {
    const r = S.analyse(inst(m, s, split(series(260, 0.002), 30, 4)), NOW, true);
    assert.equal(r.signal, null);
    assert.match(r.lines[0], /No trend view/, r.lines[0]);
    assert.ok(!r.lines.some((l) => /^Watch|^Signal:|breakout|Trim part/.test(l)), 'no Watch, Signal or trade words: ' + r.lines.join(' | '));
    assert.equal(S.holding(r, '+1.00%').state, 'none');
  }
  const old = S.analyse(inst('US', 'AAPL', split(series(260, 0.002), 240 - 5, 4).slice(0)), NOW, true);
  const early = series(260, 0.002).map((x, i) => (i < 30 ? { ...x, o: x.o * 4, h: x.h * 4, l: x.l * 4, c: x.c * 4 } : x));   // the jump 230 bars back
  assert.doesNotMatch(S.analyse(inst('US', 'AAPL', early), NOW, true).lines[0], /No trend view/, 'a jump 230 bars back is outside the window');
  assert.ok(old);
});

test('P1b (CR 2026-12-29 T1): coins and gold never split, so their real ±50% days keep the trend view and the tested S2 rule (a +100% day, a −50% day, a −33% day)', () => {
  // the kind of day the CR's probe found on the Strategist's real coin data: DOGE 2021-04-16 (+100% ~ 1/2), XRP, SOL (−33% ~ 2/3)
  const jump = (b, back, k) => b.map((x, i) => (i >= b.length - back ? { ...x, o: x.o * k, h: x.h * k, l: x.l * k, c: x.c * k } : x));
  for (const [m, s, k] of [['CRYPTO', 'DOGE', 2], ['CRYPTO', 'XRP', 0.5], ['CRYPTO', 'SOL', 2 / 3], ['GOLD', 'XAU', 0.5]]) {
    const r = S.analyse(inst(m, s, jump(series(260, 0.002), 30, k)), NOW, true);
    assert.doesNotMatch(r.lines[0], /No trend view/, `${m} ${s} x${k}: ` + r.lines[0]);
    assert.notEqual(r.trend, 'split in the bars');
    assert.notEqual(r.noTrade, 8);
  }
  // the same jump on a stock is still caught
  assert.match(S.analyse(inst('US', 'AAPL', jump(series(260, 0.002), 30, 2)), NOW, true).lines[0], /No trend view/);
});

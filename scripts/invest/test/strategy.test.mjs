// The free, code-only Strategist (rules: review/invest-strategist-rules.md §7) and its job on PGlite (005 + 006). Made-up data.
//   node --test --test-concurrency=1 scripts/invest/test/strategy.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, makeDb, seedStrategist, NOW } from './pglite-db.mjs';
const require = createRequire(import.meta.url);
const E = require(path.join(ROOT, 'scripts', 'invest', 'xau-engine-node.js'));
const SR = require(path.join(ROOT, 'assets', 'invest-strategy.js'));
const core = require(path.join(ROOT, 'scripts', 'invest', 'strategist-core.js'));
const S = SR.create(E);
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));

// a steady series: n bars, each up by `step` (as a fraction), range +-r around the close; dates every day from 2026-01-01
// A trend for 180 bars (step per bar), then a flat range long enough for earlier signals to close, then (brk) the last bar
// breaks the 20-day high (step > 0) or low (step < 0). Dates every day from 2026-01-01. Range +-r around each close.
function series(n, step, r = 0.005, start = 100, brk = step !== 0) {
  const out = []; let p = start;
  for (let i = 0; i < n; i++) {
    const o = p;
    p = i < 180 ? p * (1 + step + 0.004 * Math.sin(i / 3)) : out[179].c * (1 + 0.003 * Math.sin(i / 2));
    if (i === n - 1 && brk) { const w = out.slice(-20); p = step > 0 ? Math.max(...w.map((x) => x.h)) * 1.01 : Math.min(...w.map((x) => x.l)) * 0.99; }
    out.push({ d: new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10), o, h: Math.max(o, p) * (1 + r), l: Math.min(o, p) * (1 - r), c: p, v: i === n - 1 && brk ? 2000 : 1000 });   // a breakout on 2x volume
  }
  return out;
}
const nextDate = (bars) => new Date(Date.parse(bars[bars.length - 1].d) + 864e5).toISOString().slice(0, 10);
const inst = (market, symbol, bars, extra = {}) => ({ market, symbol, bars, data: { last: bars[bars.length - 1].c, asOf: NOW, source: 'test', delay: 'delayed ~0 min', delayMin: 0, state: '' }, ...extra });

test('ST-1: RSI14 and ATR14 are Wilder\'s (an independent hand calculation), and every band edge', () => {
  const c = [44, 44.34, 44.09, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03, 46.41, 46.22, 45.64];
  let g = 0, l = 0; for (let i = 1; i <= 14; i++) { const d = c[i] - c[i - 1]; g += Math.max(d, 0) / 14; l += Math.max(-d, 0) / 14; }
  let rsi14 = 100 - 100 / (1 + g / l);
  for (let i = 15; i < c.length; i++) { const d = c[i] - c[i - 1]; g = (g * 13 + Math.max(d, 0)) / 14; l = (l * 13 + Math.max(-d, 0)) / 14; }
  const rsiEnd = 100 - 100 / (1 + g / l), R = E.xRsi(c, 14);
  assert.ok(Math.abs(R[14] - rsi14) < 1e-9 && Math.abs(R[c.length - 1] - rsiEnd) < 1e-9, `RSI ${R[14]} vs ${rsi14}`);
  const h = c.map((x) => x + 0.5), lo = c.map((x) => x - 0.5); let a = null;
  c.forEach((x, i) => { const tr = i ? Math.max(h[i] - lo[i], Math.abs(h[i] - c[i - 1]), Math.abs(lo[i] - c[i - 1])) : h[i] - lo[i]; a = i < 14 ? (a === null ? tr : (a * i + tr) / (i + 1)) : (a * 13 + tr) / 14; });
  assert.ok(Math.abs(E.xAtr(h, lo, c, 14)[c.length - 1] - a) < 1e-9);
  assert.deepEqual([70, 69.99, 60, 59.99, 40, 39.99, 30, 29.99].map(S.rsiBand), ['stretched high', 'strong', 'strong', 'neutral', 'neutral', 'weak', 'weak', 'stretched low'], 'an edge takes the higher band');
  const I = { atrp: Array.from({ length: 250 }, (_, i) => i) };   // today's rank = share of the last 250 strictly below
  assert.deepEqual([62, 63, 187, 188, 224, 225].map((x) => { I.atrp[249] = x - 0.5; return S.volBand(I, 249).band; }), ['low', 'normal', 'normal', 'high', 'high', 'very high']);
});

test('ST-2: the one Signal (S2 long, 7 coins bought spot): entry, zone, stop 2 ATR, T1 2R, T2 3R, grade and risk; every other market is Watch', () => {
  const base = series(240, 0.002), last = base[base.length - 1], up = Math.max(...base.slice(-21, -1).map((b) => b.h));
  assert.ok(last.c > up, 'the last bar breaks the 20-day high');
  const g = S.analyse(inst('CRYPTO', 'ETH', base), NOW, true), sg = g.signal, A = g.atr;
  assert.ok(sg && sg.direction === 'LONG' && sg.setup === 'S2');
  assert.ok(Math.abs(sg.stop - (last.c - 2 * A)) < 1e-9 && Math.abs(sg.targets[0] - (last.c + 4 * A)) < 1e-9 && Math.abs(sg.targets[1] - (last.c + 6 * A)) < 1e-9);
  assert.deepEqual([sg.entry_zone[0], sg.entry_zone[1]].map((x) => Math.round(x * 1e6)), [last.c - 0.5 * A, last.c + 0.5 * A].map((x) => Math.round(x * 1e6)));
  assert.deepEqual([sg.confidence, sg.risk_pct, sg.rr], ['high', 1, 2], 'the 7 coins: high, 1%');
  const quiet = base.map((b, i) => (i === base.length - 1 ? { ...b, v: 100 } : b));      // volume under 1.5x its 20-day mean
  assert.deepEqual([S.analyse(inst('CRYPTO', 'ETH', quiet), NOW, true).signal.confidence, S.analyse(inst('CRYPTO', 'ETH', quiet), NOW, true).signal.risk_pct], ['medium', 1], 'volume drops one grade');
  const LEVELS = /\b(entry|zone|stop|target|T1|T2|TP|SL|risk)\b/i;
  for (const [m, sy, x, why] of [['US', 'SPY', { benchmark: true }, 'here'], ['US', 'ABC', { benchmark: false }, 'here (not tested on this market)'], ['SG', 'ES3', {}, 'here (not tested on this market)'],
    ['MY', 'KLCI', {}, 'here (not tested on this market)'], ['CRYPTO', 'PEPE', {}, 'here (not tested on this market)'], ['CRYPTO', 'BTC', {}, 'here (46 long trades tested, under 50)'],
    ['CRYPTO', 'ETH', { holdingType: 'financed' }, 'when bought through perpetuals or margin']]) {
    const r = S.analyse(inst(m, sy, base, x), NOW, true);
    assert.deepEqual([r.signal, r.noTrade, r.lines[6]], [null, 4, 'Watch: S2 breakout above the 20-day high; no proven edge ' + why + ', so no signal.'], sy);
    assert.ok(!LEVELS.test(r.lines[6]), 'a Watch line carries no trade levels: ' + sy);
  }
  assert.deepEqual(['high', 'medium', 'low'].map(SR.riskPct), [1, 1, 0.5]);
  assert.ok(['high', 'medium', 'low', 'none'].every((x) => SR.riskPct(x) <= 2));
  assert.deepEqual(Object.fromEntries(Object.entries(SR.TESTED).map(([k, t]) => [k, SR.gradeOf(t)])), { gold: 'medium', btc: 'medium', coins: 'high', us_index: 'medium' });
});

test('ST-3: long signals only by default on every market; shorts, if the owner turns them on, are Watch only, and only gold and crypto see them', () => {
  const down = series(240, -0.002), BD = 'No trade: breakdown below the 20-day low; long signals only.';
  for (const [m, sy, x] of [['GOLD', 'XAU', { holdingType: 'cash' }], ['CRYPTO', 'ETH', {}], ['US', 'SPY', { benchmark: true }], ['SG', 'ES3', {}]]) {
    const r = S.analyse(inst(m, sy, down, x), NOW, true);
    // gold, every brief: trend facts only (signals review W2, 2026-12-28); the others say the breakdown is not a long signal
    assert.deepEqual([r.signal, r.noTrade, r.lines[6]], m === 'GOLD' ? [null, 4, SR.GOLD_LINE] : [null, 5, BD], m);
    assert.ok(!S.history(r.I, m).some((h) => h.dir === 'SHORT'), 'no short in the signal history: ' + m);
  }
  const c = S.analyse(inst('CRYPTO', 'ETH', down, { shorts: true }), NOW, true);
  assert.deepEqual([c.signal, c.noTrade, c.lines[6]], [null, 4, 'Watch: S2 breakdown below the 20-day low; no proven edge here, so no signal.'], 'a coin short is Watch');
  const g = S.analyse(inst('GOLD', 'XAU', down, { holdingType: 'cash', shorts: true }), NOW, true);
  assert.deepEqual([g.signal, g.lines[6]], [null, SR.GOLD_LINE], 'gold: trend facts only');
  const s = S.analyse(inst('SG', 'ES3', down, { shorts: true }), NOW, true);
  assert.deepEqual([s.signal, s.lines[6]], [null, BD], 'a stock never shorts, even if set');
});

test('ST-4: after the signal: a fill inside the zone moves stop and targets; a gap past the zone is missed; a gap past the stop exits at the open; the time stop', () => {
  const base = series(240, 0.002), I0 = S.ind(base), k = base.length - 1, A = I0.atr[k], C = base[k].c;
  const bar = (b, o, h, l, c) => ({ d: nextDate(b), o, h, l, c, v: 1000 });
  // filled at C + 0.2 ATR: stop and targets move up by 0.2 ATR; the next bar gaps below the stop: out at its open
  let b = base.concat([]); b.push(bar(b, C + 0.2 * A, C + 0.3 * A, C - 0.1 * A, C + 0.1 * A));
  const stop = C + 0.2 * A - 2 * A; b.push(bar(b, stop - 0.5 * A, stop - 0.4 * A, stop - 0.9 * A, stop - 0.6 * A));
  let h = S.history(S.ind(b), 'GOLD').find((x) => x.i === k);
  assert.ok(h.filled && Math.abs(h.stop - stop) < 1e-9 && Math.abs(h.t1 - (C + 0.2 * A + 4 * A)) < 1e-9, 'the fill moves stop and targets');
  assert.match(h.status, /^stopped \(gap past the stop\) at /);
  // the next open is past the zone (C + 0.8 ATR): missed, never chased
  b = base.concat([]); b.push(bar(b, C + 0.8 * A, C + 0.9 * A, C + 0.7 * A, C + 0.8 * A));
  assert.equal(S.history(S.ind(b), 'GOLD').find((x) => x.i === k).status, 'missed: opened past the entry zone');
  // filled, then 40 quiet sessions inside the stop and T1: the time stop at the 40th session's close
  b = base.concat([]); for (let j = 0; j < 41; j++) b.push(bar(b, C, C + 0.3 * A, C - 0.3 * A, C));
  h = S.history(S.ind(b), 'GOLD').find((x) => x.i === k);
  assert.match(h.status, /^time stop at /); assert.equal(h.exitDate, b[k + 40].d);
  // a bar touching the stop and the target counts as the stop
  b = base.concat([]); b.push(bar(b, C, C + 0.1 * A, C - 0.1 * A, C)); b.push(bar(b, C, C + 7 * A, C - 3 * A, C));
  assert.match(S.history(S.ind(b), 'GOLD').find((x) => x.i === k).status, /^stopped at /);
});

test('ST-5: the no-trade order: data not current, too few bars, an open signal, no setup; at most 3 signals by grade, then 3R', () => {
  const base = series(240, 0.002);
  assert.equal(S.analyse({ ...inst('GOLD', 'XAU', base), data: { ...inst('GOLD', 'XAU', base).data, state: 'DELAYED' } }, NOW, true).lines[6], 'No trade: data not current.');
  assert.equal(S.analyse(inst('GOLD', 'XAU', base.slice(0, 150)), NOW, true).lines[6], 'No trade: needs 220 bars, has 150.');
  const b = base.concat([]), C = b[b.length - 1].c;
  b.push({ d: nextDate(b), o: C, h: C * 1.001, l: C * 0.999, c: C, v: 1000 });                 // filled, still open next day
  // a Signal market (ETH, cash); gold now says its trend-facts line every brief and a Watch market its own words (W2, W3)
  assert.match(S.analyse(inst('CRYPTO', 'ETH', b), NOW, true).lines[6], /^No trade: signal from \d{4}-\d\d-\d\d still open\.$/);
  const flat = series(240, 0, 0.005).map((x, i) => ({ ...x, c: x.o * (1 + (i % 2 ? 0.001 : -0.001)) }));
  assert.match(S.analyse(inst('CRYPTO', 'ETH', flat), NOW, true).lines[6], /^No trade: (no setup; a long needs a close above [\d,.]+|S1 .*|S3 .*)\.$/);
  const sig = (m, s, c, a3) => ({ market: m, symbol: s, confidence: c, rank3: a3 });
  const r = S.rank([sig('SG', 'ES3', 'low', -1), sig('GOLD', 'XAU', 'medium', 0.39), sig('CRYPTO', 'ETH', 'high', 0.29), sig('CRYPTO', 'BTC', 'medium', 0.70)]);
  assert.deepEqual(r.top.map((x) => x.symbol), ['ETH', 'BTC', 'XAU']); assert.deepEqual(r.also.map((x) => x.symbol), ['ES3']);
});

test('ST-6: a rebuild from the bars equals an unbroken run; pattern picks skip repeats; nothing forbidden is ever written', () => {
  const bars = []; let p = 100;
  for (let i = 0; i < 420; i++) { const o = p; p = p * (1 + 0.012 * Math.sin(i / 17) + 0.002); bars.push({ d: new Date(Date.UTC(2025, 0, 1) + i * 864e5).toISOString().slice(0, 10), o, h: Math.max(o, p) * 1.006, l: Math.min(o, p) * 0.994, c: p, v: 1000 }); }
  const full = S.history(S.ind(bars), 'CRYPTO');
  assert.ok(full.length >= 2, 'several signals in the series');
  for (const k of [300, 340, 380, 419]) {
    const part = S.history(S.ind(bars.slice(0, k + 1)), 'CRYPTO');
    part.forEach((s) => { const f = full.find((x) => x.i === s.i); assert.ok(f, 'the same signal'); if (s.state === 'closed') assert.equal(s.status, f.status, `day ${k}: ${s.date}`); });
  }
  const lb = bars[bars.length - 1], ib = bars.concat([{ d: nextDate(bars), o: lb.c, h: lb.h * 0.999, l: lb.l * 1.001, c: (lb.h + lb.l) / 2, v: 1000 }]);   // an inside bar
  const res = [S.analyse(inst('CRYPTO', 'BTC', ib), NOW, true)], first = S.patternOfDay(res, []);
  assert.ok(first.key, first.text);
  const second = S.patternOfDay(res, [first.key]);
  assert.notEqual(second.key, first.key, 'a pick in the last 5 is skipped');
  assert.match(first.reliability, /no edge/);
  assert.deepEqual(S.forbidden('You must buy now, guaranteed!'), ['buy now', 'must buy', 'guaranteed']);
  const sample = fs.readFileSync(path.join(ROOT, 'assets', 'invest-sample-briefs.js'), 'utf8');
  assert.deepEqual(S.forbidden(sample), [], 'no forbidden words in the generated briefs');
});

test('ST-7: the job on PGlite (005 + 006): Asia open writes 4 market briefs, the pattern and the ranked signals; a second start writes nothing; the writer can\'t read briefs\' text', async () => {
  const { pg, db } = await makeDb(); await seedStrategist(pg);
  const logs = [], as = async (fn) => { await pg.exec('set role inv_brief_writer'); try { return await fn(); } finally { await pg.exec('reset role'); } };
  const c = await as(() => core.run({ db, cal: CAL, now: NOW, log: (m) => logs.push(m) }));
  assert.deepEqual([c.run, c.briefs, c.signals, c.patterns], ['asia_open', 4, 1, 1]);
  const rows = (await pg.query(`select market, kind, title, payload, source, model, seen_at from public.inv_briefs order by kind, market`)).rows;
  assert.deepEqual(rows.map((r) => r.kind + ':' + r.market), ['brief:ALL', 'brief:CRYPTO', 'brief:GOLD', 'brief:MY', 'brief:SG', 'signal:CRYPTO']);
  assert.ok(rows.every((r) => r.source === 'facts-code' && r.model === null && r.seen_at === null));
  const btc = rows.find((r) => r.kind === 'signal' && r.market === 'CRYPTO').payload;
  assert.deepEqual([btc.symbol, btc.direction, btc.short_note], ['ETH', 'LONG', null], 'the one signal: a long on ETH');
  assert.ok(['high', 'medium'].includes(btc.confidence) && btc.risk_pct === 1, 'the 7 coins: high, or medium on low volume; 1%');
  const lines = (m) => JSON.stringify(rows.find((r) => r.kind === 'brief' && r.market === m).payload);
  assert.ok(lines('GOLD').includes(SR.GOLD_LINE), 'gold: trend facts only');
  assert.ok(lines('CRYPTO').includes('No trade: breakdown below the 20-day low; long signals only.'), 'BTC: a breakdown, no short');
  const my = rows.find((r) => r.kind === 'brief' && r.market === 'MY').payload;
  assert.equal(my.holdings[0].symbol, 'MAYBANK'); assert.ok(my.holdings[0].options.length > 0 && /Your position: /.test(my.holdings[0].own));
  assert.deepEqual(my.labels, SR.LABELS);
  const c2 = await as(() => core.run({ db, cal: CAL, now: NOW + 60e3, log: (m) => logs.push(m) }));
  assert.deepEqual([c2.briefs, c2.signals, c2.skipped], [0, 0, 4], 'a second start writes nothing');
  await as(async () => { await assert.rejects(pg.query('select payload from public.inv_briefs'), /permission denied/); });
  await as(async () => { await assert.rejects(pg.query(`insert into public.inv_briefs (user_id, market, kind, session_date, run, title, payload, source) values ('11111111-1111-1111-1111-111111111111', 'GOLD', 'signal', '2026-12-14', 'adhoc', 'x', '{"entry": 1, "target": 2, "invalidation": "x", "risk_pct": 1}', 'facts-code')`), /violates check constraint/, 'a signal without a stop is refused'); });
  for (const l of logs) for (const bad of ['XAU', 'BTC', 'MAYBANK', 'ES3', '1111']) assert.ok(!l.includes(bad), 'log: ' + l);
});

test('ST-8: a forced run name must be one of RUNS: anything else stops cleanly, writes nothing and is never echoed; the workflow passes it as data', async () => {
  const { pg, db } = await makeDb(); await seedStrategist(pg);
  for (const bad of ['bogus', '$(rm -rf /)', 'asia_open; echo x', '__proto__', 'toString']) {
    const logs = [], c = await core.run({ db, cal: CAL, now: NOW, run: bad, log: (m) => logs.push(m) });
    assert.equal(c.invalid, true, bad);
    assert.deepEqual(logs, ['Unknown run name: nothing done (use asia_open, us_open or weekend).']);
  }
  assert.equal((await pg.query('select count(*)::int as n from public.inv_briefs')).rows[0].n, 0, 'nothing written');
  const c = await core.run({ db, cal: CAL, now: NOW, run: 'asia_open' });
  assert.equal(c.briefs, 4, 'a valid name still runs');
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'invest-strategist.yml'), 'utf8');
  assert.ok(!/^\s*run:.*\$\{\{\s*inputs\./m.test(yml), 'no input pasted into a shell line');
  assert.match(yml, /INV_RUN: \$\{\{ inputs\.run \}\}/);
});

test('ST-9: a tested market with no edge is graded "none": no signal, a Watch line; under 60 bars a DELAYED price is still "data not current"', () => {
  const NOEDGE = { group: 'Gold', from: '2010-11', to: '2026-10', n: 113, hit2: 30, avg2: 0.05, ci2: 0.2, hit3: 20, avg3: 0.1, ci3: 0.2 };
  assert.deepEqual([SR.gradeOf(NOEDGE), SR.gradeOf({ ...NOEDGE, n: 40, avg2: 0.5, ci2: 0.3 }), SR.gradeOf(null)], ['none', 'none', 'low']);
  const base = series(240, 0.002), keep = SR.TESTED.coins;
  assert.ok(S.analyse(inst('CRYPTO', 'ETH', base), NOW, true).signal, 'with its real table ETH (spot) signals');
  SR.TESTED.coins = NOEDGE;
  try {
    const g = S.analyse(inst('CRYPTO', 'ETH', base), NOW, true);
    assert.equal(g.signal, null); assert.equal(g.noTrade, 4);
    assert.equal(g.lines[6], 'Watch: S2 breakout above the 20-day high; no proven edge here, so no signal.');
  } finally { SR.TESTED.coins = keep; }
  const short = base.slice(0, 50), d = inst('GOLD', 'XAU', short).data;
  const a = S.analyse({ ...inst('GOLD', 'XAU', short), data: { ...d, state: 'DELAYED' } }, NOW, true), b = S.analyse(inst('GOLD', 'XAU', short), NOW, true);
  assert.deepEqual([a.noTrade, a.lines.at(-1)], [1, 'No trade: data not current.']);
  assert.deepEqual([b.noTrade, b.lines.at(-1)], [2, 'No trade: needs 220 bars, has 50.']);
});

test('ST-10: the owner\'s settings per market: holding type and shorts; grades as the lower of pooled and long-only; gold trend facts only; FX financed', () => {
  const ms = CAL.markets;
  for (const m of ['US', 'SG', 'MY', 'GOLD', 'CRYPTO', 'FX']) { assert.ok(['cash', 'financed'].includes(ms[m].holdingType), m); assert.equal(ms[m].shorts, false, m); }
  assert.deepEqual([ms.GOLD.holdingType, ms.FX.holdingType, ms.GOLD.name, CAL.benchmarks.GOLD[0].name], ['financed', 'financed', 'XAUUSD', 'XAUUSD'], 'gold and forex: traded leveraged; gold shown as XAUUSD');
  assert.deepEqual([['coins', 'cash'], ['coins', 'financed'], ['us_index', 'cash'], ['gold', 'cash'], ['gold', 'financed'], ['btc', 'cash'], ['sg', 'cash']].map(([g, h]) => SR.gradeFor(g, h)),
    ['high', 'high', 'medium', 'medium', 'none', 'none', 'low']);
  assert.deepEqual([SR.settingsOf({ market: 'GOLD' }), SR.settingsOf({ market: 'GOLD', holdingType: 'cash' }), SR.settingsOf({ market: 'CRYPTO', shorts: true }), SR.settingsOf({ market: 'US', shorts: true, holdingType: 'margin' })],
    [{ shorts: false, holdingType: 'financed' }, { shorts: false, holdingType: 'cash' }, { shorts: true, holdingType: 'cash' }, { shorts: false, holdingType: 'cash' }]);
  const base = series(240, 0.002);
  for (const x of [{}, { holdingType: 'financed' }, { holdingType: 'cash' }]) {
    const g = S.analyse(inst('GOLD', 'XAU', base, x), NOW, true);
    assert.deepEqual([g.signal, g.noTrade, g.lines[6]], [null, 4, 'Gold: trend facts only; no signal rule passed testing for how you trade gold.'], JSON.stringify(x));
  }
  const b = S.analyse(inst('CRYPTO', 'BTC', base), NOW, true);
  assert.deepEqual([b.signal, b.noTrade, b.lines[6]], [null, 4, 'Watch: S2 breakout above the 20-day high; no proven edge here (46 long trades tested, under 50), so no signal.'], 'BTC: Watch (46 long trades)');
});

test('ST-11: the brief scans all 7 SIGNAL coins (not only what is held); an old breakout with no price row never fires as new (fix A); a weekday with SG and MY both shut still checks the coins (25 Dec)', async () => {
  const { seededBars, A } = await import('./pglite-db.mjs');
  const { pg, db } = await makeDb(); await seedStrategist(pg);
  // SOL: a fresh breakout on the last completed coin bar (13 Dec), its price row there -> it may signal; XRP: the same breakout
  // 10 days old and no price row -> stale: never a new signal
  const put = async (s, seed, end, price) => { const b = seededBars(seed, 260, 'up', 'breakout', end, true);
    await pg.query(`insert into public.inv_price_daily (market, symbol, bar_date, open, high, low, close, volume, currency, unit, source) select * from jsonb_to_recordset($1::jsonb) as x(market text, symbol text, bar_date date, open numeric, high numeric, low numeric, close numeric, volume numeric, currency text, unit text, source text)`,
      [JSON.stringify(b.map((x) => ({ market: 'CRYPTO', symbol: s, bar_date: x.d, open: x.o, high: x.h, low: x.l, close: x.c, volume: x.v, currency: 'USD', unit: 'unit', source: 'SRC_CRYPTO' })))]);
    if (price) await pg.query(`insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, source, delayed_by) values ('CRYPTO', $1, $2, $3, 'USD', 'unit', $4, 'SRC_CRYPTO', 0)`, [s, b[b.length - 1].c, b[b.length - 2].c, new Date(NOW - 5 * 60e3).toISOString()]); };
  await put('SOL', 31, '2026-12-13', true); await put('XRP', 32, '2026-12-03', false);
  await pg.query(`delete from public.inv_price_daily where symbol = 'BTC'`); await put('BTC', 33, '2026-12-13', false);   // BTC breaks out too (financed: WATCH on the page)
  await pg.exec('set role inv_brief_writer');
  let c; try { c = await core.run({ db, cal: CAL, now: NOW }); } finally { await pg.exec('reset role'); }
  const rows = (await pg.query(`select kind, payload from public.inv_briefs where market = 'CRYPTO'`)).rows;
  const brief = rows.find((r) => r.kind === 'brief').payload;
  assert.deepEqual(brief.instruments.map((i) => i.symbol).sort(), ['ADA', 'BNB', 'BTC', 'DOGE', 'ETH', 'LTC', 'SOL', 'XRP'], 'all 8 coins in the brief, held or not');
  const sigs = rows.filter((r) => r.kind === 'signal').map((r) => r.payload.symbol).concat(brief.also_seen || []).join(' ');
  assert.ok(/SOL/.test(sigs) || /ETH/.test(sigs), 'a fresh breakout can signal: ' + sigs);
  assert.ok(!/XRP/.test(sigs), 'XRP: a 10-day-old breakout and no price row: no signal (fix A)');
  rows.filter((r) => r.kind === 'signal').forEach((r) => assert.equal(r.payload.tested_long ? r.payload.tested_long.n : 'none', r.payload.symbol === 'BTC' ? 'none' : 274, 'fix B: the 7 coins carry the long-only record; BTC never'));
  assert.match(JSON.stringify(brief.instruments.find((i) => i.symbol === 'XRP').lines), /data not current/);
  assert.deepEqual(core.runFor(CAL, Date.parse('2026-12-25T09:10:00+08:00')), { run: 'weekend', opened: null }, 'Christmas (a Friday, SG and MY shut): the coins\' run still comes');
  assert.equal(core.runFor(CAL, Date.parse('2026-12-24T09:26:00+08:00')).run, 'asia_open', 'a normal weekday: the Asia run (from 09:25: data fix 4)');
  void c; void A;
});

test('DF-4 (data fix 4): the Asia opening brief waits until SG and MY can both have today\'s first prices (open + delay + 10 min: 09:25), and runs until 90 min after the open', () => {
  const r = (iso) => { const d = core.runFor(CAL, Date.parse(iso)); return d ? d.run : null; };
  // C2 (Strategist 2026-12-30): 90 min from the due start, so to 10:55
  assert.deepEqual(['09:14', '09:20', '09:24', '09:25', '10:30', '10:31', '10:55', '10:56'].map((t) => r('2026-12-23T' + t + ':00+08:00')), [null, null, null, 'asia_open', 'asia_open', 'asia_open', 'asia_open', null]);
  // a day only MY trades (an SG holiday): MY's own 09:25; a day only SG trades: SG's 09:20
  assert.equal(r('2026-12-25T09:30:00+08:00'), 'weekend', 'Christmas: both shut, the coins\' run');
});

test('DF-C1 (Strategist 2026-12-30, C1): a brief at 09:26 that only has MY\'s price from the last session names that day and says today\'s first price is not in yet; no warning, no block; SG\'s fresh price reads as before', async () => {
  const { pg, db } = await makeDb(); await seedStrategist(pg);
  // Fri's last price from Yahoo (near-live, MY ~15 min); NOW is Mon 14 Dec. SG keeps its seeded price of today, 09:25
  await pg.query(`update public.inv_prices set as_of = '2026-12-11T16:57:00+08:00', delayed_by = 15, source = 'SRC_YAHOO' where market = 'MY'`);
  const now = Date.parse('2026-12-14T09:26:00+08:00');
  await pg.exec('set role inv_brief_writer');
  let c; try { c = await core.run({ db, cal: CAL, now }); } finally { await pg.exec('reset role'); }
  assert.equal(c.run, 'asia_open');
  const pay = async (m) => (await pg.query(`select payload from public.inv_briefs where kind = 'brief' and market = $1`, [m])).rows[0].payload;
  const my = JSON.stringify(await pay('MY')), sg = JSON.stringify(await pay('SG'));
  assert.ok(/Data: [\d.,]+ at Fri 11 Dec 16:57 SGT \(today's first price not in yet; /.test(my), 'MY names Friday and says not in yet: ' + my.slice(0, 600));
  assert.ok(!/min old/.test(my) && !/Warning: the price is DELAYED/.test(my) && !/data not current/.test(my), 'no "min old", no warning, no block');
  assert.ok(/Data: [\d.,]+ at 9:25 SGT \(1 min old; /.test(sg) && !/not in yet/.test(sg), 'SG\'s own fresh price: as before: ' + sg.slice(0, 400));
  assert.ok(/Yahoo · unofficial, delayed ~15 min\)/.test(my), 'the source and its delay stay on the line');
});
test('DF-C1b (CR 2026-12-30 M1): the day named is the price\'s own SGT day: US (Mon 28 Dec\'s New York close = Tue 29 Dec 05:00 SGT) at the US brief, and gold (a 05:50 SGT price before the Monday 07:00 reopen) at the Asia brief', async () => {
  const run = async (sql, now) => { const { pg, db } = await makeDb(); await seedStrategist(pg); await pg.query(sql);
    await pg.exec('set role inv_brief_writer'); try { await core.run({ db, cal: CAL, now: Date.parse(now) }); } finally { await pg.exec('reset role'); }
    return pg; };
  const line = async (pg, m) => (JSON.stringify((await pg.query(`select payload from public.inv_briefs where kind = 'brief' and market = $1`, [m])).rows[0]?.payload || null).match(/Data: [^"]*/g) || []);
  const us = await run(`insert into public.inv_prices (market, symbol, price, prev_close, currency, unit, as_of, source, delayed_by) values ('US', 'SPY', 595.2, 590.1, 'USD', 'unit', '2026-12-29T05:00:00+08:00', 'SRC_US', 15) on conflict (market, symbol) do update set price = excluded.price, as_of = excluded.as_of, source = excluded.source, delayed_by = excluded.delayed_by`, '2026-12-29T22:36:00+08:00');
  const u = (await line(us, 'US')).find((x) => /595\.20/.test(x)) || '';
  assert.ok(/^Data: 595\.20 at Tue 29 Dec 5:00 SGT \(today's first price not in yet; /.test(u), 'US: the SGT day, never "Mon 28 Dec 5:00 SGT": ' + u);
  const gold = await run(`update public.inv_prices set as_of = '2026-12-14T05:50:00+08:00' where market = 'GOLD'`, '2026-12-14T09:26:00+08:00');
  const g = (await line(gold, 'GOLD'))[0] || '';
  assert.ok(/^Data: [\d.,]+ at Mon 14 Dec 5:50 SGT \(today's first price not in yet; /.test(g), 'gold: the SGT day, never "Fri 11 Dec 5:50 SGT": ' + g);
});

test('DF-9b (data fix 9b): the brief\'s "already started" guard counts only dispatched brief runs, never the workflow\'s own timer runs', () => {
  const sh = fs.readFileSync(path.join(ROOT, 'scripts', 'invest', 'next.sh'), 'utf8');
  const line = sh.split('\n').find((l) => l.includes('--workflow invest-strategist.yml') && l.includes('gh run list'));
  assert.ok(line && line.includes('--event workflow_dispatch'), line);
});

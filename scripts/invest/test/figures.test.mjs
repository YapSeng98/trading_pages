// The figure module (assets/invest-figures.js): the Accountant's book, the edge cases and 100,000 seeded random books.
//   node --test scripts/invest/test/figures.test.mjs
// Made-up holdings and prices only. Every expected figure is worked by hand in the comment beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const MODULE = path.join(ROOT, 'assets', 'invest-figures.js');
const require = createRequire(import.meta.url);
const F = require(MODULE);
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const H = (symbol, market, currency, shares, avg_cost, unit = 'unit') => ({ symbol, market, currency, shares, avg_cost, unit });
const P = (price, prev_close, currency, unit = 'unit', extra = {}) => ({ price, prev_close, currency, unit, ...extra });
const CLOSED = { state: 'CLOSED' };
// The Accountant's kits live in .claude/team/qa/acct-kit/, which git leaves out (.git/info/exclude): a fresh clone or CI
// has none, so F-0 and F-0b skip there and say why, instead of failing. INVEST_ACCT_KIT_DIR points them at another copy.
const KIT_DIR = process.env.INVEST_ACCT_KIT_DIR || path.join(ROOT, '.claude', 'team', 'qa', 'acct-kit');
const kitSkip = (file) => (fs.existsSync(path.join(KIT_DIR, file)) ? false : `the Accountant's kit ${file} is not in this copy: its folder (.claude/team/qa/acct-kit/) is kept out of git, so a fresh clone or CI has none; it runs on the team's Mac`);

test('F-0: the Accountant\'s book passes on this module (every HAND figure)', { skip: kitSkip('invest-office-book.mjs') }, () => {
  const book = path.join(KIT_DIR, 'invest-office-book.mjs');
  const out = execFileSync(process.execPath, [book, MODULE], { encoding: 'utf8' });
  assert.match(out, /^PASS: \d+ lines, \d+ blocks(, \d+ function rows)?, every HAND figure matched$/m, out.split('\n').filter((l) => !l.startsWith('ok')).join('\n'));
});

test('F-1: a missing price is left out, never valued at cost; zero holdings are watch rows outside every total', () => {
  const miss = F.line(H('TENAGA', 'MY', 'MYR', '100', '13.50'), null, CLOSED);
  assert.deepEqual([miss.status, miss.reason, miss.cost, miss.value, miss.pnl], ['LEFT_OUT', 'no price', 135000, null, null]);   // 100 x 13.50
  assert.equal(F.line(H('T', 'MY', 'MYR', '100', '13.50'), P('', '1', 'MYR'), CLOSED).reason, 'no price', 'an empty price is no price');
  const watch = F.line(H('WATCH', 'MY', 'MYR', '0', null), P('5.00', '4.90', 'MYR'), CLOSED);
  assert.equal(watch.status, 'WATCH');
  assert.equal(F.line(H('W', 'US', 'USD', '0.00000000', null), null, CLOSED).status, 'WATCH', '0 with 8 decimals is still 0');
  const b = F.block([watch, miss]);
  assert.deepEqual([b.value, b.cost, b.pnl, b.pnlPct, b.dayChange, b.dayReturn, b.alloc, b.count, b.watchCount, b.leftOut.count, b.leftOut.cost],
    [0, 0, 0, null, null, null, [], 0, 1, 1, 135000], 'nothing priced: zeros, no percentages, no allocation');
  assert.equal(F.line(H('X', 'US', 'USD', '5', null), P('1', '1', 'USD'), CLOSED).reason, 'no cost', 'a holding without its cost is left out');
});

test('F-2: DELAYED only while OPEN and older than the delay + 20 min; an unknown time while open is delayed', () => {
  const t = Date.parse('2026-12-10T23:46:00+08:00');
  const at = (state, asOf, d) => F.isDelayed({ state, now: t, as_of: asOf, delayMin: d });
  assert.equal(at('OPEN', '2026-12-10T23:11:00+08:00', 15), false, '35 min = 15 + 20: not yet');
  assert.equal(at('OPEN', '2026-12-10T23:10:59+08:00', 15), true, 'a second over');
  assert.equal(at('LUNCH', '2026-12-10T12:00:00+08:00', 15), false, 'no badge at lunch');
  assert.equal(at('CLOSED', '2026-12-01T12:00:00+08:00', 15), false, 'no badge when closed');
  assert.equal(at('OPEN', null, 15), true, 'open with no price time: delayed');
  const l = F.line(H('M', 'MY', 'MYR', '1000', '9.80'), P('10.36', '10.30', 'MYR'), { state: 'OPEN', now: t, as_of: '2026-12-10T20:00:00+08:00', delayMin: 20 });
  assert.equal(l.flags.delayed, true);
  assert.equal(l.value, 1036000, 'a delayed price still values the holding (not its cost)');
});

test('F-3: 8-decimal crypto, grams against ounces, and the units the form accepts', () => {
  // 0.00000001 BTC x 97,123.45 = 0.00097123 -> 0.00; 0.12345678 x 97,123.45 = 11,990.548399... -> 11,990.55 (book)
  assert.equal(F.line(H('S', 'CRYPTO', 'USD', '0.00000001', '1'), P('97123.45', null, 'USD'), CLOSED).value, 0);
  assert.equal(F.line(H('B', 'CRYPTO', 'USD', '0.12345678', '60000'), P('97123.45', null, 'USD'), CLOSED).value, 1199055);
  // 1 g at US$4,000/oz = 4000 / 31.1034768 = 128.6031...; 0.5 g = 64.30; 31.1034768 g = exactly 1 oz = 4,000.00
  assert.equal(F.line(H('G', 'GOLD', 'USD', '1', '1', 'g'), P('4000.00', null, 'USD', 'oz'), CLOSED).value, 12860);
  assert.equal(F.line(H('G', 'GOLD', 'USD', '0.5', '1', 'g'), P('4000.00', null, 'USD', 'oz'), CLOSED).value, 6430);
  assert.equal(F.line(H('G', 'GOLD', 'USD', '31.1034768', '1', 'g'), P('4000.00', null, 'USD', 'oz'), CLOSED).value, 400000);
  assert.equal(F.line(H('G', 'GOLD', 'USD', '1', '1', 'oz'), P('128.60', null, 'USD', 'g'), CLOSED).reason, 'unit', 'a price per gram for an ounce holding: left out, never guessed');
  assert.equal(F.line(H('G', 'GOLD', 'USD', '1', '1', 'g'), P('4000', null, 'USD', 'unit'), CLOSED).reason, 'unit');
  assert.deepEqual(F.parseNum('0.12345678', 'Units'), { value: '0.12345678' });
  assert.deepEqual(F.parseNum('1,000', 'Units'), { value: '1000' });
  assert.deepEqual(F.parseNum('.5', 'Units'), { value: '0.5' });
  assert.ok(F.parseNum('0.123456789', 'Units').error, '9 decimals refused');
  assert.ok(F.parseNum('-1', 'Units').error, 'no negative holdings');
  assert.ok(F.parseNum('1e5', 'Units').error, 'no exponents');
  assert.equal(F.unitsHint('MY', '10'), '10 units: did you mean 10 lots? Bursa holdings are typed in units (shares).');
  assert.equal(F.unitsHint('MY', '100'), '');
  assert.equal(F.unitsHint('US', '10'), '', 'US shares are not in lots');
});

test('F-4: a currency mismatch is left out, and blocks never mix currencies', () => {
  const l = F.line(H('OXMU', 'SG', 'SGD', '10000', '0.20'), P('0.155', '0.160', 'USD'), CLOSED);
  assert.deepEqual([l.status, l.reason, l.cost], ['LEFT_OUT', 'currency mismatch', 200000]);
  const a = F.line(H('A', 'SG', 'SGD', '1', '1'), P('1', '1', 'SGD'), CLOSED), b = F.line(H('B', 'SG', 'USD', '1', '1'), P('1', '1', 'USD'), CLOSED);
  assert.throws(() => F.block([a, b]), /one market and currency/);
  assert.deepEqual(F.blocks([b, a]).map((x) => x.market + '/' + x.currency), ['SG/SGD', 'SG/USD']);
});

test('F-5: R6 v3 (Accountant, 2026-12-26): a split-like move (m <= 17/100, or near 1/2, 1/3, 2/3, 1/4, 1/5) is left out ("split?", the nearest of 2/3 and 1/N); \'suspect\' is left out with or without a previous close; any other move over 20% stays in every total with "Big move: check"; stocks only', () => {
  const at = (market, price, prev, x = {}) => F.line(H('X', market, 'USD', '100', '50.00'), P(price, prev, 'USD', 'unit', x), CLOSED);
  const pick = (l) => [l.status, l.reason, l.flags.bigMove, l.flags.splitRatio];
  // vs a previous close of 100.00: exactly +-20% is an ordinary move; 120.01 and 79.99 are big moves, and counted
  assert.deepEqual(['120.00', '120.01', '80.00', '79.99'].map((x) => pick(at('SG', x, '100.00'))),
    [['OK', null, false, null], ['OK', null, true, null], ['OK', null, false, null], ['OK', null, true, null]]);
  // the kit's M2-1 / M2-4: 100 at 50.00, previous 60.00. Last 75.00 (+25%): value 7,500.00, day +1,500.00; last 45.00: 4,500.00, day -1,500.00
  const up = at('US', '75.00', '60.00'), down = at('US', '45.00', '60.00');
  assert.deepEqual([up.status, up.value, up.cost, up.pnl, up.dayChg, up.flags.bigMove], ['OK', 750000, 500000, 250000, 150000, true], 'a real +25% move is counted');
  assert.deepEqual([down.status, down.value, down.dayChg, down.flags.bigMove], ['OK', 450000, -150000, true]);
  // split-like edges (vs 100.00): m = 0.47 and 0.53 are within 3/100 of 1/2 (inclusive); 0.4699 and 0.5301 are not: big moves, counted
  assert.deepEqual(['47.00', '46.99', '53.00', '53.01'].map((x) => { const l = at('MY', x, '100.00'); return [l.reason || l.status, l.flags.splitRatio]; }),
    [['split?', '1/2'], ['OK', null], ['split?', '1/2'], ['OK', null]]);
  // every ratio, either way up: m = min(last / prev, prev / last)
  const ratios = [['30.30', '60.00'], ['20.20', '10.00'], ['33.40', '100.00'], ['66.00', '100.00'], ['150.00', '100.00'], ['25.50', '100.00'], ['19.80', '100.00'], ['10.10', '100.00'], ['1000.00', '100.00']];
  assert.deepEqual(ratios.map(([a, b]) => at('US', a, b).flags.splitRatio), ['1/2', '1/2', '1/3', '2/3', '2/3', '1/4', '1/5', '1/10', '1/10'], '1:2 split, 2:1 consolidation, 1/3, 2/3 (and 3:2), 1/4, 1/5, 1/10 (and 10:1)');
  assert.deepEqual(ratios.map(([a, b]) => F.splitRatio(b, a)), ratios.map(([a, b]) => F.splitRatio(a, b)), 'the same ratio whichever way up');
  // 0.225 is within 3/100 of both 1/4 and 1/5: the ruling's list order names it 1/4
  assert.equal(at('US', '22.50', '100.00').flags.splitRatio, '1/4');
  // near both 1/4 and 1/5, the NEARER ratio names it (Accountant 2026-12-26, choice c); the list order only breaks the exact tie.
  // 0.221: 0.021 from 1/5, 0.029 from 1/4 -> '1/5'; 0.229: 0.021 from 1/4, 0.029 from 1/5 -> '1/4'; 0.225: a tie -> '1/4'; either way up
  assert.deepEqual([['22.10', '100.00'], ['22.90', '100.00'], ['22.50', '100.00'], ['100.00', '22.10']].map(([a, b]) => F.splitRatio(a, b)),
    ['1/5', '1/4', '1/4', '1/5'], 'the nearer of 1/4 and 1/5; a tie keeps 1/4');
  // words only: the holding is left out either way, with no total moved
  const near5 = at('US', '22.10', '100.00');
  assert.deepEqual([near5.status, near5.reason, near5.flags.splitRatio, near5.value, near5.dayChg], ['LEFT_OUT', 'split?', '1/5', null, null]);
  // the office book's bonus issue (MY8): 5.18 / 10.30 = 0.503 -> left out, 'split?', its cost listed; no false PnL or day change
  const bonus = F.line(H('MAYBANK', 'MY', 'MYR', '1000', '9.80'), P('5.18', '10.30', 'MYR'), CLOSED);
  assert.deepEqual([bonus.status, bonus.reason, bonus.flags.splitRatio, bonus.value, bonus.pnl, bonus.dayChg, bonus.cost], ['LEFT_OUT', 'split?', '1/2', null, null, null, 980000]);
  // the job's 'suspect' flag on a stock: left out with no ratio (M2-8); on crypto and gold it stays a badge only (M2-10)
  assert.deepEqual(pick(at('US', '30.30', '30.00', { status: 'suspect' })), ['LEFT_OUT', 'split?', false, null]);
  const coin = at('CRYPTO', '50.00', '100.00', { status: 'suspect' });
  assert.deepEqual([coin.status, coin.flags.bigMove, coin.flags.suspect, coin.dayChg], ['OK', false, true, -500000], 'crypto can move 50% in a day: counted, never a split');
  assert.deepEqual(pick(at('GOLD', '2000.00', '4000.00')), ['OK', null, false, null], 'gold: never split-like');
  assert.deepEqual(pick(at('US', '5.00', null)), ['OK', null, false, null], 'no previous close: nothing to compare');
  // the block: the big move is in value and day; the split-like row is listed with its cost
  const b = F.block([up, at('US', '30.30', '60.00'), at('US', '51.00', '50.00')], { oneDay: true });
  assert.deepEqual([b.value, b.cost, b.dayChange, b.bigMoveCount, b.leftOut.count, b.leftOut.cost, b.leftOut.reasons], [750000 + 510000, 1000000, 150000 + 10000, 1, 1, 500000, { 'split?': 1 }]);

  // R6 v3, every case of the Accountant's ruling (acct-r6v3-ruling-2026-12-26.md): US, 10 shares at 1.00, unless stated
  const v3 = (price, prev, market = 'US', x = {}) => F.line(H('X', market, 'USD', '10', '1.00'), P(price, prev, 'USD', 'unit', x), CLOSED);
  const so = (l) => (l.status === 'OK' ? ['OK', l.flags.bigMove] : [l.reason, l.flags.splitRatio]);
  const ruled = [
    ['5.00', '100.00', 'split?', '1/20'], ['40.00', '2.00', 'split?', '1/20'], ['64.64', '3200.00', 'split?', '1/50'], ['92.22', '645.57', 'split?', '1/7'],
    ['15.00', '100.00', 'split?', '1/7'], ['13.01', '100.00', 'split?', '1/8'], ['12.99', '100.00', 'split?', '1/8'], ['6.99', '100.00', 'split?', '1/14'],
    ['5.00', '0.05', 'split?', '1/100'], ['10.00', '0.01', 'split?', '1/1000'],
    ['17.00', '100.00', 'split?', '1/6'], ['17.50', '100.00', 'split?', '1/6'], ['18.40', '100.00', 'split?', '1/5'],
    ['22.10', '100.00', 'split?', '1/5'], ['22.90', '100.00', 'split?', '1/4'], ['22.50', '100.00', 'split?', '1/4'], ['10.10', '100.00', 'split?', '1/10'],
    ['47.00', '100.00', 'split?', '1/2'], ['66.67', '100.00', 'split?', '2/3'], ['33.33', '100.00', 'split?', '1/3'],
    ['28.00', '100.00', 'split?', '1/4'], ['28.01', '100.00', 'OK', true], ['357.15', '100.00', 'split?', '1/4'], ['357.14', '100.00', 'OK', true], ['30.00', '100.00', 'OK', true],
  ];
  assert.deepEqual(ruled.map(([a, b]) => so(v3(a, b))), ruled.map((r) => [r[2], r[3]]), 'R6 v3: catch-all m <= 17/100, the five windows, the nearest of 2/3 and 1/N, a tie to the larger');
  assert.deepEqual(ruled.map(([a, b]) => F.splitRatio(b, a)), ruled.map(([a, b]) => F.splitRatio(a, b)), 'R6 v3: the same ratio whichever way up');
  const amz = v3('5.00', '100.00');
  assert.deepEqual([amz.status, amz.value, amz.pnl, amz.dayChg, amz.cost, amz.flags.bigMove], ['LEFT_OUT', null, null, null, 1000, false], 'a 20:1 split: left out with its cost, never counted as a -95% day');
  assert.deepEqual(so(v3('5.00', '100.00', 'CRYPTO')), ['OK', false], 'crypto: never split-like, never a big move');
  // must-fix 1: 100 shares at 50.00 cost, price 30.00, no previous close
  const mf = (market, prev, x) => F.line(H('Y', market, 'USD', '100', '50.00'), P('30.00', prev, 'USD', 'unit', x), CLOSED);
  const susUS = mf('US', null, { status: 'suspect' }), susSG = mf('SG', '', { status: 'suspect' }), okUS = mf('US', null, { status: 'ok' }), susC = mf('CRYPTO', null, { status: 'suspect' });
  const row = (l) => [l.status, l.reason, l.flags.splitRatio, l.cost, l.value, l.dayChg, l.flags.bigMove];
  assert.deepEqual(row(susUS), ['LEFT_OUT', 'split?', null, 500000, null, null, false], "US 'suspect' with no previous close: left out, cost US$5,000.00");
  assert.deepEqual(row(susSG), ['LEFT_OUT', 'split?', null, 500000, null, null, false], "SG 'suspect' with a blank previous close: the same");
  assert.deepEqual(row(okUS), ['OK', null, null, 500000, 300000, null, false], 'no previous close and not suspect: counted at US$3,000.00, no day change, no badge');
  assert.deepEqual([susC.status, susC.value, susC.flags.suspect], ['OK', 300000, true], "crypto 'suspect': counted, the badge only");
  const bs = F.block([susUS, okUS]);
  assert.deepEqual([bs.value, bs.cost, bs.leftOut.count, bs.leftOut.cost], [300000, 500000, 1, 500000], "the suspect row is in leftOut (count 1, cost 500,000), not in value or cost");
});

test('F-words: a left-out split row in plain words (code review should-fix a): which way, about how far; a suspect price says so', () => {
  assert.deepEqual(F.splitWords('1/20', '5.00', '100.00'), { en: 'about 1/20 of the last close (split?)', zh: '约为上次收盘价的 1/20（拆股？）' });
  assert.deepEqual(F.splitWords('1/20', '40.00', '2.00').en, 'about 20× the last close (split?)', 'a 1:20 reverse split went up');
  assert.deepEqual(F.splitWords('2/3', '150.00', '100.00').en, 'about 1.5× the last close (split?)');
  assert.deepEqual(F.splitWords('1/1000', '10.00', '0.01').en, 'about 1000× the last close (split?)');
  assert.deepEqual(F.splitWords(null, '30.00', null).en, 'price marked suspect by the price job (split?)');
  const l = F.line(H('AMZ', 'US', 'USD', '10', '90.00'), P('5.00', '100.00', 'USD'), CLOSED);
  assert.equal(F.splitWords(l.flags.splitRatio, '5.00', '100.00').en, 'about 1/20 of the last close (split?)', "the Accountant's AMZ note");
});

test('F-6: rounding half away from zero, percent and money text, never -0.00', () => {
  assert.equal(F.line(H('E', 'MY', 'MYR', '1', '1.005'), P('1.01', '1.00', 'MYR'), CLOSED).cost, 101, '1 x RM 1.005 = RM 1.01');
  assert.equal(F.line(H('E', 'MY', 'MYR', '3', '0.335'), P('1', null, 'MYR'), CLOSED).cost, 101, '3 x 0.335 = 1.005 -> 1.01');
  assert.equal(F.fmtPct({ num: -5000, den: 160000 }), '-3.13%', '-3.125% rounds away from zero');
  assert.equal(F.fmtPct({ num: 1, den: 20000 }), '+0.01%', '+0.005% -> +0.01%');
  assert.equal(F.fmtPct({ num: -1, den: 20000 }), '-0.01%');
  assert.equal(F.fmtPct({ num: -1, den: 20001 }), '0.00%', 'just under half a hundredth: 0.00%, not -0.00%');
  assert.equal(F.fmtPct({ num: 0, den: 5 }), '0.00%');
  assert.equal(F.fmtPct({ num: 1, den: 0 }), null);
  assert.equal(F.fmtPct(null), null);
  assert.equal(F.fmtPct(0.0591), '+5.91%');
  assert.equal(F.fmtMoney(1631000, 'MYR'), 'RM 16,310.00');
  assert.equal(F.fmtMoney(91000, 'MYR', { sign: true }), '+RM 910.00');
  assert.equal(F.fmtMoney(-5000, 'USD', { sign: true }), '-US$50.00');
  assert.equal(F.fmtMoney(0, 'SGD', { sign: true }), 'S$0.00', 'zero has no sign');
  assert.equal(F.fmtMoney(1150000, 'SGD'), 'S$11,500.00');
  assert.equal(F.fmtMoney(12345, 'USDT'), 'USDT 123.45', 'USDT is never US$');
  assert.equal(F.fmtQty('1000.00000000'), '1,000');
  assert.equal(F.fmtQty('0.12345678'), '0.12345678');
  assert.equal(F.fmtPrice('0.155', 'SG'), '0.155');
  assert.equal(F.fmtPrice('1.19', 'MY'), '1.19');
  assert.equal(F.fmtPrice('0.995', 'MY'), '0.995');
  assert.equal(F.fmtPrice('0.9', 'MY'), '0.900', 'below RM1: 3 decimals');
  assert.equal(F.fmtPrice('97123.45', 'CRYPTO'), '97,123.45');
  assert.equal(F.fmtPrice('1.3', 'FX'), '1.3000');
  assert.equal(F.ratioText({ num: 1000, den: 1630000 }, 12), '0.000613496933');
  assert.equal(F.ratioText({ num: -5000, den: 160000 }, 4), '-0.0313');
});

test('F-7: the approximate S$ total for views across markets (Finance Manager\'s examples)', () => {
  // SG S$11,500.00 + RM 16,310.00 x 0.3000 (S$4,893.00) + US$1,525.50 x 1.3000 (S$1,983.15) = S$18,376.15
  const blocks = [{ market: 'SG', currency: 'SGD', value: 1150000 }, { market: 'MY', currency: 'MYR', value: 1631000 }, { market: 'US', currency: 'USD', value: 152550 }];
  const rates = [{ market: 'FX', symbol: 'MYRSGD', price: '0.3000', as_of: 't', source: 'SRC_FX' }, { market: 'FX', symbol: 'USDSGD', price: '1.3000', as_of: 't', source: 'SRC_FX' }];
  const a = F.approx(blocks, rates, 'SGD');
  assert.equal(a.total, 1837615);
  assert.deepEqual(a.parts.map((p) => [p.pair, p.source]), [[null, null], ['MYRSGD', 'SRC_FX'], ['USDSGD', 'SRC_FX']], 'each converted part names its rate\'s source');
  assert.deepEqual(a.parts.map((p) => p.approx), [1150000, 489300, 198315]);
  // FM D1: "US 10.8% · SG 62.6% · MY 26.6%"
  assert.deepEqual(Object.fromEntries(a.shares.map((s) => [s.symbol, s.pct])), { 'SG/SGD': '62.6', 'MY/MYR': '26.6', 'US/USD': '10.8' });
  // An inverse pair works; a block with no rate is listed, never guessed.
  assert.equal(F.approx([{ market: 'US', currency: 'USD', value: 130000 }], [{ market: 'FX', symbol: 'SGDUSD', price: '0.5' }], 'SGD').total, 260000);
  const m = F.approx(blocks, [rates[1]], 'SGD');
  assert.deepEqual(m.missing.map((x) => x.currency), ['MYR']);
  assert.equal(m.total, 1150000 + 198315);
});

test('F-8: market hours: sessions, lunch, half days, holidays, weekends, US summer time, gold and FX weeks', () => {
  const s = (m, t) => { const r = F.marketState(CAL, m, Date.parse(t)); return r.state + (r.why ? ' ' + r.why : '') + ' ' + r.session; };
  assert.equal(s('SG', '2026-12-10T12:30:00+08:00'), 'LUNCH 2026-12-10');
  assert.equal(s('SG', '2026-12-10T17:15:00+08:00'), 'OPEN 2026-12-10');
  assert.equal(s('SG', '2026-12-10T17:16:00+08:00'), 'CLOSED after the close 2026-12-10');
  assert.equal(s('SG', '2026-12-24T12:20:00+08:00'), 'CLOSED after the close 2026-12-24', 'half day ends 12:16');
  assert.equal(s('SG', '2027-02-08T11:00:00+08:00'), 'CLOSED holiday 2027-02-05', 'the book\'s SGX holiday: the last session is Fri 5 Feb');
  assert.equal(s('MY', '2026-12-10T14:15:00+08:00'), 'LUNCH 2026-12-10');
  assert.equal(s('MY', '2026-12-10T15:30:00+08:00'), 'OPEN 2026-12-10');
  assert.equal(s('MY', '2026-12-10T08:59:00+08:00'), 'CLOSED before the open 2026-12-09');
  assert.equal(s('MY', '2026-12-12T11:00:00+08:00'), 'CLOSED weekend 2026-12-11');
  assert.equal(s('US', '2026-12-10T23:45:00+08:00'), 'OPEN 2026-12-10', '10:45 New York');
  assert.equal(s('US', '2027-03-15T21:45:00+08:00'), 'OPEN 2027-03-15', '09:45 EDT: summer time moves the open to 21:30 SGT');
  assert.equal(s('US', '2027-03-15T21:15:00+08:00'), 'CLOSED before the open 2027-03-12');
  assert.equal(s('US', '2026-12-25T02:30:00+08:00'), 'CLOSED after the close 2026-12-24', 'early close 13:00 New York on 24 Dec');
  assert.equal(s('US', '2026-12-25T23:00:00+08:00'), 'CLOSED holiday 2026-12-24');
  assert.equal(s('GOLD', '2026-12-12T10:00:00+08:00'), 'CLOSED weekend 2026-12-11');
  assert.equal(s('GOLD', '2026-12-10T06:30:00+08:00'), 'CLOSED daily break 2026-12-09', '17:30 New York');
  assert.equal(s('GOLD', '2026-12-10T07:30:00+08:00'), 'OPEN 2026-12-10', 'after 17:00 New York: the next trade date');
  assert.equal(s('FX', '2026-12-14T06:30:00+08:00'), 'OPEN 2026-12-14', 'Sunday 17:30 New York: open');
  assert.equal(s('CRYPTO', '2026-12-13T03:00:00+08:00'), 'OPEN 2026-12-12', 'always open; its day is UTC');
  assert.equal(F.priceDate(CAL, 'GOLD', '2026-12-10T22:30:00Z'), '2026-12-11', '17:30 New York belongs to the next day');
  assert.equal(F.priceDate(CAL, 'SG', '2026-12-10T09:16:00Z'), '2026-12-10');
  // The book's MY4 case: a 12:30 price (before MY's lunch). Its age counts from the 14:30 reopen (data fix 5; the Accountant's
  // R5, 2026-12-30: the delay once, in the limit): 40 min at 15:10 is the limit itself (delay 20 + 20), DELAYED from 15:11
  const my4 = (t) => F.lineCtx(CAL, 'MY', Date.parse(`2026-12-10T${t}:00+08:00`), { as_of: '2026-12-10T12:30:00+08:00', delayed_by: 20 });
  assert.deepEqual([my4('15:30').state, my4('15:30').delayMin, F.isDelayed(my4('15:30'))], ['OPEN', 20, true], 'the book\'s MY4 case, from the calendar');
  assert.deepEqual([F.isDelayed(my4('15:10')), F.isDelayed(my4('15:11'))], [false, true], 'MY4: 40 min after the 14:30 reopen is the limit; 41 is DELAYED');
});

test('F-8b: the 2027 calendar: holidays and early closes for US (NYSE), SG (MOM + SGX half days) and MY (Kuala Lumpur list); after it, "holiday calendar needs updating"', () => {
  const s = (m, t) => { const r = F.marketState(CAL, m, Date.parse(t)); return r.state + (r.why ? ' ' + r.why : '') + ' ' + r.session; };
  // the lists themselves, so a review checks one place (sources: data/invest-markets.json _holidays, and the handoff)
  const y27 = (o) => Object.keys(o || {}).filter((d) => d.startsWith('2027-')).sort();
  const M = CAL.markets;
  assert.deepEqual(y27(M.US.closed), ['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24'], 'NYSE 2027: 10 holidays');
  assert.deepEqual(y27(M.US.half), ['2027-11-26'], 'NYSE 2027: one 13:00 early close');
  assert.deepEqual(y27(M.SG.closed), ['2027-01-01', '2027-02-08', '2027-03-10', '2027-03-26', '2027-05-17', '2027-05-20', '2027-08-09', '2027-10-28'], 'MOM 2027 on weekdays (6 Feb, 1 May, 25 Dec are Saturdays)');
  assert.deepEqual(y27(M.SG.half), ['2027-02-05', '2027-12-24', '2027-12-31'], 'SGX half days: the eves of Chinese New Year, Christmas and New Year');
  assert.deepEqual(y27(M.MY.closed), ['2027-01-01', '2027-01-22', '2027-02-01', '2027-02-08', '2027-02-24', '2027-03-10', '2027-03-11', '2027-05-17', '2027-05-20', '2027-06-07', '2027-06-08', '2027-08-16', '2027-08-31', '2027-09-16', '2027-10-28'], 'Kuala Lumpur 2027 on weekdays, replacement days in');
  assert.deepEqual(y27(M.MY.half), [], 'Bursa trades full days on festive eves (since 2024)');
  for (const m of ['US', 'SG', 'MY']) {
    assert.equal(M[m].holidaysThrough, '2027-12-31', m + ' covers 2027');
    for (const d of y27(M[m].closed)) {
      const wd = new Date(d + 'T12:00:00Z').getUTCDay();
      assert.ok(wd >= 1 && wd <= 5, `${m} ${d} is a weekday`);
      const r = F.marketState(CAL, m, Date.parse(m === 'US' ? d + 'T16:00:00Z' : d + 'T10:00:00+08:00'));   // US: 11:00 EST / 12:00 EDT
      assert.deepEqual([r.state, r.why, r.calendarOld], ['CLOSED', 'holiday', undefined], `${m} ${d} (${M[m].closed[d]})`);
    }
  }
  // MY (10:00 SGT = MYT): the session is the last trading day before, worked by hand
  assert.equal(s('MY', '2027-01-01T10:00:00+08:00'), 'CLOSED holiday 2026-12-31', 'Fri 1 Jan, New Year\'s Day: last session Thu 31 Dec');
  assert.equal(s('MY', '2027-01-22T10:00:00+08:00'), 'CLOSED holiday 2027-01-21', 'Fri 22 Jan, Thaipusam');
  assert.equal(s('MY', '2027-02-01T10:00:00+08:00'), 'CLOSED holiday 2027-01-29', 'Mon 1 Feb, Federal Territory Day: last session Fri 29 Jan');
  assert.equal(s('MY', '2027-02-08T10:00:00+08:00'), 'CLOSED holiday 2027-02-05', 'Mon 8 Feb: Chinese New Year\'s second day falls on Sun 7 Feb');
  assert.equal(s('MY', '2027-03-11T10:00:00+08:00'), 'CLOSED holiday 2027-03-09', 'Hari Raya Aidilfitri, 2 days (Wed 10, Thu 11 Mar)');
  assert.equal(s('MY', '2027-06-08T10:00:00+08:00'), 'CLOSED holiday 2027-06-04', 'Tue 8 Jun, Awal Muharram moved past the Agong\'s Birthday (Mon 7 Jun)');
  assert.equal(s('MY', '2027-08-16T10:00:00+08:00'), 'CLOSED holiday 2027-08-13', 'Mon 16 Aug: Maulidur Rasul falls on Sun 15 Aug');
  assert.equal(s('MY', '2027-01-21T10:00:00+08:00'), 'OPEN 2027-01-21', 'a normal Thursday');
  assert.equal(s('MY', '2027-02-05T16:30:00+08:00'), 'OPEN 2027-02-05', 'the eve of Chinese New Year is a full day on Bursa');
  // US (SGT = New York + 13 h in winter, + 12 h in summer)
  assert.equal(s('US', '2027-02-15T23:00:00+08:00'), 'CLOSED holiday 2027-02-12', 'Mon 15 Feb 10:00 EST, Presidents\' Day: last session Fri 12 Feb');
  assert.equal(s('US', '2027-03-26T22:00:00+08:00'), 'CLOSED holiday 2027-03-25', 'Good Friday 10:00 EDT');
  assert.equal(s('US', '2027-07-05T22:00:00+08:00'), 'CLOSED holiday 2027-07-02', 'Independence Day observed Mon 5 Jul');
  assert.equal(s('US', '2027-07-03T03:30:00+08:00'), 'OPEN 2027-07-02', 'Fri 2 Jul 15:30 EDT: no early close in 2027');
  assert.equal(s('US', '2027-11-25T23:00:00+08:00'), 'CLOSED holiday 2027-11-24', 'Thanksgiving');
  assert.equal(s('US', '2027-11-27T01:30:00+08:00'), 'OPEN half day 2027-11-26', 'Fri 26 Nov 12:30 EST: the early close is 13:00');
  assert.equal(s('US', '2027-11-27T02:30:00+08:00'), 'CLOSED after the close 2027-11-26', '13:30 EST: closed early');
  assert.equal(s('US', '2027-12-24T23:00:00+08:00'), 'CLOSED holiday 2027-12-23', 'Christmas observed Fri 24 Dec');
  assert.equal(s('US', '2027-12-31T23:00:00+08:00'), 'OPEN 2027-12-31', 'Fri 31 Dec: a full day (no holiday for Sat 1 Jan 2028)');
  // SG
  assert.equal(s('SG', '2027-03-10T10:00:00+08:00'), 'CLOSED holiday 2027-03-09', 'Hari Raya Puasa');
  assert.equal(s('SG', '2027-10-28T10:00:00+08:00'), 'CLOSED holiday 2027-10-27', 'Deepavali');
  assert.equal(s('SG', '2027-02-05T12:10:00+08:00'), 'OPEN half day 2027-02-05', 'eve of Chinese New Year: trade at close to 12:16');
  assert.equal(s('SG', '2027-02-05T12:16:00+08:00'), 'CLOSED after the close 2027-02-05');
  assert.equal(s('SG', '2027-02-05T14:00:00+08:00'), 'CLOSED after the close 2027-02-05', 'no afternoon session on a half day');
  assert.equal(s('SG', '2027-12-24T12:20:00+08:00'), 'CLOSED after the close 2027-12-24', 'Christmas Eve half day');
  assert.equal(s('SG', '2027-12-31T14:00:00+08:00'), 'CLOSED after the close 2027-12-31', 'New Year\'s Eve half day');
  assert.equal(s('SG', '2027-12-30T14:00:00+08:00'), 'OPEN 2027-12-30', 'a normal Thursday afternoon');
  // after the list: the state is a weekday-hours guess and says so; the market's own date decides
  assert.equal(F.CALENDAR_OLD, 'holiday calendar needs updating');
  const st = (m, t) => { const r = F.marketState(CAL, m, Date.parse(t)); return [r.state, r.calendarOld]; };
  assert.deepEqual(st('MY', '2028-01-04T10:00:00+08:00'), ['OPEN', true], 'Tue 4 Jan 2028: not "OPEN" alone');
  assert.deepEqual(st('SG', '2028-01-03T10:00:00+08:00'), ['OPEN', true]);
  assert.deepEqual(st('US', '2028-01-04T23:00:00+08:00'), ['OPEN', true]);
  assert.deepEqual(st('MY', '2027-12-31T23:59:00+08:00'), ['CLOSED', undefined], 'the last listed day');
  assert.deepEqual(st('MY', '2028-01-01T00:00:00+08:00'), ['CLOSED', true], 'the first day after it (a Saturday)');
  assert.deepEqual(st('US', '2028-01-01T10:00:00+08:00'), ['CLOSED', undefined], 'still Fri 31 Dec 2027 in New York');
  assert.deepEqual(st('CRYPTO', '2028-01-04T10:00:00+08:00'), ['OPEN', undefined], 'crypto has no holidays');
  assert.deepEqual(st('GOLD', '2028-01-04T10:00:00+08:00'), ['OPEN', true], 'gold\'s holiday list ends in 2027 too (M1b)');
  assert.deepEqual(st('FX', '2028-01-04T10:00:00+08:00'), ['OPEN', undefined], 'FX has no holiday list');
  const bare = JSON.parse(JSON.stringify(CAL)); delete bare.markets.MY.holidaysThrough;
  assert.equal(F.marketState(bare, 'MY', Date.parse('2028-01-04T10:00:00+08:00')).calendarOld, undefined, 'no holidaysThrough: as before');
});

test('F-8c: gold\'s closed days (CME Globex metals, by trade date: 17:00 New York rolls the day): 25 Dec 2026, 1 Jan, 26 Mar and 24 Dec 2027 shut from the evening before; the weekend after a holiday names the last real session', () => {
  const s = (t) => { const r = F.marketState(CAL, 'GOLD', Date.parse(t)); return r.state + (r.why ? ' ' + r.why : '') + ' ' + r.session; };
  assert.deepEqual(Object.keys(CAL.markets.GOLD.closed).sort(), ['2026-12-25', '2027-01-01', '2027-03-26', '2027-12-24'], 'the list');
  // Christmas 2026 (SGT = New York + 13 h in winter)
  assert.equal(s('2026-12-24T23:00:00+08:00'), 'OPEN 2026-12-24', 'Thu 24 Dec 10:00 New York: trading');
  assert.equal(s('2026-12-25T06:30:00+08:00'), 'CLOSED holiday 2026-12-24', 'Thu 17:30 New York: the break before a holiday trade date');
  assert.equal(s('2026-12-25T07:30:00+08:00'), 'CLOSED holiday 2026-12-24', 'Thu 18:30 New York would open Fri 25 Dec: shut; the last price is Thu 24 Dec\'s');
  assert.equal(s('2026-12-25T23:00:00+08:00'), 'CLOSED holiday 2026-12-24', 'Fri 25 Dec 10:00 New York (the Analyst\'s frozen 3,636.99)');
  assert.equal(s('2026-12-26T10:00:00+08:00'), 'CLOSED weekend 2026-12-24', 'Fri 21:00 New York: the weekend, its last session Thu 24 Dec (not the holiday)');
  assert.equal(s('2026-12-28T07:30:00+08:00'), 'OPEN 2026-12-28', 'Sun 27 Dec 18:30 New York: open again, trade date Mon 28');
  // New Year 2027
  assert.equal(s('2026-12-31T23:00:00+08:00'), 'OPEN 2026-12-31', 'Thu 31 Dec 10:00 New York: a normal day');
  assert.equal(s('2027-01-01T07:30:00+08:00'), 'CLOSED holiday 2026-12-31', 'Thu 18:30 New York would open Fri 1 Jan: shut');
  assert.equal(s('2027-01-01T10:00:00+08:00'), 'CLOSED holiday 2026-12-31', 'Fri 1 Jan 10:00 SGT');
  assert.equal(s('2027-01-01T23:00:00+08:00'), 'CLOSED holiday 2026-12-31', 'Fri 1 Jan 10:00 New York');
  assert.equal(s('2027-01-04T07:30:00+08:00'), 'OPEN 2027-01-04', 'Sun 3 Jan 18:30 New York');
  // Good Friday (summer time: + 12 h) and Christmas 2027 (observed Fri 24 Dec)
  assert.equal(s('2027-03-26T22:00:00+08:00'), 'CLOSED holiday 2027-03-25', 'Good Friday 10:00 New York');
  assert.equal(s('2027-03-25T22:00:00+08:00'), 'OPEN 2027-03-25', 'Thu 25 Mar trades to its regular close');
  assert.equal(s('2027-12-24T23:00:00+08:00'), 'CLOSED holiday 2027-12-23', 'Fri 24 Dec 2027');
  assert.equal(s('2027-12-31T23:00:00+08:00'), 'OPEN 2027-12-31', 'New Year\'s Eve 2027 trades');
  assert.equal(s('2027-01-18T23:00:00+08:00'), 'OPEN 2027-01-18', 'MLK Day: an early halt on CME, not a closed day (the frozen-feed rule covers the halt)');
  assert.equal(F.marketState(CAL, 'FX', Date.parse('2026-12-25T23:00:00+08:00')).state, 'OPEN', 'FX keeps no holiday list (reference rates)');  // its daily bars: never on a weekend or a closed day (a UTC-day feed's stub); other markets' sources give trading days only
  assert.deepEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2027-01-01', '2027-03-26', '2027-12-24', '2027-12-31'].map((d) => F.barDayOk(CAL, 'GOLD', d)),
    [true, false, false, false, false, false, false, true], 'gold bars: Thu 24 Dec yes; 25 Dec (closed), the weekend, 1 Jan, Good Friday, 24 Dec 2027 no; 31 Dec 2027 yes');
  assert.deepEqual([F.barDayOk(CAL, 'CRYPTO', '2026-12-25'), F.barDayOk(CAL, 'US', '2026-12-25'), F.barDayOk(null, 'GOLD', '2026-12-25'), F.barDayOk(null, 'GOLD', '2026-12-26')], [true, true, true, false], 'other markets untouched; with no calendar, gold\'s weekends still go');
});

// ---------------------------------------------------------------- 100,000 seeded random books (FM rule 7)
function sfc32(a, b, c, d) {
  return () => { a |= 0; b |= 0; c |= 0; d |= 0; const t = (((a + b) | 0) + d) | 0; d = (d + 1) | 0; a = b ^ (b >>> 9); b = (c + (c << 3)) | 0; c = (c << 21) | (c >>> 11); c = (c + t) | 0; return (t >>> 0) / 4294967296; };
}
test('F-9: 100,000 random books: rows add up, value - cost = PnL, allocations add to 100.0, order changes nothing, and each row matches an independent integer check', () => {
  const SEED = [0x1a2b3c4d, 0x5e6f7081, 0x92a3b4c5, 0xd6e7f809];
  const rnd = sfc32(...SEED), int = (n) => Math.floor(rnd() * n);
  const dec = (maxInt, dp) => { const i = int(maxInt), f = dp ? String(int(10 ** dp)).padStart(dp, '0') : ''; return dp ? `${i}.${f}` : String(i); };
  // independent check: value in cents = round(shares x price), with shares scaled 10^8 and price 10^4
  const scaled = (s, k) => { const [i, f = ''] = s.split('.'); return BigInt(i + f.padEnd(k, '0')); };
  const cents = (shares, price) => { const x = scaled(shares, 8) * scaled(price, 4), d = 10n ** 10n, q = x / d; return Number(q + ((x % d) * 2n >= d ? 1n : 0n)); };
  let books = 0;
  for (; books < 100000; books++) {
    const n = 1 + int(5), lines = [];
    for (let i = 0; i < n; i++) {
      const shares = int(10) === 0 ? '0' : dec(5000, int(9)), cost = dec(500, int(5)), price = dec(500, int(5)) || '1';
      const prev = int(4) === 0 ? null : dec(500, int(5));
      const p = int(12) === 0 ? null : P(Number(price) > 0 ? price : '0.01', prev && Number(prev) > 0 ? prev : null, 'USD');
      const l = F.line(H('S' + i, 'CRYPTO', 'USD', shares, cost), p, CLOSED);
      if (l.status === 'OK') assert.equal(l.value, cents(shares, p.price), `book ${books}: value of ${shares} x ${p.price}`);
      lines.push(l);
    }
    const b = F.block(lines), ok = lines.filter((l) => l.status === 'OK');
    assert.equal(b.value, ok.reduce((s, l) => s + l.value, 0));
    assert.equal(b.cost, ok.reduce((s, l) => s + l.cost, 0));
    assert.equal(b.pnl, b.value - b.cost);
    if (b.value > 0) assert.equal(b.alloc.reduce((s, a) => s + Math.round(Number(a.pct) * 10), 0), 1000, `book ${books}: allocation`);
    const r = F.block([...lines].reverse());
    assert.deepEqual(r, b, `book ${books}: order changed the result`);
  }
  assert.equal(books, 100000, `seed ${SEED.map((x) => x.toString(16)).join(' ')}`);
});

test('F-days: the day change is one price date\'s (oneDay, the page and the snapshots): an older row is listed, not mixed in; figures 1.1.0', () => {
  // MAXIS 1000 x 4.10 (prev 4.05), priced Thu 10 Dec: day +50.00 of 4,050.00. TENAGA 100 x 13.50 (prev 13.00), priced Wed 9 Dec: +50.00 of 1,300.00.
  const a = F.line(H('MAXIS', 'MY', 'MYR', '1000', '4'), P('4.10', '4.05', 'MYR', 'unit', { price_date: '2026-12-10' }), CLOSED);
  const b = F.line(H('TENAGA', 'MY', 'MYR', '100', '13'), P('13.50', '13.00', 'MYR', 'unit', { price_date: '2026-12-09' }), CLOSED);
  const one = F.block([a, b], { oneDay: true });
  assert.deepEqual([one.dayChange, one.prevValue, F.fmtPct(one.dayReturn), one.dayDate], [5000, 405000, '+1.23%', '2026-12-10'], 'only MAXIS: +50.00 of 4,050.00 = +1.23%, dated 10 Dec');
  assert.deepEqual(one.dayOthers, [{ symbol: 'TENAGA', account: '', date: '2026-12-09' }], 'TENAGA is listed, not counted');
  assert.deepEqual([one.value, one.pnl], [545000, 15000], 'value and PnL still count both: 4,100.00 + 1,350.00 = 5,450.00; cost 4,000.00 + 1,300.00 = 5,300.00; PnL +150.00');
  const all = F.block([a, b]);
  assert.deepEqual([all.dayChange, all.prevValue, all.dayDate, all.dayOthers], [10000, 535000, null, []], 'without oneDay (figures 1.0.0): every priced row');
  assert.equal(F.VERSION, '1.2.0', 'the rule changes are in the version the snapshots store (1.1.0 brought oneDay; 1.2.0 R6 v2, ≈ Today, riskSize)');
  const same = F.block([a, F.line(H('X', 'MY', 'MYR', '10', '1'), P('2', '1.90', 'MYR', 'unit', { price_date: '2026-12-10' }), CLOSED)], { oneDay: true });
  assert.deepEqual([same.dayChange, same.dayOthers.length], [5100, 0], 'one date: everything counts (+50.00 + 10 x 0.10)');
});

// ---------------------------------------------------------------- figures 1.2.0: the Accountant's rulings A, B, M2, M3 (2026-12-24)
test('F-0b: the Accountant\'s today book (55745ae5: A, B, M2, M3, A6/A7 for the 25 Dec gold closed day, the R6 v3 split rows): every row matches on the LIVE calendar, and at least 34 rows', { skip: kitSkip('invest-today-book.mjs') }, () => {
  const kit = path.join(KIT_DIR, 'invest-today-book.mjs');
  let out;
  try { out = execFileSync(process.execPath, [kit, MODULE], { encoding: 'utf8' }); } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); }
  const m = out.match(/^(\d+) of \1 rows match by hand, reference and code\.$/m);   // the kit's own count: N of N, so a kit with more rows still passes
  assert.ok(m && Number(m[1]) >= 34, out.split('\n').filter((l) => l.startsWith('FAIL') || /rows match/.test(l)).join('\n') || out.slice(0, 400));
});

test('F-0c: without the Accountant\'s kit (a fresh clone, CI), F-0 and F-0b skip and say why; they never fail for it', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'invest-no-kit-'));
  const env = { ...process.env, INVEST_ACCT_KIT_DIR: empty }; delete env.NODE_TEST_CONTEXT; // the runner sets it for its children; it would change how this child reports
  try {
    let out = ''; let code = 0;
    try { out = execFileSync(process.execPath, ['--test', '--test-reporter=tap', '--test-name-pattern=^F-0b?: ', fileURLToPath(import.meta.url)], { encoding: 'utf8', env }); } catch (e) { out = String(e.stdout || '') + String(e.stderr || ''); code = e.status ?? 1; }
    assert.equal(code, 0, out.slice(0, 600));
    for (const id of ['F-0', 'F-0b']) assert.match(out, new RegExp('^ok \\d+ - ' + id + ': .*# SKIP the Accountant\'s kit \\S+ is not in this copy: .*kept out of git', 'm'), id + ' skipped with its reason:\n' + out.slice(0, 600));
  } finally { fs.rmSync(empty, { recursive: true, force: true }); }
});

test('F-today (Accountant\'s F-8): A: ≈ Today counts only markets that traded today (SGT); B: ≈ unrealised = ≈ value - ≈ cost; each block figure converted once, exactly', () => {
  const at = (s) => Date.parse(s + '+08:00');
  // A: inToday(cal, market, now, dayDate)
  assert.equal(F.inToday(CAL, 'US', at('2026-12-24T15:30:00'), '2026-12-23'), true, 'the US Wed 23 Dec session ends Thu 05:00 SGT: it counts on Thu');
  assert.equal(F.inToday(CAL, 'US', at('2026-12-25T15:30:00'), '2026-12-23'), false, 'Fri 25 Dec: the latest US session is Thu 24 Dec, so a Wed price is out');
  assert.equal(F.inToday(CAL, 'US', at('2026-12-25T15:30:00'), '2026-12-24'), true, 'the US Thu 24 Dec half day ends 13:00 New York = Fri 02:00 SGT: it counts on Fri');
  assert.equal(F.inToday(CAL, 'SG', at('2026-12-24T15:30:00'), '2026-12-24'), true, 'SG\'s Thu 24 Dec session counts the same day');
  for (const d of ['2026-12-25T15:30:00', '2026-12-26T12:00:00', '2026-12-27T12:00:00']) assert.equal(F.inToday(CAL, 'SG', at(d), '2026-12-24'), false, 'SG\'s Thu change does not show again on ' + d);
  assert.equal(F.inToday(CAL, 'SG', at('2026-12-28T09:05:00'), '2026-12-24'), false, 'Mon 28 Dec 09:05: SG is open but the price is still Thursday\'s');
  assert.equal(F.inToday(CAL, 'SG', at('2026-12-28T09:05:00'), '2026-12-28'), true, 'open, with today\'s price');
  assert.equal(F.inToday(CAL, 'CRYPTO', at('2026-12-27T12:00:00'), '2026-12-27'), true, 'crypto: since 08:00 SGT, every day');
  assert.equal(F.inToday(CAL, 'GOLD', at('2026-12-25T15:30:00'), '2026-12-25'), false, 'gold on its CME closed day (M1b): a price stamped 25 Dec is no change of today\'s');
  assert.deepEqual([F.inToday(CAL, 'MY', at('2026-12-24T15:30:00'), null), F.inToday(CAL, 'ZZ', at('2026-12-24T15:30:00'), '2026-12-24')], [false, false], 'no day date, or an unknown market: out');
  // B and A together. SG S$1,000.00 (cost 900.00; day +10.00 of 990.00; today) + MY RM 1,000.00 at 0.3000 (cost RM 1,100.00; not today)
  //   + US US$100.01 at 1.3000 (cost US$99.99; day +0.01 of 100.00; today) + EUR (no rate: in no figure, listed)
  const FXR = [{ market: 'FX', symbol: 'USDSGD', price: '1.3000' }, { market: 'FX', symbol: 'MYRSGD', price: '0.3000' }];
  const x = F.approx([
    { market: 'SG', currency: 'SGD', value: 100000, cost: 90000, dayChange: 1000, prevValue: 99000, inToday: true },
    { market: 'MY', currency: 'MYR', value: 100000, cost: 110000, dayChange: -1000, prevValue: 101000, inToday: false },
    { market: 'US', currency: 'USD', value: 10001, cost: 9999, dayChange: 1, prevValue: 10000, inToday: true },
    { market: 'XX', currency: 'EUR', value: 5000, cost: 4000, dayChange: 100, prevValue: 4900, inToday: true }], FXR, 'SGD');
  // ≈ value 1,000.00 + 300.00 + 130.01 (130.013) = 1,430.01; ≈ cost 900.00 + 330.00 + 129.99 (129.987) = 1,359.99; ≈ unrealised +70.02
  assert.deepEqual([x.total, x.cost, x.pnl, F.fmtPct(x.pnlPct)], [143001, 135999, 7002, '+5.15%'], '70.02 / 1,359.99 = 5.1486%');
  assert.notEqual(x.pnl, 10000 + -3000 + 3, 'derived, never each PnL converted on its own (US$0.02 x 1.3 = 0.026 -> 0.03 would give +70.03)');
  // ≈ Today: SG +10.00 and US +0.01 x 1.3 = 0.013 -> 0.01 (MY not today; EUR no rate) = +10.01 of 990.00 + 130.00 = 1,120.00
  assert.deepEqual([x.day, x.dayBase, F.fmtPct(x.dayReturn), x.todayCount], [1001, 112000, '+0.89%', 2], '10.01 / 1,120.00 = 0.894%');
  assert.deepEqual([x.missing.map((m) => m.currency), x.label], [['EUR'], "at today's rates; currency moves not included"]);
  const none = F.approx([{ market: 'US', currency: 'USD', value: 100, cost: 90, dayChange: 5, prevValue: 95, inToday: false }], FXR, 'SGD');
  assert.deepEqual([none.day, none.dayBase, none.dayReturn, none.todayCount], [null, null, null, 0], 'nothing traded today: "—", never S$0.00');
  // an exact half: US$ day -453,793.75 x 1.3336 = S$-605,179.345 -> -605,179.35 (half away from zero)
  assert.equal(F.approx([{ market: 'US', currency: 'USD', value: 100, cost: 100, dayChange: -45379375, prevValue: 45379475, inToday: true }], [{ market: 'FX', symbol: 'USDSGD', price: '1.3336' }], 'SGD').day, -60517935);
  // the page's blocks carry inToday from the data layer: Thu 24 Dec 15:30 SGT, an SG price of Thu 12:16
  const box = { InvestFigures: F }; box.self = box; vm.createContext(box);   // as in the browser: window.InvestFigures, then invest-data.js
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'invest-data.js'), 'utf8'), box);
  const InvestData = box.InvestData;
  const c = InvestData.compute(CAL, { holdings: [H('D05', 'SG', 'SGD', '100', '38.00'), H('AAPL', 'US', 'USD', '10', '200.00')],
    prices: [{ market: 'SG', symbol: 'D05', price: '44.50', prev_close: '44.20', currency: 'SGD', unit: 'unit', as_of: '2026-12-24T04:16:00Z', delayed_by: 0, status: 'ok' },
      { market: 'US', symbol: 'AAPL', price: '250.00', prev_close: '247.50', currency: 'USD', unit: 'unit', as_of: '2026-12-23T21:00:00Z', delayed_by: 0, status: 'ok' }, ...FXR] }, at('2026-12-24T15:30:00'));
  // SG 100 x 0.30 = +30.00 of 4,420.00; US 10 x 2.50 = US$25.00 x 1.3 = 32.50 of 2,475.00 x 1.3 = 3,217.50 -> +62.50 of 7,637.50 = +0.82%
  assert.deepEqual([Array.from(c.blocks, (b) => b.inToday), c.cross.day, c.cross.dayBase, F.fmtPct(c.cross.dayReturn)], [[true, true], 6250, 763750, '+0.82%']);
});

test('F-sizer-safe (code review should-fix b): riskSize returns { error } and never throws; a rate of 0 is no rate (sizer and ≈ totals); a tiny 1R as a number still sizes', () => {
  const base = { account: '10000', accountCur: 'USD', riskPct: 1, perUnit: '1', quoteCur: 'USD', step: '1' };
  assert.deepEqual(F.riskSize({ ...base, riskPct: '1e0' }), { error: 'risk' }, 'exponent text for the risk %');
  assert.deepEqual(F.riskSize({ ...base, accountCur: 'SGD', rates: [{ market: 'FX', symbol: 'USDSGD', price: '0' }] }), { error: 'no rate', pair: 'USDSGD' }, 'USDSGD priced 0');
  assert.deepEqual(F.riskSize({ ...base, accountCur: 'SGD', rates: [{ market: 'FX', symbol: 'SGDUSD', price: '0' }] }), { error: 'no rate', pair: 'USDSGD' }, 'SGDUSD priced 0');
  assert.equal(F.riskSize({ ...base, accountCur: 'MYR', quoteCur: 'USD', rates: [{ market: 'FX', symbol: 'MYRSGD', price: '0' }, { market: 'FX', symbol: 'USDSGD', price: '1.3' }] }).error, 'no rate', 'MYRSGD priced 0');
  const ax = F.approx([{ market: 'US', currency: 'USD', value: 10000, cost: 5000 }], [{ market: 'FX', symbol: 'USDSGD', price: '0' }], 'SGD');
  assert.deepEqual([ax.total, ax.missing.length], [0, 1], '≈ totals: a 0 rate leaves the block out (no rate), never 0 or a divide by zero');
  const ai = F.approx([{ market: 'US', currency: 'USD', value: 10000, cost: 5000 }], [{ market: 'FX', symbol: 'SGDUSD', price: '0' }], 'SGD');
  assert.deepEqual([ai.total, ai.missing.length], [0, 1], 'the inverse pair priced 0: no rate either');
  // the sheet passes 1R as a number (invest-signals.js): 5e-7 is read exactly, where the text "5e-7" is refused
  const tiny = { account: '1000', accountCur: 'USD', riskPct: 1, quoteCur: 'USD', step: '1' };
  assert.equal(F.riskSize({ ...tiny, perUnit: 5e-7 }).size, '20000000', '1% of 1,000 = 10; 10 / 0.0000005 = 20,000,000 units');
  assert.deepEqual(F.riskSize({ ...tiny, perUnit: String(5e-7) }), { error: 'risk' }, 'String(5e-7) is "5e-7": the old call made it "No stop distance"');
});

test('F-sizer (Accountant\'s F-9): riskSize in the account\'s own currency (S$, US$, RM) at the shown rates, exact; no currency or no rate: no size, never US$', () => {
  const FXR = [{ market: 'FX', symbol: 'USDSGD', price: '1.3000' }, { market: 'FX', symbol: 'MYRSGD', price: '0.3000' }];
  const z = (o) => F.riskSize({ riskPct: 1, perUnit: '80', quoteCur: 'USD', step: '0.0001', rates: FXR, ...o });
  const pick = (r) => [r.budget, r.budgetQuote, r.size, r.loss, r.lossAcct];
  // S1: S$10,000.00 x 1% = S$100.00 = US$76.92 (÷ 1.3); 76.923.. / 80 = 0.96153.. -> 0.9615 ETH; loss 0.9615 x 80 = US$76.92 = S$100.00 (99.996)
  assert.deepEqual(pick(z({ account: '10,000.00', accountCur: 'SGD' })), [10000, 7692, '0.9615', 7692, 10000]);
  // S2: RM100,000 x 1% = RM1,000.00 x 0.3 / 1.3 = US$230.77; / 80 = 2.8846 ETH (read as US$ before this: 12.5000); loss US$230.77 = RM 999.99
  assert.deepEqual(pick(z({ account: '100000', accountCur: 'MYR' })), [100000, 23077, '2.8846', 23077, 99999]);
  // S3: shared by 2 same-day coin signals: RM500.00 each -> 1.4423 ETH
  const s3 = z({ account: '100000', accountCur: 'MYR', share: 2 });
  assert.deepEqual(pick(s3).concat(s3.each), [50000, 11538, '1.4423', 11538, 50000, '0.50']);
  // S4: US$10,000 as before: 1.2500 ETH; the same currency needs no rate at all
  assert.deepEqual(pick(z({ account: '10000', accountCur: 'USD' })), [10000, 10000, '1.2500', 10000, 10000]);
  assert.deepEqual(pick(z({ account: '10000', accountCur: 'USD', rates: [] })), [10000, 10000, '1.2500', 10000, 10000]);
  // S5: a number stored before the currency was asked; RM with no MYRSGD rate; S$ with no USDSGD rate: no size, and which rate
  assert.deepEqual(z({ account: '100000', accountCur: null }), { error: 'currency' });
  assert.deepEqual(z({ account: '100000', accountCur: 'MYR', rates: [FXR[0]] }), { error: 'no rate', pair: 'MYRSGD' });
  assert.deepEqual(z({ account: '100000', accountCur: 'SGD', rates: [FXR[1]] }), { error: 'no rate', pair: 'USDSGD' });
  // risk_pct over 2 is capped at 2 (the database allows 5); none -> 1%; 0.5 stays 0.5
  assert.deepEqual([z({ account: '10000', accountCur: 'USD', riskPct: 5 }).budget, z({ account: '10000', accountCur: 'USD', riskPct: undefined }).budget, z({ account: '10000', accountCur: 'USD', riskPct: 0.5 }).pct], [20000, 10000, '0.5']);
  // an inverse pair: SGDUSD 0.8 -> US$1 = S$1.25; S$1,000 x 1% = S$10.00 = US$8.00; 1R 1, whole units: 8; loss US$8.00 = S$10.00
  assert.deepEqual(pick(F.riskSize({ account: '1000', accountCur: 'SGD', riskPct: 1, perUnit: '1', quoteCur: 'USD', step: '1', rates: [{ market: 'FX', symbol: 'SGDUSD', price: '0.8' }] })), [1000, 800, '8', 800, 1000]);
  assert.deepEqual(['abc', '0', '-5', ''].map((a) => z({ account: a, accountCur: 'USD' }).error), ['account', 'account', 'account', 'account'], 'not an amount: no size');
  assert.equal(z({ account: '100', accountCur: 'USD', perUnit: '0' }).error, 'risk');
  // the plan's 1R as exact text: ETH 176.03 - 172.70 = 3.33; 100.00 / 3.33 = 30.03003 -> 30.0300; loss 99.9999 -> US$100.00
  assert.deepEqual(pick(z({ account: '10000', accountCur: 'USD', perUnit: '3.33' })), [10000, 10000, '30.0300', 10000, 10000]);
});

// seeded random tests for 1.2.0: sfc32 seeded by splitmix32 from one number; the seed is printed, and SEED=n replays it
const SEED12 = Number(process.env.SEED || 20261226) >>> 0;
function seeded(seed) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x9e3779b9) | 0; let z = s; z = Math.imul(z ^ (z >>> 16), 0x85ebca6b); z = Math.imul(z ^ (z >>> 13), 0xc2b2ae35); return (z ^ (z >>> 16)) >>> 0; };
  const r = sfc32(next(), next(), next(), next()); for (let i = 0; i < 12; i++) r();
  return r;
}
const halfAway = (num, den) => { const q = num / den, rem = num % den, a = rem < 0n ? -rem : rem; return a * 2n >= den ? q + (num < 0n ? -1n : 1n) : q; };

test(`F-rand-today: 100,000 random cross-market books (seed ${SEED12}; replay with SEED=n): ≈ unrealised = ≈ value - ≈ cost exactly; every block converted once and exactly (halves away from zero); ≈ Today only from today's blocks, null when none`, () => {
  console.log(`# F-rand-today seed ${SEED12}`);
  const rnd = seeded(SEED12), int = (n) => Math.floor(rnd() * n), CUR = ['SGD', 'USD', 'MYR', 'EUR'];
  const conv = (c, r4) => Number(halfAway(BigInt(c) * BigInt(r4), 10000n));   // cents x rate (4 dp as an integer), in BigInt
  let books = 0, halves = 0, withToday = 0, noToday = 0, missing = 0;
  for (; books < 100000; books++) {
    const usd = 10000 + int(10000), myr = 2000 + int(2000), R = { SGD: 10000, USD: usd, MYR: myr };
    const rates = [{ market: 'FX', symbol: 'USDSGD', price: (usd / 10000).toFixed(4) }, { market: 'FX', symbol: 'MYRSGD', price: (myr / 10000).toFixed(4) }];
    const blocks = [], n = 1 + int(6);
    for (let i = 0; i < n; i++) {
      const has = int(4) > 0;
      blocks.push({ market: 'M' + i, currency: CUR[int(8) === 0 ? 3 : int(3)], value: int(1e9), cost: int(1e9), dayChange: has ? int(2e7) - 1e7 : null, prevValue: has ? int(1e9) : null, inToday: int(2) === 0 });
    }
    const x = F.approx(blocks, rates, 'SGD');
    let total = 0, cost = 0, day = 0, base = 0, k = 0;
    for (const b of blocks) {
      if (!R[b.currency]) { missing++; continue; }
      for (const v of [b.value, b.cost, b.dayChange]) if (v != null && b.currency !== 'SGD' && (BigInt(v) * BigInt(R[b.currency])) % 10000n === (v < 0 ? -5000n : 5000n)) halves++;
      total += conv(b.value, R[b.currency]); cost += conv(b.cost, R[b.currency]);
      if (b.inToday && b.dayChange != null) { day += conv(b.dayChange, R[b.currency]); base += conv(b.prevValue, R[b.currency]); k++; }
    }
    assert.deepEqual([x.total, x.cost, x.pnl], [total, cost, total - cost], `book ${books} (seed ${SEED12}): value, cost, unrealised`);
    assert.equal(x.pnl, x.total - x.cost);
    assert.deepEqual(x.pnlPct, cost > 0 ? { num: total - cost, den: cost } : null);
    assert.deepEqual([x.day, x.dayBase, x.todayCount], k ? [day, base, k] : [null, null, 0], `book ${books} (seed ${SEED12}): today`);
    assert.deepEqual(x.dayReturn, k && base > 0 ? { num: day, den: base } : null);
    k ? withToday++ : noToday++;
  }
  assert.equal(books, 100000);
  assert.ok(halves > 50 && withToday > 1000 && noToday > 1000 && missing > 1000, `the edges were reached: ${halves} exact halves, ${withToday} books with today, ${noToday} without, ${missing} blocks with no rate (seed ${SEED12})`);
  console.log(`# ${halves} exact halves, ${withToday} books with a today figure, ${noToday} without, ${missing} blocks with no rate`);
});

test(`F-rand-split: 100,000 random US/SG/MY prices (seed ${SEED12}): R6 v3 by an independent integer check: left out exactly when 'suspect', or when there is a previous close and the move is split-like; the ratio is the nearest of 2/3 and 1/N (a tie to the larger); the same either way up; crypto and gold never left out; every counted value = round(shares x price)`, () => {
  console.log(`# F-rand-split seed ${SEED12}`);
  const rnd = seeded(SEED12 ^ 0x5a5a5a5a), int = (n) => Math.floor(rnd() * n), W = [[1, 2], [1, 3], [2, 3], [1, 4], [1, 5]];
  const cents = (c) => (c / 100).toFixed(2), MK = ['US', 'SG', 'MY'];
  const B = (x) => BigInt(x), abs = (x) => (x < 0n ? -x : x);
  // R6 v3 in whole numbers (prices in cents): m = lo / hi. Split-like: 100 lo <= 17 hi, or 100 |lo b - a hi| <= 3 b hi for a window a/b.
  // The ratio: of 2/3 and 1/N for N around hi/lo (rounded, +-1, N >= 2), the least |lo/hi - a/b| = |lo b - a hi| / (b hi); a tie to the larger a/b.
  const expect = (p, q) => {
    const lo = B(Math.min(p, q)), hi = B(Math.max(p, q));
    const like = 100n * lo <= 17n * hi || W.some(([a, b]) => 100n * abs(lo * B(b) - B(a) * hi) <= 3n * B(b) * hi);
    if (!like) return null;
    const n0 = Math.round(Number(hi) / Number(lo)), cand = [[2, 3]];
    for (const n of [n0 - 1, n0, n0 + 1]) if (n >= 2) cand.push([1, n]);
    let best = null;
    for (const [a, b] of cand) {
      if (!best) { best = [a, b]; continue; }
      const d1 = abs(lo * B(b) - B(a) * hi) * B(best[1]), d2 = abs(lo * B(best[1]) - B(best[0]) * hi) * B(b);   // both over b * best_b * hi
      if (d1 < d2 || (d1 === d2 && a * best[1] > best[0] * b)) best = [a, b];
    }
    return best[0] + '/' + best[1];
  };
  let split = 0, catchAll = 0, big = 0, ordinary = 0, noPrev = 0, suspect = 0, suspectNoPrev = 0;
  for (let i = 0; i < 100000; i++) {
    const q = 1 + int(99999), kind = int(100);
    let p;
    if (kind < 60) p = Math.max(1, Math.round(q * Math.exp((rnd() * 2 - 1) * Math.log(1000))));   // log-uniform, 1/1000 to 1000
    else if (kind < 85) { const [a, b] = W[int(5)], up = int(2) === 0, f = 1 + (int(81) - 40) / 1000; p = Math.max(1, Math.round((up ? q * b / a : q * a / b) * f)); }   // near a window
    else p = Math.max(1, Math.round(q * (0.7 + rnd() * 0.6)));   // an ordinary day
    const hasPrev = int(100) >= 12, sus = int(25) === 0, mk = MK[int(3)], shares = 1 + int(1000);
    const prevText = hasPrev ? cents(q) : (int(2) ? null : '');
    const l = F.line(H('X', mk, 'USD', String(shares), '1'), P(cents(p), prevText, 'USD', 'unit', sus ? { status: 'suspect' } : {}), CLOSED);
    const ratio = hasPrev ? expect(p, q) : null;
    if (hasPrev) assert.equal(F.splitRatio(cents(q), cents(p)), F.splitRatio(cents(p), cents(q)), `${p}/${q}: either way up`);
    if (hasPrev) assert.equal(F.splitRatio(cents(p), cents(q)), ratio, `${cents(p)} vs ${cents(q)}: the ratio (seed ${SEED12})`);
    if (ratio || sus) {
      assert.deepEqual([l.status, l.reason, l.flags.splitRatio, l.value, l.dayChg, l.cost], ['LEFT_OUT', 'split?', ratio, null, null, shares * 100], `${cents(p)} vs ${prevText} ${sus ? 'suspect' : ''} (seed ${SEED12})`);
      if (ratio) { split++; if (100 * Math.min(p, q) <= 17 * Math.max(p, q)) catchAll++; } else { suspect++; if (!hasPrev) suspectNoPrev++; }
    } else {
      const isBig = hasPrev && 5 * Math.abs(p - q) > q;
      assert.deepEqual([l.status, l.value, l.flags.bigMove, l.dayChg], ['OK', shares * p, isBig, hasPrev ? shares * (p - q) : null], `${cents(p)} vs ${prevText} (seed ${SEED12})`);
      if (!hasPrev) noPrev++; else isBig ? big++ : ordinary++;
    }
    for (const other of ['CRYPTO', 'GOLD']) {
      const c = F.line(H('C', other, 'USD', String(shares), '1'), P(cents(p), prevText, 'USD', 'unit', sus ? { status: 'suspect' } : {}), CLOSED);
      assert.deepEqual([c.status, c.value, c.flags.bigMove, c.flags.splitRatio], ['OK', shares * p, false, null], `${other}: never left out, never split (seed ${SEED12})`);
    }
  }
  assert.ok(split > 20000 && catchAll > 10000 && big > 5000 && ordinary > 5000 && noPrev > 5000 && suspect > 800 && suspectNoPrev > 300,
    `split-like ${split} (catch-all ${catchAll}), big ${big}, ordinary ${ordinary}, no previous close ${noPrev}, suspect ${suspect} (${suspectNoPrev} with no previous close) (seed ${SEED12})`);
  console.log(`# split-like ${split} (catch-all ${catchAll}), suspect ${suspect} (no previous close ${suspectNoPrev}), big moves counted ${big}, ordinary ${ordinary}, no previous close counted ${noPrev}`);
});

test(`F-rand-sizer: 100,000 random sizer cases (seed ${SEED12}): never over the budget, never a step short of it (exact integers), the right currency conversion, and US$ to US$ equals the old US$-only size`, () => {
  console.log(`# F-rand-sizer seed ${SEED12}`);
  const S = require(path.join(ROOT, 'assets', 'invest-signals.js'));
  const rnd = seeded(SEED12 ^ 0x3c3c3c3c), int = (n) => Math.floor(rnd() * n);
  const CUR = ['SGD', 'USD', 'MYR'], SYM = ['BTC', 'ETH', 'BNB', 'LTC', 'SOL', 'XRP', 'ADA', 'DOGE'], PCT = [25, 50, 100, 150, 200, 300];
  const pow = (k) => 10n ** BigInt(k);
  let n = 0, usdSame = 0, usdDiff = 0, overBudget = 0, notMax = 0;
  for (; n < 100000; n++) {
    const A = 1 + int(1e9), acctText = (A / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, int(2) ? ',' : ''), cur = CUR[int(3)];
    const P100 = PCT[int(6)], share = 1 + int(3), pd = 2 + int(3), PER = 1 + int(10 ** (pd + 3)), perText = (PER / 10 ** pd).toFixed(pd);
    const sym = SYM[int(8)], step = S.stepOf(sym), stepText = String(step), sd = (stepText.split('.')[1] || '').length, ST = BigInt(Math.round(step * 10 ** sd));
    const usd = 10000 + int(10000), myr = 2000 + int(2000), R = { SGD: 10000n, USD: BigInt(usd), MYR: BigInt(myr) };
    const rates = [{ market: 'FX', symbol: 'USDSGD', price: (usd / 10000).toFixed(4) }, { market: 'FX', symbol: 'MYRSGD', price: (myr / 10000).toFixed(4) }];
    const r = F.riskSize({ account: acctText, accountCur: cur, riskPct: P100 / 100, share, perUnit: perText, quoteCur: 'USD', step: stepText, rates });
    assert.ok(!r.error, JSON.stringify(r));
    const P = BigInt(Math.min(P100, 200)), Sh = BigInt(share), RA = cur === 'USD' ? R.USD : R[cur], RQ = R.USD;
    // budget in US$ = A/100 x P/100 / (100 x share) x RA / RQ;  size = Z / 10^sd;  1R = PER / 10^pd
    const Z = BigInt(r.size.replace('.', '')), lhs = (z) => z * BigInt(PER) * pow(6) * Sh * RQ, rhs = BigInt(A) * P * RA * pow(sd + pd);
    if (lhs(Z) > rhs) overBudget++;
    if (lhs(Z + ST) <= rhs) notMax++;
    assert.equal(Z % ST, 0n, 'a whole number of steps');
    assert.equal(r.budget, Number(halfAway(BigInt(A) * P, 10000n * Sh)), 'the budget in the account currency, cents');
    assert.equal(r.loss, Number(halfAway(Z * BigInt(PER) * 100n, pow(sd + pd))), 'the loss at the stop, cents');
    if (cur === 'USD') {
      const old = S.sizeFor(Number(acctText.replace(/,/g, '')), P100 / 100, Number(perText), sym, share);
      old && old.size === r.size ? usdSame++ : usdDiff++;
    }
  }
  assert.deepEqual([overBudget, notMax], [0, 0], `seed ${SEED12}: over the budget ${overBudget}, a step short ${notMax}`);
  assert.equal(usdDiff, 0, `US$ to US$: ${usdDiff} sizes differ from the old US$-only sizer (seed ${SEED12})`);
  console.log(`# ${n} cases: over budget ${overBudget}, a step short ${notMax}; US$ to US$ the same as before ${usdSame}, different ${usdDiff}`);
});

test('DF-5 (data fix 5): DELAYED counts from the later of the price\'s time and the open or reopen, the delay once in the limit; a quiet name in a fresh market says "no trade since", never DELAYED', () => {
  // fetched: when the job last fetched the row; run: the market's latest run (default: both 10:58, the row fetched this run)
  const ctx = (now, as_of, newest, delay = 10, fetched = '2026-12-15T10:58:00+08:00', run = '2026-12-15T10:58:00+08:00') => F.lineCtx(CAL, 'SG', Date.parse(now), { as_of, delayed_by: delay, fetched_at: fetched }, newest ? Date.parse(newest) : 0, run ? Date.parse(run) : 0);
  // SG opens 09:00; yesterday's 17:16 close is the last trade before the open, not a late feed: 09:00 + delay 10 + 20 = 09:30
  assert.equal(F.isDelayed(ctx('2026-12-15T09:30:00+08:00', '2026-12-14T17:16:00+08:00')), false, '09:30: the limit itself');
  assert.equal(F.isDelayed(ctx('2026-12-15T09:31:00+08:00', '2026-12-14T17:16:00+08:00')), true, '09:31: delayed (the Accountant\'s SG row)');
  // 13:00 reopen after lunch: an 11:58 price at 13:30 is not late; at 13:31 it is
  assert.equal(F.isDelayed(ctx('2026-12-15T13:30:00+08:00', '2026-12-15T11:58:00+08:00')), false, 'after the 13:00 reopen');
  assert.equal(F.isDelayed(ctx('2026-12-15T13:31:00+08:00', '2026-12-15T11:58:00+08:00')), true);
  // live MY (Yahoo, delay 15) after the 14:30 reopen: DELAYED from 15:06 (the Accountant's row)
  const my = (t) => F.lineCtx(CAL, 'MY', Date.parse(`2026-12-15T${t}:00+08:00`), { as_of: '2026-12-15T12:28:00+08:00', delayed_by: 15 });
  assert.deepEqual([F.isDelayed(my('15:05')), F.isDelayed(my('15:06'))], [false, true], 'MY delay 15: 35 min after 14:30 is the limit');
  // a name with no trade since 09:30 while the market's newest price is 10:55: quiet, not DELAYED
  const q = ctx('2026-12-15T11:00:00+08:00', '2026-12-15T09:30:00+08:00', '2026-12-15T10:55:00+08:00');
  assert.deepEqual([F.isDelayed(q), F.isQuiet(q)], [false, true], 'quiet: no trade since 09:30');
  // the whole market old (the feed is late): DELAYED, not quiet
  const late = ctx('2026-12-15T11:00:00+08:00', '2026-12-15T09:30:00+08:00', '2026-12-15T09:40:00+08:00');
  assert.deepEqual([F.isDelayed(late), F.isQuiet(late)], [true, false], 'a late feed is DELAYED');
  // CR 2026-12-30 M1: a row the latest run did not fetch (the 25-a-run trim, or its code failed) is DELAYED, never "no trade since"
  const skipped = ctx('2026-12-15T11:00:00+08:00', '2026-12-15T10:15:00+08:00', '2026-12-15T10:48:00+08:00', 10, '2026-12-15T10:28:00+08:00', '2026-12-15T10:58:00+08:00');
  assert.deepEqual([F.isDelayed(skipped), F.isQuiet(skipped)], [true, false], 'skipped by the trim: last fetched 10:28, the run at 10:58');
  const unknown = ctx('2026-12-15T11:00:00+08:00', '2026-12-15T09:45:00+08:00', '2026-12-15T10:48:00+08:00', 10, null, '2026-12-15T10:58:00+08:00');
  assert.deepEqual([F.isDelayed(unknown), F.isQuiet(unknown)], [true, false], 'no fetched_at: DELAYED');
  const sameRun = ctx('2026-12-15T11:00:00+08:00', '2026-12-15T10:15:00+08:00', '2026-12-15T10:48:00+08:00', 10, '2026-12-15T10:56:30+08:00', '2026-12-15T10:58:00+08:00');
  assert.deepEqual([F.isDelayed(sameRun), F.isQuiet(sameRun)], [false, true], 'fetched in the same run (90 s earlier), no trade since 10:15: quiet');
  // closed markets and crypto are never either
  const cl = F.lineCtx(CAL, 'SG', Date.parse('2026-12-15T20:00:00+08:00'), { as_of: '2026-12-15T17:16:00+08:00', delayed_by: 10 }, Date.parse('2026-12-15T17:16:00+08:00'));
  assert.deepEqual([F.isDelayed(cl), F.isQuiet(cl), cl.reopen], [false, false, 0]);
});

test('DF-6 (data fix 6): Yahoo\'s delay and words per market: SG 10 min "~10 min", MY 15 min "~15 min"; other sources keep their own', () => {
  const y = CAL.sources.SRC_YAHOO;
  assert.deepEqual([F.srcDelayMin(y, 'SG'), F.srcDelayMin(y, 'MY'), F.srcLabel(y, 'SG'), F.srcLabel(y, 'MY')], [10, 15, 'Yahoo · ~10 min delay · unofficial', 'Yahoo · ~15 min delay · unofficial']);
  assert.deepEqual([F.srcDelayMin(CAL.sources.SRC_US, 'US'), F.srcLabel(CAL.sources.SRC_US, 'US')], [15, 'Finnhub']);
  assert.ok(!/15–20/.test(JSON.stringify(CAL.sources)), 'no "~15–20 min" left in the sources');
});

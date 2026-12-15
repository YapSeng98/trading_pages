// The figure module (assets/invest-figures.js): the Accountant's book, the edge cases and 100,000 seeded random books.
//   node --test scripts/invest/test/figures.test.mjs
// Made-up holdings and prices only. Every expected figure is worked by hand in the comment beside it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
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

test('F-0: the Accountant\'s book passes on this module (every HAND figure)', () => {
  const book = path.join(ROOT, '.claude', 'team', 'qa', 'acct-kit', 'invest-office-book.mjs');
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

test('F-5: the >20% "check holding" rule: stocks only, strictly over 20%', () => {
  const at = (market, price, prev) => F.line(H('X', market, 'USD', '100', '1'), P(price, prev, 'USD'), CLOSED);
  assert.equal(at('US', '12.00', '10.00').status, 'OK', 'exactly +20% is kept');
  assert.equal(at('US', '8.00', '10.00').status, 'OK', 'exactly -20% is kept');
  assert.equal(at('US', '12.01', '10.00').reason, 'check holding', '+20.1%');
  assert.equal(at('SG', '7.99', '10.00').reason, 'check holding', '-20.1%');
  assert.equal(at('MY', '5.18', '10.30').reason, 'check holding', 'the book\'s bonus issue');
  assert.equal(at('CRYPTO', '5.00', '10.00').status, 'OK', 'crypto can move 50% in a day: not held out');
  assert.equal(at('US', '5.00', null).status, 'OK', 'no previous close: nothing to compare');
  const held = at('US', '20.00', '10.00');
  assert.deepEqual([held.value, held.dayChg, held.cost], [null, null, 10000], 'no false PnL, no day change; the cost is reported');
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
  const c = F.lineCtx(CAL, 'MY', Date.parse('2026-12-10T15:30:00+08:00'), { as_of: '2026-12-10T12:30:00+08:00', delayed_by: 20 });
  assert.deepEqual([c.state, c.delayMin, F.isDelayed(c)], ['OPEN', 20, true], 'the book\'s MY4 case, from the calendar');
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
  assert.equal(F.VERSION, '1.1.0', 'the rule change is in the version the snapshots store');
  const same = F.block([a, F.line(H('X', 'MY', 'MYR', '10', '1'), P('2', '1.90', 'MYR', 'unit', { price_date: '2026-12-10' }), CLOSED)], { oneDay: true });
  assert.deepEqual([same.dayChange, same.dayOthers.length], [5100, 0], 'one date: everything counts (+50.00 + 10 x 0.10)');
});

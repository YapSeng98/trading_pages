// S7 (design §3.4): a source down for hours or days. The feed state per held market and its line, measured from the
// later of the newest price and the market's last (re)open taken from the calendar (data/invest-markets.json). Pure
// functions on made-up rows; the page shows the lines under its top bar (invest-app.js drawBanner).
//   node --test scripts/invest/test/feed.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const require = createRequire(import.meta.url);
const Feed = require(path.join(ROOT, 'assets', 'invest-feed.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const T = (s) => Date.parse(s);
const row = (market, symbol, asOf, source = 'SRC_YAHOO') => ({ market, symbol, price: '1', as_of: new Date(T(asOf)).toISOString(), source, delayed_by: 20 });
const SG_MON_CLOSE = row('SG', 'ES3', '2026-12-14T17:16:00+08:00');   // Monday's last price
const at = (market, prices, when) => Feed.state(CAL, market, prices, T(when)).state;

test('S7-1 SG at the open: measured from 09:00, not from Monday\'s close: ok to 45 min, delayed to 60, stalled after (slow chain: 10 + 30 + 20; SG\'s Yahoo delay is 10 min, data fix 6)', () => {
  const p = [SG_MON_CLOSE];
  assert.equal(at('SG', p, '2026-12-15T09:30:00+08:00'), 'ok', 'half an hour after the open: no new price yet is normal');
  assert.equal(at('SG', p, '2026-12-15T09:45:00+08:00'), 'ok');
  assert.equal(at('SG', p, '2026-12-15T10:00:00+08:00'), 'delayed');
  assert.equal(at('SG', p, '2026-12-15T10:01:00+08:00'), 'stalled');
  assert.equal(at('SG', [...p, row('SG', 'C38U', '2026-12-15T09:55:00+08:00')], '2026-12-15T10:01:00+08:00'), 'ok', 'a held row priced counts too');
});

test('S7-2 SG in its lunch break and after the close is never "stalled"; 13:00 is a reopen', () => {
  const p = [row('SG', 'ES3', '2026-12-15T11:40:00+08:00')];
  assert.equal(at('SG', p, '2026-12-15T12:50:00+08:00'), 'closed');
  assert.equal(at('SG', p, '2026-12-15T13:30:00+08:00'), 'ok', 'measured from the 13:00 reopen');
  assert.equal(at('SG', p, '2026-12-15T14:11:00+08:00'), 'stalled');
  assert.equal(Feed.lastReopen(CAL, 'SG', T('2026-12-15T14:11:00+08:00')), T('2026-12-15T13:00:00+08:00'));
});

test("S7-3 gold's daily break: at 07:05 SGT (18:05 New York) a price from 05:59 is ok; the reopen comes from the calendar", () => {
  const p = [row('GOLD', 'XAU', '2026-12-15T05:59:00+08:00', 'SRC_GOLD')];
  assert.equal(at('GOLD', p, '2026-12-15T06:30:00+08:00'), 'closed', 'in the break');
  assert.equal(at('GOLD', p, '2026-12-15T07:05:00+08:00'), 'ok', 'not "stopped" every weekday at 07:00 SGT');
  assert.equal(Feed.lastReopen(CAL, 'GOLD', T('2026-12-15T07:05:00+08:00')), T('2026-12-15T07:00:00+08:00'));
  assert.equal(at('GOLD', p, '2026-12-15T07:51:00+08:00'), 'stalled', '0 + 30 + 20 = 50 min after the reopen');
  assert.equal(Feed.lastReopen(CAL, 'GOLD', T('2026-12-14T08:00:00+08:00')), T('2026-12-14T07:00:00+08:00'), 'Monday: the weekly open, Sun 18:00 New York');
});

test('S7-4 down: no price dated in the last completed session, once it settled (close + delay + 5 min) plus 1 hour', () => {
  const p = [SG_MON_CLOSE];
  assert.equal(at('SG', p, '2026-12-15T18:30:00+08:00'), 'closed', '17:16 + 15 min (SG delay 10 + 5) + 60 min = 18:31');
  assert.equal(at('SG', p, '2026-12-15T18:32:00+08:00'), 'down');
  assert.equal(at('SG', p, '2026-12-16T09:30:00+08:00'), 'down', 'the next morning, still no price for Tuesday');
  assert.equal(at('SG', [row('SG', 'ES3', '2026-12-15T17:10:00+08:00')], '2026-12-15T19:00:00+08:00'), 'closed', 'a price from that session: not down');
  assert.equal(at('SG', [row('SG', 'ES3', '2026-12-18T17:10:00+08:00')], '2026-12-19T12:00:00+08:00'), 'closed', 'a weekend after a priced Friday');
});

test('S7-5 crypto: its own time only; a market with no price at all gets no state and no line', () => {
  const p = [row('CRYPTO', 'BTC', '2026-12-15T10:00:00+08:00', 'SRC_CRYPTO')];
  assert.equal(at('CRYPTO', p, '2026-12-15T10:50:00+08:00'), 'delayed');
  assert.equal(at('CRYPTO', p, '2026-12-15T10:51:00+08:00'), 'stalled');
  assert.equal(at('MY', p, '2026-12-15T10:51:00+08:00'), 'none');
  assert.deepEqual(Feed.lines(CAL, ['MY'], p, [], T('2026-12-15T10:51:00+08:00')), []);
});

test('S7-6 FX: only "down", after 2 ECB days with no new rate; TARGET holidays (Christmas) are not ECB days', () => {
  const fx = (d) => [{ market: 'FX', symbol: 'USDSGD', price: '1.3', as_of: d + 'T14:00:00Z', source: 'SRC_FX' }];
  assert.equal(at('FX', fx('2026-12-24'), '2026-12-28T12:00:00+08:00'), 'ok', 'Thu 24 Dec, then 25 and 26 Dec and the weekend: not yet 2 ECB days');
  assert.equal(at('FX', fx('2026-12-24'), '2026-12-30T12:00:00+08:00'), 'down', 'Mon 28 and Tue 29 Dec came without a rate');
  assert.equal(at('FX', fx('2026-12-28'), '2026-12-30T12:00:00+08:00'), 'ok');
});

test('S7-7 the line: when prices stopped, the main source\'s reason and next try, the fallback, what the figures use; sources from the config', () => {
  assert.deepEqual(Feed.sourcesOf(CAL, 'SG'), ['SRC_YAHOO', 'SRC_SG']);
  assert.deepEqual(Feed.sourcesOf(CAL, 'MY'), ['SRC_YAHOO', 'SRC_MY']);
  assert.deepEqual(Feed.sourcesOf(CAL, 'US'), ['SRC_US']);
  const now = T('2026-12-15T10:20:00+08:00');
  const sync = [
    { source: 'SRC_YAHOO', last_ok_at: '2026-12-14T09:20:00Z', last_error: 'Yahoo: HTTP 429', last_error_at: '2026-12-15T01:35:00Z', backoff_until: '2026-12-15T02:45:00Z' },
    { source: 'SRC_SG', last_ok_at: null, last_error: 'no data 1: Marketstack not covered', last_error_at: '2026-12-14T09:40:00Z', backoff_until: null },
  ];
  const l = Feed.lines(CAL, ['SG', 'SG', 'CRYPTO'], [SG_MON_CLOSE, row('CRYPTO', 'BTC', '2026-12-15T10:19:00+08:00', 'SRC_CRYPTO')], sync, now);
  assert.equal(l.length, 1, 'one line for SG; crypto is fine');
  assert.equal(l[0].text, 'SG prices stopped at Mon 14 Dec 17:16 SGT · Yahoo not answering (HTTP 429) since Tue 15 Dec 09:35 · next try 10:45 · fallback: Marketstack (end of day) no data 1: Marketstack not covered · figures use those prices');
  const down = Feed.lines(CAL, ['SG'], [SG_MON_CLOSE], [], T('2026-12-15T19:00:00+08:00'));
  assert.equal(down[0].text, "SG prices down: no price for Tue 15 Dec's session · Yahoo: no status from the price job yet · fallback: Marketstack (end of day) not run yet · figures use the last prices");
});

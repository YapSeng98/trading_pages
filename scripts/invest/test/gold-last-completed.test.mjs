// P3 (signals deep review 2026-12-28, F3): the Strategist's STALE check for gold must step back over gold's closed days
// (data/invest-markets.json GOLD.closed, by trade date) as well as weekends. Before the fix, on the first gold session
// after a holiday (Mon 28 Dec 2026, Mon 4 Jan 2027, Mon 29 Mar 2027) it asked for a bar from the closed day, which is
// never stored (F.barDayOk is false there), and the brief said gold's last bar was STALE.
//   node --test scripts/invest/test/gold-last-completed.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const core = require(path.join(ROOT, 'scripts', 'invest', 'strategist-core.js'));
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const at = (sgt) => Date.parse(sgt + '+08:00');

test('P3: gold, the first session after a closed day asks for the trading day before it', () => {
  // gold rolls its trade date at 17:00 New York; at 10:00 SGT on these Mondays it trades on the Monday's date
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2026-12-28T10:00:00')), '2026-12-24', 'Fri 25 Dec is closed (Christmas): Thu 24 Dec');
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2027-01-04T10:00:00')), '2026-12-31', 'Fri 1 Jan is closed: Thu 31 Dec');
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2027-03-29T10:00:00')), '2027-03-25', 'Good Friday 26 Mar is closed: Thu 25 Mar');
});

test('P3: gold on ordinary days and weekends is unchanged', () => {
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2026-12-29T10:00:00')), '2026-12-28', 'Tuesday: Monday');
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2027-01-11T10:00:00')), '2027-01-08', 'an ordinary Monday: Friday');
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2026-12-26T10:00:00')), '2026-12-24', 'Saturday after a closed Friday: Thursday (was already right)');
  assert.equal(core.lastCompleted(CAL, 'GOLD', at('2027-01-02T10:00:00')), '2026-12-31', 'Saturday after New Year: Thursday (was already right)');
  // every day the answer is a day gold traded: never a closed day, never a weekend
  for (let t = at('2026-12-20T09:00:00'); t < at('2027-04-10T09:00:00'); t += 6 * 3600e3) {
    const d = core.lastCompleted(CAL, 'GOLD', t), wd = new Date(d + 'T12:00:00Z').getUTCDay();
    assert.ok(wd !== 0 && wd !== 6 && !CAL.markets.GOLD.closed[d], `${new Date(t).toISOString()} -> ${d}`);
  }
});

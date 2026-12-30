// Fix 9a (System Architect's design, review/fix-9a-chain-catchup-design.md, 2026-12-30; the threshold is the CEO's call: 15 min).
// A chain run can sit in GitHub's queue for a long time; its environment wait (inv-fast 5 min / inv-slow 15 min) then adds to a
// gap that is already long. The gate job runs first and skips the wait when ALL hold: it is a chain run (the workflow checks),
// SG, MY or US is OPEN, and the newest sync is at least 15 min old. Newest sync = the later of this run's created_at (next.sh
// dispatches it right after a sync) and the latest updated_at among the recent completed runs (success or failure), whatever
// order they were created in; taking the later errs toward waiting. Both times must be read: an unread one means wait (CR
// MUST-1). No spin: a skip needs a sync at least 15 min old, and each sync makes the next gate see a fresh one.
//   node chain-gate.js <this run's created_at> <newest completed run's updated_at>   → prints "wait=yes|no|<age min>|<open markets>"
'use strict';
const path = require('path'), fs = require('fs');
const THRESHOLD_MIN = 15;
const MARKETS = ['SG', 'MY', 'US'];

/** wait: 'yes' | 'no'. createdMs / lastDoneMs may be NaN (unknown); open: the markets OPEN now (LUNCH and CLOSED keep the wait). */
function decide({ nowMs, createdMs, lastDoneMs, open, thresholdMin = THRESHOLD_MIN }) {
  if (![nowMs, createdMs, lastDoneMs].every(Number.isFinite) || !Array.isArray(open) || !open.length) return { wait: 'yes', ageMin: null };
  const ageMin = (nowMs - Math.max(createdMs, lastDoneMs)) / 60000;
  // rounded down for the notice, so a 14.97-min age that waits never reads "15 min old" (CR N1)
  return { wait: ageMin >= thresholdMin ? 'no' : 'yes', ageMin: Math.floor(ageMin * 10) / 10 };
}
function openMarkets(cal, F, nowMs) { return MARKETS.filter((m) => F.marketState(cal, m, nowMs).state === 'OPEN'); }

module.exports = { decide, openMarkets, THRESHOLD_MIN };

if (require.main === module) {
  let line = 'wait=yes|?|';
  try {
    const here = __dirname, nowMs = process.env.CHAIN_GATE_NOW ? Date.parse(process.env.CHAIN_GATE_NOW) : Date.now();
    const F = require(path.join(here, '../../assets/invest-figures.js'));
    const cal = JSON.parse(fs.readFileSync(path.join(here, '../../data/invest-markets.json'), 'utf8'));
    const open = openMarkets(cal, F, nowMs);
    const d = decide({ nowMs, createdMs: Date.parse(process.argv[2] || ''), lastDoneMs: Date.parse(process.argv[3] || ''), open });
    line = `wait=${d.wait}|${d.ageMin == null ? '?' : d.ageMin}|${open.join(',')}`;
  } catch (e) { /* no calendar, a broken module: wait */ }
  process.stdout.write(line + '\n');
}

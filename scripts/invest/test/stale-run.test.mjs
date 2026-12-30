// R1 (design §3.1): both chains (scripts/keep_going.sh for market.yml, scripts/invest/next.sh for invest-prices.yml) count a
// run as "already waiting or running" only when it started in the last hour (startedAt, or createdAt when that is missing
// or zero, on jq's own clock), and cancel the stuck ones: gh run cancel, then force-cancel, else a notice that says so.
// The scripts run for real under bash with a stand-in `gh` on PATH; the stand-in applies each --jq filter with the
// system's jq (GitHub's gh uses gojq: the filter uses only builtins both have). No network, nothing live.
//   node --test --test-concurrency=1 scripts/invest/test/stale-run.test.mjs
//   STALE_RUN_SCRIPTS=<folder holding keep_going.sh and invest/next.sh>   other copies (fail-first runs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIR = process.env.STALE_RUN_SCRIPTS ? path.resolve(process.env.STALE_RUN_SCRIPTS) : path.join(ROOT, 'scripts');
const HAVE_JQ = spawnSync('jq', ['--version']).status === 0;
const ME = 555;

// The stand-in gh: reads its world from FAKE_GH_STATE, writes each call to FAKE_GH_LOG (one JSON line).
const FAKE = `#!/usr/bin/env node
const fs = require('fs'), { spawnSync } = require('child_process');
const a = process.argv.slice(2), st = JSON.parse(fs.readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
fs.appendFileSync(process.env.FAKE_GH_LOG, JSON.stringify(a) + '\\n');
const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
const jq = (data) => { const q = opt('--jq'); if (!q) { process.stdout.write(JSON.stringify(data)); return 0; }
  const r = spawnSync('jq', ['-r', q], { input: JSON.stringify(data), encoding: 'utf8' }); process.stdout.write(r.stdout); process.stderr.write(r.stderr); return r.status; };
if (a[0] === 'run' && a[1] === 'list') { const w = opt('--workflow'); if (st.listFails && w === st.listFails) process.exit(1); process.exit(jq((st.runs[w] || []).slice(0, Number(opt('--limit')) || 30))); }
if (a[0] === 'run' && a[1] === 'cancel') process.exit(st.cancel === 'ok' ? 0 : 1);
if (a[0] === 'run' && a[1] === 'view') process.exit(st.after === 'unreadable' ? 1 : jq({ status: st.after || 'completed' }));   // the status after a cancel
if (a[0] === 'api' && a.includes('POST')) process.exit(st.force === 'ok' ? 0 : 1);
if (a[0] === 'api') process.exit(jq({ protection_rules: [{ type: 'wait_timer', wait_timer: 13 }] }));
if (a[0] === 'workflow' && a[1] === 'run') process.exit(0);
process.exit(2);
`;
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
function fixture(now) {
  const H = 3600e3, M = 60e3;
  return {
    stuck: { databaseId: 47900124726, status: 'queued', createdAt: iso(now - 19 * 24 * H), startedAt: iso(now - 19 * 24 * H) },  // the #2719 case
    oldNoStart: { databaseId: 101, status: 'queued', createdAt: iso(now - 3 * H), startedAt: null },
    waiting: { databaseId: 102, status: 'waiting', createdAt: iso(now - 10 * M), startedAt: iso(now - 10 * M) },                // in its wait timer
    rerun: { databaseId: 103, status: 'in_progress', createdAt: iso(now - 48 * H), startedAt: iso(now - 5 * M) },              // a re-run resets startedAt
    zeroStart: { databaseId: 104, status: 'queued', createdAt: iso(now - 20 * M), startedAt: '0001-01-01T00:00:00Z' },
    self: { databaseId: ME, status: 'in_progress', createdAt: iso(now - 2 * H), startedAt: iso(now - 2 * H) },
    done: { databaseId: 106, status: 'completed', createdAt: iso(now - 24 * H), startedAt: iso(now - 24 * H) },
  };
}
const CHAINS = [
  { name: 'keep_going.sh (market)', script: 'keep_going.sh', wf: 'market.yml', title: 'Keep going', waiting: 'Next run: one is already waiting or running', started: 'Next run: started', unread: 'Next run: the run list could not be read' },
  { name: 'next.sh (prices)', script: 'invest/next.sh', wf: 'invest-prices.yml', title: 'Next run', waiting: 'Not started: one is already waiting or running', started: 'Started; it waits', unread: 'Not started: the run list could not be read' },
];
function run(chain, runs, o = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stale-run-'));
  try {
    fs.mkdirSync(path.join(tmp, 'bin'));
    fs.writeFileSync(path.join(tmp, 'bin', 'gh'), FAKE, { mode: 0o755 });
    // a stand-in sleep: records the wait in the call log and returns at once (no fixed waits in the tests)
    fs.writeFileSync(path.join(tmp, 'bin', 'sleep'), `#!/bin/sh\nprintf '["sleep","%s"]\\n' "$1" >> "$FAKE_GH_LOG"\n`, { mode: 0o755 });
    const now = Date.now();
    const state = { runs: { [chain.wf]: runs, 'quotes.yml': [{ createdAt: iso(now) }], 'invest-strategist.yml': [{ createdAt: iso(now) }] }, cancel: o.cancel || 'ok', force: o.force || 'ok', after: o.after || 'completed', listFails: o.listFails ? chain.wf : null };
    fs.writeFileSync(path.join(tmp, 'state.json'), JSON.stringify(state));
    fs.writeFileSync(path.join(tmp, 'calls.log'), '');
    const r = spawnSync('bash', [path.join(DIR, chain.script)], { encoding: 'utf8', timeout: 30000,
      env: { ...process.env, PATH: path.join(tmp, 'bin') + path.delimiter + process.env.PATH, GITHUB_REPOSITORY: 'owner/repo-test', GITHUB_RUN_ID: String(ME), GH_TOKEN: 'test-only',
        FAKE_GH_STATE: path.join(tmp, 'state.json'), FAKE_GH_LOG: path.join(tmp, 'calls.log') } });
    const calls = fs.readFileSync(path.join(tmp, 'calls.log'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
    return { code: r.status, out: r.stdout, err: r.stderr, calls,
      cancelled: calls.filter((c) => c[0] === 'run' && c[1] === 'cancel').map((c) => Number(c[2])),
      forced: calls.filter((c) => c[0] === 'api' && c.includes('POST')).map((c) => Number(/runs\/(\d+)\/force-cancel/.exec(c.join(' '))?.[1])),
      viewed: calls.filter((c) => c[0] === 'run' && c[1] === 'view').map((c) => Number(c[2])),
      order: calls.map((c) => c[0] === 'sleep' ? 'sleep ' + c[1] : c[0] === 'run' ? c[1] : c[0] === 'api' && c.includes('POST') ? 'force-cancel' : c[0]),
      chained: calls.some((c) => c[0] === 'workflow' && c[1] === 'run' && c[2] === chain.wf) };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const notices = (r, chain) => r.out.split('\n').filter((l) => l.startsWith(`::notice title=${chain.title}::`)).map((l) => l.slice(`::notice title=${chain.title}::`.length));

for (const chain of CHAINS) {
  test(`R1-1 ${chain.name}: the 7 cases: a 19-day stuck run and an old run with no startedAt are stuck (cancelled, ignored); a waiting run, a re-run started 5 min ago and a zero startedAt created 20 min ago count; self and completed never`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, Object.values(f));
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.cancelled.sort(), [101, 47900124726], 'only the two stuck runs are cancelled');
    assert.ok(notices(r, chain).includes(`${chain.waiting} (3).`), notices(r, chain).join(' | '));
    assert.equal(r.chained, false, 'nothing new started while 3 recent runs wait or run');
    assert.ok(notices(r, chain).some((n) => n.startsWith(`Stuck run 47900124726 (started ${f.stuck.startedAt}) was over an hour old: cancelled.`)));
    assert.deepEqual(r.forced, [], 'a cancel that took (the run reads completed) needs no force-cancel');
    assert.ok(notices(r, chain).some((n) => n.startsWith(`Stuck run 101 (started ${f.oldNoStart.createdAt})`)), 'no startedAt: the time shown is createdAt');
  });
  test(`R1-2 ${chain.name}: only stuck runs left: they are cancelled and the chain starts again`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck, f.oldNoStart, f.self, f.done]);
    assert.equal(r.code, 0, r.err);
    assert.deepEqual(r.cancelled.sort(), [101, 47900124726]);
    assert.equal(r.chained, true, 'the next run is started: ' + notices(r, chain).join(' | '));
    assert.ok(notices(r, chain).some((n) => n.startsWith(chain.started)));
  });
  test(`R1-3 ${chain.name}: both cancels fail: the notice says so and how to cancel by hand; the stuck run is ignored; the job never fails`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck, f.self], { cancel: 'fail', force: 'fail' });
    assert.equal(r.code, 0);
    assert.deepEqual(r.forced, [47900124726], 'force-cancel tried after cancel failed');
    assert.ok(notices(r, chain).includes(`Stuck run 47900124726 (started ${f.stuck.startedAt}) could not be cancelled; it is ignored. Cancel it by hand: Actions → the run → Cancel workflow.`), notices(r, chain).join(' | '));
    assert.equal(r.chained, true, 'ignored: the chain still starts');
  });
  test(`R1-4 ${chain.name}: cancel refused, force-cancel accepted: said as requested (GitHub answers 202 to both)`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck], { cancel: 'fail', force: 'ok' });
    assert.deepEqual(r.forced, [47900124726]);
    assert.ok(notices(r, chain).some((n) => n === `Stuck run 47900124726 (started ${f.stuck.startedAt}) was over an hour old: force-cancel requested.`), notices(r, chain).join(' | '));
  });
  // CR should-fix (cr-multi-2026-12-28 §5): `gh run cancel` succeeds on GitHub's 202 Accepted even when the run stays stuck
  // (#2719), so "cancelled" is said only when a fresh read shows it completed; still listed → force-cancel is requested too
  test(`R1-6 ${chain.name}: a cancel GitHub accepts but the run is still queued: "cancel requested", then force-cancel`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck, f.self], { cancel: 'ok', after: 'queued', force: 'ok' });
    assert.equal(r.code, 0, r.err);
    assert.deepEqual([r.cancelled, r.viewed, r.forced], [[47900124726], [47900124726], [47900124726]], 'cancel, read again, force-cancel');
    assert.ok(notices(r, chain).includes(`Stuck run 47900124726 (started ${f.stuck.startedAt}) was over an hour old: cancel requested, but it is still queued; force-cancel requested.`), notices(r, chain).join(' | '));
    assert.ok(!notices(r, chain).some((n) => /: cancelled\.$/.test(n)), 'never "cancelled" while it is still listed');
  });
  test(`R1-7 ${chain.name}: still queued and force-cancel refused: said, with how to cancel by hand; the job never fails`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck], { cancel: 'ok', after: 'queued', force: 'fail' });
    assert.equal(r.code, 0);
    assert.ok(notices(r, chain).includes(`Stuck run 47900124726 (started ${f.stuck.startedAt}) was over an hour old: cancel requested, but it is still queued and force-cancel was refused; it is ignored. Cancel it by hand: Actions → the run → Cancel workflow.`), notices(r, chain).join(' | '));
  });
  test(`R1-8 ${chain.name}: the status can't be read after the cancel: not called cancelled; force-cancel requested`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck], { cancel: 'ok', after: 'unreadable', force: 'ok' });
    assert.deepEqual(r.forced, [47900124726]);
    assert.ok(notices(r, chain).includes(`Stuck run 47900124726 (started ${f.stuck.startedAt}) was over an hour old: cancel requested, but it is still of unknown status; force-cancel requested.`), notices(r, chain).join(' | '));
  });
  test(`R1-9 ${chain.name}: after a cancel GitHub accepts, it waits 8 s before reading the status again (GitHub cancels asynchronously)`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck], { after: 'completed' });
    assert.equal(r.code, 0, r.err);
    const i = r.order.indexOf('cancel');
    assert.deepEqual(r.order.slice(i, i + 3), ['cancel', 'sleep 8', 'view'], r.order.join(' > '));
    const n = run(chain, [f.stuck], { cancel: 'refused', force: 'ok' });
    assert.ok(!n.order.includes('sleep 8'), 'no wait when the cancel was refused: ' + n.order.join(' > '));
  });
  test(`R1-5 ${chain.name}: an unreadable run list: nothing cancelled or started, said plainly`, { skip: !HAVE_JQ && 'no jq on this computer' }, () => {
    const f = fixture(Date.now());
    const r = run(chain, [f.stuck], { listFails: true });
    assert.equal(r.code, 0);
    assert.deepEqual(r.cancelled, []);
    assert.equal(r.chained, false);
    assert.ok(notices(r, chain).some((n) => n.startsWith(chain.unread)), notices(r, chain).join(' | '));
  });
}

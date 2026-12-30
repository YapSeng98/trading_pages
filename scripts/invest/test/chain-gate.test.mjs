// Fix 9a: the price chain's gate (scripts/invest/chain-gate.sh + chain-gate.js; design review/fix-9a-chain-catchup-design.md, the
// threshold 15 min is the CEO's call). The script runs for real under bash with a stand-in `gh` on PATH (it applies each --jq
// filter with the system's jq), a fixed clock (CHAIN_GATE_NOW) and GITHUB_OUTPUT in a temp file. No network, nothing live.
//   node --test --test-concurrency=1 scripts/invest/test/chain-gate.test.mjs      CHAIN_GATE_DIR=<folder>  another copy
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIR = process.env.CHAIN_GATE_DIR ? path.resolve(process.env.CHAIN_GATE_DIR) : path.join(ROOT, 'scripts', 'invest');
const HAVE_JQ = spawnSync('jq', ['--version']).status === 0;
const ME = 1702;
const FAKE = `#!/usr/bin/env node
const fs = require('fs'), { spawnSync } = require('child_process');
const a = process.argv.slice(2), st = JSON.parse(fs.readFileSync(process.env.FAKE_GH_STATE, 'utf8'));
if (st.fail) process.exit(1);
const opt = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
// the calls the gate must make, exactly (CR N3): anything else is a wrong call
const okRun = a[0] === 'api' && a[1] === 'repos/owner/repo/actions/runs/${ME}' && opt('--jq') === '.created_at';
const okList = a[0] === 'run' && a[1] === 'list' && opt('--repo') === 'owner/repo' && opt('--workflow') === 'invest-prices.yml' && opt('--status') === 'completed'
  && /databaseId/.test(opt('--json') || '') && /conclusion/.test(opt('--json') || '') && /updatedAt/.test(opt('--json') || '');
if (!okRun && !okList) { process.stderr.write('stand-in gh: unexpected call ' + JSON.stringify(a)); process.exit(2); }
if (okRun && st.runFail) process.exit(1);
if (okList && st.listFail) process.exit(1);
const jq = (data) => { const q = opt('--jq'); if (!q) { process.stdout.write(JSON.stringify(data)); return 0; }
  const r = spawnSync('jq', ['-r', q], { input: JSON.stringify(data), encoding: 'utf8' }); process.stdout.write(r.stdout); return r.status; };
if (okRun) process.exit(st.bad ? (process.stdout.write('not json'), 0) : jq({ id: ${ME}, created_at: st.created }));
if (okList) process.exit(jq(st.done || []));
process.exit(2);
`;
const SGT = (hm, day = '2026-12-29') => `${day}T${hm.length === 5 ? hm + ':00' : hm}+08:00`;   // '14:08' or '14:08:37', Singapore time
const Z = (s) => new Date(s).toISOString().replace(/\.\d{3}Z$/, 'Z');
function gate({ now, created, done = [], fail = false, bad = false, noCal = false, runFail = false, listFail = false }) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'chain-gate-'));
  try {
    fs.mkdirSync(path.join(tmp, 'bin')); fs.writeFileSync(path.join(tmp, 'bin', 'gh'), FAKE, { mode: 0o755 });
    fs.writeFileSync(path.join(tmp, 'state.json'), JSON.stringify({ created: created && Z(created), done, fail, bad, runFail, listFail }));
    let dir = DIR;
    if (noCal) {   // a copy whose calendar can't be read
      dir = path.join(tmp, 'scripts', 'invest'); fs.mkdirSync(dir, { recursive: true });
      for (const f of ['chain-gate.sh', 'chain-gate.js']) fs.copyFileSync(path.join(DIR, f), path.join(dir, f));
    }
    const out = path.join(tmp, 'out.txt'); fs.writeFileSync(out, '');
    const r = spawnSync('bash', [path.join(dir, 'chain-gate.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${path.join(tmp, 'bin')}:${process.env.PATH}`, FAKE_GH_STATE: path.join(tmp, 'state.json'),
      GITHUB_REPOSITORY: 'owner/repo', GITHUB_RUN_ID: String(ME), GITHUB_OUTPUT: out, CHAIN_GATE_NOW: now, GH_TOKEN: 'test-only' } });
    return { code: r.status, wait: fs.readFileSync(out, 'utf8').trim(), log: r.stdout + r.stderr };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const run = (id, conclusion, updated) => ({ databaseId: id, conclusion, updatedAt: Z(updated) });

test('CG-1 (fail-before) 29 Dec #1702: created 13:24:00, started 14:08:37 SGT, last sync 13:23:54, slow chain, SG open: the wait is skipped', { skip: !HAVE_JQ && 'no jq' }, () => {
  const g = gate({ now: SGT('14:08:37'), created: SGT('13:24:00'), done: [run(1701, 'success', SGT('13:23:54'))] });
  assert.equal(g.wait, 'wait=no', g.log);
  assert.match(g.log, /::notice title=Chain gate::skipped the wait: newest sync 44\.6 min old \(SG(,MY)? open\)/);
  assert.equal(g.code, 0);
});
test('CG-2 created 09:00, the gate at 09:10: the newest sync is 10 min old, so it waits', { skip: !HAVE_JQ && 'no jq' }, () => {
  assert.equal(gate({ now: SGT('09:10'), created: SGT('09:00'), done: [run(1690, 'success', SGT('08:59:50'))] }).wait, 'wait=yes');
});
test('CG-2b the threshold: 14.9 min waits, 15.0 min skips', { skip: !HAVE_JQ && 'no jq' }, () => {
  const prev = [run(1690, 'success', SGT('09:44:50'))];
  const w = gate({ now: '2026-12-29T09:59:58+08:00', created: SGT('09:45'), done: prev });
  assert.equal(w.wait, 'wait=yes'); assert.match(w.log, /newest sync 14\.9 min old/, 'rounded down: never "15 min" while it waits (CR N1)');
  assert.equal(gate({ now: SGT('10:00'), created: SGT('09:45'), done: prev }).wait, 'wait=no');
});
test('CG-3 40 min old, but SG and MY are at lunch and US is closed (12:45 SGT): it waits', { skip: !HAVE_JQ && 'no jq' }, () => {
  const g = gate({ now: SGT('12:45'), created: SGT('12:05'), done: [run(1690, 'success', SGT('12:04:50'))] });
  assert.equal(g.wait, 'wait=yes', g.log);
});
test('CG-4 created 45 min ago, but a timer run finished 3 min ago: the newest sync is that one, so it waits', { skip: !HAVE_JQ && 'no jq' }, () => {
  assert.equal(gate({ now: SGT('14:09'), created: SGT('13:24'), done: [run(1703, 'success', SGT('14:06')), run(1701, 'success', SGT('13:23'))] }).wait, 'wait=yes');
});
test('CG-4b a cancelled run is not a sync; this run itself is never counted', { skip: !HAVE_JQ && 'no jq' }, () => {
  assert.equal(gate({ now: SGT('14:09'), created: SGT('13:24'), done: [run(1704, 'cancelled', SGT('14:06')), run(ME, 'success', SGT('14:07')), run(1701, 'failure', SGT('13:23'))] }).wait, 'wait=no');
});
test('CG-5 gh fails, gives no JSON, or the calendar is missing: it waits, and the step never fails', { skip: !HAVE_JQ && 'no jq' }, () => {
  for (const o of [{ fail: true }, { bad: true }, { noCal: true }]) {
    const g = gate({ now: SGT('14:08:37'), created: SGT('13:24'), ...o });
    assert.deepEqual([g.wait, g.code], ['wait=yes', 0], JSON.stringify(o) + ' ' + g.log);
  }
});
test('CG-5b (CR MUST-1) the run list can\'t be read (a timer run may have synced 3 min ago): it waits, never "45 min old"', { skip: !HAVE_JQ && 'no jq' }, () => {
  const g = gate({ now: SGT('14:09'), created: SGT('13:24'), done: [run(1703, 'success', SGT('14:06'))], listFail: true });
  assert.equal(g.wait, 'wait=yes', g.log);
  assert.ok(!/45(\.\d)? min old/.test(g.log), 'no false age: ' + g.log);
});
test('CG-5c (CR MUST-1) this run\'s own time can\'t be read: it waits', { skip: !HAVE_JQ && 'no jq' }, () => {
  assert.equal(gate({ now: SGT('14:08:37'), created: SGT('13:24'), done: [run(1701, 'success', SGT('13:23:54'))], runFail: true }).wait, 'wait=yes');
});
test('CG-5d the 10 newest finished runs were all cancelled (no sync known): it waits', { skip: !HAVE_JQ && 'no jq' }, () => {
  assert.equal(gate({ now: SGT('14:08:37'), created: SGT('13:24'), done: [run(1701, 'cancelled', SGT('13:23:54'))] }).wait, 'wait=yes');
});
test('CG-4c (CR S1) a run created earlier that sat in the queue and finished later is the newest sync, whatever the list order', { skip: !HAVE_JQ && 'no jq' }, () => {
  // chain run A (created later) finished 13:24:05 and is listed first; timer run T0, created earlier, finished 13:51
  const g = gate({ now: SGT('14:00'), created: SGT('13:24:10'), done: [run(1701, 'success', SGT('13:24:05')), run(1699, 'success', SGT('13:51'))] });
  assert.equal(g.wait, 'wait=yes', g.log);
  assert.match(g.log, /newest sync 9 min old|newest sync 9\.0 min old/);
});
test('CG-6 the fast chain while US is open (23:30 SGT), 30 min old: skipped', { skip: !HAVE_JQ && 'no jq' }, () => {
  const g = gate({ now: SGT('23:30'), created: SGT('23:00'), done: [run(1690, 'success', SGT('22:59:50'))] });
  assert.equal(g.wait, 'wait=no', g.log);
  assert.match(g.log, /\(US open\)/);
});
test('CG-7 no spin: the skipped run\'s own sync (done 14:09:40) makes the next gate, 2 min later, wait', { skip: !HAVE_JQ && 'no jq' }, () => {
  assert.equal(gate({ now: SGT('14:11:40'), created: SGT('14:09:41'), done: [run(1702, 'success', SGT('14:09:40'))] }).wait, 'wait=yes');
});
test('CG-8 decide() on its own: open markets, unknown times', () => {
  const { decide, THRESHOLD_MIN } = createRequire(import.meta.url)(path.join(DIR, 'chain-gate.js'));
  assert.equal(THRESHOLD_MIN, 15);
  const now = Date.parse(SGT('14:08:37'));
  assert.equal(decide({ nowMs: now, createdMs: Date.parse(SGT('13:24')), lastDoneMs: NaN, open: ['SG'] }).wait, 'yes', 'one time unknown: wait (CR MUST-1)');
  assert.equal(decide({ nowMs: now, createdMs: Date.parse(SGT('13:24')), lastDoneMs: Date.parse(SGT('13:23:54')), open: ['SG'] }).wait, 'no');
  assert.equal(decide({ nowMs: now, createdMs: NaN, lastDoneMs: NaN, open: ['SG'] }).wait, 'yes', 'no time known');
  assert.equal(decide({ nowMs: now, createdMs: Date.parse(SGT('13:24')), lastDoneMs: NaN, open: [] }).wait, 'yes', 'nothing open');
});

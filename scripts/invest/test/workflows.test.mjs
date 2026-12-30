// R2 (design §3.2): the 5 workflows run our scripts on Node 24 with actions pinned by commit (checkout v7.0.1,
// setup-node v7.2.0, both `using: node24`), grant nothing at the workflow level, and give each job only what it uses.
// Read as text (no YAML package here): jobs are the 2-space keys under `jobs:`, their permissions the block below.
//   node --test scripts/invest/test/workflows.test.mjs      WORKFLOWS_DIR=<folder>  other copies (fail-first runs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DIR = process.env.WORKFLOWS_DIR ? path.resolve(process.env.WORKFLOWS_DIR) : path.join(ROOT, '.github', 'workflows');
const FILES = ['invest-backfill.yml', 'invest-prices.yml', 'invest-strategist.yml', 'market.yml', 'quotes.yml'];
const PIN = { 'actions/checkout': '3d3c42e5aac5ba805825da76410c181273ba90b1', 'actions/setup-node': '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce' };

function read(file) {
  const lines = fs.readFileSync(path.join(DIR, file), 'utf8').split('\n');
  const top = lines.findIndex((l) => /^permissions:/.test(l));
  const jobs = {};
  let inJobs = false, job = null, inPerm = false;
  for (const l of lines) {
    if (/^jobs:/.test(l)) { inJobs = true; continue; }
    if (!inJobs || /^\s*#/.test(l) || !l.trim()) continue;
    const m = /^ {2}([\w-]+):\s*$/.exec(l);
    if (m) { job = jobs[m[1]] = { perms: null, text: [] }; inPerm = false; continue; }
    if (!job) continue;
    job.text.push(l);
    if (/^ {4}permissions:\s*\{\}\s*$/.test(l)) { job.perms = {}; inPerm = false; continue; }
    if (/^ {4}permissions:\s*$/.test(l)) { job.perms = {}; inPerm = true; continue; }
    const p = /^ {6}([\w-]+):\s*(read|write|none)\b/.exec(l);
    if (inPerm && p) { job.perms[p[1]] = p[2]; continue; }
    if (/^ {4}\S/.test(l)) inPerm = false;
  }
  return { lines, topLine: top >= 0 ? lines[top].trim() : null, jobs };
}

for (const f of FILES) {
  test(`W-1 ${f}: every action pinned by commit (checkout v7.0.1, setup-node v7.2.0); our scripts on Node 24`, () => {
    const { lines } = read(f);
    const uses = lines.map((l) => /^\s*-?\s*uses:\s*([^@\s]+)@(\S+)/.exec(l)).filter(Boolean);
    assert.ok(uses.length > 0);
    for (const [, name, ref] of uses) assert.equal(ref, PIN[name], `${name}@${ref}`);
    const versions = lines.map((l) => /node-version:\s*(\S+)/.exec(l)?.[1]).filter(Boolean);
    assert.ok(versions.every((v) => v === '24'), 'node-version: ' + versions.join(', '));
    if (uses.some(([, n]) => n === 'actions/setup-node')) assert.ok(versions.length > 0, 'setup-node names its version');
  });
  test(`W-2 ${f}: nothing granted at the workflow level; every job says what it gets`, () => {
    const { topLine, jobs } = read(f);
    assert.equal(topLine, 'permissions: {}');
    for (const [name, j] of Object.entries(jobs)) assert.ok(j.perms, `job ${name} has its own permissions`);
  });
}
test('W-3 the jobs get only what they use: commits need contents write, the chains need actions write, the waits read only', () => {
  const m = read('market.yml').jobs, p = read('invest-prices.yml').jobs, q = read('quotes.yml').jobs;
  assert.deepEqual(m.update.perms, { contents: 'write', actions: 'write' }, 'market update: commits and keep_going.sh starts and cancels runs');
  assert.deepEqual(m.wait.perms, { contents: 'read' });
  assert.deepEqual(p.sync.perms, { contents: 'read', actions: 'write' }, 'prices sync: next.sh starts and cancels runs');
  assert.deepEqual(p['wait-fast'].perms, { contents: 'read' });
  assert.deepEqual(p['wait-slow'].perms, { contents: 'read' });
  if (p.gate) assert.deepEqual(p.gate.perms, { contents: 'read', actions: 'read' }, 'prices gate (fix 9a): reads the run list only');
  assert.deepEqual(q.update.perms, { contents: 'write' });
  assert.deepEqual(read('invest-backfill.yml').jobs.backfill.perms, { contents: 'read' });
  assert.deepEqual(read('invest-strategist.yml').jobs.brief.perms, { contents: 'read' });
});
test('W-gate (fix 9a) the price chain\'s gate: read-only (contents and actions), no secret; both waits need it, run unless it said "no", and still run when it failed; sync needs it, its own condition unchanged', () => {
  const j = read('invest-prices.yml').jobs, txt = (k) => j[k].text.join('\n');
  assert.ok(j.gate, 'a gate job');
  assert.deepEqual(j.gate.perms, { contents: 'read', actions: 'read' });
  assert.ok(!/secrets\./.test(txt('gate')), 'no secret in the gate');
  assert.match(txt('gate'), /run: bash scripts\/invest\/chain-gate\.sh/);
  assert.match(txt('gate'), /inputs\.chain == 'fast' \|\| inputs\.chain == 'slow'/, 'chain runs only');
  for (const w of ['wait-fast', 'wait-slow']) {
    assert.match(txt(w), /needs: gate/, w);
    assert.match(txt(w), /!cancelled\(\)/, w + ' still runs when the gate failed');
    assert.match(txt(w), /needs\.gate\.outputs\.wait != 'no'/, w);
    assert.match(txt(w), /environment: inv-(fast|slow)/, w + ' keeps its environment');
  }
  assert.match(txt('sync'), /needs: \[gate, wait-fast, wait-slow\]/);
  assert.match(txt('sync'), /needs\.wait-fast\.result == 'success' \|\| needs\.wait-fast\.result == 'skipped'/, 'sync\'s condition as before');
  assert.ok(!/needs\.gate\.result/.test(txt('sync')), 'the gate\'s own result is not checked');
});
test('W-pin (fix 9a) the gate checks out with the same pinned commit as sync', () => {
  const j = read('invest-prices.yml').jobs, pin = (k) => j[k].text.map((l) => /uses:\s*actions\/checkout@(\S+)/.exec(l)?.[1]).filter(Boolean);
  assert.deepEqual(pin('gate'), pin('sync'));
  assert.equal(pin('gate')[0], PIN['actions/checkout']);
});
test('W-4 the invest jobs keep persist-credentials: false (they never push); market and quotes keep it (they commit)', () => {
  for (const [f, job] of [['invest-backfill.yml', 'backfill'], ['invest-prices.yml', 'sync'], ['invest-strategist.yml', 'brief']])
    assert.ok(read(f).jobs[job].text.some((l) => /persist-credentials:\s*false/.test(l)), f);
  for (const [f, job] of [['market.yml', 'update'], ['quotes.yml', 'update']])
    assert.ok(!read(f).jobs[job].text.some((l) => /persist-credentials:\s*false/.test(l)), f + ' pushes with the checkout credentials');
});

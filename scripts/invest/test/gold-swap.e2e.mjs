// The public gold pages' 3R-rule results with overnight interest on BOTH sides (owner approved, 2026-12-14).
// Figures: the Accountant's re-grade, .claude/team/qa/acct-kit/gold-go3r-swap.js (expected values in its header).
// strategy.html in headless Chrome (Chinese, then English); the gold page's alert texts read the same figures.
// Figures are stored unrounded and rounded once on the page: 0.1751 shows as +0.18R.
//   node --test --test-concurrency=1 scripts/invest/test/gold-swap.e2e.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, port, chrome, profile, ws, session, nextId = 1;
const pending = new Map(), thrown = [];

async function freePort(from) {
  for (let p = from; p < from + 200; p++) {
    const ok = await new Promise((res) => { const s = net.createServer().once('error', () => res(false)).listen(p, '127.0.0.1', () => s.close(() => res(true))); });
    if (ok) return p;
  }
  throw new Error('no free port');
}
function send(method, params = {}, sessionId) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params, sessionId }));
  return new Promise((res, rej) => pending.set(id, { res, rej, method }));
}
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result.value;
}
async function until(expr, ms = 10000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr)) return true; await sleep(50); } return false; }

before(async () => {
  port = await freePort(4811);
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel);
    if (req.method !== 'GET' || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1');
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'gold-swap-e2e-'));
  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let wsUrl = '';
  for (let i = 0; i < 200 && !wsUrl; i++) {
    try { const [p, pathPart] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); wsUrl = `ws://127.0.0.1:${p}${pathPart}`; } catch { await sleep(50); }
  }
  assert.ok(wsUrl, 'Chrome started');
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(p.method + ': ' + d.error.message)) : p.res(d.result); }
    else if (d.method === 'Runtime.exceptionThrown') thrown.push(d.params.exceptionDetails.exception ? d.params.exceptionDetails.exception.description : d.params.exceptionDetails.text);
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  session = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  for (const m of ['Page.enable', 'Runtime.enable']) await send(m, {}, session);
});
after(async () => {
  try { ws && ws.close(); } catch { /* closed */ }
  if (chrome && chrome.exitCode == null) { const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill('SIGTERM'); await Promise.race([gone, sleep(3000)]); if (chrome.exitCode == null) chrome.kill('SIGKILL'); }
  server && server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* left */ }
});

test('GS-1: the replay is re-run with interest on both sides, stored unrounded; proof, yardstick and comparisons follow', () => {
  const b = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'xau-backtest.json'), 'utf8')), g = b.rules.go3r, sc = b.swapCorrection;
  const near = (a, x, tol = 5e-4) => typeof a === 'number' && Math.abs(a - x) <= tol, pick = (x) => [x.avgR, x.lo, x.hi];
  const eq = (got, want, what) => assert.ok(got.length === want.length && got.every((v, k) => near(v, want[k])), what + ': ' + JSON.stringify(got));
  eq([...pick(g), g.long.avgR, g.short.avgR], [0.1475, -0.0167, 0.3066, 0.2308, 0.0235], 'go3r, both sides 7.5%');
  eq(g.segments.map((x) => x.avgR), [0.0173, 0.1196, 0.4795], 'go3r by period');
  eq([g.maxDD, g.totalR, g.pf, g.rPerYear], [46.029, 72.998, 1.202, 4.658], 'drawdown, total R, PF, R a year');
  const unrounded = (v) => typeof v === 'number' && !Number.isInteger(+(v * 1000).toFixed(6));
  assert.ok([g.avgR, g.lo, g.maxDD, g.totalR, g.pf, b.proof.avgR, b.proof.sd, b.proof.maxDD, b.proof.pValue].every(unrounded), 'stored unrounded (more than 3 places)');
  eq([b.rules.late1r.avgR, b.rules.gotrail.avgR], [0.1350, 0.2084], 'late entry and trailing stop');
  eq([b.proof.avgR, b.proof.sd, b.proof.maxDD, b.proof.pValue, b.proof.deflatedSharpe], [0.1475, 1.8075, 46.029, 0.0695, 0.6421], 'proof: the health check\'s yardstick');
  eq([...pick(sc.published), ...pick(sc.at5), ...pick(sc.at5.long), ...pick(sc.at5.short)], [0.1818, 0.0150, 0.3402, 0.1751, 0.0107, 0.3349, 0.2579, 0.056, 0.473, 0.0519, -0.186, 0.297], 'as first published, and at 5%');
  for (const k of ['patterns', 'shortTerm', 'winrate', 'headsUp', 'confirm']) assert.ok(b[k], 'kept: ' + k);
  assert.match(fs.readFileSync(path.join(ROOT, 'research', 'xau-replay', 'report.js'), 'utf8'), /const base = \{[^}]*swapRate: 0\.075, swapRateShort: 0\.075 \}/);
  // the three confirmations, re-run on the same costs: their own copy of the rule equals the main rule
  const cr = b.confirm.rule['target 3R'], c1 = b.confirm.tests.find((t) => /^C1/.test(t.name)).exits['target 3R'];
  eq([cr.avgR, cr.maxDD, c1.avgR, c1.maxDD, c1.split.p], [g.avgR, g.maxDD, 0.2106, 30.662, 0.083], 'confirm tests on both-sides costs');
  assert.equal(b.confirm.anyPassed, false, 'still none passed');
  const plan = fs.readFileSync(path.join(ROOT, 'assets', 'xau-plan.js'), 'utf8');
  // the short-term rules (ST1-ST3), re-run on the same both-sides costs and stored unrounded; the page quotes them
  const ST = b.shortTerm.rules;
  eq([ST.ST1.avgR, ST.ST2.avgR, ST.ST3.avgR, ST.ST1.maxDD], [-0.1126, 0.0044, 0.0356, 274.0], 'short-term rules on both-sides costs');
  assert.ok(b.shortTerm.tested >= '2026-12-14' && [ST.ST1.avgR, ST.ST3.lo].every(unrounded), 'short-term re-run, unrounded');
  assert.match(fs.readFileSync(path.join(ROOT, 'research', 'xau-replay', 'short_check.js'), 'utf8'), /spreadBp: SPREAD === null \? 1\.5 : SPREAD, swapRate: 0\.075, swapRateShort: 0\.075 \}/, 'short-term: both sides');
  for (const t of ['15 分钟顺势 −0.11R，亚洲盘区间突破 +0.00R', '15-minute with the trend −0.11R, the Asian-range breakout +0.00R']) assert.ok(plan.includes(t), t);
  assert.match(fs.readFileSync(path.join(ROOT, 'research', 'xau-replay', 'signal_check.js'), 'utf8'), /const base = \{[^}]*swapRate: 0\.075, swapRateShort: 0\.075, stopAtr: 3 \}/, 'confirm: both sides');
  assert.match(fs.readFileSync(path.join(ROOT, 'research', 'xau-replay', 'proof_check.js'), 'utf8'), /: \{ delay: 1, cooldown: 0, maxHold: 60000, spreadBp: 1\.5, swapRate: 0\.075, swapRateShort: 0\.075 \}/, 'proof: gold both sides');
  assert.match(plan, /health: \{ avgR: 0\.147, sd: 1\.808, maxDD: 46 \}/);
  for (const t of ['平均每笔 +0.14R，和刚出现时进（+0.15R）', '（平均每笔 +0.21R 对 +0.15R）', 'averaged +0.14R a trade, about the same as entering at once (+0.15R)', '(+0.21R a trade against +0.15R)']) assert.ok(plan.includes(t), t);
});

test('GS-2: strategy.html shows the both-sides result and a plain correction note, in Chinese and English', async () => {
  const load = async () => {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/strategy.html` }, session);
    assert.ok(await until(`document.readyState === 'complete' && (document.getElementById('pf-notes') || {}).children && document.getElementById('pf-notes').children.length > 2`), 'the evidence loaded');
    return js(`[document.getElementById('pf-main').textContent, document.getElementById('pf-notes').textContent, document.getElementById('pf-seg').textContent, document.body.textContent]`);
  };
  let [main, notes, seg, body] = await load();
  for (const want of ['隔夜利息买卖两边都算、年息 7.5%', '平均每笔 +0.15R（95% 范围 −0.02R 到 +0.31R）', '最深回撤 46R，']) assert.ok(main.includes(want), 'main: ' + want + ' | ' + main);
  assert.ok(notes.includes('p = 0.069。'), 'p rounded once, on the page');
  assert.ok(body.includes('最深回撤小一些（30.7R 对 46R），但 2019–2023 反而差，差异也在运气范围内（p 0.083）'), 'C1 against the rule on the same costs');
  for (const want of ['更正（2026-12-14）：这里以前写平均每笔 +0.18R（95% 范围 +0.01R 到 +0.34R），那时隔夜利息只算了买单。', '范围跨过 0，不能证明这条规则有优势', '年息 5% 时是 +0.18R（+0.01R 到 +0.33R），也只有买单单独看有优势（+0.26R），卖单没有（+0.05R',
    '大部分利润来自 2024–2026 年（平均每笔 +0.48R），2011–2018 年几乎是 0（+0.02R）']) assert.ok(notes.includes(want), 'note: ' + want + ' | ' + notes.slice(0, 600));
  assert.ok(seg.includes('+0.02R') && seg.includes('+0.12R') && seg.includes('+0.48R'), 'the period table: ' + seg);
  assert.ok(body.includes('同样算法下这条规则 +0.18R'), 'the faster versions are compared like for like');
  await js(`localStorage.setItem('site.v1', JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('site.v1') || '{}'), { lang: 'en' })))`);
  [main, notes] = await load();
  assert.ok((await js(`document.body.textContent`)).includes('a shallower worst drawdown (30.7R against 46R), but worse in 2019–2023 and within chance (p 0.083)'), 'C1, English');
  for (const want of ['overnight interest on both buys and sells at 7.5% a year', '+0.15R a trade on average (95% range −0.02R to +0.31R)', 'worst drawdown 46R']) assert.ok(main.includes(want), 'main en: ' + want + ' | ' + main);
  for (const want of ['Correction (14 Dec 2026): this page used to show +0.18R a trade', 'the range crosses zero, so no edge is proven.', 'At 5% a year it is +0.18R (+0.01R to +0.33R), and only the buys show an edge on their own (+0.26R)', 'Most of the profit came in 2024–2026 (+0.48R a trade)'])
    assert.ok(notes.includes(want), 'note en: ' + want);
  await js(`localStorage.removeItem('site.v1')`);
});

test('GS-3: the gold page\'s alert texts read rules.go3r, and say when no edge is proven; report.html still runs', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'market-page.js'), 'utf8');
  assert.equal((src.match(/= go3r\(\)|&& go3r\(\)/g) || []).length, 2, 'both alert texts use go3r()');
  assert.equal((src.match(/noEdgeYet\(m\)/g) || []).length, 3, 'the note, in both languages');
  assert.ok(src.includes('还不能证明有优势') && src.includes('no edge is proven yet'));
  thrown.length = 0;
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/report.html` }, session);
  assert.ok(await until(`document.readyState === 'complete'`, 30000), 'report.html loaded');   // 30 s: it waits on Google Fonts, slow under load
  assert.ok(await until(`fetch('data/xau-backtest.json').then(() => true)`), 'the results file is served');
  assert.deepEqual(thrown.filter((e) => /market-page|go3r/.test(String(e))), [], 'no script error from the gold page');
});

// The 3D office (invest.html in 3D mode, the Designer's v4: the AI Office's building, camera and robots) end to end, in
// headless Chrome, at 390 px (phone) and 1366 px.
// Fake-data mode with a fixed clock (Thu 10 Dec 2026, 15:30 SGT), so every figure is the Accountant's book. Spec:
// .claude/team/review/invest-office-3d-design.md (§6 camera, §9 speed, §15 acceptance). Chrome is closed at the end.
//   node --test --test-concurrency=1 scripts/invest/test/office3d.e2e.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const LIVE_HOSTS = ['*binance.vision*', '*gold-api.com*', '*tradingview.com*'];
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const NOW = '2026-12-10T15:30:00+08:00';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, port, chrome, profile, ws, session, nextId = 1;
const pending = new Map(), events = [];

async function freePort(from) {
  for (let p = from; p < from + 200; p++) {
    const ok = await new Promise((res) => { const s = net.createServer().once('error', () => res(false)).listen(p, '127.0.0.1', () => s.close(() => res(true))); });
    if (ok) return p;
  }
  throw new Error('no free port');
}
function send(method, params = {}, sid = session) {
  const id = nextId++;
  ws.send(JSON.stringify({ id, method, params, sessionId: sid }));
  return new Promise((res, rej) => pending.set(id, { res, rej, method }));
}
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result.value;
}
async function until(expr, ms = 10000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr).catch(() => false)) return true; await sleep(60); } return false; }
const mouse = async (type, x, y) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, pointerType: 'mouse' });
async function pressAt(x, y) { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); }
async function key(k) {
  const code = /^\d$/.test(k) ? 'Digit' + k : /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : k;
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, text: k.length === 1 ? k : undefined, windowsVirtualKeyCode: k === 'Escape' ? 27 : k.charCodeAt(0) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: k === 'Escape' ? 27 : k.charCodeAt(0) });
}
async function settled() {   // the camera has stopped moving (a view flies for 900 ms)
  await sleep(1000);
  let last = '';
  for (let i = 0; i < 60; i++) { const c = await js(`JSON.stringify([window.__io.camera.position.toArray().map((x) => x.toFixed(2)), window.__io.camera.zoom.toFixed(3)])`); if (c === last) return c; last = c; await sleep(150); }
  return last;
}
async function open(width, extra = '') {   // extra: e.g. '&still=1'
  await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent(NOW)}${extra}` });
  assert.ok(await until(`!!(window.__io && window.__io.renderer && window.__io.frames > 0)`, 30000), '3D started');
  await settled();
}
const outside = (from) => events.slice(from).filter((e) => e.method === 'Network.requestWillBeSent' && !e.params.request.url.startsWith(`http://127.0.0.1:${port}/`) && !/^(data|blob):/.test(e.params.request.url)).map((e) => e.params.request.url);
const errors = (from) => events.slice(from).filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).map((e) => JSON.stringify(e.params).slice(0, 240));
const canvasPoint = (width) => [Math.round(width / 2), width < 500 ? 330 : 450];

before(async () => {
  port = await freePort(4797);
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel);
    if (req.method !== 'GET' || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1');
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'invest-3d-e2e-'));
  chrome = spawn(CHROME, ['--headless=new', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let wsUrl = '';
  for (let i = 0; i < 200 && !wsUrl; i++) { try { const [p, pp] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); wsUrl = `ws://127.0.0.1:${p}${pp}`; } catch { await sleep(50); } }
  assert.ok(wsUrl, 'Chrome started');
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { const p = pending.get(d.id); pending.delete(d.id); d.error ? p.rej(new Error(p.method + ': ' + d.error.message)) : p.res(d.result); }
    else if (d.method) events.push(d);
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, undefined);
  session = (await send('Target.attachToTarget', { targetId, flatten: true }, undefined)).sessionId;
  for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) await send(m);
  // the page's live sources (Binance, gold-api.com) and TradingView: never reached from a test (a test stubs them in the page)
  await send('Network.setBlockedURLs', { urls: LIVE_HOSTS });
});
after(async () => {
  try { ws && ws.close(); } catch { /* closed */ }
  if (chrome && chrome.exitCode == null) { const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill('SIGTERM'); await Promise.race([gone, sleep(3000)]); if (chrome.exitCode == null) chrome.kill('SIGKILL'); }
  server && server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* left */ }
});

for (const width of [390, 1366]) {
  test(`O-${width}: v4 loads clean; the floor views by key and the views bar, within the draw-call and triangle budgets; keys only after a press on the 3D; walk mode; R8 idle (${width} px)`, async () => {
    const from = events.length;
    await js('localStorage.clear()').catch(() => {});
    await open(width);
    for (let i = 0; i < 12 && !(await js(`document.getElementById('brief-pop').hidden`)); i++) { await js(`document.getElementById('pop-seen').click()`); await sleep(60); }   // the popup out of the way
    assert.equal(await js(`document.body.classList.contains('o3d') && !!document.querySelector('#office3d #stage canvas')`), true, '3D on, its canvas there');
    assert.equal(await js(`getComputedStyle(document.getElementById('app')).display`), 'none', 'the 2D view steps aside');
    // practice mode stays unmistakable in 3D: the banner on top of the scene, the top bar below it
    const pb = await js(`(() => { const b = document.getElementById('practice-banner'), r = b.getBoundingClientRect(), t = document.querySelector('#office3d .topbar'), tr = t && t.getBoundingClientRect(), hit = document.elementFromPoint(innerWidth / 2, r.top + r.height / 2);
      return { text: b.textContent, shown: getComputedStyle(b).display !== 'none' && r.height > 0 && r.top === 0, onTop: b.contains(hit), below: !t || tr.top >= r.bottom - 1 }; })()`);
    assert.deepEqual(pb, { text: 'PRACTICE MODE: made-up prices; your entries are saved only in this browser', shown: true, onTop: true, below: true });
    // the décor (assets/office/invest-decor.js): built, the Bull & Bear plaza placed, nothing in the way; static
    const dec = await js(`(() => { const r = window.__io.decor; return r && { error: r.error || null, plaza: !!(r.summary && r.summary.plaza), placed: r.placed.length, phone: r.phone }; })()`);
    assert.ok(dec && !dec.error && dec.plaza && dec.placed > 0 && dec.phone === (width < 500), 'the décor is in: ' + JSON.stringify(dec));
    // the robots still walk free: no walkway, no seat or room spot (and its way in) runs through a décor piece on its floor
    const blocked = await js(`(() => { const w = window.__io.walk, items = window.__io.decor.items, hits = [];
      const inside = (x, y, z) => items.find((it) => { const [x0, y0, z0, x1, y1, z1] = it.box; return Math.abs(y - y0) < 0.3 && x > x0 + 0.05 && x < x1 - 0.05 && z > z0 + 0.05 && z < z1 - 0.05; });
      const seg = (A, B, tag) => { const n = Math.max(1, Math.ceil(Math.hypot(B.x - A.x, B.z - A.z) / 0.25)); for (let i = 0; i <= n; i++) { const t = i / n, it = inside(A.x + (B.x - A.x) * t, (A.y || 0) + ((B.y || 0) - (A.y || 0)) * t, A.z + (B.z - A.z) * t); if (it) { hits.push(tag + ' × ' + it.name); return; } } };
      const count = new Map(); w.nodes.forEach((n) => count.set(n.key, (count.get(n.key) || 0) + 1)); const at = new Map(w.nodes.map((n) => [n.key, n]));
      w.links.forEach(([a, b]) => { if (count.get(a) === 1 && count.get(b) === 1) seg(at.get(a), at.get(b), a + '–' + b); });
      w.spots.forEach((s) => { const pts = (s.via || []).map((v) => ({ x: v.x, y: s.y, z: v.z })).concat([{ x: s.x, y: s.y, z: s.z }]); pts.forEach((p, i) => (i ? seg(pts[i - 1], p, s.kind + ' ' + s.i) : seg(p, p, s.kind + ' ' + s.i))); });
      return { links: w.links.length, spots: w.spots.length, items: items.length, hits: hits.slice(0, 8) }; })()`);
    assert.ok(blocked.links > 10 && blocked.spots > 5 && blocked.items > 5, 'a walk graph and placed décor to check: ' + JSON.stringify(blocked));
    assert.deepEqual(blocked.hits, [], 'no robot path runs through the décor');
    const cap = width < 500 ? 150 : 300;                                     // spec §9: phone 150, laptop 300
    const floors = ['overview', 'g', 'f1', 'f2'];                              // keys 1-4, as the AI Office
    assert.deepEqual((await js(`[...document.querySelectorAll('#nav button[data-view]')].map((b) => b.dataset.view).filter((v) => ${JSON.stringify(floors)}.includes(v))`)).sort(), [...floors].sort(), 'the views bar has the four floor views (listed top-down)');
    const [cx, cy] = canvasPoint(width);
    await pressAt(cx, cy);                                                     // arms the keys
    const cams = new Set();
    for (let i = 0; i < floors.length; i++) {
      await js('window.__io.stats.draws = [1e9, 0]; window.__io.stats.tris = [1e9, 0]');
      await key(String(i + 1));
      assert.equal(await js('window.__io.view'), floors[i], `key ${i + 1}: ${floors[i]}`);
      cams.add(await settled());
      const st = await js('window.__io.stats');
      assert.ok(st.draws[1] > 0 && st.draws[1] <= cap, `${floors[i]}: up to ${st.draws[1]} draw calls (cap ${cap})`);
      if (width < 500) assert.ok(st.draws[1] <= cap - 10, `${floors[i]}: up to ${st.draws[1]} draw calls on a phone: keep 10 under the cap (room for the décor, no 151 flakes)`);
      assert.ok(st.tris[1] > 0 && st.tris[1] <= 500000, `${floors[i]}: ${st.tris[1]} triangles in the heaviest frame (budget 500k, shadows included)`);
    }
    assert.equal(cams.size, floors.length, 'each floor view has its own camera');
    await js(`document.querySelector('#nav button[data-view="f1"]').click()`);
    assert.equal(await js('window.__io.view'), 'f1', 'the views bar');
    await settled();
    // keys only after a press on the 3D view, and never while typing
    const t = await js(`(() => { const e = [...document.querySelectorAll('.topbar .logo, .topbar .brand, .topbar')].find((x) => x.getBoundingClientRect().width > 0); const r = e.getBoundingClientRect(); return [Math.round(r.left + 4), Math.round(r.top + r.height / 2)]; })()`);
    await pressAt(t[0], t[1]);
    await key('2');
    assert.equal(await js('window.__io.view'), 'f1', 'no camera key after a press outside the 3D view');
    await pressAt(cx, cy);
    await js(`(() => { const i = document.createElement('input'); i.id = 'tmp-field'; document.body.appendChild(i); i.focus(); })()`);
    await key('2');
    assert.equal(await js('window.__io.view'), 'f1', 'no camera key while typing');
    await js(`document.getElementById('tmp-field').remove()`);
    // walk mode: V, then W moves forward (QA's open item); Esc leaves
    await js(`(() => { const c = document.getElementById('card'); if (!c.hidden) document.getElementById('cardX').click(); })()`);
    await pressAt(cx, cy);
    await key('v');
    assert.ok(await until(`document.body.classList.contains('walking')`, 3000), 'V walks');
    const before = await js(`JSON.stringify(window.__io.fpPos ? window.__io.fpPos() : null)`);
    await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
    await sleep(700);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87 });
    const after = await js(`JSON.stringify(window.__io.fpPos ? window.__io.fpPos() : null)`);
    assert.notEqual(after, before, 'W moves the walker: ' + before + ' -> ' + after);
    await key('Escape');
    assert.ok(await until(`!document.body.classList.contains('walking')`, 3000), 'Esc leaves walk mode');
    // Esc: closes a panel, then flies back to the overview
    for (let i = 0; i < 3 && (await js('window.__io.view')) !== 'overview'; i++) await key('Escape');
    assert.equal(await js('window.__io.view'), 'overview', 'Esc flies back to the overview');
    // the phone's card sheet sits on the views bar: no gap, no overlap, inside the screen
    if (width < 500) {
      await js(`window.__io.openCard('block', 'MY')`);
      const g = await js(`(() => { const c = document.getElementById('card').getBoundingClientRect(), n = document.getElementById('nav').getBoundingClientRect(); return { cardBottom: Math.round(c.bottom), navTop: Math.round(n.top), h: innerHeight }; })()`);
      assert.ok(Math.abs(g.cardBottom - g.navTop) <= 2 && g.cardBottom <= g.h, 'the sheet meets the views bar: ' + JSON.stringify(g));
      await js(`document.getElementById('cardX').click()`);
      assert.equal(await js(`document.documentElement.scrollWidth <= innerWidth`), true, 'no sideways scroll');
    }
    // R8 idle: a laptop's life at up to ~30 pictures a second; a phone stays still
    await sleep(3000);                                                         // past the camera's damping (that counts as in use)
    const f0 = await js('window.__io.frames');
    await sleep(3000);
    const n = (await js('window.__io.frames')) - f0;
    if (width < 500) assert.equal(n, 0, 'a phone draws nothing while idle');
    else assert.ok(n > 0 && n <= 100, `a laptop's idle life: ${n} frames in 3 s (at most ~30 a second)`);
    assert.equal(await js(`document.getElementById('bSnd').getAttribute('aria-pressed')`), 'false', 'sound off until turned on');
    assert.deepEqual(errors(from), [], 'no console errors');
    assert.deepEqual(outside(from), [], 'nothing leaves the site');
  });
}

test('O-figures: the 1F rows and detail cards show the Accountant\'s book, from the shared module (1366 px)', async () => {
  await js('localStorage.clear()').catch(() => {});
  await open(1366);
  const z = await js(`(() => { const o = {}; const Z = window.__io.OFFICE.zones; Object.keys(Z).forEach((k) => { const b = Z[k].home; o[k] = { status: Z[k].status, cur: b && b.currency, value: b && b.value, cost: b && b.cost, pnl: b && b.pnl, day: b && b.dayChange, rows: Z[k].rows.map((r) => [r.sym, r.st, r.valC, r.pnlC, r.cur]) }; }); return o; })()`);
  // MY = B-MY: 16,310.00 / 15,400.00 / +910.00 / day +10.00; DELAYED (Bursa open 15:30, prices from 12:30: 60 min after the
  // 14:30 reopen > 20 + 20, data fix 5); TENAGA left out
  assert.deepEqual([z.MY.value, z.MY.cost, z.MY.pnl, z.MY.day, z.MY.status], [1631000, 1540000, 91000, 1000, 'DELAYED']);
  assert.deepEqual(z.MY.rows.map((r) => r.slice(0, 4)), [['MAYBANK', 'OK', 1036000, 56000], ['YTLREIT', 'OK', 595000, 35000], ['TENAGA', 'LEFT_OUT', null, null]]);
  assert.deepEqual([z.SG.cur, z.SG.value, z.SG.pnl], ['SGD', 1150000, 30000], 'SG: the SGD block');
  assert.ok(z.SG.rows.some((r) => r[0] === 'OXMU' && r[4] === 'USD' && r[2] === 155000), 'the USD REIT keeps its own currency');
  assert.deepEqual([z.GOLD.value, z.CRYPTO.value, z.US.value, z.US.status], [1443015, 1199055, 2500, 'CLOSED']);
  // the MY block card, as the owner reads it
  await js(`window.__io.openCard('block', 'MY')`);
  assert.ok(await until(`!document.getElementById('card').hidden`));
  const card = await js(`document.getElementById('cardB').textContent`);
  for (const want of ['RM 16,310.00', '+RM 10.00', '+0.06%', '+RM 910.00', '+5.91%', 'DELAYED', 'MAYBANK', 'TENAGA']) assert.ok(card.includes(want), `MY card shows "${want}": ${card.slice(0, 400)}`);
  await js(`document.getElementById('cardX').click()`);
  // a holding's detail card: MAYBANK's position and PnL, the real figures
  await js(`window.__io.openCard('holding', 'MY:0')`);
  const h = await js(`document.getElementById('cardB').textContent`);
  for (const want of ['MAYBANK', '1,000', 'RM 10,360.00', '+RM 560.00']) assert.ok(h.includes(want), `MAYBANK card shows "${want}": ${h.slice(0, 400)}`);
  await js(`document.getElementById('cardX').click()`);
  // new briefs: the Strategist robot and the Strategy desk glow until every item is seen
  assert.equal(await js(`document.body.classList.contains('strat-alert') && document.querySelectorAll('.tag.alert').length === 1`), true, 'the robot glows while items are new');
  for (let i = 0; i < 12 && !(await js(`document.getElementById('brief-pop').hidden`)); i++) { await js(`document.getElementById('pop-seen').click()`); await sleep(60); }
  assert.equal(await js(`document.body.classList.contains('strat-alert') || document.querySelectorAll('.tag.alert').length > 0`), false, 'the glow ends when all are seen');
  await js(`window.__io.openCard('strat', 'strat')`);
  const desk = await js(`document.getElementById('cardB').textContent`);
  assert.ok(desk.includes('ETH') && desk.includes('1%') && !desk.includes('SHORT'), 'the desk card shows the briefs\' signal (long only): ' + desk.slice(0, 300));
  assert.ok(!/XAU\/USD|\bGold\b|黄金/.test(await js(`document.body.textContent`)), 'gold reads XAUUSD in the office (T1)');
  await js(`document.getElementById('cardX').click()`);
});

test('O-data: a holding added in the 2D form appears on 1F from the data alone; 2D view and back', async () => {
  await js('localStorage.clear()').catch(() => {});
  await open(1366);
  await js(`document.getElementById('bFlat').click()`);
  assert.ok(await until(`!document.body.classList.contains('o3d') && !!document.getElementById('holding-form')`), 'the 2D view with its form');
  await js(`(() => { const set = (id, v) => { document.getElementById(id).value = v; }; set('f-symbol', 'NEWCO'); set('f-shares', '1000'); set('f-cost', '2.00'); document.getElementById('f-save').click(); })()`);
  assert.ok(await until(`!!document.querySelector('.ln[data-symbol="NEWCO"]')`), 'saved in 2D');
  assert.equal(await js(`getComputedStyle(document.getElementById('office3d')).display`), 'none', '3D hidden in 2D');
  const f0 = await js('window.__io.frames'); await sleep(800);
  assert.equal(await js('window.__io.frames'), f0, 'the 3D draws nothing while the 2D view is on');
  await js(`document.getElementById('to3d').click()`);
  assert.ok(await until(`document.body.classList.contains('o3d') && window.__io.OFFICE.zones.MY.rows.some((r) => r.sym === 'NEWCO')`), 'NEWCO is on 1F, with no code change');
  assert.equal(await js(`window.__io.OFFICE.zones.MY.rows.find((r) => r.sym === 'NEWCO').st`), 'LEFT_OUT', 'no price yet: left out, as in 2D');
  assert.equal(await js(`localStorage.getItem('inv.view')`), '3d', 'the choice is remembered');
});

test('O-cloud: signed out, no 3D and no figures anywhere (spec §15 check 1)', async () => {
  await js('localStorage.clear()').catch(() => {});
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
  assert.ok(await until(`document.readyState === 'complete' && document.getElementById('app').getAttribute('aria-busy') === 'false'`));
  assert.equal(await js(`document.body.classList.contains('o3d') || !!document.getElementById('office3d')`), false, 'no 3D without data');
  assert.equal(await js(`!!document.getElementById('key-form') || !!document.getElementById('signin')`), true, 'sign-in only');
});

test('O-still: ?still=1 stops the idle life on a laptop too (R8)', async () => {
  await js('localStorage.clear()').catch(() => {});
  await open(1366, '&still=1');
  await sleep(2500);
  const f0 = await js('window.__io.frames');
  await sleep(1500);
  assert.equal(await js('window.__io.frames'), f0, 'no frames while idle with ?still=1');
});

test('O-fallback: a 3D start error falls back to the 2D view with a short note, never a blank page', async () => {
  // a stand-in fault: every canvas text call throws, which the 3D start uses at once (the 2D page draws no canvas)
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.break3d') === '1') CanvasRenderingContext2D.prototype.fillText = function () { throw new Error('test: 3D start error'); };` });
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d&now=${encodeURIComponent(NOW)}` });   // on the site first, for its storage
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('test.break3d', '1')`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent(NOW)}` });
    assert.ok(await until(`!document.body.classList.contains('o3d') && !document.getElementById('office3d') && !!document.getElementById('blocks')`, 30000), 'the 2D view, not a blank page');
    assert.equal(await js(`document.getElementById('banner').textContent`), 'The 3D office could not start: showing the 2D view. Your figures are all here.');
    assert.equal(await js(`getComputedStyle(document.getElementById('app')).display !== 'none'`), true);
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-pixels: a 2440-px DPR-2 screen draws about what a 1366 laptop does (the canvas is capped by total pixels)', async () => {
  await js(`localStorage.clear()`).catch(() => {});
  await send('Emulation.setDeviceMetricsOverride', { width: 2440, height: 1180, deviceScaleFactor: 2, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent(NOW)}` });
  assert.ok(await until(`!!(window.__io && window.__io.renderer && window.__io.frames > 0)`, 30000), '3D started');
  const px = await js(`(() => { const c = document.querySelector('#office3d canvas'); return [c.width, c.height]; })()`);
  assert.ok(px[0] * px[1] <= 1366 * 768 * 2.25 * 1.02, 'about a 1366 x 768 laptop at 1.5: ' + px.join(' x '));
  assert.ok(px[0] >= 2000, 'still sharp enough: ' + px.join(' x '));
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
});

test('O-late: a 3D start that fails at its very end releases its window listeners, timers, render loop and WebGL context', async () => {
  // stand-ins: the last step of the start (window.__io) throws; window listeners, WebGL contexts and frames are counted
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.late3d') === '1') {
    Object.defineProperty(window, '__io', { configurable: true, get() { return undefined; }, set() { throw new Error('test: late 3D start error'); } });
    const add = window.addEventListener.bind(window), rem = window.removeEventListener.bind(window), live = new Map(), T = ['keydown', 'keyup', 'pointerdown', 'pointerup', 'blur', 'resize'];
    window.addEventListener = function (t, f, o) { if (T.includes(t)) live.set(f, t); return add(t, f, o); };
    window.removeEventListener = function (t, f, o) { live.delete(f); return rem(t, f, o); };
    window.__live = () => { const c = {}; for (const t of live.values()) c[t] = (c[t] || 0) + 1; return JSON.stringify(c); };
    const gc = HTMLCanvasElement.prototype.getContext; window.__gl = [];
    HTMLCanvasElement.prototype.getContext = function (k, o) { const c = gc.call(this, k, o); if (c && /webgl/.test(k)) window.__gl.push(c); return c; };
    const raf = window.requestAnimationFrame.bind(window); window.__raf = 0; window.requestAnimationFrame = (f) => { window.__raf++; return raf(f); }; }` });
  try {
    await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d&now=${encodeURIComponent(NOW)}` });   // on the site first, for its storage
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('test.late3d', '1')`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d&now=${encodeURIComponent(NOW)}` });
    assert.ok(await until(`!!document.getElementById('to3d')`), '2D first');
    const base = await js(`window.__live()`);
    await js(`document.getElementById('to3d').click()`);
    assert.ok(await until(`!document.body.classList.contains('o3d') && /could not start/.test(document.getElementById('banner').textContent)`, 30000), 'back in 2D with the note');
    assert.ok(await js(`window.__gl.length >= 1`), 'the 3D did make its WebGL context');
    // the last WebGL context is the scene's (the page's own WebGL probe comes first)
    assert.deepEqual(await js(`[window.__live(), window.__gl[window.__gl.length - 1].isContextLost()]`), [base, true], 'its window listeners are gone and its context released');
    assert.equal(await js(`(async () => { const a = window.__raf; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return window.__raf - a; })()`), 2, 'no frames but our own two: no render loop');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-fit: card charts take the card\'s width (phone and laptop), their pixels scale by DPR only; "Nothing priced yet", never a 1970 time', async () => {
  for (const [width, dpr] of [[360, 3], [1366, 2]]) {
    await js(`localStorage.clear()`).catch(() => {});
    await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 780 : 900, deviceScaleFactor: dpr, mobile: width < 500 });
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent(NOW)}` });
    assert.ok(await until(`!!(window.__io && window.__io.renderer && window.__io.frames > 0)`, 30000), '3D started');
    for (const open of [`window.__io.openCard('holding', 'MY:0')`, `window.__io.openCard('trend', 'BTC')`]) {
      await js(open);
      const fit = await js(`(() => { const b = document.getElementById('cardB'), cs = getComputedStyle(b), inner = b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        return [...b.querySelectorAll('canvas.chart')].map((c) => { const r = c.getBoundingClientRect(); return { w: Math.round(r.width), inner: Math.round(inner), buf: c.width, scale: +(c.width / r.width).toFixed(2) }; }); })()`);
      assert.ok(fit.length >= 1, 'a chart in the card: ' + open);
      for (const f of fit) {
        assert.ok(f.w <= f.inner + 1 && f.w >= f.inner - 2, `${width} px: the chart is the card's width (${f.w} of ${f.inner})`);
        assert.ok(Math.abs(f.scale - Math.min(2, dpr)) <= 0.15, `${width} px: its pixels scale by min(2, DPR) (${f.scale})`);
      }
      await js(`document.getElementById('cardX').click()`);
    }
  }
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  // nothing priced: a signed-in owner with one MY holding and no price yet (a stand-in for Supabase in the page)
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J([{ id: 'h1', market: 'MY', symbol: 'MAXIS', quote_code: null, shares: '1000', unit: 'unit', avg_cost: '4', currency: 'MYR', account: '', note: null }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0)`, 30000), '3D started with nothing priced');
    await js(`window.__io.openCard('block', 'MY')`);
    const t = await js(`document.getElementById('cardB').textContent`);
    assert.ok(t.includes('Nothing priced yet') && !/1 Jan|1970|07:30/.test(t), 'the MY card: ' + t.slice(0, 300));
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-live: signed in, nothing is SAMPLE: real index levels (SPY, ES3) or "waiting" (KLCI); cards draw real bars and the job\'s 1D samples', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } }), now = Date.now(), iso = (t) => new Date(t).toISOString();
    const P = [{ market: 'US', symbol: 'SPY', price: '600.12', prev_close: '603.40', currency: 'USD', unit: 'unit', as_of: iso(now - 20 * 6e4), source: 'SRC_US', delayed_by: 15, status: 'ok' },
      { market: 'SG', symbol: 'ES3', price: '3.95', prev_close: '3.94', currency: 'SGD', unit: 'unit', as_of: iso(now - 20 * 36e5), source: 'SRC_SG', delayed_by: 0, status: 'ok' },
      { market: 'CRYPTO', symbol: 'BTC', price: '97120.45', prev_close: '96500', currency: 'USD', unit: 'unit', as_of: iso(now - 30e3), source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' },
      { market: 'MY', symbol: 'MAXIS', price: '4.10', prev_close: '4.05', currency: 'MYR', unit: 'unit', as_of: iso(now - 36e5), source: 'SRC_MY', delayed_by: 20, status: 'ok' }];
    const bars = Array.from({ length: 40 }, (_, i) => { const d = new Date(now - (40 - i) * 864e5).toISOString().slice(0, 10), c = 580 + i; return { bar_date: d, open: c - 1, high: c + 2, low: c - 2, close: c }; }).reverse();
    const ticks = Array.from({ length: 240 }, (_, i) => ({ ts: iso(now - (240 - i) * 30 * 6e4), price: String(601 + i / 100) }));   // 5 days, every 30 min: the session's own are picked
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J([{ id: 'h1', market: 'MY', symbol: 'MAXIS', quote_code: '6012', shares: '1000', unit: 'unit', avg_cost: '4', currency: 'MYR', account: '', note: null }]));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_price_daily')) return Promise.resolve(J(u.includes('symbol=eq.SPY') ? bars : []));
      if (u.includes('/inv_price_ticks')) return Promise.resolve(J(u.includes('symbol=eq.SPY') ? ticks : []));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: iso(now) }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d` });   // on the site first, for its storage
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    const from = events.length;
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0)`, 30000), '3D started: ' + JSON.stringify(errors(from)).slice(0, 600) + ' ' + await js(`(document.getElementById('banner') || {}).textContent + ' | ' + document.body.className`));
    const card = async (kind, id) => { await js(`window.__io.openCard(${JSON.stringify(kind)}, ${JSON.stringify(id)})`); await until(`document.getElementById('cardB').textContent.length > 20`); return js(`document.getElementById('cardB').textContent`); };
    const us = await card('trend', 'US');
    assert.ok(us.includes('600.12') && us.includes('via SPY ETF') && /15-min delayed · as at|Last close · /.test(us), 'SPY, its level and its freshness (open: the 15-min delay; shut: the last close): ' + us.slice(0, 300));
    assert.ok(await until(`!!document.querySelector('#cardB canvas.chart')`), 'a real chart');
    // TradingView's chart: an iframe of its free embed page in the card (blocked here: nothing goes out), labelled honestly
    const tv = await js(`(() => { const f = document.querySelector('#cardB .tvchart iframe'); return f && { src: f.src, sandbox: f.getAttribute('sandbox'), ref: f.getAttribute('referrerpolicy'), label: document.querySelector('#cardB .tvlabel').textContent }; })()`);
    assert.ok(tv && /^https:\/\/s\.tradingview\.com\/embed-widget\/mini-symbol-overview\//.test(tv.src) && /AMEX%3ASPY/.test(tv.src) && tv.ref === 'no-referrer' && /allow-scripts/.test(tv.sandbox), JSON.stringify(tv));
    assert.match(tv.label, /^Chart: TradingView · delayed ~15 min · Level uses 600\.12/, 'how live the chart is, and which price the figures use');
    assert.equal(await js(`[...document.scripts].some((x) => /tradingview/.test(x.src))`), false, 'never their script on our page');
    const chips = await js(`[...document.querySelectorAll('#cardB .chips button')].map((b) => b.dataset.p + ':' + (b.getAttribute('aria-disabled') ? 'off' : 'on'))`);
    assert.deepEqual(chips, ['1D:on', '5D:on', '1M:on', 'YTD:' + (new Date().getUTCMonth() === 0 && new Date().getUTCDate() < 15 ? 'off' : 'on'), '1Y:on'], '1D from the job\'s samples, 1M/1Y from the daily bars');
    await js(`document.querySelector('#cardB .chips button[data-p="1Y"]').click()`);
    assert.match(await js(`document.getElementById('cardB').textContent`), /Building: 40 of 250 days/);
    const my = await card('trend', 'MY');
    assert.ok(my.includes('waiting for the first price') && !/1,600/.test(my), 'KLCI not priced yet: waiting, not a sample level');
    assert.ok(/TradingView does not allow Bursa Malaysia charts in free widgets/.test(my) && !(await js(`!!document.querySelector('#cardB .tvchart')`)), 'KLCI: no TradingView chart (refused in free widgets), and the card says why');
    assert.deepEqual(await js(`(() => { const x = window.__io.seriesOf({ id: 'NEW', mk: 'US', real: false, last: 100, prev: 99 }); return [x.sample, x.bars.length]; })()`), [false, 0], 'signed in, a trend with no real level gets no sample bars: it waits');
    assert.ok(my.includes('the close, once a day about 20:45 SGT') && !my.includes('17:10'), 'KLCI\'s source line: the evening close (20:45), not 17:10');
    const hold = await card('holding', 'MY:0');                              // a real holding's card: no made-up wording under its chart
    assert.ok(/MAXIS/.test(hold) && !/made up|made-up|虚构/i.test(hold), 'holding card: ' + hold.slice(0, 200));
    const st = await card('strat', 'strat');
    for (const [k, t] of [['US', us], ['MY', my], ['hold', hold], ['strat', st], ['body', await js(`document.body.textContent`)]]) assert.ok(!/SAMPLE|示例|虚构|made[- ]up/i.test(t), `no sample text signed in (${k})`);
    const coins = await card('trend', 'COINS');
    assert.ok(coins.includes('BTC') && !/\b(ETH|SOL|BNB|XRP)\b/.test(coins), 'only coins with a real price (here BTC alone): ' + coins.slice(0, 200));
    const btc = await card('trend', 'BTC');
    assert.match(btc, /Live · \d\d:\d\d SGT/, 'BTC 30 s old: Live');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-periods: 5D/1M/YTD/1Y by calendar date from the close before the period (crypto every day, stocks weekdays); US 1D from today\'s session only', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  // Thu 10 Dec 2026, 23:00 SGT = 10:00 New York: the US session of 10 Dec is open
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent('2026-12-10T23:00:00+08:00')}` });
  assert.ok(await until(`!!(window.__io && window.__io.slicePeriod && window.__io.frames > 0)`, 30000), '3D started');
  const r = await js(`(() => {
    const at = (d) => Date.parse(d + 'T12:00:00+08:00'), day = (t) => new Date(t + 8 * 36e5).toISOString().slice(0, 10);
    const make = (from, to, weekdays) => { const out = []; for (let t = at(from); t <= at(to); t += 864e5) { const w = new Date(t).getUTCDay(); if (!weekdays || (w > 0 && w < 6)) out.push({ t, o: out.length + 0.5, h: out.length + 2, l: out.length, c: out.length + 1 }); } return out; };
    const sp = window.__io.slicePeriod, S = (bars, ticks) => ({ bars, ticks: ticks || [] });
    const pick = (x) => x && { n: x.bars.length, first: day(x.bars[0].t), last: day(x.bars[x.bars.length - 1].t), base: x.ref.v, baseDay: x.ref.t ? day(x.ref.t) : null, label: x.ref.label, partial: !!x.partial, open0: x.bars[0].o };
    const crypto = make('2025-11-01', '2026-12-10', false), stock = make('2025-06-02', '2026-12-10', true), young = make('2026-06-01', '2026-12-10', false);
    const closeOn = (bars, d) => bars.find((k) => day(k.t) === d).c;
    const ticks = ['2026-12-09T15:00:00Z', '2026-12-09T20:00:00Z', '2026-12-10T14:40:00Z', '2026-12-10T14:50:00Z'].map((ts, i) => ({ t: Date.parse(ts), c: 600 + i }));
    return { c1M: pick(sp({ mk: 'CRYPTO' }, S(crypto), '1M')), c5D: pick(sp({ mk: 'CRYPTO' }, S(crypto), '5D')), sYTD: pick(sp({ mk: 'US' }, S(stock), 'YTD')), s1Y: pick(sp({ mk: 'US' }, S(stock), '1Y')),
      y1Y: pick(sp({ mk: 'CRYPTO' }, S(young), '1Y')), us1D: pick(sp({ mk: 'US', prev: 599 }, S([], ticks), '1D')),
      s5D: pick(sp({ mk: 'US' }, S(stock), '5D')), mon5D: pick(sp({ mk: 'SG' }, S(make('2026-10-01', '2026-12-07', true)), '5D')),
      want: { c1M: closeOn(crypto, '2026-11-10'), sYTD: closeOn(stock, '2025-12-31'), s1Y: closeOn(stock, '2025-12-10'), y1Y: closeOn(young, '2026-06-01') } };
  })()`);
  const { open0, ...c1M } = r.c1M;
  assert.deepEqual(c1M, { n: 30, first: '2026-11-11', last: '2026-12-10', base: r.want.c1M, baseDay: '2026-11-10', label: 'Close 1 month ago', partial: false }, 'crypto 1M: 30 calendar days, from the close of 10 Nov');
  assert.deepEqual([r.c5D.n, r.c5D.first, r.c5D.baseDay], [5, '2026-12-06', '2026-12-05'], 'crypto 5D: 5 days');
  assert.deepEqual([r.s5D.n, r.s5D.first, r.s5D.baseDay, r.s5D.label], [5, '2026-12-04', '2026-12-03', 'Close 5 sessions ago'], 'stocks 5D (Thu): 5 trading sessions, Fri 4 to Thu 10 Dec, from Thu 3 Dec\'s close');
  assert.deepEqual([r.mon5D.n, r.mon5D.first, r.mon5D.last, r.mon5D.baseDay], [5, '2026-12-01', '2026-12-07', '2026-11-30'], 'bars ending on a Monday: still 5 sessions (Tue 1 to Mon 7 Dec), by the bars\' own dates');
  assert.deepEqual([r.sYTD.first, r.sYTD.base, r.sYTD.baseDay, r.sYTD.label], ['2026-01-01', r.want.sYTD, '2025-12-31', 'Last year\'s final close'], 'YTD: from last year\'s final close, not the first bar\'s open');
  assert.deepEqual([r.s1Y.baseDay, r.s1Y.base], ['2025-12-10', r.want.s1Y], 'stocks 1Y: from the close a year ago');
  assert.deepEqual([r.y1Y.partial, r.y1Y.baseDay, r.y1Y.base, r.y1Y.label], [true, '2026-06-01', r.want.y1Y, 'First close in the history'], 'a short history says where it starts');
  assert.ok(open0 !== r.want.c1M && r.c1M.base === r.want.c1M, 'the first bar\'s Day % (the crosshair: ref.v for bar 0) is from the previous close, not its own open');
  assert.deepEqual([r.us1D.n, r.us1D.first, r.us1D.base], [2, '2026-12-10', 599], 'US 1D: only the open session of 10 Dec (New York), against the previous close');
});

test('O-days: the zone\'s Day PnL is one price date\'s: dated; the row priced another day is listed, out of the heatmap, and its card says so', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const now = Date.now(), d0 = new Date(now - 36e5).toISOString(), d1 = new Date(now - 3 * 864e5).toISOString();
  const lab = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    const H = [{ id: 'h1', market: 'MY', symbol: 'MAXIS', quote_code: '6012', shares: '1000', unit: 'unit', avg_cost: '4', currency: 'MYR', account: '', note: null },
      { id: 'h2', market: 'MY', symbol: 'TENAGA', quote_code: '5347', shares: '100', unit: 'unit', avg_cost: '13', currency: 'MYR', account: '', note: null }];
    const P = [{ market: 'MY', symbol: 'MAXIS', price: '4.10', prev_close: '4.05', currency: 'MYR', unit: 'unit', as_of: '${d0}', source: 'SRC_MY', delayed_by: 0, status: 'ok' },
      { market: 'MY', symbol: 'TENAGA', price: '13.50', prev_close: '13.00', currency: 'MYR', unit: 'unit', as_of: '${d1}', source: 'SRC_MY', delayed_by: 0, status: 'ok' }];
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d` });
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.MY && window.__io.OFFICE.zones.MY.rows.length === 2)`, 30000), '3D started with the two MY rows');
    await js(`window.__io.openCard('block', 'MY')`); await until(`document.getElementById('cardB').textContent.length > 20`);
    const card = await js(`document.getElementById('cardB').textContent`);
    assert.ok(card.includes('Day PnL · ' + lab(d0)) && card.includes('+RM 50.00 (+1.23%)') && card.includes('1 holding priced ' + lab(d1) + ' (TENAGA), not in this day\'s change.'), card.slice(0, 400));
    assert.deepEqual(await js(`window.__io.OFFICE.zones.MY.rows.map((r) => r.sym + ':' + r.inDay).sort()`), ['MAXIS:true', 'TENAGA:false'], 'the heatmap takes MAXIS only');
    const i = await js(`window.__io.OFFICE.zones.MY.rows.findIndex((r) => r.sym === 'TENAGA')`);
    await js(`window.__io.openCard('holding', 'MY:${i}')`); await until(`/TENAGA/.test(document.getElementById('cardB').textContent)`);
    const hc = await js(`document.getElementById('cardB').textContent`);
    assert.ok(hc.includes('Day · ' + lab(d1)) && hc.includes('Priced ' + lab(d1) + ', not in this day\'s change (' + lab(d0) + ').'), hc.slice(0, 400));
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-split: on the 3D wall a big move is marked "⚠ Big move" and a left-out split row says in plain words which way and how far (code review should-fix a, R6 v3)', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const d0 = new Date(Date.now() - 36e5).toISOString();
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const drawn = window.__drawn = []; const ft = CanvasRenderingContext2D.prototype.fillText;
    CanvasRenderingContext2D.prototype.fillText = function (t, ...a) { drawn.push(String(t)); return ft.call(this, t, ...a); };
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    const h = (id, symbol, shares, cost) => ({ id, market: 'US', symbol, quote_code: symbol, shares, unit: 'unit', avg_cost: cost, currency: 'USD', account: '', note: null });
    const H = [h('h1', 'AMZ', '10', '90'), h('h2', 'NVDA', '10', '100'), h('h3', 'XYZ', '100', '50')];
    const p = (symbol, price, prev, status) => ({ market: 'US', symbol, price, prev_close: prev, currency: 'USD', unit: 'unit', as_of: '${d0}', source: 'SRC_US', delayed_by: 0, status });
    const P = [p('AMZ', '5.00', '100.00', 'ok'), p('NVDA', '130.00', '100.00', 'ok'), p('XYZ', '30.00', null, 'suspect')];
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d` });
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.US && window.__io.OFFICE.zones.US.rows.length === 3)`, 30000), '3D started with the three US rows');
    const rows = await js(`window.__io.OFFICE.zones.US.rows.map((r) => [r.sym, r.st, !!r.bigMove, r.split ? r.split.en : null]).sort()`);
    assert.deepEqual(rows, [['AMZ', 'LEFT_OUT', false, 'about 1/20 of the last close (split?)'], ['NVDA', 'OK', true, null], ['XYZ', 'LEFT_OUT', false, 'price marked suspect by the price job (split?)']], JSON.stringify(rows));
    assert.ok(await until(`window.__drawn.includes('Left out: about 1/20 of the last close (split?)') && window.__drawn.includes('Left out: price marked suspect by the price job (split?)') && window.__drawn.includes('⚠ Big move')`),
      'the wall draws the plain words and the mark: ' + JSON.stringify(await js(`window.__drawn.filter((t) => /Left out|Big move|split/.test(t)).slice(0, 8)`)));
    assert.ok(!(await js(`window.__drawn.includes('Left out: split?')`)), 'never the raw "Left out: split?"');
    const i = await js(`window.__io.OFFICE.zones.US.rows.findIndex((r) => r.sym === 'NVDA')`);
    await js(`window.__io.openCard('holding', 'US:${i}')`); await until(`/NVDA/.test(document.getElementById('cardB').textContent)`);
    assert.ok((await js(`document.getElementById('cardB').textContent`)).includes('⚠ Big move'), 'the card says it too');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-key: the page asks for the 3D module as invest-office-3d.js?v=17 (M1 ships v=15, M2-M3 v=16; the 3D lag fix pack changes the file again, so a browser must not keep the old one)', async () => {
  await js('localStorage.clear()').catch(() => {});
  const from = events.length;
  await open(1366);
  const asked = events.slice(from).filter((e) => e.method === 'Network.requestWillBeSent' && /\/invest-office-3d\.js(\?|$)/.test(e.params.request.url)).map((e) => e.params.request.url.replace(/^.*\//, ''));
  assert.deepEqual([...new Set(asked)], ['invest-office-3d.js?v=17'], JSON.stringify(asked));
});

test('O-nodecor: a décor that fails to load, or throws, still gives the full 3D office (no 2D fallback), with one quiet note', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const url = `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent(NOW)}`;
  const full = `!!(window.__io && window.__io.frames > 0) && document.body.classList.contains('o3d') && getComputedStyle(document.getElementById('app')).display === 'none'`;
  // 1. the file can't load
  await send('Network.setBlockedURLs', { urls: ['*invest-decor.js*'].concat(LIVE_HOSTS) });
  try {
    await send('Page.navigate', { url });
    assert.ok(await until(full, 30000), 'the 3D office without the décor file');
    assert.equal(await js('window.__io.decor'), null, 'no décor');
  } finally { await send('Network.setBlockedURLs', { urls: LIVE_HOSTS }); }
  // 2. the décor throws while it builds
  const from = events.length;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `Object.defineProperty(window, 'IO_DECOR', { configurable: true, get() { return { addInvestDecor() { throw new Error('test throw'); } }; }, set() {} });` });
  try {
    await send('Page.navigate', { url });
    assert.ok(await until(full, 30000), 'the 3D office when the décor throws');
    assert.equal(await js('window.__io.decor'), null, 'no décor');
    assert.ok(events.slice(from).some((e) => e.method === 'Runtime.consoleAPICalled' && e.params.type === 'info' && /décor was left out \(test throw\)/.test(JSON.stringify(e.params.args))), 'one quiet console note');
    assert.deepEqual(errors(from), [], 'no error');
  } finally { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }); }
  // 3. no canvas roundRect (iOS before 16): the walls, labels, charts and décor draw it another way; the office and its décor are built
  const from3 = events.length, old = await send('Page.addScriptToEvaluateOnNewDocument', { source: `delete CanvasRenderingContext2D.prototype.roundRect; if (window.OffscreenCanvasRenderingContext2D) delete OffscreenCanvasRenderingContext2D.prototype.roundRect;` });
  try {
    await send('Page.navigate', { url });
    assert.ok(await until(full + ' && !!window.__io.decor', 30000), 'the 3D office with the décor, without roundRect');
    assert.deepEqual(await js(`[window.__io.decor.error || null, window.__io.decor.summary && !!window.__io.decor.summary.plaza]`), [null, true]);
    assert.deepEqual(errors(from3), [], 'no error without roundRect');
  } finally { await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: old.identifier }); }
});

test('O-mixed: a block with a live price and a stored one says "Live + stored (oldest …)", never "as at <the newest>"; its card names the day change\'s base', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const now = Date.now(), iso = (t) => new Date(t).toISOString();
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.WebSocket = class { constructor(u) { this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this.onmessage && this.onmessage({ data: JSON.stringify({ data: { s: 'BTCUSDT', c: '97123.45' } }) }); }, 30); } close() {} send() {} };
    const H = [{ id: 'h1', market: 'CRYPTO', symbol: 'BTC', quote_code: null, shares: '0.12345678', unit: 'unit', avg_cost: '60000', currency: 'USD', account: '', note: null },
      { id: 'h2', market: 'CRYPTO', symbol: 'ETH', quote_code: null, shares: '1', unit: 'unit', avg_cost: '3000', currency: 'USD', account: '', note: null }];
    const P = [{ market: 'CRYPTO', symbol: 'BTC', price: '90000.00', prev_close: '89000.00', currency: 'USD', unit: 'unit', as_of: '${iso(now - 20 * 6e4)}', source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' },
      { market: 'CRYPTO', symbol: 'ETH', price: '3500.00', prev_close: '3450.00', currency: 'USD', unit: 'unit', as_of: '${iso(now - 20 * 6e4)}', source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' }];
    window.fetch = (u, o) => { u = String(u);
      if (u.includes('/klines')) { const d0 = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'); return Promise.resolve(J([[d0, '89500.00', '0', '0', '0', '0', d0 + 86399999]])); }
      if (/binance|gold-api/.test(u)) return Promise.resolve(J({}));
      if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d` });
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.CRYPTO && /^Live/.test(window.__io.OFFICE.zones.CRYPTO.note[0]))`, 30000), '3D with the live BTC');
    const note = await js('window.__io.OFFICE.zones.CRYPTO.note[0]');
    assert.match(note, /^Live \+ stored \(oldest \w{3}, \d{1,2} \w{3}, \d\d:\d\d SGT\)$|^Live \+ stored \(oldest \w{3} \d{1,2} \w{3}, \d\d:\d\d SGT\)$/, note);
    await js(`window.__io.openCard('block', 'CRYPTO')`); await until(`document.getElementById('cardB').textContent.length > 20`);
    assert.match(await js(`document.getElementById('cardB').textContent`), /Day PnL since 08:00 SGT \((Binance|Coinbase) daily open\)|Day PnL vs each one's previous close/, 'the base, in words');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-signals: the 2F Signals wall (Release 2): its own view, the board\'s rows from the same module as the 2D board', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent(NOW)}` });
  assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.VIEWS && window.__io.VIEWS.signals)`, 30000), 'a Signals view on 2F');
  assert.equal(await js(`window.__io.VIEWS.signals.parent`), 'f2');
  await js(`window.__io.goView('signals')`);
  assert.equal(await js('window.__io.view'), 'signals');
  const n = await js(`window.InvestSignals.board({ holdings: [], watch: [], prices: [], briefs: [] }, Date.now()).length`);
  assert.equal(n, 0, 'nothing watched, nothing on the wall: no made-up row');
});

test('O-source: a holding card names its real source from data/invest-markets.json: Yahoo by its label, never "SRC_YAHOO"; an end-of-day source says "end of day · <day>"', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const now = Date.now(), y = new Date(now - 25 * 6e4).toISOString(), e = new Date(now - 3 * 864e5).toISOString();
  const lab = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(e));
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J([{ id: 'h1', market: 'SG', symbol: 'C38U', quote_code: 'C38U', shares: '1000', unit: 'unit', avg_cost: '2', currency: 'SGD', account: '', note: null },
        { id: 'h2', market: 'MY', symbol: 'MAXIS', quote_code: '6012', shares: '1000', unit: 'unit', avg_cost: '4', currency: 'MYR', account: '', note: null }]));
      if (u.includes('/inv_prices')) return Promise.resolve(J([{ market: 'SG', symbol: 'C38U', price: '2.31', prev_close: '2.28', currency: 'SGD', unit: 'unit', as_of: '${y}', source: 'SRC_YAHOO', delayed_by: 20, status: 'ok' },
        { market: 'MY', symbol: 'MAXIS', price: '4.10', prev_close: '4.05', currency: 'MYR', unit: 'unit', as_of: '${e}', source: 'SRC_MY', delayed_by: 0, status: 'ok' }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d` });
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.SG && window.__io.OFFICE.zones.SG.rows.length && window.__io.OFFICE.zones.MY.rows.length)`, 30000));
    await js(`window.__io.openCard('holding', 'SG:0')`); await until(`/C38U/.test(document.getElementById('cardB').textContent)`);
    const sg = await js(`document.getElementById('cardB').textContent`);
    assert.ok(/Source: Yahoo · ~10 min delay · unofficial · as at \w{3} \d{1,2} \w{3},? \d\d:\d\d SGT/.test(sg) && !sg.includes('SRC_YAHOO'), 'the Yahoo card: ' + sg.slice(0, 400));
    await js(`window.__io.openCard('holding', 'MY:0')`); await until(`/MAXIS/.test(document.getElementById('cardB').textContent)`);
    const my = await js(`document.getElementById('cardB').textContent`);
    assert.ok(my.includes('Source: EODHD · end of day · ' + lab) && !my.includes('SRC_MY'), 'the end-of-day card: ' + my.slice(0, 400));
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-yourprice: a zone priced only by the owner\'s own price says "Your price · entered <day>", never a made-up time; the card says the same', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const yday = new Date(Date.now() + 8 * 36e5 - 864e5).toISOString().slice(0, 10), lab = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(yday + 'T12:00:00Z'));
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J([{ id: 'h1', market: 'SG', symbol: 'C38U', quote_code: null, shares: '2000', unit: 'unit', avg_cost: '1.80', currency: 'SGD', account: '', note: null }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }` });
  try {
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=2d` });
    assert.ok(await until(`document.readyState === 'complete'`));
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }));
      localStorage.setItem('inv.yourprice.v1', JSON.stringify({ 'SG/C38U': { price: '1.95', date: '${yday}' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
    assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.SG && window.__io.OFFICE.zones.SG.rows.length)`, 30000));
    assert.equal(await js('window.__io.OFFICE.zones.SG.note[0]'), 'Your price · entered ' + lab);
    await js(`window.__io.openCard('holding', 'SG:0')`); await until(`/C38U/.test(document.getElementById('cardB').textContent)`);
    const card = await js(`document.getElementById('cardB').textContent`);
    assert.ok(card.includes('Your price · entered ' + lab + ' · saved on this device (not from a source)') && !/12:00/.test(card), card.slice(0, 300));
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('O-calendar: Fri 1 Jan 2027 is a holiday on 1F (MY, SG); after the holiday list (Tue 4 Jan 2028) the zone, its card and the trend wall say the calendar needs updating', async () => {
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const from = events.length;
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent('2027-01-01T10:00:00+08:00')}` });
  assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.MY)`, 30000), '3D started');
  const z = await js(`(() => { const Z = window.__io.OFFICE.zones; return ['MY', 'SG', 'US'].map((k) => [Z[k].ms.state, Z[k].ms.why, Z[k].ms.calendarOld || false]); })()`);
  assert.deepEqual(z, [['CLOSED', 'holiday', false], ['CLOSED', 'holiday', false], ['CLOSED', 'after the close', false]], 'New Year\'s Day in Kuala Lumpur and Singapore; US: Thu 31 Dec 21:00 EST');
  assert.deepEqual(await js(`(() => { const g = window.__io.OFFICE.zones.GOLD; return [g.ms.state, g.ms.why, g.next[0], g.next[1]]; })()`), ['CLOSED', 'holiday', 'closed (holiday) · last price Thu 31 Dec', '假日休市 · 最后价格 ' + new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date('2026-12-31T12:00:00Z'))], 'gold (M1b): closed for the 1 Jan trade date, its last price Thu 31 Dec');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?fake=1&show=3d&now=${encodeURIComponent('2028-01-04T10:00:00+08:00')}` });
  assert.ok(await until(`!!(window.__io && window.__io.frames > 0 && window.__io.OFFICE.zones.MY)`, 30000), '3D started');
  const n = await js(`(() => { const Z = window.__io.OFFICE.zones, T = window.__io.OFFICE.trends; return { MY: [Z.MY.ms.state, Z.MY.next[0], Z.MY.next[1]], US: [Z.US.ms.state, Z.US.next[0]], CRYPTO: Z.CRYPTO.next[0],
    trends: T.filter((t) => t.mk === 'MY' || t.mk === 'SG').map((t) => t.next && t.next[0]) }; })()`);
  assert.deepEqual(n.MY, ['OPEN', 'until 12:30 SGT · holiday calendar needs updating', '至 12:30 SGT · 假期日历需要更新'], 'MY: open by the hours only, and it says so');
  assert.deepEqual(n.US, ['CLOSED', 'opens Tue 22:30 SGT · holiday calendar needs updating'], 'US: Mon 3 Jan 21:00 EST');
  assert.equal(n.CRYPTO, '24/7', 'crypto has no holiday list');
  assert.ok(n.trends.length && n.trends.every((x) => /· holiday calendar needs updating$/.test(x)), 'the SG/MY trend walls: ' + JSON.stringify(n.trends));
  await js(`window.__io.openCard('block', 'MY')`); await until(`/holiday calendar needs updating/.test(document.getElementById('cardB').textContent)`);
  assert.match(await js(`document.getElementById('cardB').textContent`), /until 12:30 SGT · holiday calendar needs updating/, 'the MY card');
  const bad = errors(from);
  assert.deepEqual(bad, [], 'no errors');
});

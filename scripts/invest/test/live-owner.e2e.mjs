// QA 2026-12-15, the live bug: the office owner signed in, the first price run wrote crypto prices only (no gold yet).
// The 3D start threw in lvl() (invest-office-3d.js:148, from drawTicker :760) and left an empty navy page under the top bar.
// Supabase is never reached: the page's fetch is answered in the page. Harness: office3d.e2e.mjs lines 1-96.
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


const OWNER = '00000000-0000-4000-8000-0000000000a1';
const ROWS = {
  inv_owner: [{ user_id: OWNER }], inv_holdings: [], inv_sync_status: [], inv_briefs: [],
  inv_prices: [{ market: 'CRYPTO', symbol: 'BTC', price: '89000', prev_close: '88000', currency: 'USD', unit: 'unit', as_of: new Date().toISOString(), source: 'binance', delayed_by: 0, status: 'ok' },
               { market: 'CRYPTO', symbol: 'ETH', price: '3100', prev_close: '3050', currency: 'USD', unit: 'unit', as_of: new Date().toISOString(), source: 'binance', delayed_by: 0, status: 'ok' }],
};
test('live mode, the owner signed in, crypto prices only (no gold, no holdings yet): the 3D office starts with no exception', async () => {
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const R = ${JSON.stringify(ROWS)};
    localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 'qa', refresh_token: 'qa', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '${OWNER}', email: '' } }));
    if (!(window.INVEST_CLOUD && window.INVEST_CLOUD.key)) localStorage.setItem('inv.cloud.key', 'sb_publishable_qa_test_only');
    const real = window.fetch.bind(window);
    window.fetch = (u, o) => { const s = String(u), m = s.match(/\\/rest\\/v1\\/([a-z_]+)/);
      if (m) return Promise.resolve(new Response(JSON.stringify(R[m[1]] || []), { status: 200, headers: { 'content-type': 'application/json' } }));
      if (/\\/auth\\/v1\\//.test(s)) return Promise.resolve(new Response('{"message":"test: not served"}', { status: 404 }));
      return real(u, o); };
  })();` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const from = events.length;
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d` });
  const started = await until(`!!(window.__io && window.__io.frames > 0)`, 30000);
  const thrown = events.slice(from).filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => String((e.params.exceptionDetails.exception && e.params.exceptionDetails.exception.description) || e.params.exceptionDetails.text).split('\n').slice(0, 2).join(' '));
  assert.deepEqual(thrown, [], 'no exception while the 3D office starts');
  assert.ok(started, 'the 3D office started (window.__io drawing) with the live data');
  assert.equal(await js(`!!document.querySelector('#office3d canvas')`), true);
});

// S7 (design §3.4): the job runs, but SG's source has delivered nothing for days. The real page (live mode, the owner signed
// in, the backend answered in the page) says so in one line under the top bar, with Yahoo's error and the fallback's state.
// SG's newest price is 10 days old, so its last completed session has no price at any time of day: "down".
test('S7 on the real page: a held market whose source is down gets its line (reason words, fallback, what the figures use)', async () => {
  const now = Date.now(), old = new Date(now - 10 * 864e5).toISOString();
  const R2 = {
    inv_owner: [{ user_id: OWNER }], inv_briefs: [],
    inv_holdings: [{ id: 'h1', market: 'SG', symbol: 'C38U', quote_code: 'C38U', shares: '100', unit: 'unit', avg_cost: '2.10', currency: 'SGD', account: '', note: null }],
    inv_prices: [{ market: 'SG', symbol: 'C38U', price: '2.31', prev_close: '2.28', currency: 'SGD', unit: 'unit', as_of: old, source: 'SRC_YAHOO', delayed_by: 20, status: 'ok' }],
    inv_sync_status: [{ source: '_job', last_ok_at: new Date(now - 5 * 60e3).toISOString(), last_error: null, last_error_at: null, backoff_until: null },
      { source: 'SRC_YAHOO', last_ok_at: old, last_error: 'Yahoo: HTTP 429', last_error_at: new Date(now - 30 * 60e3).toISOString(), backoff_until: null }],
  };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const R = ${JSON.stringify(R2)};
    localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 'qa', refresh_token: 'qa', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '${OWNER}', email: '' } }));
    if (!(window.INVEST_CLOUD && window.INVEST_CLOUD.key)) localStorage.setItem('inv.cloud.key', 'sb_publishable_qa_test_only');
    const real = window.fetch.bind(window);
    window.fetch = (u, o) => { const s = String(u), m = s.match(/\\/rest\\/v1\\/([a-z_]+)/);
      if (m) return Promise.resolve(new Response(JSON.stringify(R[m[1]] || []), { status: 200, headers: { 'content-type': 'application/json' } }));
      if (/\\/auth\\/v1\\//.test(s)) return Promise.resolve(new Response('{"message":"test: not served"}', { status: 404 }));
      return real(u, o); };
  })();` });
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  const from = events.length;
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` });
  assert.ok(await until(`!!document.querySelector('#banner .feed-line')`, 20000), 'the line is shown');
  const line = await js(`(() => { const l = document.querySelector('#banner .feed-line'); return { text: l.textContent, market: l.dataset.market, cls: l.className, w: l.getBoundingClientRect().right <= innerWidth + 0.5 }; })()`);
  assert.equal(line.market, 'SG');
  assert.match(line.text, /^SG prices down: no price for (Mon|Tue|Wed|Thu|Fri) \d{1,2} [A-Z][a-z]{2}'s session · Yahoo not answering \(HTTP 429\) since .+ · fallback: Marketstack \(end of day\) not run yet · figures use the last prices$/);
  assert.equal(await js(`!!document.querySelector('#job-stopped')`), false, 'the job itself is running: no job banner');
  assert.ok(line.w, 'the line fits a 390 px phone');
  const thrown = events.slice(from).filter((e) => e.method === 'Runtime.exceptionThrown');
  assert.equal(thrown.length, 0, 'no exception');
});

// CR 2026-12-28 (S7 should-fix): the page passed only the held markets to the feed lines, so the FX "down" line could never
// show. When the ≈ S$ total converts at a stored rate (a US$ holding beside an S$ one) and no new ECB rate has come for
// 2 ECB days, the line says so. The real page, live mode, the owner signed in, the backend answered in the page.
test('S7 on the real page: the ≈ S$ total uses a rate that stopped coming: the FX "down" line shows', async () => {
  const now = Date.now(), fresh = new Date(now - 10 * 60e3).toISOString(), old = new Date(now - 7 * 864e5).toISOString();
  const R3 = {
    inv_owner: [{ user_id: OWNER }], inv_briefs: [],
    inv_holdings: [{ id: 'h1', market: 'CRYPTO', symbol: 'BTC', quote_code: null, shares: '0.1', unit: 'unit', avg_cost: '60000', currency: 'USD', account: '', note: null },
      { id: 'h2', market: 'SG', symbol: 'C38U', quote_code: 'C38U', shares: '100', unit: 'unit', avg_cost: '2.10', currency: 'SGD', account: '', note: null }],
    inv_prices: [{ market: 'CRYPTO', symbol: 'BTC', price: '90000', prev_close: '89000', currency: 'USD', unit: 'unit', as_of: fresh, source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' },
      { market: 'SG', symbol: 'C38U', price: '2.31', prev_close: '2.28', currency: 'SGD', unit: 'unit', as_of: fresh, source: 'SRC_YAHOO', delayed_by: 20, status: 'ok' },
      { market: 'FX', symbol: 'USDSGD', price: '1.3000', prev_close: '1.3010', currency: 'SGD', unit: 'unit', as_of: old, source: 'SRC_FX', delayed_by: 0, status: 'ok' }],
    inv_sync_status: [{ source: '_job', last_ok_at: new Date(now - 5 * 60e3).toISOString(), last_error: null, last_error_at: null, backoff_until: null },
      { source: 'SRC_FX', last_ok_at: old, last_error: 'no data', last_error_at: new Date(now - 30 * 60e3).toISOString(), backoff_until: null }],
  };
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
    const R = ${JSON.stringify(R3)};
    localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 'qa', refresh_token: 'qa', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '${OWNER}', email: '' } }));
    if (!(window.INVEST_CLOUD && window.INVEST_CLOUD.key)) localStorage.setItem('inv.cloud.key', 'sb_publishable_qa_test_only');
    const real = window.fetch.bind(window);
    window.fetch = (u, o) => { const s = String(u), m = s.match(/\\/rest\\/v1\\/([a-z_]+)/);
      if (m) return Promise.resolve(new Response(JSON.stringify(R[m[1]] || []), { status: 200, headers: { 'content-type': 'application/json' } }));
      if (/\\/auth\\/v1\\//.test(s)) return Promise.resolve(new Response('{"message":"test: not served"}', { status: 404 }));
      return real(u, o); };
  })();` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  const from = events.length;
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` });
  assert.ok(await until(`!!document.querySelector('#cross') || !!document.querySelector('#banner .feed-line')`, 20000), 'the page drew');
  assert.ok(await until(`!!document.querySelector('#banner .feed-line[data-market="FX"]')`, 8000), 'the FX line is shown');
  const line = await js(`document.querySelector('#banner .feed-line[data-market="FX"]').textContent`);
  assert.match(line, /^FX rates down: no new ECB rate since (Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2} [A-Z][a-z]{2} · .* · ≈ S\$ totals use the last rate$/, line);
  const thrown = events.slice(from).filter((e) => e.method === 'Runtime.exceptionThrown');
  assert.equal(thrown.length, 0, 'no exception');
});

// GO-LIVE GUARD (QA 2026-12-15, the owner's rule from day one: no test data on the real page). Run before every release.
// The REAL page (no ?fake=1), signed in as the owner, with Supabase answered inside the page by real-looking rows, in 2D and 3D:
// no visible text, hologram/card text or canvas text (every fillText/strokeText is recorded) may say "sample" / "SAMPLE" / "示例",
// or show a value from the hard-coded sample tables (the index levels and coin prices in assets/invest-office-3d.js, read from
// the file at test time). ?fake=1 (practice mode) may show samples, and the last test checks the detector does see them there.
//   node --test --test-concurrency=1 scripts/invest/test/no-sample.e2e.mjs
// Harness: office3d.e2e.mjs lines 1-96.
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


// INV_BASE=https://yapseng98.github.io/trading_pages/ runs it against the live site (Supabase is still answered in the page)
const base = () => process.env.INV_BASE || `http://127.0.0.1:${port}/`;
const OWNER = '00000000-0000-4000-8000-0000000000a1', NOWISO = new Date().toISOString();
const P = (market, symbol, price, prev, currency, source) => ({ market, symbol, price: String(price), prev_close: String(prev), currency, unit: market === 'GOLD' ? 'oz' : 'unit', as_of: NOWISO, fetched_at: NOWISO, source, delayed_by: 15, status: 'ok' });
// real-shaped brief rows (the strategist's payload, no signal rows: 29 Dec), so the brief board and the Signals wall draw real
// content: an empty table hid the board's "Made-up examples" footer from this guard (QA 2026-12-30)
const BR = (market, run, at, instruments, news) => ({ id: 'b-' + market, market, kind: 'brief', session_date: '2026-12-29', run, title: market + ' brief', created_at: at, seen_at: at,
  payload: { run, market, news, labels: ['For your own decisions; not financial advice.'], holdings: [], instruments, session_date: '2026-12-29' } });
const BI = (symbol, trend) => ({ symbol, trend, lines: [symbol + ': ' + trend + '.'] }), BN = ['News: not in the free version', 'Events calendar: not in the free version; check it before entering.'];
const BRIEFS = [BR('SG', 'asia_open', '2026-12-29T01:43:00Z', [BI('ES3', 'not enough data')], BN), BR('MY', 'asia_open', '2026-12-29T01:43:01Z', [BI('KLCI', 'not enough data')], BN),
  { id: 'b-ALL', market: 'ALL', kind: 'brief', session_date: '2026-12-29', run: 'asia_open', title: 'Pattern of the day', created_at: '2026-12-29T01:43:04Z', seen_at: '2026-12-29T01:43:04Z', payload: { run: 'asia_open', pattern: 'Pattern of the day: Double top on BTC (forming: watch the neckline).', reliability: 'Reliability: one input, never a signal by itself.' } },
  BR('US', 'us_open', '2026-12-29T14:39:05Z', [BI('SPY', 'uptrend')], BN), BR('GOLD', 'us_open', '2026-12-29T14:39:06Z', [BI('XAU', 'strong downtrend')], BN), BR('CRYPTO', 'us_open', '2026-12-29T14:39:07Z', [BI('BTC', 'downtrend')], BN)];
const ROWS = {
  inv_owner: [{ user_id: OWNER }],
  inv_holdings: [
    { id: 'h1', market: 'US', symbol: 'AAPL', quote_code: null, shares: '10', unit: 'unit', avg_cost: '150', currency: 'USD', account: null, note: null },
    { id: 'h2', market: 'MY', symbol: 'MAYBANK', quote_code: '1155', shares: '1000', unit: 'unit', avg_cost: '9.80', currency: 'MYR', account: null, note: null },
    { id: 'h3', market: 'CRYPTO', symbol: 'BTC', quote_code: null, shares: '0.05', unit: 'unit', avg_cost: '60000', currency: 'USD', account: null, note: null },
    { id: 'h4', market: 'GOLD', symbol: 'XAU-OZ', quote_code: null, shares: '1', unit: 'oz', avg_cost: '2400', currency: 'USD', account: null, note: null }],
  inv_prices: [P('US', 'AAPL', 231.42, 229.87, 'USD', 'SRC_US'), P('MY', 'MAYBANK', 10.36, 10.30, 'MYR', 'SRC_MY'), P('CRYPTO', 'BTC', 89312.5, 88140.1, 'USD', 'SRC_CRYPTO'),
    P('GOLD', 'XAU-OZ', 2651.3, 2644.8, 'USD', 'SRC_GOLD'), P('FX', 'USDSGD', 1.3467, 1.3452, 'SGD', 'SRC_FX'), P('FX', 'MYRSGD', 0.3021, 0.3019, 'SGD', 'SRC_FX')],
  inv_sync_status: [{ source: '_job', last_ok_at: NOWISO, last_error: null, last_error_at: null }], inv_briefs: BRIEFS,
};
// the hard-coded sample values, read from the 3D file so the guard follows any edit: index levels and the coins' made-up prices
const SRC3D = fs.readFileSync(path.join(ROOT, 'assets', 'invest-office-3d.js'), 'utf8');
const fmt2 = (v) => Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const SAMPLE_VALUES = [...new Set([...SRC3D.matchAll(/\blast: (\d+(?:\.\d+)?), prev: /g)].map((m) => fmt2(m[1]))
  .concat([...SRC3D.matchAll(/\['(?:ETH|SOL|BNB|XRP)', (\d+(?:\.\d+)?), /g)].map((m) => fmt2(m[1]))))];
const MARKER = /\bsamples?\b|示例|made-up|\bexamples?\b|虚构/i;   // "Made-up examples to show the layout" slipped past /sample/ (QA 2026-12-30)
const STUB = (rows) => `(() => {
  const R = ${JSON.stringify(rows)};
  localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 'qa', refresh_token: 'qa', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '${OWNER}', email: '' } }));
  if (!(window.INVEST_CLOUD && window.INVEST_CLOUD.key)) localStorage.setItem('inv.cloud.key', 'sb_publishable_qa_test_only');
  const real = window.fetch.bind(window);
  window.fetch = (u, o) => { const s = String(u), m = s.match(/\\/rest\\/v1\\/([a-z_]+)/);
    if (m) return Promise.resolve(new Response(JSON.stringify(R[m[1]] || []), { status: 200, headers: { 'content-type': 'application/json' } }));
    if (/\\/(auth|functions)\\/v1\\//.test(s)) return Promise.resolve(new Response('{"message":"test: not served"}', { status: 404 }));
    return real(u, o); };
})();`;
// every string drawn on any 2D canvas (the 3D walls, tickers, charts and labels are 2D canvases turned into textures)
const DRAWN = `(() => { window.__drawn = new Set(); for (const P of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) { if (!P) continue;
  for (const f of ['fillText', 'strokeText']) { const o = P.prototype[f]; P.prototype[f] = function (t, ...a) { if (window.__drawn.size < 20000) window.__drawn.add(String(t)); return o.call(this, t, ...a); }; } } })();`;
let scripts = [];
async function inject(...sources) { for (const id of scripts) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }).catch(() => {}); scripts = [];
  for (const s of sources) scripts.push((await send('Page.addScriptToEvaluateOnNewDocument', { source: s })).identifier); }
async function seen(view) {   // all text a person could read: the page, cards and holograms, and every canvas string
  if (view === '3d') {
    const ids = await js(`Object.keys(window.__io.VIEWS || {})`).catch(() => []);
    for (const v of ids) { await js(`window.__io.goView && window.__io.goView(${JSON.stringify(v)})`).catch(() => {}); await sleep(400); }
    for (const [k, id] of [['trend', 'US'], ['trend', 'SG'], ['trend', 'MY'], ['trend', 'GOLD'], ['trend', 'BTC'], ['trend', 'COINS'], ['block', 'US'], ['block', 'MY'], ['block', 'CRYPTO'], ['block', 'GOLD']]) {
      await js(`try { window.__io.openCard(${JSON.stringify(k)}, ${JSON.stringify(id)}) } catch (e) {}`).catch(() => {}); await sleep(250);
      await js(`(window.__cards = window.__cards || []).push((document.getElementById('card') || {}).innerText || '')`).catch(() => {});
    }
  }
  return js(`({ dom: document.body.innerText, cards: (window.__cards || []).join('\\n'), drawn: [...(window.__drawn || [])] })`);
}
function offenders(t) {
  const lines = [t.dom, t.cards, ...t.drawn].join('\n').split('\n').map((s) => s.trim()).filter(Boolean);
  return { marker: [...new Set(lines.filter((s) => MARKER.test(s)))].slice(0, 8), values: [...new Set(lines.filter((s) => SAMPLE_VALUES.some((v) => s.includes(v))))].slice(0, 8) };
}
test('NS-1: the real page in 2D (signed in, real-looking rows) shows no sample text and no hard-coded sample value', async () => {
  await inject(STUB(ROWS), DRAWN);
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base()}invest.html?show=2d` });
  assert.ok(await until(`!!document.getElementById('blocks')`, 20000), 'the 2D office loaded');
  await sleep(1500);
  const o = offenders(await seen('2d'));
  assert.deepEqual(o, { marker: [], values: [] }, 'no sample on the real 2D page');
});
test('NS-2: the real page in 3D (walls, tickers, charts, cards and holograms) shows no sample text and no hard-coded sample value', async () => {
  await inject(STUB(ROWS), DRAWN);
  await send('Emulation.setDeviceMetricsOverride', { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${base()}invest.html?show=3d` });
  assert.ok(await until(`!!(window.__io && window.__io.frames > 0)`, 30000), 'the 3D office started');
  await sleep(1500);
  const o = offenders(await seen('3d'));
  assert.deepEqual(o, { marker: [], values: [] }, 'no sample on the real 3D page (sample values looked for: ' + SAMPLE_VALUES.join(', ') + ')');
});
test('NS-3: the detector works: practice mode (?fake=1) may show samples, and it does see them there', async () => {
  await inject(DRAWN);
  await send('Page.navigate', { url: `${base()}invest.html?fake=1&show=3d` });
  assert.ok(await until(`!!(window.__io && window.__io.frames > 0)`, 30000), 'the practice 3D office started');
  await sleep(1500);
  const o = offenders(await seen('3d'));
  assert.ok(o.marker.length > 0 || o.values.length > 0, 'practice mode shows its samples, and the guard sees them');
});

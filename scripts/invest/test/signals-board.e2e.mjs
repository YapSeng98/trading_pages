// Signals board hotfix (owner 30 Dec "the signal board is not useful"; QA qa/signals-bug-20261230, Strategist 2026-12-30 §B).
// The REAL page (no ?fake), signed in as the owner, Supabase answered in the page with real-shaped brief rows (the strategist's
// own payload shape, no signal rows: the state of 29-30 Dec). Every string drawn on a 2D canvas is recorded with its box,
// per canvas, from its latest full repaint. Each test fails on the live build e4230e6d / 030c530b.
//   node --test --test-concurrency=1 scripts/invest/test/signals-board.e2e.mjs
// SB-1 the brief board's footer says "Made-up examples" only in practice mode (the desk's hover label: no-sample.e2e NS-2)
// SB-2 the header shows the newest brief's own time (Tue 29 Dec, 22:39 SGT), not the page clock
// SB-3 no signal: one line per market on the board, the desk card, the Signals wall and tab; never "the first comes at the next market open"
// SB-4 the trend column: each market's first instrument with data; KLCI (no data code) and ES3 (no bars): "KLCI: no daily data yet"
// SB-5 XAUUSD: the label and its value never overlap (390 and 1366), and the value doesn't repeat the name
// SB-6 headlines and the pattern: nothing cut; "Headlines: not available yet" for the job's placeholder; no "Pattern of the day:" twice
// SB-7 390 and 1366, 2D and 3D: 0 page errors; practice mode keeps its sample footer (the guard sees it)
// Harness: no-sample.e2e.mjs (Chrome over CDP). No fixed waits: every read waits for its condition.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png' };
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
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
async function until(expr, ms = 20000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr).catch(() => false)) return true; await tick(80); } return false; }
// a value that has stopped changing (4 reads in a row)
async function stable(expr, ms = 20000) { const t0 = Date.now(); let last = null, same = 0; while (Date.now() - t0 < ms) { const v = JSON.stringify(await js(expr).catch(() => null)); same = v === last && v !== 'null' ? same + 1 : 0; last = v; if (same >= 4) return JSON.parse(v); await tick(120); } return JSON.parse(last || 'null'); }
const errors = (from) => events.slice(from).filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error')).map((e) => JSON.stringify(e.params).slice(0, 240));

before(async () => {
  port = await freePort(4861);
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel);
    if (req.method !== 'GET' || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1');
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'invest-sb-e2e-'));
  chrome = spawn(CHROME, ['--headless=new', '--enable-unsafe-swiftshader', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let wsUrl = '';
  for (let i = 0; i < 200 && !wsUrl; i++) { try { const [p, pp] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); wsUrl = `ws://127.0.0.1:${p}${pp}`; } catch { await tick(50); } }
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
  for (const m of ['Page.enable', 'Runtime.enable', 'Network.enable']) await send(m);
  await send('Network.setBlockedURLs', { urls: ['*binance.vision*', '*gold-api.com*', '*tradingview.com*', '*supabase.co*'] });
});
after(async () => {
  try { ws && ws.close(); } catch { /* closed */ }
  if (chrome && chrome.exitCode == null) { const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill('SIGTERM'); await Promise.race([gone, tick(3000)]); if (chrome.exitCode == null) chrome.kill('SIGKILL'); }
  server && server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* left */ }
});

// ---------------------------------------------------------------- the book: real-shaped briefs of Tue 29 Dec, no signal rows
const OWNER = '00000000-0000-4000-8000-0000000000a1', NOWISO = new Date().toISOString();
const NEWS_SGMY = ['News: not in the free version', 'Events calendar: not in the free version; check it before entering.'];
const NEWS = ['News: not in the free version yet (Finnhub news is checked at the first live run)', 'Events calendar: not in the free version; check it before entering.'];
const B = (market, run, at, instruments, news) => ({ id: 'b-' + market + '-' + run, market, kind: 'brief', session_date: '2026-12-29', run, title: market + ' brief · 2026-12-29', created_at: at, seen_at: at,
  payload: { run, market, news, labels: ['For your own decisions; not financial advice.', 'Rule-based brief made by code (no AI).'], holdings: [], instruments, session_date: '2026-12-29' } });
const I = (symbol, trend) => ({ symbol, trend, lines: [symbol + ': ' + trend + '.'] });
export const BRIEFS = [
  B('SG', 'asia_open', '2026-12-29T01:43:00.000Z', [I('ES3', 'not enough data')], NEWS_SGMY),
  B('MY', 'asia_open', '2026-12-29T01:43:01.000Z', [I('KLCI', 'not enough data')], NEWS_SGMY),
  { id: 'b-ALL', market: 'ALL', kind: 'brief', session_date: '2026-12-29', run: 'asia_open', title: 'Pattern of the day · Inverse head and shoulders on UCHITEC (forming: watch the neckline).', created_at: '2026-12-29T01:43:04.000Z', seen_at: '2026-12-29T01:43:04.000Z',
    payload: { run: 'asia_open', pattern: 'Pattern of the day: Inverse head and shoulders on UCHITEC (forming: watch the neckline).', reliability: 'Reliability: in our gold replay, patterns traded alone averaged +0.01R; treat a pattern as one input, never as a signal by itself.' } },
  B('US', 'us_open', '2026-12-29T14:39:05.000Z', [I('SPY', 'uptrend')], NEWS),
  B('GOLD', 'us_open', '2026-12-29T14:39:06.000Z', [I('XAU', 'strong downtrend')], NEWS),
  B('CRYPTO', 'us_open', '2026-12-29T14:39:07.000Z', [I('BTC', 'downtrend'), I('ETH', 'downtrend'), I('LTC', 'strong downtrend')], NEWS),
];
const P = (market, symbol, price, prev, currency, source) => ({ market, symbol, price: String(price), prev_close: String(prev), currency, unit: market === 'GOLD' ? 'oz' : 'unit', as_of: NOWISO, fetched_at: NOWISO, source, delayed_by: 15, status: 'ok' });
const ROWS = {
  inv_owner: [{ user_id: OWNER }],
  inv_holdings: [{ id: 'h1', market: 'US', symbol: 'AAPL', quote_code: null, shares: '10', unit: 'unit', avg_cost: '150', currency: 'USD', account: null, note: null },
    { id: 'h4', market: 'GOLD', symbol: 'XAU-OZ', quote_code: null, shares: '1', unit: 'oz', avg_cost: '2400', currency: 'USD', account: null, note: null }],
  inv_prices: [P('US', 'AAPL', 231.42, 229.87, 'USD', 'SRC_US'), P('GOLD', 'XAU-OZ', 2651.3, 2644.8, 'USD', 'SRC_GOLD'), P('FX', 'USDSGD', 1.3467, 1.3452, 'SGD', 'SRC_FX')],
  inv_sync_status: [{ source: '_job', last_ok_at: NOWISO, last_error: null, last_error_at: null }], inv_briefs: BRIEFS,
};
const STUB = (rows, tab) => `(() => {
  const R = ${JSON.stringify(rows)};
  localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 'qa', refresh_token: 'qa', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: '${OWNER}', email: '' } }));
  if (!(window.INVEST_CLOUD && window.INVEST_CLOUD.key)) localStorage.setItem('inv.cloud.key', 'sb_publishable_qa_test_only');
  ${tab ? `localStorage.setItem('inv.tab', ${JSON.stringify(tab)});` : ''}
  const real = window.fetch.bind(window);
  window.fetch = (u, o) => { const s = String(u), m = s.match(/\\/rest\\/v1\\/([a-z_]+)/);
    if (m) return Promise.resolve(new Response(JSON.stringify(R[m[1]] || []), { status: 200, headers: { 'content-type': 'application/json' } }));
    if (/\\/(auth|functions)\\/v1\\//.test(s)) return Promise.resolve(new Response('{"message":"test: not served"}', { status: 404 }));
    return real(u, o); };
})();`;
// every canvas string with its box, per canvas, since that canvas's latest full repaint (a fill over the whole canvas)
const DRAWN = `(() => { window.__cv = new Map(); let n = 0; const id = (cv) => cv.__sb || (cv.__sb = ++n);
  for (const P of [window.CanvasRenderingContext2D, window.OffscreenCanvasRenderingContext2D]) { if (!P) continue;
    for (const f of ['fillRect', 'clearRect']) { const o = P.prototype[f]; P.prototype[f] = function (x, y, w, h) { const cv = this.canvas; if (cv && x <= 0 && y <= 0 && w >= cv.width && h >= cv.height) window.__cv.set(id(cv), []); return o.call(this, x, y, w, h); }; }
    const o = P.prototype.fillText; P.prototype.fillText = function (t, x, y, mw) { const cv = this.canvas; if (cv) { const k = id(cv); if (!window.__cv.has(k)) window.__cv.set(k, []); const L = window.__cv.get(k);
      if (L.length < 4000) { const w = this.measureText(String(t)).width, a = this.textAlign, l = a === 'right' || a === 'end' ? x - w : a === 'center' ? x - w / 2 : x; L.push({ t: String(t), l: Math.round(l), r: Math.round(l + w), y: Math.round(y), cw: cv.width }); } }
      return o.call(this, t, x, y, mw); }; } })();`;
let scripts = [];
async function inject(...sources) { for (const id of scripts) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: id }).catch(() => {}); scripts = [];
  for (const s of sources) scripts.push((await send('Page.addScriptToEvaluateOnNewDocument', { source: s })).identifier); }
const board = (marker) => `(() => { for (const L of window.__cv.values()) if (L.some((x) => x.t === ${JSON.stringify(marker)})) return L; return null; })()`;
async function open3d(width, { fake = false } = {}) {
  await inject(...(fake ? [] : [STUB(ROWS)]), DRAWN);
  await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 });
  const from = events.length;
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=3d${fake ? '&fake=1' : ''}` });
  assert.ok(await until(`!!(window.__io && window.__io.frames > 0)`, 30000), '3D started');
  // the brief board, once painted with the brief rows (its trend rows are drawn only from briefs)
  const strat = await stable(`(() => { const L = ${board("TODAY'S BRIEF")}; return L && L.some((x) => x.t === 'Crypto' || x.t === 'US') ? L : null; })()`);
  return { from, strat };
}
const texts = (L) => (L || []).map((x) => x.t);
const NO_SIG = { CRYPTO: 'No signal today. A signal needs one of the 7 tested coins', GOLD: 'No signal: trend facts only.', US: 'No signal: no tested signal rule for US stocks yet.', SG: 'No signal: no tested signal rule yet.' };
const NEXT_OPEN = /the first comes at the next market open/;

for (const width of [1366, 390]) {
  // one load per width; each fix is its own test below, so a fail-before shows every one of them
  const V = {};
  test(`SB-0 (${width}): the real 3D page loads with the brief rows, and the board, the wall and the desk card are read`, async () => {
    const { from, strat } = await open3d(width);
    assert.ok(strat, 'the brief board painted with the brief rows');
    V.strat = strat; V.t = texts(strat); V.all = V.t.join('\n');
    V.wall = await stable(`(() => { const L = ${board('Only spot coin longs are SIGNAL (with entry, SL and TP); the rest is WATCH, with no trade levels.')}; return L && L.length > 3 ? L.map((x) => x.t) : null; })()`);
    await js(`window.__io.openCard('strat', 'strat')`);
    assert.ok(await until(`/Today's brief/.test((document.getElementById('card') || {}).innerText || '')`), 'the desk card opened');
    V.card = await js(`document.getElementById('card').innerText`);
    V.errors = errors(from);
  });
  const row = (label) => { const lab = V.strat.find((x) => x.t === label && x.l < 120); if (!lab) return null; return V.strat.filter((x) => x.y === lab.y && x.l > lab.l && x.l < 700); };
  const val = (label) => (row(label) || []).map((x) => x.t).join(' ');
  test(`SB-1 (${width}): the real board's footer is not "Made-up examples"`, () => {
    assert.ok(!/Made-up examples/.test(V.all), 'no "Made-up examples" on the real board: ' + V.t.filter((x) => /Made-up/.test(x)));
    assert.ok(V.t.includes('Rule-based brief made by code (no AI). Not advice: you decide.'), 'the real footer');
    assert.ok(!/Made-up/.test(V.card), 'nor on the desk card');
  });
  test(`SB-2 (${width}): the header shows the newest brief's own time, not the page clock`, () => {
    assert.ok(V.t.includes('Market Strategist · Brief · Tue 29 Dec, 22:39 SGT'), V.t.filter((x) => /^Market Strategist/.test(x)).join(' | '));
  });
  test(`SB-3 (${width}): no signal: one line per market on the board, the wall and the desk card; never "the first comes at the next market open"`, () => {
    for (const [m, words] of Object.entries(NO_SIG)) assert.ok(V.all.replace(/\n/g, ' ').includes(words.split(' ').slice(0, 6).join(' ')), `the board: ${m}'s no-signal line: ` + words);
    assert.ok(V.wall && !NEXT_OPEN.test(V.wall.join(' ')) && V.wall.join(' ').includes('No signal today. A signal needs one'), 'the wall: ' + (V.wall || []).slice(0, 6).join(' | '));
    assert.ok(V.card.includes('Crypto · No signal today.') && !NEXT_OPEN.test(V.card), 'the desk card: ' + V.card.slice(0, 400));
    assert.ok(!NEXT_OPEN.test(V.all));
  });
  test(`SB-4 (${width}): the trend column: each market's first instrument with data; KLCI and ES3 say "no daily data yet"`, () => {
    assert.deepEqual(['Crypto', 'US', 'MY', 'SG'].map(val), ['BTC: downtrend', 'SPY: uptrend', 'KLCI: no daily data yet', 'ES3: no daily data yet']);
  });
  test(`SB-5 (${width}): XAUUSD: the label and its value never overlap, and the value doesn't repeat the name`, () => {
    const g = V.strat.find((x) => x.t === 'XAUUSD' && x.l < 120), gv = row('XAUUSD') || [];
    assert.ok(g && gv.length === 1, 'the XAUUSD row: ' + JSON.stringify([g, gv]));
    assert.equal(gv[0].t, 'strong downtrend', 'the value does not repeat "XAUUSD"');
    assert.ok(gv[0].l >= g.r + 12, `no overlap: the label ends at ${g.r}, the value starts at ${gv[0].l}`);
    for (const k of ['Crypto', 'US', 'MY', 'SG']) { const lab = V.strat.find((x) => x.t === k && x.l < 120), v = (row(k) || [])[0]; assert.ok(lab && v && v.l >= lab.r + 12 && v.r <= 672, `${k}'s value inside its column, past its label`); }
  });
  test(`SB-6 (${width}): headlines and the pattern: nothing cut, "Headlines: not available yet", no "Pattern of the day:" twice`, () => {
    assert.ok(V.t.includes('• Headlines: not available yet') && !/News: not in the free version/.test(V.all), 'the job\'s placeholder reads "Headlines: not available yet"');
    assert.deepEqual(V.t.filter((x) => x.endsWith('…')), [], 'nothing on the board is cut with "…"');
    const pat = V.strat.filter((x) => x.l >= 1060 && x.y >= 830 && x.y < 1100);
    assert.ok(pat.length >= 1 && pat.every((x) => x.r <= 2016), 'the pattern stays inside its box: ' + JSON.stringify(pat.map((x) => [x.t.slice(0, 40), x.r])));
    assert.ok(pat[0].t.startsWith('Inverse head and shoulders on UCHITEC'), '"Pattern of the day:" is not repeated: ' + pat[0].t);
    assert.deepEqual(V.strat.filter((x) => x.l < 1040 && x.y >= 830 && x.y < 1100 && x.r > 1032).map((x) => x.t), [], 'headlines inside their box');
    // the board is drawn on a 2048-wide plan (scaled to its canvas): nothing past its 16-px margin
    assert.deepEqual(V.strat.filter((x) => x.r > 2048 - 16).map((x) => [x.t.slice(0, 60), x.l, x.r]), [], 'no text past the board\'s edge');
  });
  test(`SB-7 (${width}): 0 page errors in 3D`, () => { assert.deepEqual(V.errors, []); });
  test(`SB-3/SB-7 (${width}): the 2D Signals tab says why there is no signal, per market, with 0 page errors`, async () => {
    await inject(STUB(ROWS, 'signals'));
    await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 });
    const from = events.length;
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` });
    const lines = await stable(`(() => { const u = document.querySelector('.tr-list'); return u && u.children.length ? [...u.querySelectorAll('.tr-empty')].map((x) => x.textContent.trim()) : null; })()`);
    assert.ok(lines, 'the Signals tab drew its list');
    assert.ok(!lines.some((x) => NEXT_OPEN.test(x)), 'SB-3: never "the first comes at the next market open": ' + lines);
    assert.deepEqual(lines.map((x) => x.split(' · ')[0]), ['Crypto', 'XAUUSD', 'US', 'SG', 'MY'], 'SB-3: one line per market: ' + lines);
    assert.ok(lines[0].includes('No signal today.'), lines[0]);
    assert.deepEqual(errors(from), [], 'SB-7: no page errors');
  });
}
test('SB-8 (CR 2026-12-30 M1): every changed script gets a new cache key, past the released Signals hotfix\'s (app 18, signals 7, the 3D module 16), so a normal reload never mixes old and new files', () => {
  const html = fs.readFileSync(path.join(ROOT, 'invest.html'), 'utf8'), app = fs.readFileSync(path.join(ROOT, 'assets', 'invest-app.js'), 'utf8');
  const key = (src, re) => Number((src.match(re) || [])[1] || 0);
  // the Signals hotfix (released first): invest-app.js?v=18, invest-signals.js?v=7, the 3D module ?v=16; the RC moves past them
  const mod = key(app, /import\('\.\/invest-office-3d\.js\?v=(\d+)'\)/) || key(app, /OFFICE_MODULE = '\.\/invest-office-3d\.js\?v=(\d+)'/);
  assert.ok(key(html, /assets\/invest-app\.js\?v=(\d+)/) > 18, 'invest-app.js: past 18');
  assert.ok(key(html, /assets\/invest-signals\.js\?v=(\d+)/) > 7, 'invest-signals.js: past 7');
  assert.ok(mod > 16, 'the 3D module: past 16');
  // the other scripts this release changes, each past origin/main de78d826's key
  for (const [f, was] of [['invest-figures', 4], ['invest-data', 2], ['invest-live', 2], ['invest-watchlist', 3], ['invest-trading.css', 4]]) assert.ok(key(html, new RegExp('assets/' + f.replace('.', '\\.') + '(?:\\.js)?\\?v=(\\d+)')) > was, f + ': past ' + was);
});
test('SB-7: practice mode (?fake=1) keeps its sample footer and sample label (practice stays labelled)', async () => {
  const { strat } = await open3d(1366, { fake: true });
  const L = strat || (await stable(board("TODAY'S BRIEF")));
  assert.ok(texts(L).some((x) => /Made-up examples/.test(x)), 'practice mode still says "Made-up examples"');
});

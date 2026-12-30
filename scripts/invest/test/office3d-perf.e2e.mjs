// The 3D office's speed guards (review/perf-3d-live-2026-12-29.md §7): idle drawing, board repaints, WebKit freezes, the
// frame budget, draw calls, per-frame allocation, the quality step-down, parallel loading, the render settings, and no
// drawing when hidden. Real mode, signed in: Supabase, Binance and gold-api are answered INSIDE the page with a made-up
// book of 11 holdings (the Architect's kit, perf-3d-2026-12-29/kit/measure.mjs); a fake socket ticks once a second. Every
// outside request is aborted: nothing leaves the Mac, no owner login.
//   node --test --test-concurrency=1 scripts/invest/test/office3d-perf.e2e.mjs
//   SITE=<folder> serves another copy (the base, for fail-before). PLAYWRIGHT=<path to playwright/index.mjs>.
// Playwright 1.63 (Chrome for Chromium with Metal, WebKit 2359 cached) is required on the team Mac: a missing one FAILS
// unless PERF_ALLOW_SKIP=1. The frame budget (test 4) is gated only when the load average is under 6; otherwise it reports.
// Run perf on a quiet machine, with the browser to itself.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const ROOT = path.resolve(process.env.SITE || REPO);
const PW_PATH = process.env.PLAYWRIGHT || '/Users/ycs/Claude System/HR Management System/node_modules/playwright/index.mjs';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let PW = null, pwWhy = '';
try { PW = await import(PW_PATH); } catch (e) { pwWhy = 'Playwright not found at ' + PW_PATH + ' (set PLAYWRIGHT=)'; }
const needPW = (t) => { if (PW) return true; if (process.env.PERF_ALLOW_SKIP === '1') { t.skip(pwWhy); return false; } assert.fail(pwWhy); };
const LOAD = () => os.loadavg()[0];

// ---------------------------------------------------------------- the site, as GitHub Pages serves it (gzip)
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
const gz = new Map();
let server, PORT;
async function freePort(from) { for (let p = from; p < from + 300; p++) { const ok = await new Promise((res) => { const s = net.createServer().once('error', () => res(false)).listen(p, '127.0.0.1', () => s.close(() => res(true))); }); if (ok) return p; } throw new Error('no port'); }
before(async () => {
  PORT = await freePort(5631);
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, ''), file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    if (/gzip/.test(req.headers['accept-encoding'] || '') && /text|json|svg/.test(type)) {
      if (!gz.has(file)) gz.set(file, zlib.gzipSync(fs.readFileSync(file), { level: 6 }));
      res.writeHead(200, { 'content-type': type, 'content-encoding': 'gzip', 'cache-control': 'no-store' }); res.end(gz.get(file)); return;
    }
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); fs.createReadStream(file).pipe(res);
  }).listen(PORT, '127.0.0.1');
});
after(() => { if (server) server.close(); });

// ---------------------------------------------------------------- the made-up book (real shapes; the kit's)
const NOWMS = Date.now(), iso = (t) => new Date(t).toISOString(), OWNER = '00000000-0000-4000-8000-0000000000a1';
const Pr = (m, s, p, pc, c, age, d = 15) => ({ market: m, symbol: s, price: String(p), prev_close: String(pc), currency: c, unit: m === 'GOLD' ? 'oz' : 'unit', as_of: iso(NOWMS - age * 60e3), source: 'SRC_' + m, delayed_by: d, status: 'ok' });
const Ho = (id, m, s, code, sh, cost, c, u = 'unit') => ({ id, market: m, symbol: s, quote_code: code, shares: String(sh), unit: u, avg_cost: String(cost), currency: c, account: null, note: null });
const bars = (m, s, base) => Array.from({ length: 260 }, (_, i) => { const d = new Date(NOWMS - (i + 1) * 864e5); if (m !== 'CRYPTO' && !(d.getUTCDay() % 6)) return null; const v = base * (1 + Math.sin(i / 9) * 0.04 + Math.cos(i / 23) * 0.03); return { market: m, symbol: s, bar_date: d.toISOString().slice(0, 10), open: String(v * 0.997), high: String(v * 1.01), low: String(v * 0.99), close: String(v) }; }).filter(Boolean);
const BOOK = {
  inv_owner: [{ user_id: OWNER }],
  inv_holdings: [Ho('h1', 'US', 'AAPL', null, 10, 150, 'USD'), Ho('h2', 'US', 'MSFT', null, 5, 300, 'USD'), Ho('h3', 'US', 'NVDA', null, 20, 100, 'USD'),
    Ho('h4', 'SG', 'D05', null, 100, 38, 'SGD'), Ho('h5', 'SG', 'C38U', null, 1000, 2.1, 'SGD'), Ho('h6', 'MY', 'MAYBANK', '1155', 1000, 9.8, 'MYR'), Ho('h7', 'MY', 'PBBANK', '1295', 2000, 4.2, 'MYR'),
    Ho('h8', 'CRYPTO', 'BTC', null, 0.05, 60000, 'USD'), Ho('h9', 'CRYPTO', 'ETH', null, 1, 2500, 'USD'), Ho('h10', 'CRYPTO', 'SOL', null, 10, 150, 'USD'), Ho('h11', 'GOLD', 'XAU-OZ', null, 2, 3000, 'USD', 'oz')],
  inv_prices: [Pr('US', 'AAPL', 231.42, 229.87, 'USD', 30), Pr('US', 'MSFT', 432.1, 430.2, 'USD', 30), Pr('US', 'NVDA', 141.3, 139.9, 'USD', 30), Pr('US', 'SPY', 601.2, 598.4, 'USD', 30),
    Pr('SG', 'D05', 44.1, 43.9, 'SGD', 30, 20), Pr('SG', 'C38U', 2.31, 2.28, 'SGD', 30, 20), Pr('SG', 'ES3', 3.95, 3.93, 'SGD', 30, 20), Pr('MY', 'MAYBANK', 10.36, 10.3, 'MYR', 200, 0), Pr('MY', 'PBBANK', 4.5, 4.48, 'MYR', 200, 0), Pr('MY', 'KLCI', 1612.3, 1608.1, 'MYR', 200, 0),
    Pr('CRYPTO', 'BTC', 89312.5, 88140.1, 'USD', 2, 0), Pr('CRYPTO', 'ETH', 3120.4, 3080.2, 'USD', 2, 0), Pr('CRYPTO', 'SOL', 190.1, 188.2, 'USD', 2, 0), Pr('GOLD', 'XAU-OZ', 3990, 3980, 'USD', 30, 0)],
  inv_sync_status: [{ source: '_job', last_ok_at: iso(NOWMS - 10 * 60e3), last_error: null, last_error_at: null, backoff_until: null }],
  inv_briefs: [], inv_symbol_status: [], inv_watchlist: [], inv_trades: [], pnl_trades: [], inv_price_ticks: [],
  inv_price_daily: [].concat(bars('US', 'SPY', 590), bars('SG', 'ES3', 3.9), bars('MY', 'KLCI', 1600), bars('GOLD', 'XAU-OZ', 3900), bars('CRYPTO', 'BTC', 88000), bars('US', 'AAPL', 225), bars('MY', 'MAYBANK', 10.2)),
};
// In the page, before any script: the sign-in, the answers, a fake coin socket, and the probes.
const stub = ({ R, OWNER, TICKS, REST_MS }) => {
  if (window.top !== window) return;   // the page only: an embedded chart's sandboxed frame may not read localStorage (its SecurityError is the test's, not the app's)
  localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 'qa', refresh_token: 'qa', expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: OWNER, email: '' } }));
  localStorage.setItem('inv.view', '3d');
  let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) >>> 0; return seed / 4294967296; };   // a price wiggle only
  const px = { BTCUSDT: 89300, ETHUSDT: 3120, SOLUSDT: 190 };
  window.__ws = []; window.__ticks = TICKS;
  window.WebSocket = class { constructor(u) { this.url = u; this.readyState = 0; this.streams = (u.split('streams=')[1] || '').split('/').map((x) => x.split('@')[0].toUpperCase()); window.__ws.push(this);
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 30);
      this.t = setInterval(() => { if (window.__ticks) for (const s of this.streams) this.tick(s, (px[s] || 100) * (1 + (rnd() - 0.5) * 0.0008)); }, 1000); }
    tick(s, p) { px[s] = p; this.onmessage && this.onmessage({ data: JSON.stringify({ stream: s.toLowerCase() + '@miniTicker', data: { e: '24hrMiniTicker', s, c: p.toFixed(2) } }) }); }
    close() { clearInterval(this.t); this.readyState = 3; this.onclose && this.onclose(); } send() {} };
  window.__btc = (k) => { for (const w of window.__ws) if (w.streams.includes('BTCUSDT')) w.tick('BTCUSDT', px.BTCUSDT * k); };
  const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
  const real = window.fetch.bind(window);
  window.__restAt = null;
  window.fetch = (u, o) => { const s = String(u), m = s.match(/\/rest\/v1\/([a-z_]+)/); o = o || {};
    if (s.startsWith('https://api.gold-api.com/')) return Promise.resolve(J({ name: 'Gold', price: 3990 + rnd() * 5, symbol: 'XAU', updatedAt: new Date().toISOString() }));
    if (s.startsWith('https://data-api.binance.vision/api/v3/klines')) { const d0 = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'); return Promise.resolve(J([[d0, '88500.00', '0', '0', '0', '0', d0 + 86399999]])); }
    if (s.startsWith('https://data-api.binance.vision/')) return Promise.resolve(J({ symbol: 'BTCUSDT', price: '89300.00' }));
    if (m) { const q = new URL(s).searchParams, rows = (R[m[1]] || []).filter((r) => [...q].every(([k, v]) => !v.startsWith('eq.') || !(k in r) || String(r[k]) === v.slice(3)));
      // a slow sign-in answer when asked (test 8): the holdings come back after REST_MS
      return new Promise((res) => setTimeout(() => { if (m[1] === 'inv_holdings' && window.__restAt === null) window.__restAt = performance.now(); res(J(rows)); }, REST_MS || 0)); }
    if (/\/(auth|functions)\/v1\//.test(s)) return Promise.resolve(new Response('{}', { status: 404 }));
    return real(u, o); };
  // probes: every rAF callback that drew (frames moved) is timed; optional GPU sync; drawn frames over 50 ms kept
  const P = window.__perf = { cb: [], sync: false, spikes: [], canvases: 0, first: 0 };
  const rawRaf = window.requestAnimationFrame.bind(window), buf = new Uint8Array(4);
  window.requestAnimationFrame = (f) => rawRaf((ts) => { const io = window.__io, n0 = io ? io.frames : 0, a = performance.now(); f(ts);
    const drew = io && io.frames !== n0; if (drew && P.sync) { const gl = io.renderer.getContext(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf); }
    if (drew) { const d = performance.now() - a; P.cb.push([a, d]); if (d > 50) P.spikes.push([Math.round(a), Math.round(d)]); }
    if (!P.first && window.__io && window.__io.frames > 0) P.first = performance.now(); });
  const ce = Document.prototype.createElement; Document.prototype.createElement = function (t, o) { if (String(t).toLowerCase() === 'canvas') P.canvases++; return ce.call(this, t, o); };
  // the board textures' versions (a version rises each time a texture is sent to the graphics chip again)
  // which object each canvas texture belongs to (same scene order as __texVers): for a failing check's message
  window.__texWho = () => { const io = window.__io, seen = new Set(), out = []; io.scene.traverse((o) => { const ms = o.material ? [].concat(o.material) : []; ms.forEach((mt) => { const t = mt && mt.map; if (t && t.isCanvasTexture && !seen.has(t)) { seen.add(t); let w = o, k = ''; while (w && !k) { const u = w.userData || {}; k = u.board ? 'board:' + u.board.kind + ':' + (u.board.id || '') : u.station ? 'monitor:' + u.station : u.kind || u.id || w.name || ''; w = w.parent; } out.push(k || o.type); } }); }); return out; };
  window.__texVers = () => { const io = window.__io, seen = new Set(), out = []; io.scene.traverse((o) => { const ms = o.material ? [].concat(o.material) : []; ms.forEach((mt) => { const t = mt && mt.map; if (t && t.isCanvasTexture && !seen.has(t)) { seen.add(t); out.push(t.version); } }); }); return out; };
};

const browsers = {};
async function launch(engine) {
  if (browsers[engine]) return browsers[engine];
  browsers[engine] = engine === 'webkit' ? await PW.webkit.launch({ headless: true })
    : await PW.chromium.launch({ executablePath: CHROME, headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist', '--enable-gpu', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
  return browsers[engine];
}
after(async () => { for (const b of Object.values(browsers)) await b.close().catch(() => {}); });
// One office: phone (390 x 844, touch: the engine's phone tier) or laptop (1366 x 768, DPR 2).
async function open({ engine = 'chromium', size = 'laptop', ticks = true, query = '', restMs = 0, network = null, dpr = null }) {
  const br = await launch(engine), phone = size === 'phone';
  const ctx = await br.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 768 }, deviceScaleFactor: dpr || (phone ? 3 : 2), isMobile: engine === 'chromium' ? phone : undefined, hasTouch: phone });
  await ctx.addInitScript(stub, { R: BOOK, OWNER, TICKS: ticks, REST_MS: restMs });
  const outside = []; await ctx.route((u) => !u.href.startsWith(`http://127.0.0.1:${PORT}/`), (r) => { outside.push(r.request().url()); r.abort(); });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
  let cdp = null;
  if (engine === 'chromium') { cdp = await ctx.newCDPSession(page); if (network) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: network[1], downloadThroughput: network[0] * 1000 / 8, uploadThroughput: 750 * 1000 / 8 }); } }
  await page.goto(`http://127.0.0.1:${PORT}/invest.html?show=3d${query}`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__io && window.__io.frames > 0, null, { timeout: 120000, polling: 100 });
  const ev = (f, a) => page.evaluate(f, a);
  return { page, ctx, cdp, errs, outside, ev, phone, close: () => ctx.close() };
}
const frames = (o) => o.ev(() => window.__io.frames);
async function drag(o, ms) {      // a slow orbit, like a person turning the island
  const vp = o.page.viewportSize(), cx = vp.width / 2, cy = vp.height * 0.45, t0 = Date.now();
  if (o.phone && o.cdp) {
    await o.cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
    for (let i = 0; Date.now() - t0 < ms; i++) { await o.cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx + Math.sin(i / 12) * 120, y: cy + Math.cos(i / 17) * 30 }] }); await sleep(16); }
    await o.cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); return;
  }
  await o.page.mouse.move(cx, cy); await o.page.mouse.down();
  for (let i = 0; Date.now() - t0 < ms; i++) { await o.page.mouse.move(cx + Math.sin(i / 12) * 160, cy + Math.cos(i / 17) * 40); await sleep(16); }
  await o.page.mouse.up();
}
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };

// ---------------------------------------------------------------- 1 · idle
test('P1 idle: with live ticks each second and no input, the phone tier draws at most 6 frames in 15 s, and so does a laptop after its 20 s of ambient motion (and with ?still=1)', async (t) => {
  if (!needPW(t)) return;
  const ph = await open({ size: 'phone' });
  await ph.page.waitForTimeout(3000);      // the opening's own frames settle
  let a = await frames(ph); await ph.page.waitForTimeout(15000); const phoneN = (await frames(ph)) - a;
  assert.deepEqual(ph.errs, []); await ph.close();
  const st = await open({ size: 'laptop', query: '&still=1' });
  await st.page.waitForTimeout(3000);
  a = await frames(st); await st.page.waitForTimeout(15000); const stillN = (await frames(st)) - a; await st.close();
  const lp = await open({ size: 'laptop' });
  await lp.page.waitForTimeout(21000);     // the 20 s of ambient motion after the opening
  a = await frames(lp); await lp.page.waitForTimeout(15000); const lapN = (await frames(lp)) - a; await lp.close();
  console.log(`  P1 frames in 15 s untouched: phone ${phoneN}, laptop ?still=1 ${stillN}, laptop after 20 s ${lapN} (load ${LOAD().toFixed(1)})`);
  assert.ok(phoneN <= 6, `phone tier drew ${phoneN} frames in 15 s untouched (at most 6)`);
  assert.ok(stillN <= 6, `laptop with ?still=1 drew ${stillN} frames in 15 s (at most 6)`);
  assert.ok(lapN <= 6, `laptop drew ${lapN} frames in 15 s after the 20 s ambient window (at most 6)`);
});

// ---------------------------------------------------------------- 2 · boards
test('P2 boards: one BTC tick repaints at most 6 price-driven boards, at most 2 clock-only ones and 8 in all (by texture index), at most once per 15 s, never during a drag', async (t) => {
  if (!needPW(t)) return;
  const o = await open({ size: 'laptop', ticks: false });
  // A round after a tick at the same price first: boards whose words follow the clock (the market clock, "updated N min ago")
  // repaint then, so the counted round holds what the price moved. A later same-price round counts the clock-only ones again.
  const round = async (k) => {
    await o.page.waitForTimeout(16000);    // past the 15 s window since the last round, and 5 s since any update
    const v0 = await o.ev(() => window.__texVers());
    await o.ev((k) => window.__btc(k), k);
    await o.page.waitForFunction((v0) => window.__texVers().some((v, i) => v !== v0[i]), v0, { timeout: 20000, polling: 100 }).catch(() => {});
    await o.page.waitForTimeout(1500);
    const v1 = await o.ev(() => window.__texVers());
    return { set: v1.map((v, i) => (v !== v0[i] ? i : -1)).filter((i) => i >= 0), of: v1.length };   // which textures, by index (scene order)
  };
  await round(1);
  // §7.2 (Architect, 2026-12-30): price-driven = re-sent in the +1 % round and NOT in the same-price round after it (by index,
  // never by count); clock-only = the same-price round's set
  const moved = await round(1.01), clockOnly = await round(1);
  const priceDriven = moved.set.filter((i) => !clockOnly.set.includes(i));
  console.log(`  P2 one BTC tick: ${moved.set.length} of ${moved.of} textures re-sent [${moved.set}]; clock-only [${clockOnly.set}]; price-driven [${priceDriven}]`);
  assert.ok(priceDriven.length >= 1 && priceDriven.length <= 6, `price-driven boards: ${priceDriven.length} [${priceDriven}] (1 to 6: the boards showing BTC or totals)`);
  assert.ok(clockOnly.set.length <= 2, `clock-only boards: ${clockOnly.set.length} [${clockOnly.set}] (at most 2: the market clock and "updated N min ago")`);
  assert.ok(moved.set.length <= 8, `all boards re-sent by the tick: ${moved.set.length} of ${moved.of} (at most 8)`);
  // ticks every second for 32 s: the moments when any board was re-sent
  await o.ev(() => { window.__ticks = true; });
  const rounds = []; let last = await o.ev(() => window.__texVers().join()), t0 = Date.now();
  while (Date.now() - t0 < 32000) { await sleep(250); const now = await o.ev(() => window.__texVers().join()); if (now !== last) { rounds.push(Date.now() - t0); last = now; } }
  const gaps = rounds.slice(1).map((x, i) => x - rounds[i]);
  console.log(`  P2 repaint rounds in 32 s of ticks: ${rounds.length} at ${rounds.map((x) => (x / 1000).toFixed(1)).join(', ')} s`);
  assert.ok(rounds.length <= 3 && gaps.every((g) => g >= 14000), `boards re-sent ${rounds.length} times in 32 s, gaps ${gaps.join(', ')} ms (at most once per 15 s)`);
  // a 17 s drag with ticks on: nothing re-sent while the finger is down
  // the office's own boards (walls, monitors, signs, ticker: redrawAll's set, counted by boardsPainted). Ambient life keeps its
  // own small canvases while a drag runs (the games' scoreboard, the lift's floor sign): those are not data boards (fix 3)
  const during = [], who = await o.ev(() => window.__texWho()); let base = await o.ev(() => [window.__io.boardsPainted, window.__texVers()]);
  const dragDone = drag(o, 17000); const td = Date.now();
  while (Date.now() - td < 16500) { await sleep(250); const now = await o.ev(() => [window.__io.boardsPainted, window.__texVers()]);
    // a board's texture belongs to a wall board or a monitor (userData.board / .station); ambient life's own canvases (the games'
    // scoreboard, the lift's floor sign) are not boards (CR S1: repaintBoard, when a trend series arrives, doesn't add to
    // boardsPainted, so the boards' texture versions are compared too)
    const boardTex = now[1].map((v, i) => (v !== base[1][i] && /^(board|monitor):/.test(who[i]) ? i + ' ' + who[i] : '')).filter(Boolean);
    if (now[0] !== base[0] || boardTex.length) during.push(`${Date.now() - td} ms: ${now[0] - base[0]} boards repainted; board textures re-sent: ${boardTex.join(', ') || 'none'}`);
    base = now; }
  await dragDone;
  assert.deepEqual(during, [], 'no board repainted during a drag');
  assert.deepEqual(o.errs, []); await o.close();
});

// ---------------------------------------------------------------- 3 · no freeze in WebKit
test('P3 WebKit, phone tier, 20 s of live ticks: no drawn frame over 50 ms after the first second', async (t) => {
  if (!needPW(t)) return;
  const o = await open({ engine: 'webkit', size: 'phone' });
  await o.page.waitForTimeout(1000);
  const from = await o.ev(() => performance.now());
  await o.page.waitForTimeout(20000);
  const spikes = await o.ev((from) => window.__perf.spikes.filter((s) => s[0] > from), from), n = await o.ev((from) => window.__perf.cb.filter((c) => c[0] > from).length, from);
  console.log(`  P3 WebKit phone: ${n} drawn frames, spikes over 50 ms: ${JSON.stringify(spikes)}`);
  assert.deepEqual(spikes, [], `drawn frames over 50 ms: ${JSON.stringify(spikes)}`);
  assert.deepEqual(o.errs, []); await o.close();
});

// ---------------------------------------------------------------- 4 · frame budget
test('P4 frame budget (quality frozen, GPU-synced orbit): laptop DPR 2 p50 ≤ 20 ms and p95 ≤ 26 ms; phone tier p95 ≤ 12 ms (gated only at load < 6)', async (t) => {
  if (!needPW(t)) return;
  const out = {};
  for (const size of ['laptop', 'phone']) {
    const o = await open({ size, ticks: false, query: '&nostep=1' });
    await o.page.waitForTimeout(2500);
    await o.ev(() => { window.__noStep = true; window.__perf.sync = true; window.__perf.cb.length = 0; });
    await drag(o, 5000);
    const cb = (await o.ev(() => window.__perf.cb.map((c) => c[1])));
    out[size] = { n: cb.length, p50: +pct(cb, 0.5).toFixed(1), p95: +pct(cb, 0.95).toFixed(1), q: await o.ev(() => window.__io.quality) };
    assert.deepEqual(o.errs, []); await o.close();
  }
  const load = LOAD();
  console.log(`  P4 GPU-synced orbit: laptop ${JSON.stringify(out.laptop)}, phone ${JSON.stringify(out.phone)}, load ${load.toFixed(1)}`);
  if (load >= 6) { t.diagnostic(`load average ${load.toFixed(1)} (≥ 6): budget reported, not gated`); return; }
  assert.ok(out.laptop.p50 <= 20 && out.laptop.p95 <= 26, `laptop p50 ${out.laptop.p50} ms (≤ 20), p95 ${out.laptop.p95} ms (≤ 26)`);
  assert.ok(out.phone.p95 <= 12, `phone tier p95 ${out.phone.p95} ms (≤ 12)`);
});

// ---------------------------------------------------------------- 5 · draw calls and triangles (guard)
test('P5 draw calls and triangles per view: phone ≤ 150 / 150k, laptop ≤ 300 / 500k', async (t) => {
  if (!needPW(t)) return;
  for (const size of ['phone', 'laptop']) {
    const o = await open({ size, ticks: false });
    const views = await o.ev(() => Object.keys(window.__io.VIEWS)), worst = [0, 0, ''];
    for (const v of views) {
      await o.ev((v) => { window.__io.goView(v, true); window.__io.stats.draws = [1e9, 0]; window.__io.stats.tris = [1e9, 0]; }, v);
      const f0 = await frames(o); await o.page.waitForFunction((f0) => window.__io.frames > f0 + 2, f0, { timeout: 10000, polling: 50 }).catch(() => {});
      const s = await o.ev(() => [window.__io.stats.draws[1], window.__io.stats.tris[1]]);
      if (s[0] > worst[0]) { worst[0] = s[0]; worst[2] = v; } worst[1] = Math.max(worst[1], s[1]);
    }
    const lim = size === 'phone' ? [150, 150000] : [300, 500000];
    console.log(`  P5 ${size}: worst ${worst[0]} draws (${worst[2]}), ${worst[1]} triangles over ${views.length} views`);
    assert.ok(worst[0] <= lim[0] && worst[1] <= lim[1], `${size}: ${worst[0]} draw calls (≤ ${lim[0]}), ${worst[1]} triangles (≤ ${lim[1]})`);
    assert.deepEqual(o.errs, []); await o.close();
  }
});

// ---------------------------------------------------------------- 6 · no per-frame allocation (guard)
test('P6 a 6 s orbit with ticks off makes no new canvas, keeps textures and geometries, and allocates under 1 MB', async (t) => {
  if (!needPW(t)) return;
  const o = await open({ size: 'laptop', ticks: false });
  await o.page.waitForTimeout(2500);
  const a = await o.ev(() => ({ cv: window.__perf.canvases, tex: window.__io.renderer.info.memory.textures, geo: window.__io.renderer.info.memory.geometries }));
  await o.cdp.send('HeapProfiler.enable'); await o.cdp.send('HeapProfiler.startSampling', { samplingInterval: 2048 });
  await drag(o, 6000);
  const { profile } = await o.cdp.send('HeapProfiler.stopSampling');
  let bytes = 0; const walk = (n) => { bytes += n.selfSize; (n.children || []).forEach(walk); }; walk(profile.head);
  const b = await o.ev(() => ({ cv: window.__perf.canvases, tex: window.__io.renderer.info.memory.textures, geo: window.__io.renderer.info.memory.geometries }));
  console.log(`  P6 orbit: canvases +${b.cv - a.cv}, textures ${a.tex}→${b.tex}, geometries ${a.geo}→${b.geo}, sampled ${(bytes / 1e6).toFixed(2)} MB`);
  assert.equal(b.cv - a.cv, 0, 'no new canvas while orbiting');
  assert.equal(b.tex, a.tex, 'textures unchanged'); assert.equal(b.geo, a.geo, 'geometries unchanged');
  assert.ok(bytes < 1e6, `sampled allocation ${(bytes / 1e6).toFixed(2)} MB (under 1 MB)`);
  assert.deepEqual(o.errs, []); await o.close();
});

// ---------------------------------------------------------------- 7 · the step-down waits for the drag to end
test('P7 forced slow frames during a 10 s drag: no frame over 50 ms, the quality holds while dragging, and steps down once the drag ends', async (t) => {
  if (!needPW(t)) return;
  const o = await open({ size: 'laptop', ticks: false });
  await o.page.waitForTimeout(3500);        // past the engine's first settle
  const q0 = await o.ev(() => window.__io.quality);
  // GPU-synced (a 1-pixel read after each frame), so a mid-drag reallocation shows as the freeze it is (perf-3d-live §5.6)
  await o.ev(() => { window.__io.forceSlow = true; window.__perf.sync = true; window.__perf.cb.length = 0; });
  const qs = []; const dragDone = drag(o, 10000); const td = Date.now();
  while (Date.now() - td < 9800) { await sleep(200); qs.push(await o.ev(() => window.__io.quality)); }
  await dragDone;
  const worst = Math.max(0, ...(await o.ev(() => window.__perf.cb.map((c) => c[1]))));
  const stepped = await o.page.waitForFunction((q0) => window.__io.quality === q0 + 1, q0, { timeout: 4000, polling: 50 }).then(() => true, () => false);
  await o.ev(() => { window.__io.forceSlow = false; });
  console.log(`  P7 quality during the drag ${[...new Set(qs)].join(',')} (from ${q0}); worst frame ${worst.toFixed(1)} ms; after the drag ${await o.ev(() => window.__io.quality)}`);
  assert.ok(qs.every((q) => q === q0), `the quality held during the drag (${[...new Set(qs)].join(',')}, from ${q0})`);
  assert.ok(worst <= 50, `worst drawn frame during the drag ${worst.toFixed(1)} ms (≤ 50)`);
  assert.ok(stepped, 'one step down after the drag ended');
  assert.deepEqual(o.errs, []); await o.close();
});

// ---------------------------------------------------------------- 8 · loading
test('P8 load: the 3D scripts download side by side, and start before the sign-in data comes back when 3D was the last view', async (t) => {
  if (!needPW(t)) return;
  const o = await open({ size: 'phone', network: [1600, 150], restMs: 1500 });
  const r = await o.ev(() => ({ res: performance.getEntriesByType('resource').filter((e) => /office\/(three\.r180|three-addons|kit\.js|charts\.js|invest-decor)|invest-office-3d\.js/.test(e.name))
    .map((e) => ({ f: e.name.split('/').pop().split('?')[0], start: Math.round(e.startTime), end: Math.round(e.responseEnd) })), restAt: Math.round(window.__restAt || 0) }));
  const order = ['three.r180', 'three-addons', 'kit.js', 'charts.js', 'invest-decor'];
  const scripts = order.map((k) => r.res.find((e) => e.f.startsWith(k))).filter(Boolean);
  console.log(`  P8 ${JSON.stringify(scripts)} · sign-in data at ${r.restAt} ms`);
  assert.equal(scripts.length, 5, 'the five scene scripts were asked for');
  scripts.slice(1).forEach((s, i) => assert.ok(s.start < scripts[i].end, `${s.f} started (${s.start} ms) before ${scripts[i].f} finished (${scripts[i].end} ms)`));
  assert.ok(r.restAt > 0 && scripts[0].start < r.restAt, `the first 3D script started at ${scripts[0].start} ms, before the sign-in data at ${r.restAt} ms`);
  const mod = r.res.find((e) => e.f === 'invest-office-3d.js');
  assert.ok(mod && mod.start < scripts[scripts.length - 1].end, `the engine module started (${mod && mod.start} ms) before the last scene script finished`);
  assert.deepEqual(o.errs, []); await o.close();
});

// ---------------------------------------------------------------- 9 · the render settings
test('P9 settings: no multisampling (or 2) on a laptop\'s glow target, no glow pass on the phone tier, a 2048 shadow map drawn only at the start', async (t) => {
  if (!needPW(t)) return;
  const lp = await open({ size: 'laptop', ticks: false });
  const L = await lp.ev(() => { const io = window.__io, c = io.composer; let sun = null; io.scene.traverse((x) => { if (x.isDirectionalLight && x.castShadow) sun = x; });
    return { samples: c ? (c.renderTarget1 || c.readBuffer).samples : null, shadow: sun ? sun.shadow.mapSize.x : null, shadowsOn: io.renderer.shadowMap.enabled }; });
  await lp.ev(() => { const sm = window.__io.renderer.shadowMap, r = sm.render.bind(sm); window.__shadowDraws = 0; sm.render = (...a) => { if (sm.needsUpdate) window.__shadowDraws++; return r(...a); }; });
  await drag(lp, 2500);
  const draws = await lp.ev(() => window.__shadowDraws); await lp.close();
  // the phone tier: count the frames that draw into an off-screen target (the glow chain does, many times a frame)
  const ph = await open({ size: 'phone', ticks: false });
  await ph.ev(() => { const r = window.__io.renderer, set = r.setRenderTarget.bind(r); window.__offscreen = 0; r.setRenderTarget = (tg, ...a) => { if (tg) window.__offscreen++; return set(tg, ...a); }; });
  await drag(ph, 2000);
  const P = await ph.ev(() => ({ composer: !!window.__io.composer, offscreenTargets: window.__offscreen, frames: window.__io.frames })); await ph.close();
  console.log(`  P9 laptop ${JSON.stringify(L)}, shadow redraws during a 2.5 s orbit ${draws}; phone composer ${JSON.stringify(P)}`);
  assert.ok(L.samples === 0 || L.samples === 2, `laptop glow target samples ${L.samples} (0 or 2)`);
  assert.ok(L.shadowsOn && L.shadow !== null && L.shadow <= 2048, `shadow map ${L.shadow} (≤ 2048)`);
  assert.equal(draws, 0, 'the shadow map is not redrawn while orbiting (drawn once at the start)');
  assert.ok(!P.composer && P.offscreenTargets === 0, `no glow chain on the phone tier (${P.offscreenTargets} off-screen draws while orbiting)`);
  // and in the source, so a later edit cannot bring them back unseen
  const src = fs.readFileSync(path.join(ROOT, 'assets', 'invest-office-3d.js'), 'utf8');
  assert.match(src, /samples:\s*(0|2)\b/, 'the source asks for 0 or 2 samples');
  assert.doesNotMatch(src, /mapSize\.set\(4096/, 'no 4096 shadow map in the source');
});

// ---------------------------------------------------------------- 10 · hidden tab and 2D view (guard)
test('P10 a hidden tab and the 2D view draw no frames, live ticks on', async (t) => {
  if (!needPW(t)) return;
  const o = await open({ size: 'laptop' });
  await o.page.waitForTimeout(2000);
  await o.ev(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
  let a = await frames(o); await o.page.waitForTimeout(3000); const hiddenN = (await frames(o)) - a;
  await o.ev(() => { delete document.hidden; delete document.visibilityState; document.dispatchEvent(new Event('visibilitychange')); });
  await o.page.click('#bFlat');
  await o.page.waitForFunction(() => { const h = document.getElementById('office3d'); return h && h.hidden; }, null, { timeout: 10000, polling: 100 });
  a = await frames(o); await o.page.waitForTimeout(3000); const flatN = (await frames(o)) - a;
  console.log(`  P10 frames in 3 s: hidden tab ${hiddenN}, 2D view ${flatN}`);
  assert.equal(hiddenN, 0, 'no frame while the tab is hidden'); assert.equal(flatN, 0, 'no frame in the 2D view');
  assert.deepEqual(o.errs, []); await o.close();
});

// ---------------------------------------------------------------- the minified vendor copies
// ---------------------------------------------------------------- 11 · an open panel (CR 2026-12-30 S2)
test('P11 an open holding panel with its chart is not rebuilt by updates that change nothing, and keeps the focus; a real change rebuilds it with the focus kept', async (t) => {
  const o = await open({ ticks: false }); t.after(() => o.close());
  const i = await o.ev(() => window.__io.OFFICE.zones.US.rows.findIndex((r) => r.sym === 'AAPL'));
  assert.ok(i >= 0, 'AAPL is held');
  await o.ev((k) => window.__io.openCard('holding', 'US:' + k), i);
  await o.page.waitForFunction(() => !!document.querySelector('#cardB .charts canvas'), null, { timeout: 20000, polling: 100 });   // its month of daily bars
  const frame = () => o.ev(() => new Promise((r) => requestAnimationFrame(() => r(true))));
  await o.ev(() => { window.__p = document.getElementById('cardB').firstElementChild; [...document.querySelectorAll('#cardB button')].pop().focus(); });
  for (let k = 0; k < 3; k++) { await o.ev(() => window.__io.update()); await frame(); }
  const same = await o.ev(() => ({ same: document.getElementById('cardB').firstElementChild === window.__p, chart: !!document.querySelector('#cardB .charts canvas'), focus: document.activeElement && document.activeElement.textContent }));
  console.log('  P11 after 3 updates:', JSON.stringify(same));
  assert.deepEqual(same, { same: true, chart: true, focus: 'All US stocks' }, 'not rebuilt, chart and focus kept');
  const forced = await o.ev(() => { const b = document.getElementById('cardB'); b.__sig = 'a change'; window.__io.update(); return { rebuilt: b.firstElementChild !== window.__p, focus: document.activeElement && document.activeElement.textContent }; });
  assert.deepEqual(forced, { rebuilt: true, focus: 'All US stocks' }, 'a change rebuilds the panel and the focus stays on the same control');
  assert.deepEqual(o.errs, []);
});
test('P0 the minified three.js and add-ons give the same r180 exports as the full files (no browser)', () => {
  const load = (files) => { const w = { AbortController, URL, TextDecoder, console, setTimeout, clearTimeout, performance }; w.window = w; w.self = w;
    w.document = { createElementNS: () => ({ style: {} }), createElement: () => ({ style: {}, getContext: () => null }) }; w.navigator = { userAgent: '' };
    const c = vm.createContext(w); for (const f of files) vm.runInContext(fs.readFileSync(path.join(ROOT, 'assets', 'office', f), 'utf8'), c, { filename: f }); return w; };
  const full = load(['three.r180.js', 'three-addons-v4.r180.js']);
  let mini = null, why = '';
  try { mini = load(['three.r180.min.js', 'three-addons-v4.r180.min.js']); } catch (e) { why = e.message; }
  assert.ok(mini, 'the minified copies load: ' + why);
  assert.equal(mini.THREE.REVISION, '180');
  assert.deepEqual(Object.keys(mini.THREE).sort(), Object.keys(full.THREE).sort(), 'the same THREE exports');
  assert.deepEqual(Object.keys(mini.THREE_ADDONS).sort(), Object.keys(full.THREE_ADDONS).sort(), 'the same add-on exports');
  const app = fs.readFileSync(path.join(ROOT, 'assets', 'invest-app.js'), 'utf8');
  assert.match(app, /'three\.r180\.min\.js', 'three-addons-v4\.r180\.min\.js'/, 'the page loads the minified copies');
});

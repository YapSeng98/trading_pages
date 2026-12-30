// invest.html end to end, in headless Chrome over the DevTools protocol, at 390 px (phone) and 1366 px (laptop).
// Fake-data mode with a fixed clock (Thu 10 Dec 2026, 15:30 SGT: MY and SG open, US closed): made-up holdings, no
// network, no Supabase. Every expected figure is worked by hand below. Chrome is closed at the end.
//   node --test --test-concurrency=1 scripts/invest/test/page.e2e.mjs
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
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, port, chrome, profile, ws, nextId = 1;
const pending = new Map(), events = [];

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
let session;
async function js(expr) {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }, session);
  if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text));
  return r.result.value;
}
async function until(expr, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr)) return true; await sleep(50); } return false; }
async function open(width, query) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 }, session);
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html${query}` }, session);
  assert.ok(await until(`document.readyState === 'complete' && document.getElementById('app').getAttribute('aria-busy') === 'false'`), 'the page loaded');
}

before(async () => {
  // a static server for the site (GET only, no listing, nothing outside the folder)
  port = await freePort(4797);
  server = http.createServer((req, res) => {
    const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '');
    const file = path.resolve(ROOT, rel);
    if (req.method !== 'GET' || !file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(file).pipe(res);
  }).listen(port, '127.0.0.1');
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'invest-e2e-'));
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
    else if (d.method) events.push(d);
  };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  session = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
  for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable', 'Network.enable']) await send(m, {}, session);
  // the page's live sources (Binance, gold-api.com) and TradingView: never reached from a test (a test stubs them in the page)
  await send('Network.setBlockedURLs', { urls: LIVE_HOSTS }, session);
});
after(async () => {
  try { ws && ws.close(); } catch { /* closed */ }
  if (chrome && chrome.exitCode == null) { const gone = new Promise((r) => chrome.once('exit', r)); chrome.kill('SIGTERM'); await Promise.race([gone, sleep(3000)]); if (chrome.exitCode == null) chrome.kill('SIGKILL'); }
  server && server.close();
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* left */ }
});

const BLOCK_TEXT = `(() => { const o = {}; document.querySelectorAll('.blk').forEach((b) => { const t = (c) => { const e = b.querySelector(c); return e ? e.textContent : null; };
  o[b.dataset.key] = { state: t('.badge'), value: t('.v-value .v'), cost: t('.v-cost .v'), pnl: t('.v-pnl .v'), pnlLabel: t('.v-pnl .k'), day: t('.v-day .v'), dayLabel: t('.v-day .k'),
    notes: t('.notes'), delayed: b.querySelectorAll('.badge.delayed').length, rows: [...b.querySelectorAll('.ln')].map((r) => r.dataset.symbol + ':' + r.dataset.status) }; });
  return o; })()`;

for (const width of [390, 1366]) {
  test(`P-${width}: every block's figures, badges and the approximate S$ total, by hand (${width} px)`, async () => {
    const from = events.length;
    await js(`localStorage.clear()`).catch(() => {});
    await open(width, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    const b = await js(BLOCK_TEXT);
    assert.deepEqual(Object.keys(b), ['US/USD', 'SG/SGD', 'SG/USD', 'MY/MYR', 'CRYPTO/USD', 'GOLD/USD'], 'market order, one block per market + currency');
    // MY (the book's B-MY + TENAGA without a price): 16,310.00 / 15,400.00 / +910.00 (+5.91%) / day +10.00 (+0.06%)
    assert.deepEqual([b['MY/MYR'].value, b['MY/MYR'].cost, b['MY/MYR'].pnl, b['MY/MYR'].day], ['RM 16,310.00', 'RM 15,400.00', '+RM 910.00 (+5.91%)', '+RM 10.00 (+0.06%)']);
    assert.equal(b['MY/MYR'].state, 'OPEN');
    // Bursa open 15:30, prices from 12:30 (before lunch): their age counts from the 14:30 reopen (data fix 5), 60 min > 20 + 20
    assert.equal(b['MY/MYR'].delayed, 2, 'Bursa open 15:30, prices from 12:30: 60 min after the 14:30 reopen > 20 + 20');
    assert.equal(b['MY/MYR'].notes, '1 holding left out (cost RM 1,350.00): no price. Includes 2 delayed prices.');
    assert.equal(b['MY/MYR'].pnlLabel, 'price PnL (excl. dividends)');
    // SG SGD: 11,500.00 / 11,200.00 / +300.00 (+2.68%) / day -40.00 of 11,540.00 (-0.35%); end-of-day prices while open: DELAYED
    assert.deepEqual([b['SG/SGD'].value, b['SG/SGD'].pnl, b['SG/SGD'].day, b['SG/SGD'].delayed], ['S$11,500.00', '+S$300.00 (+2.68%)', '-S$40.00 (-0.35%)', 2]);
    // SG USD (a USD-quoted REIT): 1,550.00 / -450.00 (-22.50%) / day -50.00 (-3.13%)
    assert.deepEqual([b['SG/USD'].value, b['SG/USD'].pnl, b['SG/USD'].day], ['US$1,550.00', '-US$450.00 (-22.50%)', '-US$50.00 (-3.13%)']);
    // Gold: 50 g at US$4,000/oz = 6,430.15 + 2 oz = 8,000.00 -> 14,430.15 / +3,430.15 (+31.18%) / day +72.12 (+0.50%)
    assert.deepEqual([b['GOLD/USD'].value, b['GOLD/USD'].pnl, b['GOLD/USD'].day], ['US$14,430.15', '+US$3,430.15 (+31.18%)', '+US$72.12 (+0.50%)']);
    // Crypto, 8 dp: 11,990.55 / +4,583.14 (+61.87%) / day +76.97 (+0.65%) since 08:00 SGT
    assert.deepEqual([b['CRYPTO/USD'].value, b['CRYPTO/USD'].pnl, b['CRYPTO/USD'].day, b['CRYPTO/USD'].dayLabel], ['US$11,990.55', '+US$4,583.14 (+61.87%)', '+US$76.97 (+0.65%)', 'Day change since 08:00 SGT (Thu 10 Dec)']);   // dated, also while open (the Accountant, 15 Dec)
    // US closed (02:30 New York): the day change is dated by the prices themselves (their close, Thu 10 Dec), not by
    // the calendar's last session (Wed 9 Dec), and the block says the two differ. The watch row is outside the totals.
    assert.deepEqual([b['US/USD'].state, b['US/USD'].value, b['US/USD'].pnl, b['US/USD'].day, b['US/USD'].dayLabel], ['CLOSED', 'US$25.00', '+US$2.50 (+11.11%)', '+US$0.04 (+0.16%)', 'Day change (Thu 10 Dec)']);
    assert.equal(b['US/USD'].notes, "The prices are from Thu 10 Dec; the market's last session was Wed 9 Dec.");
    assert.match(await js(`document.querySelector('.ln[data-symbol="FRAC"] .meta:nth-child(3)').textContent`), /close Thu 10 Dec/, 'the row and the label agree');
    assert.deepEqual(b['US/USD'].rows, ['FRAC:OK', 'WATCH:WATCH']);
    assert.equal(b['US/USD'].delayed, 0, 'no badge outside the session');
    // ≈ S$: 11,500.00 + 16,310.00 x 0.3 (4,893.00) + 1,550.00 x 1.3 (2,015.00) + 25.00 x 1.3 (32.50) + 11,990.55 x 1.3 (15,587.72)
    //       + 14,430.15 x 1.3 (18,759.20) = S$52,787.42
    assert.equal(await js(`document.querySelector('#cross h2').textContent`), 'All markets ≈ S$52,787.42');
    // each rate once (USDSGD serves four blocks), with its source and its own time (made-up FX rows: 14:30 SGT)
    const hint = await js(`document.querySelector('#cross .hint').textContent`);
    assert.match(hint, /^Approximate, converted only for this view at reference rates \(/);
    assert.equal(hint.split('USDSGD').length - 1, 1, 'USDSGD once: ' + hint);
    assert.equal(hint.split('MYRSGD').length - 1, 1, 'MYRSGD once: ' + hint);
    assert.match(hint, /USDSGD 1\.3000 \(sample price, [^)]*14:30 SGT\); MYRSGD 0\.3000 \(sample price, [^)]*14:30 SGT\)\)\. Each market below stays in its own currency\.$/, hint);
    // practice mode is unmistakable: the bold banner on top, in view, nothing hidden under it; prices say "sample"
    const pb = await js(`(() => { const b = document.getElementById('practice-banner'), r = b.getBoundingClientRect(), top = document.querySelector('header.top').getBoundingClientRect();
      return { text: b.textContent, weight: getComputedStyle(b).fontWeight, fixed: getComputedStyle(b).position, top: r.top, w: Math.round(r.width), iw: document.documentElement.clientWidth, clear: top.top >= r.bottom - 1, badge: document.querySelector('#who .badge').textContent }; })()`);
    assert.deepEqual([pb.text, pb.weight >= 700, pb.fixed, pb.top, pb.w, pb.clear, pb.badge], ['PRACTICE MODE: made-up prices; your entries are saved only in this browser', true, 'fixed', 0, pb.iw, true, 'PRACTICE']);
    assert.ok((await js(`document.getElementById('blocks').textContent`)).includes('sample price'), 'prices labelled sample');
    // layout
    const lay = await js(`({ sw: document.documentElement.scrollWidth, iw: innerWidth, cols: getComputedStyle(document.getElementById('blocks')).gridTemplateColumns.split(' ').length,
      small: [...document.querySelectorAll('button')].filter((x) => x.getClientRects().length && !x.classList.contains('link')).map((x) => x.getBoundingClientRect()).filter((r) => r.height < 44 || r.width < 44).length })`);
    assert.ok(lay.sw <= lay.iw, `no sideways scrolling: ${lay.sw} > ${lay.iw}`);
    assert.equal(lay.cols, width < 900 ? 1 : 3, 'one column on a phone, three on a laptop');
    assert.equal(lay.small, 0, 'every button is at least 44 x 44 px');
    const bad = events.slice(from).filter((e) => (e.method === 'Runtime.exceptionThrown') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
    assert.deepEqual(bad.map((e) => JSON.stringify(e.params).slice(0, 200)), [], 'no errors and no CSP violations');
    assert.deepEqual(events.slice(from).filter((e) => e.method === 'Network.requestWillBeSent' && !e.params.request.url.startsWith(`http://127.0.0.1:${port}/`)).map((e) => e.params.request.url), [], 'fake mode sends nothing anywhere');
  });
}

test('P-form: type once, the units question, edit in place and delete with a confirmation (390 px)', async () => {
  await js(`localStorage.clear()`).catch(() => {});
  await open(390, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
  const fill = (o) => js(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; }; ${Object.entries(o).map(([k, v]) => `set(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')} document.getElementById('f-save').click(); })()`);
  await fill({ 'f-symbol': 'bad sym', 'f-shares': '10', 'f-cost': '4.50' });
  assert.match(await js(`document.getElementById('form-err').textContent`), /^Symbol: capital letters/);
  await fill({ 'f-symbol': 'genting', 'f-shares': '10', 'f-cost': '4.50' });
  assert.equal(await js(`document.getElementById('units-hint').textContent`), '10 units: did you mean 10 lots? Bursa holdings are typed in units (shares). Press Save again to keep it.');
  await js(`document.getElementById('f-save').click()`);
  assert.ok(await until(`!!document.querySelector('.blk[data-key="MY/MYR"] .ln[data-symbol="GENTING"]')`), 'saved, upper-cased, in the MY block');
  assert.equal(await js(`document.querySelector('.ln[data-symbol="GENTING"]').dataset.status`), 'LEFT_OUT', 'no price yet: left out, not valued at cost');
  assert.match(await js(`document.querySelector('.blk[data-key="MY/MYR"] .notes').textContent`), /^2 holdings left out \(cost RM 1,395\.00\)/, 'TENAGA 1,350.00 + GENTING 10 x 4.50 = 45.00');
  assert.equal(await js(`document.querySelector('.blk[data-key="MY/MYR"] .v-value .v').textContent`), 'RM 16,310.00', 'the totals did not move');
  await js(`document.querySelector('.ln[data-symbol="GENTING"] button[aria-label="Edit GENTING"]').click()`);
  assert.equal(await js(`document.querySelector('#holding-form h2').textContent`), 'Edit GENTING');
  assert.equal(await js(`document.getElementById('f-symbol').value + '|' + document.getElementById('f-shares').value`), 'GENTING|10', 'the form holds the row');
  await fill({ 'f-shares': '1000' });
  assert.ok(await until(`(document.querySelector('.ln[data-symbol="GENTING"] .meta') || {}).textContent === '1,000 units at 4.50 avg'`), 'edited in place');
  assert.equal(await js(`document.querySelectorAll('.ln[data-symbol="GENTING"]').length`), 1, 'one row, not two');
  await js(`document.querySelector('.ln[data-symbol="GENTING"] button[aria-label="Delete GENTING"]').click()`);
  assert.equal(await js(`document.querySelector('.ln[data-symbol="GENTING"] .acts span').textContent`), 'Delete GENTING?', 'asks first');
  await js(`[...document.querySelectorAll('.ln[data-symbol="GENTING"] button')].find((x) => x.textContent === 'Yes, delete').click()`);
  assert.ok(await until(`!document.querySelector('.ln[data-symbol="GENTING"]')`), 'deleted');
  // gold in grams: the unit list appears and the cost reads "per gram"
  await js(`(() => { const m = document.getElementById('f-market'); m.value = 'GOLD'; m.dispatchEvent(new Event('change')); })()`);
  await js(`(() => { const u = document.getElementById('f-unit'); u.value = 'g'; })()`);
  assert.equal(await js(`[...document.getElementById('f-unit').options].map((o) => o.value).join(',')`), 'oz,g');
  assert.equal(await js(`document.getElementById('f-currency').value`), 'USD');
});

test('P-brief: the Strategist popup in fake mode: the oldest new item first; Mark seen, Later; nothing after a reload; the panel and "analysis missed"', async () => {
  await js(`localStorage.clear()`).catch(() => {});
  await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
  assert.ok(await until(`!document.getElementById('brief-pop').hidden`), 'a popup for the new items');
  const n = await js(`window.INVEST_SAMPLE_BRIEFS.length`);
  assert.match(await js(`document.querySelector('#brief-pop .pop-head').textContent`), new RegExp(`1 of ${n} new`));
  assert.match(await js(`document.getElementById('brief-pop').textContent`), /For your own decisions; not financial advice\. Markets can move against any signal\./);
  assert.ok(await js(`!!document.getElementById('pop-notify')`), 'notifications are asked from a button, never on load');
  assert.equal(await js(`document.getElementById('pop-chime').textContent`), 'Chime: off', 'the chime starts off');
  const t1 = await js(`document.getElementById('pop-title').textContent`);
  await js(`document.getElementById('pop-later').click()`);
  assert.notEqual(await js(`document.getElementById('pop-title').textContent`), t1, 'Later shows the next one');
  for (let i = 0; i < n + 2 && !(await js(`document.getElementById('brief-pop').hidden`)); i++) { await js(`document.getElementById('pop-seen').click()`); await sleep(60); }
  assert.equal(await js(`document.getElementById('brief-pop').hidden`), true, 'all seen (Later\'s one too, once marked)');
  await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
  await sleep(300);
  // the item put off with Later is still new after a reload; mark it seen too
  for (let i = 0; i < 3 && !(await js(`document.getElementById('brief-pop').hidden`)); i++) { await js(`document.getElementById('pop-seen').click()`); await sleep(60); }
  await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`); await sleep(300);
  assert.equal(await js(`document.getElementById('brief-pop').hidden`), true, 'nothing new after a reload');
  const panel = await js(`document.getElementById('brief-panel').textContent`);
  for (const want of ["Today's brief", 'LONG ETH (S2)', 'Risk 1%', 'XAUUSD: trend facts only; no signal rule passed testing for how you trade gold.', 'breakdown below the 20-day low; long signals only', 'Pattern of the day', 'MAYBANK: ', 'Rule-based brief made by code (no AI).']) assert.ok(panel.includes(want), `panel shows "${want}"`);
  assert.ok(!/SHORT|LONG XAU(USD)? \(S2\):/.test(panel), 'long signals only, and no gold signal');
  assert.ok(!/XAU\/USD|\bXAU\b|\bGold\b|黄金/.test(panel) && panel.includes('XAUUSD'), 'gold reads XAUUSD in the brief (T1)');
  assert.ok(!/XAU\/USD|\bGold\b|黄金/.test(await js(`document.body.textContent`)), 'and nowhere else on the page');
  assert.ok(!/buy now|sell now|must buy|must sell|guaranteed|sure win|risk-free/i.test(panel), 'no forbidden words');
  // after the US open + 90 minutes with no US brief: "analysis missed"
  await open(1366, `?fake=1&show=2d&now=${encodeURIComponent('2026-12-11T00:30:00+08:00')}`);
  assert.match(await js(`document.getElementById('brief-panel').textContent`), /US 22:30 analysis missed\./);
});

test('P-calendar: 2027 holidays on the page (Fri 1 Jan: MY and SG "CLOSED · holiday"); after the holiday list (Tue 4 Jan 2028) the badge says the calendar needs updating, never a bare OPEN (390 px)', async () => {
  const from = events.length;
  await js(`localStorage.clear()`).catch(() => {});
  await open(390, `?fake=1&show=2d&now=${encodeURIComponent('2027-01-01T10:00:00+08:00')}`);
  let b = await js(BLOCK_TEXT);
  assert.deepEqual([b['MY/MYR'].state, b['SG/SGD'].state, b['US/USD'].state, b['CRYPTO/USD'].state, b['GOLD/USD'].state], ['CLOSED · holiday', 'CLOSED · holiday', 'CLOSED', 'OPEN', 'CLOSED · holiday'],
    'New Year\'s Day in Kuala Lumpur and Singapore; US: Thu 31 Dec 21:00 EST; gold (M1b): CME shut for the 1 Jan trade date, never "OPEN" with a frozen price');
  await open(390, `?fake=1&show=2d&now=${encodeURIComponent('2028-01-04T10:00:00+08:00')}`);
  b = await js(BLOCK_TEXT);
  assert.deepEqual([b['MY/MYR'].state, b['SG/SGD'].state, b['SG/USD'].state, b['US/USD'].state, b['CRYPTO/USD'].state],
    ['OPEN · holiday calendar needs updating', 'OPEN · holiday calendar needs updating', 'OPEN · holiday calendar needs updating', 'CLOSED · holiday calendar needs updating', 'OPEN'], 'Mon 3 Jan 21:00 EST for the US');
  const fit = await js(`(() => { const e = document.querySelector('.blk[data-key="MY/MYR"] .badge'), r = e.getBoundingClientRect(), c = e.closest('.blk').getBoundingClientRect();
    return { warn: e.classList.contains('warn'), inside: r.left >= c.left && r.right <= c.right, sw: document.documentElement.scrollWidth, iw: innerWidth }; })()`);
  assert.deepEqual([fit.warn, fit.inside, fit.sw <= fit.iw], [true, true, true], 'amber, inside its card, no sideways scrolling at 390 px: ' + JSON.stringify(fit));
  const bad = events.slice(from).filter((e) => (e.method === 'Runtime.exceptionThrown') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
  assert.deepEqual(bad.map((e) => JSON.stringify(e.params).slice(0, 200)), [], 'no errors');
});

test('P-cloud: signed out, with the publishable key in the config the page offers sign-in only, and calls no one', async () => {
  // Since go-live (2026-12-15) assets/invest-config.js holds the project's publishable key (P-build checks it is one, never a
  // secret), so the page goes straight to sign-in; the key form only shows with an empty config.
  const from = events.length;
  await js(`localStorage.clear()`).catch(() => {});
  await open(390, '');
  assert.ok(await until(`!!document.getElementById('signin')`), 'sign-in first');
  assert.equal(await js(`!!document.getElementById('key-form')`), false, 'no key form: the key comes from the config');
  assert.match(await js(`String((window.INVEST_CLOUD || {}).key || '')`), /^sb_publishable_[A-Za-z0-9_-]+$/, 'the page runs with a publishable key');
  const s = await js(`({ buttons: [...document.querySelectorAll('#signin button')].map((x) => x.textContent), reset: document.querySelector('#signin a').getAttribute('href') })`);
  assert.deepEqual(s, { buttons: ['Sign in'], reset: 'journal.html#cloud' }, 'no sign-up; the password reset is the journal\'s');
  assert.deepEqual(events.slice(from).filter((e) => e.method === 'Network.requestWillBeSent' && !e.params.request.url.startsWith(`http://127.0.0.1:${port}/`)).map((e) => e.params.request.url), [], 'nothing sent to Supabase before sign-in');
});

test('P-build: no inline script, a strict CSP, noindex, and no secret or service_role key in any office file', () => {
  const html = fs.readFileSync(path.join(ROOT, 'invest.html'), 'utf8');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'every script is a file');
  assert.ok(!/\sstyle=|<style/i.test(html), 'no inline style');
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self';/);
  assert.match(html, /<meta name="robots" content="noindex, nofollow">/);
  // the owner's tab name and icon (2026-12-12): "MY Investment"; a local SVG plus 32 px and 180 px PNGs
  assert.match(html, /<title>MY Investment<\/title>/);
  assert.match(html, /<link rel="icon" href="assets\/invest-icon\.svg[^"]*" type="image\/svg\+xml">/);
  assert.match(html, /<link rel="icon" href="assets\/invest-icon-32\.png[^"]*" sizes="32x32" type="image\/png">/);
  assert.match(html, /<link rel="apple-touch-icon" href="assets\/invest-icon-180\.png[^"]*">/);
  for (const f of ['assets/invest-icon.svg', 'assets/invest-icon-32.png', 'assets/invest-icon-180.png']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.ok(!/h\('details'|createElement\('details'\)/.test(fs.readFileSync(path.join(ROOT, 'assets', 'invest-app.js'), 'utf8')), 'no <details>: WebKit refuses its built-in style under this CSP');
  const files = ['invest.html', 'assets/invest-app.js', 'assets/invest-config.js', 'assets/invest-figures.js', 'data/invest-markets.json', 'scripts/invest/sync.js', 'scripts/invest/sync-core.js', '.github/workflows/invest-prices.yml'];
  for (const f of files) {
    const t = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!/sb_secret_[A-Za-z0-9]/.test(t.replace(/\/\^sb_secret_\//g, '')), f + ': a secret key');
    for (const m of t.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.([A-Za-z0-9_-]{10,})\.[A-Za-z0-9_-]+/g)) {
      const payload = Buffer.from(m[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
      assert.ok(!/service_role/.test(payload), f + ': a service_role token');
    }
    assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i.test(t), f + ': an account id');
  }
  // since go-live the config holds the publishable key: it must be one (sb_publishable_…), never a secret or a JWT
  const cfg = fs.readFileSync(path.join(ROOT, 'assets', 'invest-config.js'), 'utf8');
  assert.match(cfg, /key: "sb_publishable_[A-Za-z0-9_-]+"/, 'the config key is a publishable key');
  assert.ok(!/sb_secret_|eyJ[A-Za-z0-9_-]{10,}\./.test(cfg), 'no secret key and no JWT in the config');
});

test('P-copy: after a real sign-in, practice holdings are offered once, with a review; nothing is copied until Copy', async () => {
  // a stand-in for Supabase inside the page (no network): the owner has MAYBANK already; POSTs are recorded
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__sent = [];
    const J = (b, s) => new Response(b === null ? '' : JSON.stringify(b), { status: s || 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); o = o || {}; if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      const m = o.method || 'GET'; window.__sent.push({ m, u: u.replace(/^https:\\/\\/[^/]+/, ''), body: o.body ? JSON.parse(o.body) : null });
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings') && m === 'GET') return Promise.resolve(J([{ id: 'h1', market: 'MY', symbol: 'MAYBANK', quote_code: '1155', shares: '1000', unit: 'unit', avg_cost: '9.80', currency: 'MYR', account: '', note: null }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(null, 201));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);       // practice: the seed, plus what the owner typed
    await js(`(() => { const L = JSON.parse(localStorage.getItem('inv.fake.v1'));
      L.push({ id: 'p1', market: 'US', symbol: 'AAPL', quote_code: null, shares: '10', unit: 'unit', avg_cost: '150', currency: 'USD', account: '', note: '' });
      L.push({ id: 'p2', market: 'MY', symbol: 'MAYBANK', quote_code: '1155', shares: '2000', unit: 'unit', avg_cost: '9.50', currency: 'MYR', account: '', note: '' });
      L.push({ id: 'p3', market: 'SG', symbol: 'bad symbol!', quote_code: null, shares: '1', unit: 'unit', avg_cost: '1', currency: 'SGD', account: '', note: '' });
      L.push({ id: 'p4', market: 'US', symbol: 'aapl', quote_code: null, shares: '99', unit: 'unit', avg_cost: '1', currency: 'USD', account: '', note: '' });
      localStorage.setItem('inv.fake.v1', JSON.stringify(L));
      localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } })); })()`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.getElementById('practice-copy')`), 'the offer shows after the real sign-in');
    assert.equal(await js(`!!document.getElementById('practice-banner')`), false, 'no practice banner on the real account');
    const card = await js(`[...document.querySelectorAll('#practice-copy li')].map((li) => [li.dataset.symbol, li.querySelector('input').checked, li.querySelector('input').disabled, (li.querySelector('.why') || {}).textContent || ''])`);
    assert.deepEqual(card.map((c) => c[0]), ['AAPL', 'MAYBANK', 'BAD SYMBOL!', 'AAPL'], 'only what the owner typed, not the made-up seed');
    assert.deepEqual(card[3].slice(1), [false, true, 'Duplicate of the row above (same market, symbol and account): not copied.'], 'a second AAPL would overwrite the first');
    assert.deepEqual(card[0].slice(1), [true, false, '']);
    assert.deepEqual(card[1].slice(1), [false, true, 'Already in your real account: not copied.']);
    assert.deepEqual(card[2].slice(1, 3), [false, true]); assert.match(card[2][3], /^Can't copy: Symbol/);
    assert.deepEqual(await js(`window.__sent.filter((x) => x.m !== 'GET')`), [], 'nothing copied before Copy');
    await js(`document.getElementById('pc-copy').click()`);
    assert.ok(await until(`!document.getElementById('practice-copy') && localStorage.getItem('inv.practice.copy.v1') === 'done'`), 'done after Copy');
    const posts = await js(`window.__sent.filter((x) => x.m !== 'GET')`);
    assert.deepEqual(posts.map((x) => [x.m, x.u]), [['POST', '/rest/v1/inv_holdings?on_conflict=user_id,market,symbol,account']]);
    assert.deepEqual(posts[0].body, { market: 'US', symbol: 'AAPL', quote_code: null, shares: '10', unit: 'unit', avg_cost: '150', currency: 'USD', account: '', note: null, user_id: 'u-test' });
    await send('Page.reload', {}, session);
    assert.ok(await until(`document.readyState === 'complete' && !!document.getElementById('blocks')`), 'reloaded');
    assert.equal(await js(`!!document.getElementById('practice-copy')`), false, 'offered once');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-price: a new holding gets its price at once from inv-price-now (Supabase stand-in): price, PnL and its time; the free-limit note', async () => {
  // a stand-in for Supabase inside the page that remembers what is saved; the function answers YTL with a price, MAXIS with "next update"
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__fn = []; const H = [], P = [];
    const J = (b, s) => new Response(b === null ? '' : JSON.stringify(b), { status: s || 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); o = o || {}; if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      const m = o.method || 'GET', b = o.body ? JSON.parse(o.body) : null;
      if (u.includes('/functions/v1/inv-price-now')) { window.__fn.push({ auth: o.headers.Authorization, body: b });
        if (b.symbol === 'YTL') { const p = { market: 'MY', symbol: 'YTL', price: '2.35', prev_close: '2.30', currency: 'MYR', unit: 'unit', as_of: new Date(Date.now() - 300000).toISOString(), source: 'SRC_MY', delayed_by: 20, status: 'ok' }; P.push(p); return Promise.resolve(J({ ok: true, price: p })); }
        return Promise.resolve(J({ ok: false, reason: 'budget', next: '12:35', nextDay: 'Fri', message: 'The free price calls are used up for now: next update Fri 12:35 SGT.' })); }
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings') && m === 'POST') { H.push(Object.assign({ id: 'h' + (H.length + 1) }, b, { shares: String(b.shares), avg_cost: b.avg_cost == null ? null : String(b.avg_cost) })); return Promise.resolve(J(null, 201)); }
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d&now=${encodeURIComponent(NOW)}` }, session);
    assert.ok(await until(`!!document.getElementById('holding-form')`), 'signed in, the form is there');
    const fill = (o) => js(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('change')); }; ${Object.entries(o).map(([k, v]) => `set(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join(' ')} document.getElementById('f-save').click(); })()`);
    await fill({ 'f-market': 'MY', 'f-symbol': 'YTL', 'f-shares': '1000', 'f-cost': '2.10' });
    const ok1 = await until(`/^Saved YTL\\. Price /.test((document.getElementById('banner') || {}).textContent || '')`);
    assert.ok(ok1, 'the note: saved, with its price | ' + JSON.stringify(await js(`({ banner: (document.getElementById('banner') || {}).textContent, err: (document.getElementById('form-err') || {}).textContent, hint: (document.getElementById('units-hint') || {}).textContent, fn: window.__fn, app: document.getElementById('app').textContent.slice(0, 300) })`)));
    assert.match(await js(`document.getElementById('banner').textContent`), /^Saved YTL\. Price 2\.35 MYR, (as of \d\d:\d\d SGT|last close \w{3} \d{1,2} \w{3})\.$/, 'with the price\'s time');
    assert.deepEqual(await js(`window.__fn`), [{ auth: 'Bearer t', body: { market: 'MY', symbol: 'YTL' } }], 'one call, with the sign-in token: no key in the page');
    assert.ok(await until(`!!document.querySelector('.ln[data-symbol="YTL"]') && document.querySelector('.ln[data-symbol="YTL"]').dataset.status === 'OK'`), 'priced at once');
    const row = await js(`document.querySelector('.ln[data-symbol="YTL"]').textContent`);
    assert.ok(row.includes('RM 2,350.00') && row.includes('+RM 250.00') && /as of \d\d:\d\d SGT|last close/.test(row), 'value, PnL and the price\'s time: ' + row);
    await fill({ 'f-market': 'MY', 'f-symbol': 'MAXIS', 'f-shares': '100', 'f-cost': '3.50' });
    // the banner says "Saved MAXIS." first, then the price call's answer: wait for the final text (QA's race, 17 Dec)
    const maxisNote = 'Saved MAXIS. The free price calls are used up for now: next update Fri 12:35 SGT.';
    assert.ok(await until(`((document.getElementById('banner') || {}).textContent || '') === ${JSON.stringify(maxisNote)}`), 'the note for MAXIS: ' + await js(`(document.getElementById('banner') || {}).textContent`));
    assert.equal(await js(`document.querySelector('.ln[data-symbol="MAXIS"]').dataset.status`), 'LEFT_OUT', 'no price yet: left out, as before');
    await js(`document.querySelector('.ln[data-symbol="YTL"] button[aria-label="Edit YTL"]').click()`);
    await fill({ 'f-shares': '2000' });
    assert.ok(await until(`(document.getElementById('banner') || {}).textContent === 'Saved YTL.'`), 'an edit of a priced holding');
    assert.equal(await js(`window.__fn.length`), 2, 'no call for a holding that already has a price');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-code: a MY name finds its Bursa number: one match fills it, several give a pick-list, a saved name is used, a search by company name', async () => {
  // a stand-in for Supabase in the page: a made-up Bursa list (008's inv_symbol_dir), the owner's aliases; holdings and aliases saved are recorded
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__h = []; window.__a = [];
    const DIR = [['6012', 'Maxis Berhad'], ['4677', 'YTL Corporation Berhad'], ['6742', 'YTL Power International Berhad'], ['5109', 'YTL Hospitality REIT'], ['1155', 'Malayan Banking Berhad'], ['0099', 'Scicom (MSC) Berhad']].map(([code, name]) => ({ code, name }));
    const J = (b, s) => new Response(b === null ? '' : JSON.stringify(b), { status: s || 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); o = o || {}; if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      const m = o.method || 'GET', b = o.body ? JSON.parse(o.body) : null, url = new URL(u), q = url.searchParams;
      if (u.includes('/functions/v1/')) return Promise.resolve(J({ ok: false, reason: 'budget', message: 'Next update 12:35 SGT.' }));
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_symbol_alias') && m === 'POST') { window.__a.push(b); return Promise.resolve(J(null, 201)); }
      if (u.includes('/inv_symbol_alias')) return Promise.resolve(J(q.get('alias') === 'eq.MAYBANK' ? [{ code: '1155' }] : []));
      if (u.includes('/inv_symbol_dir')) { const or = q.get('or'), nm = q.get('name');
        const hit = (d) => or ? (or.includes('code.eq.' + d.code + ',') || d.name.toUpperCase().startsWith(or.split('name.ilike.')[1].replace(/[*)]/g, ''))) : d.name.toUpperCase().includes(nm.slice(6).replace(/\\*/g, '').toUpperCase());
        return Promise.resolve(J(DIR.filter(hit).sort((x, y) => x.name.localeCompare(y.name)))); }
      if (u.includes('/inv_holdings') && m === 'POST') { window.__h.push(b); return Promise.resolve(J(null, 201)); }
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.getElementById('holding-form') && !!document.getElementById('code-pick')`), 'the MY form, with its lookup box');
    const type = (o) => js(`(() => { ${Object.entries(o).map(([k, v]) => `{ const e = document.getElementById(${JSON.stringify(k)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('change')); }`).join(' ')} })()`);
    const saved = (n) => until(`window.__h.length === ${n}`);
    // one match: MAXIS -> 6012 · Maxis Berhad, filled in; Save keeps the pick as an alias
    await type({ 'f-symbol': 'maxis', 'f-shares': '1000', 'f-cost': '4.00' });
    assert.ok(await until(`/^Bursa number 6012 · Maxis Berhad/.test((document.getElementById('code-found') || {}).textContent || '')`), 'found and shown');
    assert.equal(await js(`document.getElementById('f-quote').value`), '6012');
    await js(`document.getElementById('f-save').click()`);
    assert.ok(await saved(1), 'saved');
    assert.deepEqual(await js(`[window.__h[0].symbol, window.__h[0].quote_code, window.__a]`), ['MAXIS', '6012', [{ market: 'MY', alias: 'MAXIS', code: '6012' }]]);
    // several: YTL -> a pick-list, Save asks once; the pick fills the number
    assert.ok(await until(`!!document.getElementById('holding-form') && document.getElementById('f-symbol').value === ''`), 'the form is empty again');
    await type({ 'f-symbol': 'YTL', 'f-shares': '1000', 'f-cost': '2.10' });
    assert.ok(await until(`document.querySelectorAll('#code-list button').length === 3`), 'three YTL names');
    assert.deepEqual(await js(`[...document.querySelectorAll('#code-list button')].map((b) => b.textContent)`), ['4677 · YTL Corporation Berhad', '5109 · YTL Hospitality REIT', '6742 · YTL Power International Berhad'], 'by name');
    await js(`document.getElementById('f-save').click()`);
    assert.ok(await until(`/^Several Bursa names match YTL: pick one above/.test((document.getElementById('code-hint') || {}).textContent || '')`), 'Save asks once');
    assert.equal(await js(`window.__h.length`), 1, 'nothing saved yet');
    await js(`document.querySelector('#code-list button[data-code="4677"]').click()`);
    assert.equal(await js(`document.getElementById('f-quote').value`), '4677');
    await js(`document.getElementById('f-save').click()`);
    assert.ok(await saved(2));
    assert.deepEqual(await js(`[window.__h[1].symbol, window.__h[1].quote_code, window.__a[1]]`), ['YTL', '4677', { market: 'MY', alias: 'YTL', code: '4677' }]);
    // the owner's saved name: MAYBANK -> 1155 at once; no second alias
    assert.ok(await until(`!!document.getElementById('holding-form') && document.getElementById('f-symbol').value === ''`));
    await type({ 'f-symbol': 'MAYBANK', 'f-shares': '100', 'f-cost': '9.80' });
    await js(`document.getElementById('f-save').click()`);
    assert.ok(await saved(3));
    assert.deepEqual(await js(`[window.__h[2].quote_code, window.__a.length]`), ['1155', 2]);
    // no name starts with it: search by company name, pick
    assert.ok(await until(`!!document.getElementById('holding-form') && document.getElementById('f-symbol').value === ''`));
    await type({ 'f-symbol': 'MBB', 'f-shares': '100', 'f-cost': '9.80' });
    assert.ok(await until(`/^No Bursa name starts with MBB/.test((document.getElementById('code-pick') || {}).textContent || '')`));
    await js(`(() => { document.getElementById('code-q').value = 'malayan'; document.getElementById('code-go').click(); })()`);
    assert.ok(await until(`!!document.querySelector('#code-list button[data-code="1155"]')`), 'found by company name');
    await js(`document.querySelector('#code-list button[data-code="1155"]').click()`);
    await js(`document.getElementById('f-save').click()`);
    assert.ok(await saved(4));
    assert.deepEqual(await js(`[window.__h[3].symbol, window.__h[3].quote_code, window.__a[2]]`), ['MBB', '1155', { market: 'MY', alias: 'MBB', code: '1155' }]);
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-eod: an end-of-day price (EODHD "NA" live) says "End-of-day price … last close <day>", in the note and on the row', async () => {
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); const H = [], P = [];
    const J = (b, s) => new Response(b === null ? '' : JSON.stringify(b), { status: s || 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); o = o || {}; if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      const m = o.method || 'GET', b = o.body ? JSON.parse(o.body) : null;
      if (u.includes('/functions/v1/inv-price-now')) { const p = { market: 'MY', symbol: 'MAXIS', price: '2.35', prev_close: '2.30', currency: 'MYR', unit: 'unit', as_of: new Date(Date.now() - 4 * 864e5).toISOString().slice(0, 10) + 'T09:00:00Z', source: 'SRC_MY', delayed_by: 20, status: 'ok' }; P.push(p); return Promise.resolve(J({ ok: true, eod: true, price: p })); }
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings') && m === 'POST') { H.push(Object.assign({ id: 'h' + (H.length + 1) }, b, { shares: String(b.shares), avg_cost: b.avg_cost == null ? null : String(b.avg_cost) })); return Promise.resolve(J(null, 201)); }
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.getElementById('holding-form')`));
    await js(`(() => { const set = (id, v) => { const e = document.getElementById(id); e.value = v; }; set('f-market', 'MY'); set('f-symbol', 'MAXIS'); set('f-quote', '6012'); set('f-shares', '1000'); set('f-cost', '2.10'); document.getElementById('f-save').click(); })()`);
    assert.ok(await until(`/^Saved MAXIS\\. End-of-day price 2\\.35 MYR, last close \\w{3} \\d{1,2} \\w{3}\\.$/.test((document.getElementById('banner') || {}).textContent || '')`), 'the note says end of day and its day');
    assert.ok(await until(`/last close \\w{3} \\d{1,2} \\w{3}/.test((document.querySelector('.ln[data-symbol="MAXIS"]') || {}).textContent || '')`), 'the row says its close day, never just a time');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-plan: many MY stocks: the free plan\'s pace in one line, and an older close says how old it is; the Bursa lookup can\'t take a filter', async () => {
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__dir = [];
    const J = (b, s) => new Response(b === null ? '' : JSON.stringify(b), { status: s || 200, headers: { 'content-type': 'application/json' } });
    const day = (n) => { const d = []; for (let t = Date.now() - 864e5; d.length < n; t -= 864e5) { const x = new Date(t + 8 * 36e5); if (x.getUTCDay() % 6) d.push(x.toISOString().slice(0, 10)); } return d; };
    const H = Array.from({ length: 20 }, (_, i) => ({ id: 'h' + i, market: 'MY', symbol: 'S' + String(i).padStart(2, '0'), quote_code: String(7000 + i), shares: '100', unit: 'unit', avg_cost: '1', currency: 'MYR', account: '', note: null }));
    const old = day(4)[3];   // 4 weekdays back: older than the latest session
    const P = [{ market: 'MY', symbol: 'S00', price: '1.10', prev_close: '1.00', currency: 'MYR', unit: 'unit', as_of: old + 'T09:00:00Z', source: 'SRC_MY', delayed_by: 0, status: 'ok' }];
    window.fetch = (u, o) => { u = String(u); o = o || {}; if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_symbol_dir')) { window.__dir.push(decodeURIComponent(u)); return Promise.resolve(J([])); }
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.blk[data-key="MY/MYR"]')`), 'the MY block');
    assert.match(await js(`document.querySelector('.blk[data-key="MY/MYR"] .notes').textContent`), /Free plan: 20 MY stocks → each updates every 2 trading days \(the close, about 20:45 SGT\)\./);
    // 17 Dec: the near-live source is named by its own label from data/invest-markets.json, EODHD as its fallback
    assert.match(await js(`document.querySelector('.blk[data-key="MY/MYR"] .notes').textContent`), /Yahoo · ~15 min delay · unofficial: every price run \(30 min\) while it trades\. If it fails, EODHD · Free plan: 20 MY stocks/);
    assert.match(await js(`document.querySelector('.ln[data-symbol="S00"]').textContent`), /last close \w{3} \d{1,2} \w{3} · \d trading days old/, 'an older close says how old it is');
    // the reviewer's nit: a typed symbol with a comma or brackets never reaches the filter; a clean one is trimmed and upper-cased
    const type = (v) => js(`(() => { const e = document.getElementById('f-symbol'); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('change')); })()`);
    await type('ytl,code.eq.1'); await type('x)'); await type('(abc');
    await type('  maxis ');
    assert.ok(await until(`window.__dir.length >= 1`), 'one lookup');
    assert.deepEqual(await js(`window.__dir.map((u) => u.split('inv_symbol_dir?')[1])`), ['select=code,name&market=eq.MY&or=(code.eq.MAXIS,name.ilike.MAXIS*)&order=name&limit=6'], 'only the clean symbol was looked up');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-yahoo: a 2D row names its real source and time: Yahoo by its label ("as of"), never "last close"; an end-of-day source keeps "last close <day>"', async () => {
  const now = Date.now(), y = new Date(now - 25 * 6e4).toISOString(), e = new Date(now - 3 * 864e5).toISOString();
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    const H = [{ id: 'h1', market: 'SG', symbol: 'C38U', quote_code: 'C38U', shares: '1000', unit: 'unit', avg_cost: '2', currency: 'SGD', account: '', note: null },
      { id: 'h2', market: 'MY', symbol: 'MAXIS', quote_code: '6012', shares: '1000', unit: 'unit', avg_cost: '4', currency: 'MYR', account: '', note: null }];
    const P = [{ market: 'SG', symbol: 'C38U', price: '2.31', prev_close: '2.28', currency: 'SGD', unit: 'unit', as_of: '${y}', source: 'SRC_YAHOO', delayed_by: 20, status: 'ok' },
      { market: 'MY', symbol: 'MAXIS', price: '4.10', prev_close: '4.05', currency: 'MYR', unit: 'unit', as_of: '${e}', source: 'SRC_MY', delayed_by: 0, status: 'ok' }];
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.ln[data-symbol="C38U"]') && !!document.querySelector('.ln[data-symbol="MAXIS"]')`), 'both rows');
    const sg = await js(`document.querySelector('.ln[data-symbol="C38U"]').textContent`), my = await js(`document.querySelector('.ln[data-symbol="MAXIS"]').textContent`);
    assert.match(sg, /Yahoo · ~10 min delay · unofficial · as of (\w{3} \d{1,2} \w{3}, )?\d\d:\d\d SGT/, 'the Yahoo row: ' + sg);
    assert.ok(!/last close|SRC_YAHOO/.test(sg), 'never "last close" or the id: ' + sg);
    assert.match(my, /last close \w{3} \d{1,2} \w{3}/, 'the end-of-day row: ' + my);
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-days: a block\'s day change is one price date\'s: dated, the row priced another day listed and left out (2D; the 3D in O-days)', async () => {
  const now = Date.now(), d0 = new Date(now - 36e5).toISOString(), d1 = new Date(now - 3 * 864e5).toISOString();
  const lab = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(iso));
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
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
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.blk[data-key="MY/MYR"] .ln[data-symbol="TENAGA"]')`), 'the MY block');
    const my = (await js(BLOCK_TEXT))['MY/MYR'];
    // MAXIS only: 1000 x (4.10 - 4.05) = +50.00 of 4,050.00 = +1.23%; TENAGA (+50.00, priced 3 days earlier) is left out of it
    assert.deepEqual([my.day, my.value], ['+RM 50.00 (+1.23%)', 'RM 5,450.00']);
    assert.match(my.dayLabel, new RegExp('^Day change \\(' + lab(d0) + ', vs \\w{3} \\d{1,2} \\w{3} close\\)$'), 'dated, and its base');
    assert.ok(my.notes.includes('1 holding priced ' + lab(d1) + ' (TENAGA), not in this day\'s change.'), my.notes);
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-bigmove (figures 1.2.0, R6 v2): on the real page a +25% move is counted with "Big move: check"; a 1:2 split-like price is left out with its ratio in words (signed in, 1366 px)', async () => {
  const d0 = new Date(Date.now() - 36e5).toISOString(), from = events.length;
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    const h = (id, symbol, shares, avg) => ({ id, market: 'US', symbol, quote_code: null, shares, unit: 'unit', avg_cost: avg, currency: 'USD', account: '', note: null });
    const p = (symbol, price, prev) => ({ market: 'US', symbol, price, prev_close: prev, currency: 'USD', unit: 'unit', as_of: '${d0}', source: 'SRC_US', delayed_by: 0, status: 'ok' });
    const H = [h('h1', 'XYZ', '100', '50'), h('h2', 'SPL', '100', '50'), h('h3', 'FRAC', '10', '100')];
    const P = [p('XYZ', '75.00', '60.00'), p('SPL', '30.30', '60.00'), p('FRAC', '101.00', '100.00')];
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.blk[data-key="US/USD"] .ln[data-symbol="SPL"]')`), 'the US block');
    const us = (await js(BLOCK_TEXT))['US/USD'];
    // XYZ 100 x 75.00 = 7,500.00 (cost 5,000.00) + FRAC 10 x 101.00 = 1,010.00 (cost 1,000.00) = 8,510.00 / 6,000.00 / +2,510.00 (+41.83%);
    // day +1,500.00 + 10.00 = +1,510.00 of 6,000.00 + 1,000.00 = +21.57%. SPL (30.30 vs 60.00 = 0.505: 1:2) is out, cost 5,000.00.
    assert.deepEqual([us.value, us.cost, us.pnl, us.day], ['US$8,510.00', 'US$6,000.00', '+US$2,510.00 (+41.83%)', '+US$1,510.00 (+21.57%)']);
    assert.deepEqual(us.rows, ['FRAC:OK', 'SPL:LEFT_OUT', 'XYZ:OK']);
    assert.ok(us.notes.includes('1 holding left out (cost US$5,000.00): the price moved like a share split or consolidation since the last close: check the shares and cost.'), us.notes);
    assert.ok(us.notes.includes('1 holding moved over 20% since the last close and is counted: check it (Big move).'), us.notes);
    const row = await js(`(() => { const t = (s) => { const e = document.querySelector(s); return e ? e.textContent : null; };
      return { big: t('.ln[data-symbol="XYZ"] .badge.bigmove'), bigOthers: document.querySelectorAll('.badge.bigmove').length, split: t('.ln[data-symbol="SPL"] .notes'), splitRight: t('.ln[data-symbol="SPL"] .right') }; })()`);
    assert.deepEqual(row, { big: 'Big move: check', bigOthers: 1, split: 'the price moved like a 1:2 or 2:1 share split or consolidation since the last close: check the shares and cost',
      splitRight: 'left outcost US$5,000.00' });
    const bad = events.slice(from).filter((e) => (e.method === 'Runtime.exceptionThrown') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error') || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'));
    assert.deepEqual(bad.map((e) => JSON.stringify(e.params).slice(0, 200)), [], 'no page errors');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-why: a holding with no price says the real reason, its time and the next try (never "waiting for the price job"); the sample briefs load only in practice mode', async () => {
  const now = Date.now(), iso = (t) => new Date(t).toISOString();
  const hm = (t) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t));
  const day = (t) => new Date(t + 8 * 36e5).toISOString().slice(0, 10), at = (t) => (day(t) === day(now) ? hm(t) : new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Singapore', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(t)));
  const myErr = now - 2 * 36e5, usErr = now - 10 * 6e4, usBack = now + 40 * 6e4, sgOk = now - 5 * 36e5;
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    const row = (id, market, symbol, code, cur) => ({ id, market, symbol, quote_code: code, shares: '100', unit: 'unit', avg_cost: '1', currency: cur, account: '', note: null });
    const H = [row('h1', 'MY', 'MAXIS', '6012', 'MYR'), row('h2', 'MY', 'TENAGA', null, 'MYR'), row('h3', 'US', 'AAPL', null, 'USD'), row('h4', 'SG', 'D05', null, 'SGD')];
    const SYNC = [{ source: 'SRC_MY', last_ok_at: '${iso(myErr - 864e5)}', last_error: 'HTTP 429', last_error_at: '${iso(myErr)}', backoff_until: null },
      { source: 'SRC_US', last_ok_at: '${iso(usErr - 36e5)}', last_error: 'HTTP 5xx', last_error_at: '${iso(usErr)}', backoff_until: '${iso(usBack)}' },
      { source: 'SRC_SG', last_ok_at: '${iso(sgOk)}', last_error: null, last_error_at: null, backoff_until: null }, { source: '_job', last_ok_at: '${iso(now)}' }];
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J([]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J(SYNC));
      if (u.includes('/inv_symbol_status')) return Promise.resolve(J([{ market: 'MY', symbol: 'TENAGA', state: 'needs_code', checked_at: '${iso(now)}' }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    assert.equal(await js(`Array.isArray(window.INVEST_SAMPLE_BRIEFS)`), true, 'practice mode: the sample briefs are loaded');
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.ln[data-symbol="D05"]')`), 'the rows');
    const meta = await js(`Object.fromEntries([...document.querySelectorAll('.ln')].map((r) => [r.dataset.symbol, r.querySelectorAll('.meta')[1].textContent.trim()]))`);
    assert.match(meta.MAXIS, new RegExp('^no price: EODHD refused: too many requests at ' + at(myErr) + ' · next try (\\w{3} \\d{1,2} \\w{3}, )?(20:45|21:45)$'), meta.MAXIS);
    assert.equal(meta.AAPL, 'no price: Finnhub was down at ' + at(usErr) + ' · next try ' + at(usBack), 'the back-off time is the next try');
    assert.equal(meta.TENAGA, 'no price: several Bursa numbers match this name; edit it and pick one');
    assert.match(meta.D05, new RegExp('^no price yet: last price run ' + at(sgOk) + ' · next try (\\w{3} \\d{1,2} \\w{3}, )?17:40$'), meta.D05);
    assert.ok(!/waiting for the price job/.test(await js(`document.body.textContent`)), 'never the old guess');
    assert.equal(await js(`typeof window.INVEST_SAMPLE_BRIEFS`), 'undefined', 'the real page never loads the sample briefs');
    assert.equal(await js(`performance.getEntriesByType('resource').some((e) => /invest-sample-briefs/.test(e.name)) || [...document.scripts].some((s) => /invest-sample-briefs/.test(s.src))`), false, 'not even requested');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-live: coins (Binance socket) and gold (gold-api.com) get a live display price: "Live · hh:mm:ss", value and PnL from it; nothing is written', async () => {
  const now = Date.now(), iso = (t) => new Date(t).toISOString();
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__req = [];
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    // Binance's socket, made up: it opens and sends one 1-second ticker for BTCUSDT
    window.WebSocket = class { constructor(u) { this.url = u; this.readyState = 0; (window.__ws = window.__ws || []).push(u);
      setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this.onmessage && this.onmessage({ data: JSON.stringify({ stream: 'btcusdt@miniTicker', data: { e: '24hrMiniTicker', s: 'BTCUSDT', c: '97123.45000000' } }) }); }, 30); }
      close() { this.readyState = 3; this.onclose && this.onclose(); } send() {} };
    const H = [{ id: 'h1', market: 'CRYPTO', symbol: 'BTC', quote_code: null, shares: '0.12345678', unit: 'unit', avg_cost: '60000', currency: 'USD', account: '', note: null },
      { id: 'h2', market: 'GOLD', symbol: 'XAU-OZ', quote_code: null, shares: '2', unit: 'oz', avg_cost: '3000', currency: 'USD', account: '', note: null }];
    const P = [{ market: 'CRYPTO', symbol: 'BTC', price: '90000.00', prev_close: '89000.00', currency: 'USD', unit: 'unit', as_of: '${iso(now - 10 * 6e4)}', source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' },
      { market: 'GOLD', symbol: 'XAU-OZ', price: '3990.00', prev_close: '3980.00', currency: 'USD', unit: 'oz', as_of: '${iso(now - 60 * 6e4)}', source: 'SRC_GOLD', delayed_by: 0, status: 'ok' }];
    window.fetch = (u, o) => { u = String(u); o = o || {}; window.__req.push([(o.method || 'GET'), u]);
      if (u === 'https://api.gold-api.com/price/XAU') return Promise.resolve(J({ name: 'Gold', price: 4012.5, symbol: 'XAU', updatedAt: new Date().toISOString() }));
      if (u.startsWith('https://data-api.binance.vision/api/v3/klines')) { const d0 = Date.parse(new Date().toISOString().slice(0, 10) + 'T00:00:00Z'); return Promise.resolve(J([[d0, '89500.00', '0', '0', '0', '0', d0 + 86399999]])); }   // today's daily open
      if (u.startsWith('https://data-api.binance.vision/')) return Promise.resolve(J({ symbol: 'BTCUSDT', price: '97000.00' }));
      if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J(H));
      if (u.includes('/inv_prices')) return Promise.resolve(J(P));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    assert.equal(await js(`!!window.InvestLive && !window.__ws`), true, 'practice mode: no live layer');
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`/Live · \\d\\d:\\d\\d:\\d\\d SGT · Binance \\(USDT ≈ US\\$\\)/.test((document.querySelector('.ln[data-symbol="BTC"]') || {}).textContent || '')`, 10000), 'BTC reads Live with its source');
    const btc = await js(`document.querySelector('.ln[data-symbol="BTC"] .right').textContent`);
    assert.ok(btc.startsWith('US$11,990.55') && btc.includes('+US$4,583.14'), '0.12345678 x 97,123.45 = 11,990.55; PnL +4,583.14: ' + btc);
    assert.deepEqual(await js(`window.__ws`), ['wss://data-stream.binance.vision/stream?streams=btcusdt@miniTicker'], 'one socket, the coins held');
    const goldOpen = await js(`InvestFigures.marketState(${JSON.stringify(JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8')))}, 'GOLD', Date.now()).state === 'OPEN'`);
    if (goldOpen) assert.ok(await until(`/Live · .* gold-api\\.com/.test((document.querySelector('.ln[data-symbol="XAU-OZ"]') || {}).textContent || '')`, 8000), 'gold live while it trades');
    else assert.ok(!/Live/.test(await js(`document.querySelector('.ln[data-symbol="XAU-OZ"]').textContent`)), 'gold shut: the stored price, not live');
    // the day change's base is Binance's own daily open (never Coinbase's stored one), and the label says so
    assert.ok(await until(`/Binance daily open/.test((document.querySelector('.blk[data-key="CRYPTO/USD"] .v-day .k') || {}).textContent || '')`), 'the base in the label');
    assert.equal(await js(`document.querySelector('.blk[data-key="CRYPTO/USD"] .v-day .v').textContent`), '+US$941.17 (+8.52%)', '0.12345678 x (97,123.45 - 89,500.00): 11,990.55 - 11,049.38 = 941.17');
    const writes = await js(`window.__req.filter(([m, u]) => m !== 'GET' && /supabase/.test(u))`);
    assert.deepEqual(writes, [], 'the live layer never writes');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-sgx: an SG name in the form finds its SGX code from the built-in list (DBS -> D05, to confirm); an unknown name asks for the code; no call is made', async () => {
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__req = [];
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); window.__req.push(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.getElementById('holding-form')`));
    const n0 = await js(`window.__req.length`);
    await js(`(() => { const m = document.getElementById('f-market'); m.value = 'SG'; m.dispatchEvent(new Event('change', { bubbles: true })); const s = document.getElementById('f-symbol'); s.value = 'DBS'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.ok(await until(`(document.getElementById('f-quote') || {}).value === 'D05'`), 'DBS fills D05');
    assert.match(await js(`document.getElementById('code-found').textContent`), /^SGX code D05 · DBS Group Holdings Not this one$/);
    await js(`(() => { const q = document.getElementById('f-quote'); q.value = ''; const s = document.getElementById('f-symbol'); s.value = 'FOOBAR'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    assert.ok(await until(`/No listing in our SGX list matches FOOBAR: type its SGX code in "Exchange code" \\(e\\.g\\. D05 for DBS\\)\\./.test((document.getElementById('code-pick') || {}).textContent || '')`));
    assert.equal(await js(`window.__req.length`), n0, 'the SGX list is in the page: no call');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-tabs: Release 2 on the real page: Signals (only a spot coin long is SIGNAL), Trades (the close is one inv_close_trade call), Watchlist (add = one POST); an auto-matched code is confirmed by the owner', async () => {
  const now = Date.now(), iso = (t) => new Date(t).toISOString();
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__w = [];
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); o = o || {}; if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if ((o.method || 'GET') !== 'GET') window.__w.push([o.method, u.replace('https://tbbvzidayjbcbqsxsvog.supabase.co', ''), o.body ? JSON.parse(o.body) : null]);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings') && (o.method || 'GET') === 'GET') return Promise.resolve(J([{ id: 'h1', market: 'MY', symbol: 'MAYBANK', quote_code: null, shares: '1000', unit: 'unit', avg_cost: '9.8', currency: 'MYR', account: '', note: null }]));
      if (u.includes('/inv_prices')) return Promise.resolve(J([{ market: 'GOLD', symbol: 'XAU', price: '4000.00', prev_close: '3990.00', currency: 'USD', unit: 'oz', as_of: '${iso(now - 6e5)}', source: 'SRC_GOLD', delayed_by: 0, status: 'ok' },
        { market: 'CRYPTO', symbol: 'ETH', price: '176.50', prev_close: '175.00', currency: 'USD', unit: 'unit', as_of: '${iso(now - 6e5)}', source: 'SRC_CRYPTO', delayed_by: 0, status: 'ok' }]));
      if (u.includes('/inv_symbol_status')) return Promise.resolve(J([{ market: 'MY', symbol: 'MAYBANK', state: 'auto', code: '1155', reason: 'matched MAYBANK to 1155 (Malayan Banking): confirm' }]));
      if (u.includes('/inv_briefs')) return Promise.resolve(J([{ id: 'b1', kind: 'signal', market: 'CRYPTO', created_at: '${iso(now - 36e5)}', payload: { market: 'CRYPTO', symbol: 'ETH', direction: 'LONG', entry: 176.03, stop: 172.7, targets: [182.68, 186.01], reason: 'close above the 20-day high', tested: { n: 486, hit2: 35, avg2: 0.19 } } }]));
      if (u.includes('/inv_watchlist') && (o.method || 'GET') === 'GET') return Promise.resolve(J([{ id: 'w1', market: 'CRYPTO', symbol: 'ETH', quote_code: null, added_at: '2026-12-01T00:00:00Z' }]));
      if (u.includes('/inv_trades') && (o.method || 'GET') === 'GET') return Promise.resolve(J([{ id: 't1', market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '3990.00000000', sl: '3950.00000000', tp: '4070.00000000', size: '0.10000000', size_unit: 'lot', contract_size: '100.00000000', quote_currency: 'USD', platform: 'B', opened_at: '2026-12-15T02:00:00Z' }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J(u.includes('/rpc/') ? 'ro-t1' : [])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('nav.tabs button[data-tab="signals"]')`), 'the tabs');
    assert.equal(await js(`document.querySelector('nav.tabs button[data-tab="signals"]').textContent`), 'Signals (1)');
    // the auto match: shown to confirm, then kept on the holding
    assert.match(await js(`document.querySelector('.ln[data-symbol="MAYBANK"] .auto-code').textContent`), /^Bursa number 1155 was found by name \(matched MAYBANK to 1155 \(Malayan Banking\)\)\. Confirm 1155 or Edit to pick another\.$/);
    await js(`document.querySelector('.ln[data-symbol="MAYBANK"] .auto-code button').click()`);
    assert.ok(await until(`window.__w.some((w) => w[0] === 'PATCH' && /inv_holdings\\?id=eq\\.h1/.test(w[1]))`), 'confirmed');
    assert.deepEqual(await js(`window.__w.find((w) => w[0] === 'PATCH' && /inv_holdings/.test(w[1]))[2]`), { quote_code: '1155' }, 'only the code is sent, never the whole holding');
    await js(`document.querySelector('nav.tabs button[data-tab="signals"]').click()`);
    assert.ok(await until(`/SIGNAL/.test((document.querySelector('#tab-signals .tr-row') || {}).textContent || '')`));
    assert.match(await js(`document.querySelector('#tab-signals .tr-row').textContent`), /^● SIGNALETH▲ LongCrypto/);
    await js(`document.querySelector('#tab-signals .tr-open').click()`);
    const pan = await js(`document.querySelector('.tr-sheet').textContent`);
    assert.ok(!/undefined|NaN/.test(pan) && /3R: win —, avg —/.test(pan), 'no 3R figures in the brief: "—": ' + pan.slice(0, 300));
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Close').click()`);
    await js(`document.querySelector('nav.tabs button[data-tab="trades"]').click()`);
    assert.ok(await until(`/Open PnL · USD\\+US\\$100\\.00/.test((document.querySelector('#tab-trades .tr-box') || {}).textContent || '')`), 'XAUUSD at the stored 4,000: +US$100.00');
    await js(`document.querySelector('#tab-trades .tr-open').click()`);
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Close trade').click()`);
    await js(`(() => { const p = document.getElementById('tc-price'); p.value = '4070'; p.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Close trade').click()`);
    assert.equal(await js(`document.querySelector('.tr-sheet .tr-ask').textContent`), 'Close this trade? This writes the result to your journal.');
    // the new-signal alert is up (a brief not seen yet) and the sheet is still on top: its buttons take the tap
    const top = await js(`(() => { const pop = document.getElementById('brief-pop'), b = [...document.querySelectorAll('.tr-sheet button')].find((x) => x.textContent === 'Yes, close it'), r = b.getBoundingClientRect(), c = [...document.querySelectorAll('.tr-sheet button')].find((x) => x.textContent === 'Cancel'), rc = c.getBoundingClientRect();
      return { pop: !!pop && !pop.hidden, yes: document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b, cancel: document.elementFromPoint(rc.left + rc.width / 2, rc.top + rc.height / 2) === c, popText: pop ? pop.textContent : '' }; })()`);
    assert.deepEqual([top.pop, top.yes, top.cancel], [true, true, true], 'the alert shows, and "Yes, close it" and Cancel are on top');
    assert.ok(!/undefined|NaN/.test(top.popText) && /Risk — · reward to risk 2 · confidence —/.test(top.popText), 'a brief with no risk_pct or confidence reads "—": ' + top.popText.slice(0, 300));
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Yes, close it').click()`);
    assert.ok(await until(`window.__w.some((w) => w[1] === '/rest/v1/rpc/inv_close_trade')`));
    const c = await js(`window.__w.find((w) => w[1] === '/rest/v1/rpc/inv_close_trade')[2]`);
    assert.deepEqual([c.p_trade, c.p_result_money, c.p_result_r, c.p_journal_amount, c.p_risk_money], ['t1', '800.00', '2.0000', '800.00', '400.00'], 'one call: the trade and its one journal row');
    await js(`document.querySelector('nav.tabs button[data-tab="watchlist"]').click()`);
    assert.ok(await until(`!!document.querySelector('#tab-watchlist .tr-search')`));
    await js(`(() => { const s = document.querySelector('#tab-watchlist .tr-search'); s.value = 'sol'; s.dispatchEvent(new Event('input', { bubbles: true })); document.querySelector('#tab-watchlist .tr-pick').click(); })()`);
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Add SOL').click()`);
    assert.ok(await until(`window.__w.some((w) => w[0] === 'POST' && w[1] === '/rest/v1/inv_watchlist' && w[2].symbol === 'SOL' && w[2].market === 'CRYPTO')`), 'one POST');
    assert.ok(!/SAMPLE|PRACTICE|made[- ]up/i.test(await js(`document.body.textContent`)), 'nothing made up on the real page');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.setItem('inv.tab', 'holdings')`).catch(() => {}); await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-yourprice: a holding with no source price takes the owner\'s own price and date: labelled, in the totals (said so), on this device only; a newer source price replaces it', async () => {
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window); window.__out = [];
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); o = o || {}; window.__out.push(u + ' ' + (o.body || '')); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J([{ id: 'h1', market: 'SG', symbol: 'C38U', quote_code: null, shares: '2000', unit: 'unit', avg_cost: '1.80', currency: 'SGD', account: '', note: null }, { id: 'h2', market: 'US', symbol: 'AAPL', quote_code: null, shares: '10', unit: 'unit', avg_cost: '150', currency: 'USD', account: '', note: null }]));
      if (u.includes('/inv_prices')) return Promise.resolve(J(JSON.parse(localStorage.getItem('test.prices') || '[]').concat([{ market: 'US', symbol: 'AAPL', price: '230.00', prev_close: '229.00', currency: 'USD', unit: 'unit', as_of: new Date(Date.now() - 6e5).toISOString(), source: 'SRC_US', delayed_by: 15, status: 'ok' }, { market: 'FX', symbol: 'USDSGD', price: '1.30', prev_close: '1.30', currency: 'SGD', unit: 'unit', as_of: new Date(Date.now() - 6e5).toISOString(), source: 'SRC_FX', delayed_by: 0, status: 'ok' }])));
      if (u.includes('/inv_trades')) return Promise.resolve(J([{ id: 't9', market: 'SG', symbol: 'C38U', direction: 'long', entry: '1.80000000', sl: '1.70000000', tp: '2.00000000', size: '1000.00000000', size_unit: 'unit', contract_size: null, quote_currency: 'SGD', platform: 'B', opened_at: '2026-12-10T02:00:00Z' }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  const sgDay = (t) => new Date(t + 8 * 36e5).toISOString().slice(0, 10), today = sgDay(Date.now()), yday = sgDay(Date.now() - 864e5);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.ln[data-symbol="C38U"] .yp-open')`), 'no source price: "Enter your price"');
    await js(`document.querySelector('.ln[data-symbol="C38U"] .yp-open').click()`);
    await js(`(() => { document.getElementById('yp-price-h1').value = '1.95'; document.getElementById('yp-date-h1').value = '${yday}'; [...document.querySelectorAll('.yp-form button')].find((b) => b.textContent === 'Save on this device').click(); })()`);
    assert.ok(await until(`/your price · \\w{3} \\d{1,2} \\w{3} · saved on this device/.test(document.querySelector('.ln[data-symbol="C38U"]').textContent)`), 'labelled on the row: ' + await js(`document.querySelector('.ln[data-symbol="C38U"]').textContent + ' | ' + localStorage.getItem('inv.yourprice.v1') + ' | ' + ((document.querySelector('.yp-form .err') || {}).textContent || '')`));
    const b = (await js(BLOCK_TEXT))['SG/SGD'];
    assert.equal(b.value, 'S$3,900.00', '2,000 x 1.95');
    assert.ok(b.notes.includes('Includes your price for C38U (saved on this device, not from a source).'), b.notes);
    assert.ok(!(await js(`window.__out.some((x) => /1\\.95/.test(x))`)), 'never sent anywhere');
    assert.match(await js(`document.querySelector('#cross h2').textContent`), /^All markets ≈ S\$[\d,]+\.\d\d · includes your price for C38U$/, 'the cross-market total says so');
    assert.match(await js(`localStorage.getItem('inv.yourprice.v1')`), /"SG\/C38U":\{"price":"1\.95","date":"\d{4}-\d\d-\d\d"/);
    // the tabs never see it: no pre-fill of a close or an entry can carry the owner's own price to Supabase
    await js(`document.querySelector('nav.tabs button[data-tab="trades"]').click()`);
    assert.ok(await until(`!!document.querySelector('#tab-trades .tr-open')`));
    assert.ok(!/1\.95/.test(await js(`document.getElementById('tab-trades').textContent`)), 'Trades: the C38U trade has no price from it');
    await js(`document.querySelector('#tab-trades .tr-open').click()`);
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Close trade').click()`);
    assert.equal(await js(`document.getElementById('tc-price').value`), '', 'the close price is not pre-filled from it');
    await js(`[...document.querySelectorAll('.tr-sheet button')].find((b) => b.textContent === 'Cancel').click()`);
    await js(`document.querySelector('nav.tabs button[data-tab="signals"]').click()`);
    assert.ok(!/1\.95/.test(await js(`document.getElementById('tab-signals').textContent`)), 'Signals: not there either');
    await js(`document.querySelector('nav.tabs button[data-tab="holdings"]').click()`);
    // the 17:40 run's price for a later day arrives: it replaces the owner's, which is forgotten
    await js(`localStorage.setItem('test.prices', JSON.stringify([{ market: 'SG', symbol: 'C38U', price: '1.98', prev_close: '1.95', currency: 'SGD', unit: 'unit', as_of: '${today}T09:40:00Z', source: 'SRC_SG', delayed_by: 0, status: 'ok' }]))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`/1\\.98 SGD/.test((document.querySelector('.ln[data-symbol="C38U"]') || {}).textContent || '')`), 'the source price');
    assert.ok(!/your price/.test(await js(`document.querySelector('.ln[data-symbol="C38U"]').textContent`)));
    assert.equal(await js(`localStorage.getItem('inv.yourprice.v1')`), '{}', 'forgotten once a source price from that day or later is in');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-yourprice-bad: corrupted saved prices (an impossible date, a price below 0, not an object) are dropped on read; the page still draws', async () => {
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.fetch = (u, o) => { u = String(u); if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_holdings')) return Promise.resolve(J([{ id: 'h1', market: 'SG', symbol: 'C38U', quote_code: null, shares: '2000', unit: 'unit', avg_cost: '1.80', currency: 'SGD', account: '', note: null }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }));
      localStorage.setItem('inv.yourprice.v1', JSON.stringify({ 'SG/C38U': { price: '1.95', date: '2026-13-01' }, 'SG/X': { price: '-1', date: '2026-12-01' }, 'SG/Y': 'junk', 'SG/Z': { price: '2', date: '2999-01-01' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`!!document.querySelector('.ln[data-symbol="C38U"] .yp-open')`), 'the page draws, and C38U still asks for a price');
    assert.equal(await js(`localStorage.getItem('inv.yourprice.v1')`), '{}', 'every bad entry dropped');
    assert.equal(await js(`document.getElementById('app').getAttribute('aria-busy')`), 'false');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

test('P-signal-live: a fresh SOL signal, not held or watched, is on the Signals tab, streamed over the one socket, with its live line (the 08:00 open in SOL\'s own format)', async () => {
  const now = Date.now(), dayUtc = (t) => new Date(t).toISOString().slice(0, 10);
  const stub = `if (localStorage.getItem('test.stub') === '1') { const real = window.fetch.bind(window);
    const J = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
    window.WebSocket = class { constructor(u) { (window.__ws = window.__ws || []).push(u); this.readyState = 0; setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); this.onmessage && this.onmessage({ data: JSON.stringify({ data: { s: 'SOLUSDT', c: '200.50' } }) }); }, 30); } close() {} send() {} };
    window.fetch = (u, o) => { u = String(u);
      if (u.includes('/klines') && u.includes('SOLUSDT')) { const d0 = Date.parse('${dayUtc(now)}T00:00:00Z'); return Promise.resolve(J([[d0, '200.12345', '0', '0', '0', '0', d0 + 86399999]])); }
      if (/binance|gold-api/.test(u)) return Promise.resolve(J({}));
      if (!u.startsWith('https://tbbvzidayjbcbqsxsvog.supabase.co/')) return real(u, o);
      if (u.includes('/inv_owner')) return Promise.resolve(J([{ user_id: 'u-test' }]));
      if (u.includes('/inv_briefs')) return Promise.resolve(J([{ id: 'b9', kind: 'signal', market: 'CRYPTO', created_at: '${new Date(now - 36e5).toISOString()}', seen_at: '${new Date(now).toISOString()}', payload: { market: 'CRYPTO', symbol: 'SOL', direction: 'LONG',
        entry: 200.1, entry_zone: [199.0, 201.0], stop: 196.0, targets: [208.3, 212.4], atr14: 2.05, reason: 'close above the 20-day high', data: { bar_date: '${dayUtc(now - 864e5)}' }, tested_long: { n: 274, win2: 44, avg2: 0.29, win3: 39, avg3: 0.46, group: '7 coins', source: 'x' } } }]));
      if (u.includes('/inv_sync_status')) return Promise.resolve(J([{ source: '_job', last_ok_at: new Date().toISOString() }]));
      return Promise.resolve(J([])); }; }`;
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: stub }, session);
  try {
    await js(`localStorage.clear()`).catch(() => {});
    await open(1366, `?fake=1&show=2d&now=${encodeURIComponent(NOW)}`);
    await js(`localStorage.clear(); localStorage.setItem('inv.cloud.key', 'sb_publishable_test_only'); localStorage.setItem('test.stub', '1'); localStorage.setItem('inv.practice.copy.v1', 'done'); localStorage.setItem('inv.tab', 'signals');
      localStorage.setItem('inv.auth.v1', JSON.stringify({ access_token: 't', refresh_token: 'r', expires_at: 4102444800, user: { id: 'u-test' } }))`);
    await send('Page.navigate', { url: `http://127.0.0.1:${port}/invest.html?show=2d` }, session);
    assert.ok(await until(`/SOL/.test((document.querySelector('#tab-signals .tr-row') || {}).textContent || '')`), 'SOL is on the board though not held or watched');
    assert.ok(await until(`/◉ Close to, but not, the tested entry \\(the 08:00 open, 200\\.12\\)\\./.test((document.querySelector('#tab-signals .tr-row .tr-l5') || {}).textContent || '')`, 10000), 'its live line, the open as 200.12: ' + await js(`(document.querySelector('#tab-signals .tr-row') || {}).textContent`));
    assert.deepEqual(await js(`window.__ws`), ['wss://data-stream.binance.vision/stream?streams=solusdt@miniTicker'], 'one socket, the signal coin in it');
    await js(`document.querySelector('#tab-signals .tr-open').click()`);
    assert.match(await js(`document.querySelector('.tr-sheet').textContent`), /Pre-filled at the live price: entry 200\.50, stop 196\.40, target 208\.70 \(moved with the fill, as tested\)\./, 'the pre-filled levels say where they come from');
  } finally {
    await send('Page.removeScriptToEvaluateOnNewDocument', { identifier }, session);
    await js(`localStorage.clear()`).catch(() => {});
  }
});

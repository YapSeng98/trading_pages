// Release 2 screens in headless Chrome, on a test harness page (fixtures/trading.html: made-up rows, a stand-in store that
// records what the page would send): Signals (only a spot coin long is SIGNAL), the watchlist (3 taps to add, Undo), trades
// (wrong sides refused, the close's one journal row and its Undo), at 1366 and 390 px. One Chrome; nothing goes out.
//   node --test --test-concurrency=1 scripts/invest/test/trading.e2e.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server, port, chrome, profile, ws, session, id = 0; const pend = new Map(), events = [];
const send = (method, params = {}, sid = session) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params, sessionId: sid })); });
async function js(e) { const r = await send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error('page: ' + (r.exceptionDetails.exception && r.exceptionDetails.exception.description).split('\n')[0] + ' in: ' + e.slice(0, 160)); return r.result.value; }
async function until(e, ms = 8000) { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(e).catch(() => false)) return true; await sleep(50); } return false; }
const click = (sel) => js(`(() => { const e = ${sel}; if (!e) throw new Error('no element: ' + ${JSON.stringify(sel)}); e.click(); return true; })()`);
const type = (sel, v) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const choose = (sel, v) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
const btnText = (scope, text) => `[...document.querySelectorAll('${scope} button')].find((b) => b.textContent.trim() === ${JSON.stringify(text)})`;
async function open(width) {
  await send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 900, deviceScaleFactor: 1, mobile: width < 500 });
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/scripts/invest/test/fixtures/trading.html` });
  assert.ok(await until(`!!(window.__h && window.__h.ready)`), 'the harness loaded');
}
before(async () => {
  server = http.createServer((req, res) => { const f = path.resolve(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, ''));
    if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r)); port = server.address().port;
  profile = fs.mkdtempSync(path.join(os.tmpdir(), 'trading-e2e-'));
  chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let url = ''; for (let i = 0; i < 300 && !url; i++) { try { const [p, pp] = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').trim().split('\n'); url = `ws://127.0.0.1:${p}${pp}`; } catch { await sleep(50); } }
  ws = new WebSocket(url); await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pend.has(d.id)) { const p = pend.get(d.id); pend.delete(d.id); d.error ? p.rej(new Error(d.error.message)) : p.res(d.result); } else if (d.method) events.push(d); };
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' }, undefined);
  session = (await send('Target.attachToTarget', { targetId, flatten: true }, undefined)).sessionId;
  for (const m of ['Page.enable', 'Runtime.enable', 'Log.enable']) await send(m);
});
after(async () => { try { ws.close(); } catch {} if (chrome) chrome.kill('SIGKILL'); server && server.close(); try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} });
const errors = () => events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error')).map((e) => JSON.stringify(e.params).slice(0, 200));

test('R2-1: Signals: ETH (a spot coin long) is SIGNAL with its plan; BTC is WATCH with no trade levels; quiet behind "Show n quiet"; "Add a trade from this" fills the form', async () => {
  await open(1366);
  const rows = await js(`[...document.querySelectorAll('#sig .tr-row')].map((r) => r.querySelector('.tr-lvl').textContent + ' ' + r.querySelector('b').textContent)`);
  assert.deepEqual(rows, ['● SIGNAL ETH', '◐ WATCH BTC'], 'quiet rows hidden at first');
  assert.equal(await js(`document.querySelector('#sig .tr-row .tr-l5').textContent`), '◉ No live price now: the check needs the streamed coin price.', 'the live check: the harness\'s ETH price is stored, not live');
  assert.match(await js(`document.querySelector('#sig .tr-more').textContent`), /^Show 2 quiet$/, 'MAYBANK and EURUSD');
  assert.equal(await js(`document.querySelector('#sig .tr-counts').textContent`), '1 Signal · 1 Watch · 2 quiet');
  await click(`document.querySelectorAll('#sig .tr-open')[1]`);
  assert.match(await js(`document.querySelector('.tr-sheet').textContent`), /No trade levels: this direction has no proven edge/);
  assert.ok(!/Entry zone/.test(await js(`document.querySelector('.tr-sheet').textContent`)), 'a WATCH shows no plan');
  await click(btnText('.tr-sheet', 'Close'));
  await js(`localStorage.removeItem('inv.account'); localStorage.removeItem('inv.accountCur')`);
  await click(`document.querySelectorAll('#sig .tr-open')[0]`);
  const s = await js(`document.querySelector('.tr-sheet').textContent`);
  assert.ok(/Entry zone175\.20 – 176\.86/.test(s) && /Stop \(SL\)172\.70/.test(s) && /Target 1 \(2R\)182\.68/.test(s) && /Win|win/.test(s) && /High win rate ≠ profit/.test(s), s.slice(0, 400));
  assert.ok(await until(`!!document.querySelector('.tr-sheet .tr-chart svg')`), 'its chart: our daily closes');
  await type('#tr-acct', '10000');
  assert.equal(await js(`document.querySelector('#tr-acct').closest('.tr-stack').querySelector('#tr-riskmode').value`), 'shared', 'shared by default (the owner confirms)');
  assert.equal(await js(`document.querySelector('.tr-sheet .tr-size').textContent`), 'Which currency is this account size in? Pick S$, US$ or RM: the size waits for it (never assumed US$).', 'M3: no currency yet, no size');
  await choose('#tr-acctcur', 'USD');
  assert.match(await js(`[...document.querySelectorAll('.tr-sheet p.tr-note')].map((p) => p.textContent).join(' | ')`), /Risk 1%: loss at SL = US\$100\.00 → size 30\.0300 ETH/, 'fix C: the signal\'s own risk (1%) and its distance to the stop; US$ picked');
  assert.match(await js(`document.querySelector('.tr-sheet').textContent`), /Levels not pre-filled: No live price now/, 'no live price: no levels, and why');
  await click(btnText('.tr-sheet', 'Add a trade (no levels)'));
  assert.ok(await until(`/Add a trade/.test((document.querySelector('.tr-sheet h2') || {}).textContent || '')`));
  assert.deepEqual(await js(`['tf-market', 'tf-symbol', 'tf-dir', 'tf-entry', 'tf-sl', 'tf-tp'].map((i) => document.getElementById(i).value)`), ['CRYPTO', 'ETH', 'long', '', '', ''], 'the instrument and direction only: never the original levels');
  await click(btnText('.tr-sheet', 'Cancel'));
  assert.deepEqual(errors(), []);
});

test('R2-5: M3 sizer currency: a number stored before the currency was asked is never read as US$; RM is picked once and kept; RM100,000 at MYRSGD 0.3000 and USDSGD 1.3000 -> 69.3000 ETH; no rate -> no size, and which rate', async () => {
  await open(1366);
  await js(`localStorage.setItem('inv.account', '100000'); localStorage.removeItem('inv.accountCur'); localStorage.setItem('inv.coinRisk', 'shared')`);
  const size = () => js(`document.querySelector('.tr-sheet .tr-size').textContent`);
  await click(`document.querySelectorAll('#sig .tr-open')[0]`);   // ETH, the one SIGNAL
  assert.deepEqual(await js(`[document.querySelector('#tr-acct').value, document.querySelector('#tr-acctcur').value]`), ['100000', ''], 'the stored number is kept; no currency yet');
  assert.equal(await size(), 'Which currency is this account size in? Pick S$, US$ or RM: the size waits for it (never assumed US$).', 'asked (before M3 it was read as US$: 300.3003 ETH)');
  await choose('#tr-acctcur', 'MYR');
  assert.equal(await size(), 'No MYRSGD rate yet: the size needs it to convert the account to US$.', 'RM with no rate on the page: no size, and which rate');
  await click(btnText('.tr-sheet', 'Close'));
  await js(`window.__h.D.prices.push({ market: 'FX', symbol: 'USDSGD', price: '1.3000', currency: 'SGD', as_of: '2026-12-16T01:00:00Z' }, { market: 'FX', symbol: 'MYRSGD', price: '0.3000', currency: 'SGD', as_of: '2026-12-16T01:00:00Z' })`);
  await click(`document.querySelectorAll('#sig .tr-open')[0]`);
  assert.deepEqual(await js(`[document.querySelector('#tr-acctcur').value, [...document.querySelectorAll('#tr-acctcur option')].map((o) => o.value).join(',')]`), ['MYR', 'SGD,USD,MYR'], 'asked once: kept on this device, no blank choice after');
  // RM100,000 x 1% = RM1,000.00 x 0.3 / 1.3 = US$230.7692..; / 3.33 (176.03 - 172.70) = 69.30007.. -> 69.3000 ETH (69.3 x 3.33 = 230.769, under
  // the budget; 69.3001 x 3.33 = 230.7693 is over); loss US$230.769 -> 230.77 = RM 999.999 -> RM 1,000.00, within the RM1,000.00 budget
  assert.equal(await size(), 'Risk 1%: loss at SL = US$230.77 (≈ RM 1,000.00 at MYRSGD 0.3000, USDSGD 1.3000) → size 69.3000 ETH');
  const lay = await js(`(() => { const r = document.querySelector('#tr-acctcur').getBoundingClientRect(), a = document.querySelector('#tr-acct').getBoundingClientRect(); return [Math.round(r.height), Math.abs(r.top - a.top) < 2]; })()`);
  assert.deepEqual(lay, [44, true], 'the currency picker: 44 px tall, on the amount\'s line');
  await click(btnText('.tr-sheet', 'Close'));
  await js(`localStorage.removeItem('inv.account'); localStorage.removeItem('inv.accountCur')`);
  assert.deepEqual(errors(), []);
});

test('R2-2: the watchlist: add in 3 taps ("checking…" until the next run), remove in 2 with Undo, a held symbol can\'t be removed', async () => {
  await open(1366);
  await type('#wl .tr-search', 'sol');
  await click(`document.querySelector('#wl .tr-pick')`);                                    // tap 2: the result
  await click(btnText('.tr-sheet', 'Add SOL'));                                            // tap 3: Add
  assert.deepEqual(await js(`window.__h.calls.filter((c) => c[0] === 'POST inv_watchlist').map((c) => c[1])`), [{ market: 'CRYPTO', symbol: 'SOL', quote_code: null }]);
  assert.ok(await until(`[...document.querySelectorAll('#wl .tr-row')].some((r) => /SOL/.test(r.textContent) && /checking…/.test(r.textContent))`), 'SOL says checking…: ' + await js(`[...document.querySelectorAll('#wl .tr-row')].map((r) => r.textContent).join(' | ')`));
  const held = await js(`(() => { const r = [...document.querySelectorAll('#wl .tr-row')].find((x) => /MAYBANK/.test(x.textContent)); const b = r.querySelector('.tr-acts button'); return [b.textContent, b.disabled, /HELD/.test(r.textContent)]; })()`);
  assert.deepEqual(held, ['Held', true, true]);
  await click(`[...document.querySelectorAll('#wl .tr-row')].find((x) => /EURUSD/.test(x.textContent)).querySelector('.tr-acts button')`);   // tap 1
  assert.match(await js(`document.querySelector('#wl .tr-ask').textContent`), /^Remove EURUSD\? Its alerts stop from the next run\.$/);
  await click(`document.querySelector('#wl .tr-acts button.danger')`);                    // tap 2: the confirm's Remove
  assert.ok(await until(`window.__h.calls.some((c) => c[0] === 'DELETE inv_watchlist' && c[1] === 'w2')`));
  await click(`document.querySelector('.tr-toast .tr-undo')`);
  assert.ok(await until(`window.__h.calls.some((c) => c[0] === 'POST inv_watchlist (undo)')`), 'Undo puts it back');
  assert.ok(!/caps?|of 8|of 4/.test(await js(`document.querySelector('#wl .tr-pace').textContent`)), 'no caps strip: the pace instead');
});

test('R2-3: trades: totals per currency with their prices\' time (live + stored said so); FX at its reference rate, said so; wrong sides refused; a close previews, asks once, writes one journal row; no Undo', async () => {
  await open(1366);
  assert.equal(await js(`document.querySelector('#trd .tr-box').textContent`), 'Open PnL · USD+US$236.233 tradesLive + stored (oldest Tue 15 Dec, 23:00 SGT)', 'XAU +100.00, EUR +150.00, BTC -13.77; the live BTC and the stored rates, never one time for both');
  assert.match(await js(`[...document.querySelectorAll('#trd .tr-row.trade')].find((r) => /EURUSD/.test(r.textContent)).querySelector('.tr-l2').textContent`), /^1\.0850 → 1\.0820 · daily reference rate \(Tue 15 Dec\), not a dealing price$/);
  assert.match(await js(`[...document.querySelectorAll('#trd .tr-row.trade')].find((r) => /XAUUSD/.test(r.textContent)).querySelector('.tr-big').textContent`), /^\+0\.25R\+US\$100\.00$/);
  await click(`document.querySelector('#trd .tr-plus')`);
  await type('#tf-entry', '4000'); await type('#tf-sl', '4100'); await type('#tf-tp', '3900'); await type('#tf-size', '0.1');
  await click(btnText('.tr-sheet', 'Save'));
  assert.deepEqual(await js(`[...document.querySelectorAll('.tr-sheet .tr-errs li')].map((l) => l.textContent)`), ['For a long, the stop must be below the entry', 'For a long, the target must be above the entry']);
  assert.equal(await js(`window.__h.calls.filter((c) => /inv_trades/.test(c[0])).length`), 0, 'nothing saved');
  await type('#tf-sl', '3950'); await type('#tf-tp', '4080');
  assert.match(await js(`document.querySelector('.tr-sheet .tr-note:last-of-type') && [...document.querySelectorAll('.tr-sheet p.tr-note')].map((p) => p.textContent).join(' | ')`), /Loss at SL \(1R\): US\$500\.00 · gain at TP: US\$800\.00 \(\+1\.60R\)/);
  await click(btnText('.tr-sheet', 'Cancel'));
  await click(`[...document.querySelectorAll('#trd .tr-open')].find((b) => /XAUUSD/.test(b.textContent))`);
  await click(btnText('.tr-sheet', 'Close trade'));
  assert.equal(await js(`document.getElementById('tc-price').value`), '4000', 'prefilled with the last price');
  await type('#tc-price', '4070'); await type('#tc-fees', '7.00'); await type('#tc-swap', '-12.34');
  assert.match(await js(`document.querySelector('.tr-sheet .tr-note').textContent`), /^Result: \+1\.95R · \+US\$780\.66 \(net of fees and swap\) · journal row: \d{4}-\d\d-\d\d, \+US\$780\.66, XAUUSD long, 0\.1 lots, risk US\$400\.00$/);
  await click(btnText('.tr-sheet', 'Close trade'));
  assert.equal(await js(`document.querySelector('.tr-sheet .tr-ask').textContent`), 'Close this trade? This writes the result to your journal.', 'asked once, clearly');
  assert.equal(await js(`window.__h.calls.filter((c) => c[0] === 'rpc inv_close_trade').length`), 0, 'nothing yet');
  await click(btnText('.tr-sheet', 'Yes, close it'));
  const call = await js(`window.__h.calls.find((c) => c[0] === 'rpc inv_close_trade')[1]`);
  assert.deepEqual([call.p_trade, call.p_close_price, call.p_result_money, call.p_result_r, call.p_journal_amount, call.p_risk_money], ['t-xau1', '4070', '780.66', '1.9517', '780.66', '400.00']);
  assert.equal(await js(`window.__h.D.journal.length`), 1, 'one journal row');
  assert.ok(await until(`/Trade closed; one journal row written\\./.test(document.querySelector('.tr-toast').textContent)`));
  assert.equal(await js(`!!document.querySelector('.tr-toast .tr-undo')`), false, 'no Undo: two calls would not be atomic');
  assert.deepEqual(errors(), []);
});

test('R2-4: phone 390 px: no sideways scroll, every tap target at least 44 px, figures at least 14 px', async () => {
  await open(390);
  const m = await js(`(() => { const small = [...document.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim().slice(0, 20));
    const tiny = [...document.querySelectorAll('.tr-big b, .tr-box b, .tr-l2, .tr-l1 b')].filter((e) => parseFloat(getComputedStyle(e).fontSize) < 14).length;
    return { wide: document.documentElement.scrollWidth - innerWidth, small, tiny }; })()`);
  assert.deepEqual(m, { wide: 0, small: [], tiny: 0 });
});

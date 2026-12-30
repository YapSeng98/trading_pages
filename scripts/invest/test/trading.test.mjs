// Release 2 screens, their pure parts (no DOM): the watchlist (invest-watchlist.js), the Signals board (invest-signals.js)
// and trades (invest-trades.js) with the Accountant's T4 figures. Made-up rows only.
//   node --test scripts/invest/test/trading.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const req = createRequire(import.meta.url), A = (f) => req(path.join(ROOT, 'assets', f));
const F = A('invest-figures.js'), W = A('invest-watchlist.js'), S = A('invest-signals.js'), T = A('invest-trades.js');
const CAL = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'invest-markets.json'), 'utf8'));
const NOW = Date.parse('2026-12-16T10:00:00+08:00');

test('TR-1: the watchlist: held and watched once each, held can\'t be removed, new items "checking…" until the next run, no caps but the pace', () => {
  const list = W.items({ now: NOW, holdings: [{ market: 'MY', symbol: 'MAYBANK', shares: '1000', quote_code: '1155' }, { market: 'SG', symbol: 'D05', shares: '0' }],
    watch: [{ id: 'w1', market: 'MY', symbol: 'MAYBANK', added_at: '2026-12-01T00:00:00Z' }, { id: 'w2', market: 'CRYPTO', symbol: 'SOL', added_at: '2026-12-16T01:50:00Z' }, { id: 'w3', market: 'MY', symbol: 'TENAGA', added_at: '2026-12-10T00:00:00Z' }],
    prices: [{ market: 'MY', symbol: 'MAYBANK', price: '10.36', as_of: '2026-12-15T09:00:00Z' }], symbols: [{ market: 'MY', symbol: 'TENAGA', state: 'needs_code' }],
    sync: [{ source: '_job', last_ok_at: '2026-12-16T01:30:00Z' }] });
  assert.deepEqual(list.map((x) => [x.market, x.symbol, x.held, x.id, x.state]), [['SG', 'D05', false, null, 'no price'], ['MY', 'MAYBANK', true, 'w1', 'priced'], ['MY', 'TENAGA', false, 'w3', 'needs_code'], ['CRYPTO', 'SOL', false, 'w2', 'checking']]);
  const many = Array.from({ length: 20 }, (_, i) => ({ market: 'MY', symbol: 'S' + i }));
  // the words come from data/invest-markets.json: Yahoo near-live first (its own label), EODHD's close as the fallback (17 Dec)
  assert.equal(W.pace(many, null, CAL)[0], '20 MY stocks → Yahoo · ~15–20 min delay · unofficial: every price run (30 min) while it trades; if it fails, EODHD: each updates every 2 trading days (the close, about 20:45 SGT)', '14 a day (gold-api.com frees one EODHD call)');
  const noYahoo = JSON.parse(JSON.stringify(CAL)); delete noYahoo.sources.SRC_YAHOO;
  assert.equal(W.pace(many, null, noYahoo)[0], '20 MY stocks → each updates every 2 trading days (the close, about 20:45 SGT)', 'no near-live source: the end-of-day pace alone');
  assert.match(W.pace([])[0], /no limit on how many/);
  assert.deepEqual(W.search('sol', list, CAL).map((x) => [x.s, x.m, x.watched]), [['SOL', 'CRYPTO', true]]);
  assert.deepEqual(W.search('mayb', [], CAL).map((x) => [x.s, x.m]).slice(0, 1), [['MAYBANK', 'MY']], 'Bursa short names (data/invest-markets.json)');
  assert.deepEqual(W.search('XYZ1', [], CAL).map((x) => x.m), ['US', 'SG', 'MY'], 'a symbol-like word can be added as itself, the market chosen');
});

test('TR-2: Signals: only a spot LONG on the 7 coins is SIGNAL (with its plan); every other fired row is WATCH without levels; quiet rows last; stats per direction', () => {
  const sig = (m, s, dir, kind = 'signal', extra = {}) => ({ kind, market: m, created_at: '2026-12-16T01:05:00Z', payload: { market: m, symbol: s, direction: dir, entry: 176.03, stop: 172.7, targets: [182.68, 186.01], entry_zone: [175.2, 176.86], reason: 'close 176.03 above the 20-day high 173.94', tested: { n: 486, hit2: 35, avg2: 0.19, hit3: 24, avg3: 0.29, group: '7 coins' }, ...extra } });
  assert.deepEqual([S.levelOf(sig('CRYPTO', 'ETH', 'LONG')), S.levelOf(sig('CRYPTO', 'BTC', 'LONG')), S.levelOf(sig('CRYPTO', 'SOL', 'SHORT')), S.levelOf(sig('GOLD', 'XAU', 'LONG')), S.levelOf(sig('CRYPTO', 'ETH', 'LONG', 'watch')), S.levelOf(null)],
    ['SIGNAL', 'WATCH', 'WATCH', 'WATCH', 'WATCH', 'quiet'], 'BTC is financed (Watch); shorts and gold are Watch');
  const rows = S.board({ holdings: [{ market: 'CRYPTO', symbol: 'BTC' }], watch: [{ market: 'CRYPTO', symbol: 'ETH' }, { market: 'FX', symbol: 'EURUSD' }, { market: 'CRYPTO', symbol: 'ADA' }],
    briefs: [sig('CRYPTO', 'ETH', 'LONG'), sig('CRYPTO', 'BTC', 'LONG'), { ...sig('CRYPTO', 'ADA', 'LONG'), created_at: '2026-12-10T01:05:00Z' }], prices: [{ market: 'CRYPTO', symbol: 'ETH', price: '176.5', as_of: '2026-12-16T01:50:00Z' }] }, NOW);
  assert.deepEqual(rows.map((r) => [r.symbol, r.level, r.dir]), [['ETH', 'SIGNAL', 'long'], ['BTC', 'WATCH', 'long'], ['ADA', 'quiet', null], ['EURUSD', 'quiet', null]], 'an old brief (6 days) is not today\'s: quiet');
  assert.deepEqual(rows[0].plan, { entry: 176.03, zone: [175.2, 176.86], sl: 172.7, tp1: 182.68, tp2: 186.01, timeStop: null });
  assert.equal(rows[1].plan, null, 'a WATCH never carries trade levels');
  assert.deepEqual([S.statLine(rows[0]), S.statLine(rows[1]), S.statLine({ level: 'WATCH', brief: { payload: {} } })], ['Win 35% · avg +0.19R · n 486 · 2R', 'Win 35% · avg +0.19R · n 486 · 2R · no trade levels', 'Not tested yet · no trade levels']);
  const calls = []; const g = new Proxy({}, { get: (o, k) => (k in o ? o[k] : typeof k === 'string' && /^[a-z]/.test(k) ? (...a) => calls.push([k, ...a]) : undefined), set: (o, k, v) => { o[k] = v; return true; } });
  S.drawWall(g, 1600, 900, rows);
  const text = calls.filter((c) => c[0] === 'fillText').map((c) => c[1]);
  assert.deepEqual(text.slice(0, 2), ['Signals', '1 Signal · 1 Watch · 2 quiet']);
  assert.ok(text.includes('ETH') && text.includes('BTC') && !text.includes('ADA'), 'the wall: the fired rows, quiet ones left out');
  // an empty wall says why (Signals board hotfix, 2026-12-30): "No brief yet." with no brief; with briefs, one line per market;
  // never "the first comes at the next market open" (untrue on days like 29-30 Dec)
  const drawn = (rs, o) => { calls.length = 0; S.drawWall(g, 1600, 900, rs, o); return calls.filter((c) => c[0] === 'fillText').map((c) => c[1]); };
  const none = drawn([]), noSig = drawn([], { briefs: 6 });
  assert.ok(none.includes('No brief yet.') && ![...none, ...noSig].some((x) => /the first comes/.test(x)), 'no brief: "No brief yet."');
  assert.ok(['Crypto', 'XAUUSD', 'US', 'SG', 'MY'].every((m) => noSig.includes(m)) && noSig.some((x) => /^No signal today\. A signal needs one of the 7 tested coins/.test(x)), 'briefs, no signal: a line per market: ' + noSig.join(' | '));
  assert.deepEqual(S.noSignal('zh').map((m) => m.name), ['加密', 'XAUUSD', '美股', '新股', '马股']);
});

test('TR-3: trades: valued at the right price row, totals per currency (the Accountant\'s +US$286.23), the close\'s arguments and journal row, MT5 match', () => {
  const tr = (id, market, symbol, direction, entry, sl, tp, size, size_unit, contract_size, quote_currency, extra = {}) => ({ id, market, symbol, direction, entry, sl, tp, size, size_unit, contract_size, quote_currency, platform: 'TestBroker', opened_at: '2026-12-15T02:00:00Z', ...extra });
  const trades = [tr('t-xau1', 'GOLD', 'XAUUSD', 'long', '3990.00000000', '3950.00000000', '4070.00000000', '0.10000000', 'lot', '100.00000000', 'USD'),
    tr('t-eur1', 'FX', 'EURUSD', 'short', '1.08500', '1.09000', '1.07500', '0.50', 'lot', '100000', 'USD'), tr('t-eth1', 'CRYPTO', 'ETHUSD', 'long', '3400.00', '3250.00', '3700.00', '0.5', 'unit', null, 'USD'),
    tr('t-btc1', 'CRYPTO', 'BTCUSD', 'long', '98500.00', '95000.00', '105500.00', '0.01', 'unit', null, 'USD'), tr('t-jpy1', 'FX', 'USDJPY', 'short', '150.250', '151.000', '148.750', '0.10', 'lot', '100000', 'JPY'),
    tr('t-sol1', 'CRYPTO', 'SOL', 'long', '190', '172', '226', '10', 'unit', null, 'USD', { closed_at: '2026-12-16T06:00:00Z', close_price: '226', result_money: '360.00', result_r: '2.0000' })];
  const prices = [{ market: 'GOLD', symbol: 'XAU', price: '4000.00', unit: 'oz' }, { market: 'FX', symbol: 'EURUSD', price: '1.08200' }, { market: 'CRYPTO', symbol: 'ETH', price: '3500.00' }, { market: 'CRYPTO', symbol: 'BTC', price: '97123.45' }, { market: 'FX', symbol: 'USDJPY', price: '150.000' }];
  const R = T.rowsOf(trades, prices, F);
  assert.deepEqual(R.totals, { USD: { pnl: 28623, count: 4 }, JPY: { pnl: 250000, count: 1 } }, 'one box per currency; never added across');
  const xau = R.open.find((x) => x.trade.id === 't-xau1');
  assert.deepEqual([xau.last, xau.f.pnl, F.fmtR(xau.f.r), xau.f.slDist, xau.f.tpDist], ['4000', 10000, '+0.25R', '-50.00', '70.00'], 'XAUUSD valued at the XAU row; numeric(24,8) text read as typed');
  assert.deepEqual([R.closed.length, R.closed[0].trade.id], [1, 't-sol1']);
  assert.deepEqual([T.quoteFor('FX', 'USDJPY'), T.quoteFor('GOLD', 'XAUUSD'), T.quoteFor('SG', 'D05'), T.contractFor('GOLD'), T.contractFor('CRYPTO'), T.unitFor('FX')], ['JPY', 'USD', 'SGD', '100', null, 'lot']);
  // the close: XAU1 at TP with fees 7.00 and swap -12.34 -> net 780.66, R 1.9517, the journal day 17 Dec (00:30 SGT)
  const t = T.norm(trades[0]), a = T.closeArgs(t, { close_price: '4070.00', closed_at: '2026-12-16T16:30:00Z', fees: '7.00', swap: '-12.34' }, F);
  assert.deepEqual(a.args, { p_trade: 't-xau1', p_close_price: '4070.00', p_closed_at: '2026-12-16T16:30:00Z', p_fees: '7.00', p_swap: '-12.34', p_result_money: '780.66', p_result_r: '1.9517', p_journal_day: '2026-12-17', p_journal_amount: '780.66', p_risk_money: '400.00' });
  const j = T.norm(trades[4]);
  assert.equal(T.closeArgs(j, { close_price: '150.000', closed_at: '2026-12-16T08:00:00Z' }, F).error, 'journal amount', 'JPY: the owner types the journal amount; nothing is converted');
  assert.equal(T.closeArgs(j, { close_price: '150.000', closed_at: '2026-12-16T08:00:00Z' }, F, '16.50').args.p_journal_amount, '16.50');
  const loss = T.closeArgs(T.norm(tr('t-x', 'GOLD', 'XAUUSD', 'short', '4020', '4050', '3960', '0.05', 'lot', '100', 'USD')), { close_price: '4050', closed_at: '2026-12-16T07:30:00Z' }, F);
  assert.deepEqual([loss.args.p_result_money, loss.args.p_result_r, loss.args.p_risk_money], ['-150.00', '-1.0000', '150.00']);
  const closed = { ...T.norm(trades[0]), closed_at: '2026-12-16T16:30:00Z' };
  const journal = [{ id: 'rm5123-9', sym: 'XAUUSD.m', side: 'long', lots: '0.10', t: Date.parse('2026-12-16T16:31:10Z') }, { id: 'rm5123-10', sym: 'XAUUSD', side: 'long', lots: '0.20', t: Date.parse('2026-12-16T16:30:00Z') },
    { id: 'rm5123-11', sym: 'XAUUSD', side: 'long', lots: '0.10', t: Date.parse('2026-12-16T16:35:00Z') }, { id: 'ro-t-xau1', sym: 'XAUUSD', side: 'long', lots: '0.10', t: Date.parse('2026-12-16T16:30:00Z') }];
  assert.deepEqual(T.mt5Candidates(closed, journal).map((x) => x.id), ['rm5123-9'], 'same symbol (suffix dropped), side, lots, within 120 s; never the Office\'s own row');
  assert.deepEqual([T.sgtLocal(Date.parse('2026-12-16T16:30:00Z')), T.localSgt('2026-12-17T00:30')], ['2026-12-17T00:30', '2026-12-16T16:30:00.000Z']);
});

test('TR-4: the stores: the real page\'s Supabase calls (named columns, encoded ids, the close in one rpc, Undo = reopen + the ro- row deleted); practice mode in memory only', async () => {
  const ST = A('invest-trading-store.js'), calls = [];
  const s = ST.cloud({ token: () => Promise.resolve('tok'), call: (p, o) => { calls.push([o.method || 'GET', p, o.body || null, o.token]); return Promise.resolve(p.startsWith('/rest/v1/pnl_trades?select') ? [{ id: 'rm5-1' }] : []); } });
  await s.add({ market: 'CRYPTO', symbol: 'SOL', quote_code: null, extra: 'x' });
  await s.remove('a b');
  await s.save({ market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '4000', sl: '3950', tp: '', size: '0.1', size_unit: 'lot', contract_size: '100', quote_currency: 'USD', platform: '', opened_at: '2026-12-16T02:00:00.000Z', id: undefined, user_id: 'never' });
  await s.save({ id: 't1', market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '4001', size: '0.1', size_unit: 'lot', contract_size: '100', quote_currency: 'USD', opened_at: '2026-12-16T02:00:00.000Z' });
  await s.close({ p_trade: 't1', p_close_price: '4070' });
  assert.equal(s.reopen, undefined, 'no Undo of a close until an atomic database function exists');
  await s.link('t1', 'rm5-1');
  assert.deepEqual(await s.journal(), [{ id: 'rm5-1' }]);
  assert.deepEqual(calls.map((c) => c[0] + ' ' + c[1]), ['POST /rest/v1/inv_watchlist', 'DELETE /rest/v1/inv_watchlist?id=eq.a%20b', 'POST /rest/v1/inv_trades', 'PATCH /rest/v1/inv_trades?id=eq.t1', 'POST /rest/v1/rpc/inv_close_trade',
    'POST /rest/v1/rpc/inv_link_mt5', 'GET /rest/v1/pnl_trades?select=id,sym,side,lots,t&id=like.rm5*&order=t.desc&limit=200']);
  assert.deepEqual(calls[0][2], { market: 'CRYPTO', symbol: 'SOL', quote_code: null }, 'only the named columns');
  assert.deepEqual(Object.keys(calls[2][2]).sort(), ['contract_size', 'direction', 'entry', 'market', 'opened_at', 'platform', 'quote_currency', 'size', 'size_unit', 'sl', 'symbol', 'tp'], 'never an id or user_id from the page');
  assert.equal(calls[2][2].tp, null, 'an empty TP is null');
  assert.ok(calls.every((c) => c[3] === 'tok'), 'every call with the sign-in token');
  // practice: a close writes one row in memory; Undo removes it; nothing else exists
  const p = ST.practice({ trades: [{ id: 'x1', market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '3990', sl: '3950', tp: '4070', size: '0.1', size_unit: 'lot', contract_size: '100', quote_currency: 'USD', opened_at: '2026-12-15T02:00:00Z' }] });
  const t = T.norm(p.data.trades[0]), a = T.closeArgs(t, { close_price: '4070', closed_at: '2026-12-16T06:00:00Z' }, F).args;
  await p.close(a); assert.deepEqual([p.data.journal.length, p.data.trades[0].result_money], [1, '800.00']);
  await p.close(a); assert.equal(p.data.journal.length, 1, 'closing again keeps one row');
  assert.equal(p.reopen, undefined);
  await assert.rejects(p.link('x1', 'rm5-1'), /practice mode/);
});

test('TR-5: the cloud store against 007\'s real grants (PGlite, as the signed-in owner with SET ROLE): add, remove, Undo of a remove, a trade saved and edited; the old Undo body is refused', async () => {
  const { A: OWNER, makeDb } = await import('./pglite-db.mjs');
  const { pg } = await makeDb();
  await pg.exec(fs.readFileSync(path.join(ROOT, 'supabase', 'invest', '007_inv_trades.sql'), 'utf8'));
  // a small PostgREST stand-in: each call runs as the owner (role authenticated, auth.uid() = the owner), with the body's own columns
  const asOwner = async (sql, vals) => { await pg.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${OWNER}', false);`); try { return await pg.query(sql, vals); } finally { await pg.exec('reset role'); } };
  const call = async (p, o) => {
    const u = new URL('https://x' + p), table = u.pathname.replace('/rest/v1/', ''), m = o.method || 'GET', b = o.body || {}, ks = Object.keys(b);
    const where = [...u.searchParams].filter(([k, v]) => v.startsWith('eq.')).map(([k, v]) => [k, v.slice(3)]);
    if (m === 'POST') return (await asOwner(`insert into public.${table} (${ks.join(', ')}) values (${ks.map((k, i) => '$' + (i + 1)).join(', ')})`, ks.map((k) => b[k]))).rows;
    if (m === 'PATCH') return (await asOwner(`update public.${table} set ${ks.map((k, i) => k + ' = $' + (i + 1)).join(', ')} where ${where.map(([k], i) => k + ' = $' + (ks.length + i + 1)).join(' and ')}`, ks.map((k) => b[k]).concat(where.map((w) => w[1])))).rows;
    if (m === 'DELETE') return (await asOwner(`delete from public.${table} where ${where.map(([k], i) => k + ' = $' + (i + 1)).join(' and ')}`, where.map((w) => w[1]))).rows;
    const sel = u.searchParams.get('select'); return (await asOwner(`select ${sel.replace(/::text/g, '::text')} from public.${table}`)).rows;
  };
  const s = A('invest-trading-store.js').cloud({ call, token: () => Promise.resolve('tok') });
  await s.add({ market: 'CRYPTO', symbol: 'SOL', quote_code: null });
  let w = await s.loadWatch();
  assert.deepEqual(w.map((x) => x.symbol), ['SOL']);
  await s.remove(w[0].id);
  assert.deepEqual(await s.loadWatch(), []);
  await s.restore(w[0]);                                              // Undo: only the 3 columns the owner may insert
  assert.deepEqual((await s.loadWatch()).map((x) => x.symbol), ['SOL'], 'Undo puts it back');
  await assert.rejects(call('/rest/v1/inv_watchlist', { method: 'POST', body: { id: w[0].id, market: 'CRYPTO', symbol: 'ETH', quote_code: null, added_at: w[0].added_at } }), /permission denied/, 'the old Undo body (id, added_at) is refused by 007');
  await s.save({ market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '3990', sl: '3950', tp: '4070', size: '0.1', size_unit: 'lot', contract_size: '100', quote_currency: 'USD', platform: 'B', opened_at: '2026-12-15T02:00:00Z' });
  const t = (await s.loadTrades())[0];
  await s.save(Object.assign({}, T.norm(t), { tp: '4080' }));
  assert.equal(T.norm((await s.loadTrades())[0]).tp, '4080', 'edited in place');
  await assert.rejects(s.save({ market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '3990', sl: '4000', size: '0.1', size_unit: 'lot', contract_size: '100', quote_currency: 'USD', platform: '', opened_at: '2026-12-15T02:00:00Z' }), /inv_trades_sl_side_chk/, 'a wrong-side stop is refused by the database too');
});

test('TR-6: a coin SIGNAL shows its long-only record (fix B: 274 trades, won 44%), never the pooled one', () => {
  const r = { level: 'SIGNAL', brief: { payload: { tested: { n: 486, hit2: 35, avg2: 0.19 }, tested_long: { n: 274, win2: 44, avg2: 0.29, win3: 39, avg3: 0.46 } } } };
  assert.equal(S.statLine(r), 'Win 44% · avg +0.29R · n 274 · 2R · long only');
  assert.equal(S.statLine({ ...r, level: 'WATCH' }), 'Win 35% · avg +0.19R · n 486 · 2R · no trade levels', 'a WATCH keeps its own line');
});

test('TR-7: the signal sizer: the risk is capped at 2% on the page (the database allows 5%), shared by same-day coin signals, and the size is rounded DOWN to the coin\'s step: the loss at the stop never exceeds the risk', () => {
  const z = S.sizeFor(1000, 1, 0.15, 'XRP', 1);                       // 1% of 1,000 = 10.00; 10 / 0.15 = 66.67 coins -> 66.6 (XRP step 0.1), never 66.7
  assert.deepEqual([z.pct, z.size, Number(z.loss.toFixed(4))], [1, '66.6', 9.99]);
  assert.ok(z.loss <= z.budget, 'the loss at SL stays within the risk');
  assert.equal(S.sizeFor(10000, 5, 100, 'BTC', 1).pct, 2, 'a 5% risk_pct is capped at 2% on the page');
  assert.deepEqual([S.sizeFor(10000, 1, 3.33, 'ETH', 2).each, S.sizeFor(10000, 1, 3.33, 'ETH', 2).size], [0.5, '15.0150'], '1% shared by 2 same-day signals: 0.5% each; 50 / 3.33 = 15.01501... -> 15.0150');
  assert.equal(S.sizeFor(5000, 1, 0.0123, 'DOGE', 1).size, '4065', 'DOGE in whole coins: 50 / 0.0123 = 4065.04 -> 4065');
  for (let i = 1; i < 300; i++) { const r = S.sizeFor(1000 + i * 37, 1, 0.01 * i + 0.003, 'SOL', 1); assert.ok(r.loss <= r.budget + 1e-12, 'never over: ' + JSON.stringify(r)); }
  assert.equal(S.sizeFor(0, 1, 1, 'ETH', 1), null);
});

test('TR-8: the live check of a fired coin SIGNAL against the streamed price: inside the zone (levels move with the fill), above (no chase), below, stop reached, T1 reached, no live price, window closed', () => {
  const at = Date.parse('2026-12-14T03:00:00Z');                         // 11:00 SGT on the 14th; the bar of the 13th; the window ends 00:00 UTC on the 15th
  const r = (px, live = true) => ({ level: 'SIGNAL', plan: { entry: 176.03, zone: [175.2, 176.86], sl: 172.7, tp1: 182.68, tp2: 186.01 }, price: px == null ? null : { price: String(px), live },
    brief: { payload: { atr14: 1.66, data: { bar_date: '2026-12-13' } } } });
  const st = (px, live, now = at) => { const c = S.liveCheck(r(px, live), now); return c && c.state; };
  assert.deepEqual([st(176), st(178), st(174), st(172.5), st(183), st(176, false), st(176, true, Date.parse('2026-12-15T00:00:00Z'))], ['zone', 'above', 'below', 'stop', 't1', 'nolive', 'closed']);
  const z = S.liveCheck(r(176), at);
  assert.deepEqual([z.words[0], Number(z.levels.sl.toFixed(2)), Number(z.levels.tp1.toFixed(2)), Number(z.levels.tp2.toFixed(2))], ['Inside the entry zone (the 08:00 open is not known here).', 172.68, 182.64, 185.96], 'at 176.00: stop -2 ATR, T1 +4 ATR, T2 +6 ATR');
  assert.equal(S.liveCheck(r(178), at).words[0], 'Above the entry zone: the rule doesn\'t chase.');
  assert.equal(S.liveCheck({ ...r(176), level: 'WATCH' }, at), null, 'a WATCH has no plan to check');
  // the day's 08:00 open (Binance's daily open, the live layer's base): the tested fill
  const ro = (px, open) => ({ ...r(px), price: { price: String(px), live: true, base: 'binance-open', base_wait: false, prev_close: String(open) } });
  assert.deepEqual([S.liveCheck(ro(176, 178), at).state, S.liveCheck(ro(176, 178), at).words[0]], ['missed', 'Missed at the 08:00 open (it opened outside the entry zone): the rule skips this one.'], 'opened above the zone, drifted back in: still missed');
  assert.equal(S.liveCheck(ro(172.5, 174.9), at).state, 'missed', 'opened below the zone: missed, for the rest of the window');
  const n = S.liveCheck(ro(176.5, 176), at);
  assert.deepEqual([n.state, n.words[0], Number(n.levels.sl.toFixed(2)), Number(n.levels.tp1.toFixed(2))], ['near', 'Close to, but not, the tested entry (the 08:00 open, 176).', 172.68, 182.64], 'opened inside: the levels of the tested fill (the open)');
  assert.equal(S.liveCheck(ro(172.6, 176), at).state, 'stop', 'opened inside, then the stop: void');
  assert.equal(S.liveCheck({ ...ro(176, 176), price: { ...ro(176, 176).price, base_wait: true } }, at).state, 'zone', 'no open for today yet: the plain zone line, said so');
});

test('TR-9: "Add a trade" pre-fills levels only for a fill the rule allows now: the live price with the moved stop and target; otherwise nothing, and why', () => {
  const at = Date.parse('2026-12-14T03:00:00Z');
  const r = (px, open, live = true) => ({ level: 'SIGNAL', plan: { entry: 176.03, zone: [175.2, 176.86], sl: 172.7, tp1: 182.68, tp2: 186.01 },
    price: { price: String(px), live, base: 'binance-open', base_wait: open == null, prev_close: open == null ? null : String(open) }, brief: { payload: { atr14: 1.66, data: { bar_date: '2026-12-13' } } } });
  assert.deepEqual(S.prefillFor(r(176.5, 176), at).levels, { entry: '176.5', sl: '173.18', tp: '183.14' }, 'opened inside, now inside: 176.5, stop -2 ATR, target +4 ATR');
  assert.equal(S.prefillFor(r(176.5, 178), at).levels, undefined, 'opened above: no levels');
  assert.match(S.prefillFor(r(176.5, 178), at).why[0], /^Missed at the 08:00 open/);
  assert.match(S.prefillFor(r(176.5, null), at).why[0], /08:00 open is not known/);
  assert.match(S.prefillFor(r(177.5, 176), at).why[0], /^Above the entry zone/);
  assert.equal(S.prefillFor({ ...r(176.5, 176), level: 'WATCH' }, at).why[0], 'a WATCH has no trade levels');
  // the size at the moved stop never risks more than the cap (at the old stop it could reach 1.25x)
  const p = S.prefillFor(r(176.86, 176.86), at).levels, z = S.sizeFor(10000, 1, Number(p.entry) - Number(p.sl), 'ETH', 1);
  assert.ok(z.size * (Number(p.entry) - Number(p.sl)) <= 100 + 1e-9);
});

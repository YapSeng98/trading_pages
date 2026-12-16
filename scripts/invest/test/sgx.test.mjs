// SGX names -> codes (assets/invest-sgx.js): an SG stock typed by name gets its SGX code from the built-in list, shown to
// confirm; an unknown name asks for the SGX code; nothing is guessed. No network.
//   node --test scripts/invest/test/sgx.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const S = createRequire(import.meta.url)(path.join(ROOT, 'assets', 'invest-sgx.js'));

test('SGX-1: names to codes: DBS -> D05 (auto, to confirm); a code stays itself; the owner\'s typed code wins; an unknown name asks for the SGX code', () => {
  const c = (s, q) => { const r = S.sgCode(s, q); return [r.code, r.state]; };
  assert.deepEqual([c('DBS'), c('dbs group'), c('OCBC'), c('UOB'), c('SingTel'), c('STI ETF'), c('CICT')], [['D05', 'auto'], ['D05', 'auto'], ['O39', 'auto'], ['U11', 'auto'], ['Z74', 'auto'], ['ES3', 'auto'], ['C38U', 'auto']]);
  assert.deepEqual([c('D05'), c('ES3'), c('C38U'), c('9CI'), c('D05.SI'), c('Z74.XSES')], [['D05', 'ok'], ['ES3', 'ok'], ['C38U', 'ok'], ['9CI', 'ok'], ['D05', 'ok'], ['Z74', 'ok']]);
  assert.deepEqual(c('DBS', 'D05'), ['D05', 'ok'], 'the typed Exchange code is used as it is');
  assert.deepEqual([c('DBS-GROUP'), c('STI_ETF'), c('SINGAPORE-AIRLINES')], [['D05', 'auto'], ['ES3', 'auto'], ['C6L', 'auto']], 'names typed with - or _');
  assert.deepEqual([c('AWX', 'AWX'), c('OXMU')], [['AWX', 'ok'], ['OXMU', 'ok']], 'a code with no digit: typed, or tried as itself');
  const u = S.sgCode('FOOBAR');
  assert.deepEqual([u.code, u.state, u.reason], [null, 'unknown', 'type its SGX code (e.g. D05 for DBS)'], 'never sent as FOOBAR.XSES');
  assert.match(S.sgCode('DBS').reason, /^matched DBS to D05 \(DBS Group Holdings\): confirm$/);
  const codes = S.LIST.map((x) => x[0]);
  assert.equal(new Set(codes).size, codes.length, 'one row per code');
  assert.ok(codes.every((x) => /^[A-Z0-9]{2,5}$/.test(x) && /\d/.test(x)), 'every listed code has the SGX shape');
});

test('SGX-2: the pick-list: code or name, starts first, at most 8', () => {
  assert.deepEqual(S.candidates('dbs'), [{ code: 'D05', name: 'DBS Group Holdings' }]);
  assert.deepEqual(S.candidates('sti').map((x) => x.code), ['ES3', 'G3B']);
  assert.deepEqual(S.candidates('capitaland').map((x) => x.code), ['9CI', 'A17U', 'C38U']);
  assert.ok(S.candidates('a').length <= 8);
  assert.deepEqual(S.candidates(''), []);
});

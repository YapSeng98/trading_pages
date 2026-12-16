/* Investment Office: SGX names -> SGX codes, for SG stocks typed by name (the owner's bug, 16 Dec: "DBS" got no price, as
   Marketstack knows SGX stocks only by their code, D05.XSES). Used by the price job (sync-core.js), price-on-add
   (inv-price-now keeps a copy; a test checks they agree) and the page's pick-list. A name is matched to a code only from
   this list, and the job marks it "auto" (shown to confirm), as for Bursa names. Anything else: the owner types the SGX
   code (e.g. D05 for DBS). Marketstack's ticker search is not used: it would spend the free plan's 100 calls a month.
   Codes: SGX's own stock codes for these listings (public), checked against Marketstack's XSES list format. */
(function (root, factory) {
  var S = factory();
  if (typeof module === 'object' && module.exports) module.exports = S;
  else root.InvestSGX = S;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  // [code, the listing's name, the names people type]
  var LIST = [
    ['D05', 'DBS Group Holdings', ['DBS', 'DBS GROUP', 'DBS BANK']],
    ['O39', 'Oversea-Chinese Banking Corporation', ['OCBC', 'OCBC BANK']],
    ['U11', 'United Overseas Bank', ['UOB', 'UOB BANK']],
    ['Z74', 'Singapore Telecommunications', ['SINGTEL', 'SINGAPORE TELECOMMUNICATIONS']],
    ['C6L', 'Singapore Airlines', ['SIA', 'SINGAPORE AIRLINES']],
    ['S68', 'Singapore Exchange', ['SGX', 'SINGAPORE EXCHANGE']],
    ['S63', 'ST Engineering', ['STE', 'ST ENGINEERING', 'ST ENGG']],
    ['F34', 'Wilmar International', ['WILMAR']],
    ['G13', 'Genting Singapore', ['GENTING SINGAPORE', 'GENTING SG']],
    ['BN4', 'Keppel', ['KEPPEL', 'KEPPEL CORP']],
    ['U96', 'Sembcorp Industries', ['SEMBCORP', 'SEMBCORP INDUSTRIES']],
    ['9CI', 'CapitaLand Investment', ['CAPITALAND INVESTMENT', 'CLI']],
    ['C38U', 'CapitaLand Integrated Commercial Trust', ['CICT', 'CAPITALAND INTEGRATED COMMERCIAL TRUST', 'CAPITALAND INTEGRATED']],
    ['A17U', 'CapitaLand Ascendas REIT', ['CLAR', 'ASCENDAS REIT', 'CAPITALAND ASCENDAS REIT']],
    ['M44U', 'Mapletree Logistics Trust', ['MLT', 'MAPLETREE LOGISTICS']],
    ['BS6', 'Yangzijiang Shipbuilding', ['YANGZIJIANG', 'YZJ']],
    ['Y92', 'Thai Beverage', ['THAIBEV', 'THAI BEVERAGE']],
    ['V03', 'Venture Corporation', ['VENTURE', 'VENTURE CORP']],
    ['C09', 'City Developments', ['CDL', 'CITY DEVELOPMENTS', 'CITY DEV']],
    ['U14', 'UOL Group', ['UOL']],
    ['ES3', 'SPDR Straits Times Index ETF', ['STI ETF', 'SPDR STI', 'SPDR STI ETF']],
    ['G3B', 'Nikko AM Singapore STI ETF', ['NIKKO STI', 'NIKKO STI ETF', 'NIKKO AM STI ETF']],
  ];
  var norm = function (s) { return String(s || '').toUpperCase().replace(/[.,&'()_-]/g, ' ').replace(/\s+/g, ' ').trim(); };
  var byCode = {}, byName = {};
  LIST.forEach(function (x) { byCode[x[0]] = x; byName[norm(x[1])] = x; x[2].forEach(function (a) { byName[norm(a)] = x; }); });
  var CODE = /^[A-Z0-9]{2,5}$/;
  // what the job and the function price an SG holding with: { code, state: ok | auto | unknown, reason }
  function sgCode(symbol, quoteCode) {
    var q = String(quoteCode || '').trim().toUpperCase().replace(/\.XSES$|\.SI$/, '');
    if (q && CODE.test(q)) return { code: q, state: 'ok', reason: null };
    var s = String(symbol || '').trim().toUpperCase().replace(/\.XSES$|\.SI$/, '');
    if (byCode[s]) return { code: s, state: 'ok', reason: null };
    var hit = byName[norm(s)];
    if (hit) return { code: hit[0], state: 'auto', reason: ('matched ' + s + ' to ' + hit[0] + ' (' + hit[1] + '): confirm').slice(0, 120) };
    // not a name we know: a code-shaped word is sent as the code it may be (OXMU, AWX have no digit); if the source has
    // nothing for it, the page says to check the SGX code. Longer words are names: never sent.
    if (CODE.test(s)) return { code: s, state: 'ok', reason: null };
    return { code: null, state: 'unknown', reason: 'type its SGX code (e.g. D05 for DBS)' };
  }
  // the page's pick-list: listings whose code or one of whose names' words starts with what is typed; at most 8
  function candidates(text) {
    var t = norm(text); if (!t) return [];
    var out = [];
    LIST.forEach(function (x) {
      var names = [x[1]].concat(x[2]).map(norm), starts = x[0] === t || names.some(function (n) { return n.indexOf(t) === 0; }), has = names.some(function (n) { return (' ' + n).indexOf(' ' + t) >= 0; });   // a word's start, never mid-word
      if (starts || has) out.push({ code: x[0], name: x[1], rank: x[0] === t ? 0 : starts ? 1 : 2 });
    });
    return out.sort(function (a, b) { return a.rank - b.rank || (a.code < b.code ? -1 : 1); }).slice(0, 8).map(function (x) { return { code: x.code, name: x.name }; });
  }
  return { LIST: LIST, sgCode: sgCode, candidates: candidates };
});

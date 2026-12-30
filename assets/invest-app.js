/* Investment Office, step 1: the 2D dashboard (invest.html). Design: .claude/team/review/invest-office-design.md §4.
   - Signed in as the office owner, it reads the inv_* tables (owner-only RLS) with the publishable key, as the
     journal does: plain fetch, a password sign-in, its own storage key (inv.auth.v1). No sign-up here; "forgot
     password" uses the journal's reset.
   - invest.html?fake=1 runs on made-up holdings and prices kept in this browser only; nothing is sent anywhere.
     (&now=<ISO time> fixes the clock in fake mode, for tests.)
   Every figure comes from assets/invest-figures.js (window.InvestFigures). Text is set with textContent only. */
(function () {
  'use strict';
  var F = window.InvestFigures, CFG = window.INVEST_CLOUD || {};
  var Q = new URLSearchParams(location.search);
  var FAKE = Q.get('fake') === '1';
  var FIXED_NOW = FAKE && Q.get('now') ? Date.parse(Q.get('now')) : NaN;
  var AUTH = 'inv.auth.v1', CKEY = 'inv.cloud.key', JOURNAL_KEY = 'pnl.cloud';
  var MARKETS = { US: { name: 'US', ccy: ['USD'] }, SG: { name: 'Singapore', ccy: ['SGD', 'USD'] }, MY: { name: 'Malaysia', ccy: ['MYR'] },
    CRYPTO: { name: 'Crypto', ccy: ['USD'] }, GOLD: { name: 'XAUUSD', ccy: ['USD'] }, FX: { name: 'Forex', ccy: ['SGD', 'MYR', 'USD'] } };
  var SYMBOL_RE = /^[A-Z0-9][A-Z0-9./_-]{0,19}$/, QUOTE_RE = /^[A-Za-z0-9.^=/_:-]{1,40}$/;
  var st = { cal: null, data: null, err: '', note: '', formErr: '', editing: null, confirmUnits: '', confirmDelete: null };
  var now = function () { return isFinite(FIXED_NOW) ? FIXED_NOW : Date.now(); };
  var $ = function (id) { return document.getElementById(id); };

  function h(tag, a, kids) {
    var el = document.createElement(tag);
    a = a || {};
    Object.keys(a).forEach(function (k) {
      var v = a[k];
      if (v == null || v === false) return;
      if (k === 'text') el.textContent = v;
      else if (k === 'class') el.className = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.keys(v).forEach(function (s) { el.style[s] = v[s]; });
      else if (k in el && typeof v !== 'string') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) { if (c != null && c !== false) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { return null; } }
  function sgt(ms, withDay) {
    var o = { timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
    if (withDay) { o.weekday = 'short'; o.day = 'numeric'; o.month = 'short'; }
    return new Intl.DateTimeFormat('en-GB', o).format(new Date(ms));
  }
  function dayLabel(date) { return date ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(date + 'T12:00:00Z')) : ''; }
  function signCls(n) { return n > 0 ? 'up' : n < 0 ? 'down' : ''; }

  // ---------------------------------------------------------------- the fake back-end (assets/invest-data.js, shared with the 3D page)
  // The made-up briefs (assets/invest-sample-briefs.js) load only in practice mode (?fake=1), never on the real page.
  var samplesP = null;
  function sampleBriefs() {
    if (!samplesP) samplesP = new Promise(function (res) {
      if (window.INVEST_SAMPLE_BRIEFS) return res();
      var sc = document.createElement('script'); sc.src = 'assets/invest-sample-briefs.js?v=1'; sc.onload = sc.onerror = function () { res(); }; document.head.appendChild(sc);
    });
    return samplesP;
  }
  var fakeApi = {
    name: 'fake',
    load: function () { return sampleBriefs().then(function () { var d = window.InvestData.fake.load(now()); d.briefs = window.InvestData.fake.briefs(now()); return d; }); },
    markSeen: function (id) { window.InvestData.fake.markSeen(id); return Promise.resolve(); },
    save: function (row) { window.InvestData.fake.save(row); return Promise.resolve(); },
    remove: function (id) { window.InvestData.fake.remove(id); return Promise.resolve(); },
  };

  // ---------------------------------------------------------------- the cloud back-end (the journal's pattern)
  function jwtRole(k) { var p = k.split('.'); if (p.length !== 3) return null; try { return JSON.parse(atob(p[1].replace(/-/g, '+').replace(/_/g, '/'))).role || null; } catch (e) { return null; } }
  function secretKey(k) { return /^sb_secret_/.test(k) || jwtRole(k) === 'service_role'; }
  function okKey(k) { return /^sb_publishable_[A-Za-z0-9_-]+$/.test(k) || jwtRole(k) === 'anon'; }
  function key() { var k = CFG.key || ls(CKEY) || ls(JOURNAL_KEY) || ''; return okKey(k) && !secretKey(k) ? k : ''; }
  function sess() { try { var s = JSON.parse(ls(AUTH)); return s && s.refresh_token && s.user && s.user.id ? s : null; } catch (e) { return null; } }
  function setSess(s) { ls(AUTH, s ? JSON.stringify(s) : null); }
  function keep(r, old) {
    var u = r.user || (old && old.user) || {};
    return { access_token: r.access_token, refresh_token: r.refresh_token, expires_at: Number(r.expires_at) || Math.floor(Date.now() / 1000) + (Number(r.expires_in) || 3600), user: { id: u.id, email: u.email } };
  }
  function call(path, o) {
    o = o || {};
    var hd = { apikey: key(), 'Content-Type': 'application/json' };
    if (o.token) hd.Authorization = 'Bearer ' + o.token;
    if (o.prefer) hd.Prefer = o.prefer;
    return fetch(String(CFG.url).replace(/\/+$/, '') + path, { method: o.method || 'GET', headers: hd, body: o.body === undefined ? undefined : JSON.stringify(o.body), cache: 'no-store' })
      .then(function (r) {
        return r.text().then(function (t) {
          var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
          if (!r.ok) { var e = new Error((j && (j.msg || j.message || j.error_description || j.error)) || 'HTTP ' + r.status); e.status = r.status; e.code = j && (j.code || j.error_code || j.error); throw e; }
          return j;
        });
      });
  }
  function token() {
    var s = sess(); if (!s) { var e = new Error('Not signed in'); e.status = 401; return Promise.reject(e); }
    if (s.expires_at - 90 > Date.now() / 1000) return Promise.resolve(s.access_token);
    return call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token } })
      .then(function (r) { var n = keep(r, s); setSess(n); return n.access_token; }, function (e) { if (e.status === 400 || e.status === 401 || e.status === 403) setSess(null); throw e; });
  }
  var cloudApi = {
    name: 'cloud',
    load: function () {
      return token().then(function (t) {
        var get = function (p) { return call('/rest/v1/' + p, { token: t }); };
        return Promise.all([
          get('inv_owner?select=user_id'),
          get('inv_holdings?select=id,market,symbol,quote_code,shares::text,unit,avg_cost::text,currency,account,note&order=market,symbol,account'),
          get('inv_prices?select=market,symbol,price::text,prev_close::text,currency,unit,as_of,fetched_at,source,delayed_by,status'),   // fetched_at: CR M1 (quiet vs not fetched)
          get('inv_sync_status?select=source,last_ok_at,last_error,last_error_at,backoff_until'),
          get('inv_briefs?select=id,market,kind,session_date,run,title,payload,created_at,seen_at&order=created_at.desc&limit=40').catch(function () { return []; }),
          get('inv_symbol_status?select=market,symbol,state,code,reason,checked_at').catch(function () { return []; })]).then(function (r) {   // 008: MY names without a Bursa number
          return { owner: r[0].length > 0, userId: sess().user.id, holdings: r[1], prices: r[2], sync: r[3], briefs: r[4] || [], symbols: r[5] || [] };
        });
      });
    },
    save: function (row) {
      return token().then(function (t) {
        var body = { market: row.market, symbol: row.symbol, quote_code: row.quote_code || null, shares: row.shares, unit: row.unit, avg_cost: row.avg_cost,
          currency: row.currency, account: row.account || '', note: row.note || null };
        if (row.id) return call('/rest/v1/inv_holdings?id=eq.' + encodeURIComponent(row.id), { method: 'PATCH', token: t, body: body, prefer: 'return=minimal' });
        body.user_id = sess().user.id;
        return call('/rest/v1/inv_holdings?on_conflict=user_id,market,symbol,account', { method: 'POST', token: t, body: body, prefer: 'resolution=merge-duplicates,return=minimal' });
      });
    },
    remove: function (id) { return token().then(function (t) { return call('/rest/v1/inv_holdings?id=eq.' + encodeURIComponent(id), { method: 'DELETE', token: t, prefer: 'return=minimal' }); }); },
    markSeen: function (id) { return token().then(function (t) { return call('/rest/v1/inv_briefs?id=eq.' + encodeURIComponent(id), { method: 'PATCH', token: t, body: { seen_at: new Date().toISOString() }, prefer: 'return=minimal' }); }); },
  };
  var api = FAKE ? fakeApi : cloudApi;

  // ---------------------------------------------------------------- 2D or 3D: one page, a toggle (spec invest-office-3d-design.md §15)
  // The 3D office (assets/invest-office-3d.js, three.js r180 as local ES modules) loads only when 3D is on, and shows
  // the same data as this 2D view; signed out there is no 3D. ?show=2d|3d forces one; the last choice is remembered.
  var VIEWKEY = 'inv.view', office = null, officeLoading = null;
  // The 3D scene's classic scripts, in order (they share one THREE); the engine module comes after them.
  // three.js and its add-ons as minified copies of the same r180 files (2.0 MB -> 0.7 MB; tools in assets/office/LICENSES.md).
  var SCENE_SCRIPTS = ['three.r180.min.js', 'three-addons-v4.r180.min.js', 'kit.js', 'charts.js', 'invest-decor.js'];      // v4, and the décor (statues and fill)
  var OFFICE_MODULE = './invest-office-3d.js?v=17', OFFICE_CSS = 'assets/invest-office.css?v=6';
  var sceneSrc = function (src) { return 'assets/office/' + src + '?v=7'; };
  // All five are fetched at once and run in order (async = false), not one after another: the first 3D frame on a phone on
  // slow 4G came 2.4 s sooner (perf-3d-live §6 fix 6).
  function loadScripts(list) {
    return Promise.all(list.map(function (src) {
      // the décor is optional: if it can't load, the office opens without it (never the 2D fallback)
      return new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = sceneSrc(src); sc.async = false; sc.onload = res; sc.onerror = function () { if (src === 'invest-decor.js') res(); else rej(new Error('script')); }; document.head.appendChild(sc); });
    }));
  }
  // When 3D is the chosen view, its files start downloading at once, before the sign-in data comes back. The engine module
  // reads window.THREE when it runs, so it is only fetched here (modulepreload) and imported after the scripts have run.
  function preload3d() {
    if (preload3d.done || !window.document.head) return; preload3d.done = true;
    SCENE_SCRIPTS.forEach(function (src) { document.head.appendChild(h('link', { rel: 'preload', as: 'script', href: sceneSrc(src) })); });
    document.head.appendChild(h('link', { rel: 'modulepreload', href: 'assets/invest-office-3d.js?v=17' }));
    document.head.appendChild(h('link', { rel: 'preload', as: 'style', href: OFFICE_CSS }));
  }
  function webgl() { try { var c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }
  st.view = Q.get('show') === '2d' || Q.get('show') === '3d' ? Q.get('show') : ls(VIEWKEY) === '2d' ? '2d' : '3d';
  if (st.view === '3d' && webgl()) preload3d();
  function setView(v, why) { st.view = v; ls(VIEWKEY, v); if (why) st.note = why; render(); if (v === '2d') window.scrollTo(0, 0); }
  function officeData() { return { cal: st.cal, data: withLive(st.data), now: now(), briefs: (st.data && st.data.briefs) || [], series: FAKE ? null : series, whyNoPrice: FAKE ? null : noPriceWhy }; }
  // A card's history: the last 260 daily bars (006) and the last 36 hours of the job's samples (011, when run). Owner-only,
  // read with the sign-in token; a table not there yet gives an empty list, never an error.
  var seriesCache = {};
  function series(market, symbol) {
    var k = market + '/' + symbol, c = seriesCache[k]; if (c && Date.now() - c.at < 110000) return c.p;
    var q = encodeURIComponent, since = new Date(now() - 36 * 3600000).toISOString();
    var p = token().then(function (t) {
      var missing = {}, get = function (path) { return call('/rest/v1/' + path, { token: t }).catch(function (e) { if (e && e.status === 404) missing[path.split('?')[0]] = true; return []; }); };
      return Promise.all([get('inv_price_daily?select=bar_date,open,high,low,close&market=eq.' + q(market) + '&symbol=eq.' + q(symbol) + '&order=bar_date.desc&limit=260'),
        get('inv_price_ticks?select=ts,price&market=eq.' + q(market) + '&symbol=eq.' + q(symbol) + '&ts=gte.' + q(since) + '&order=ts.asc&limit=500')]).then(function (r) { r.noTicks = !!missing.inv_price_ticks; return r; });
    }).then(function (r) {   // 404: 011 not run yet. Gold trades Sun-Fri: a weekend or closed-day bar (a UTC-day feed's stub) is never drawn
      var bars = (r[0] || []).filter(function (b) { return F.barDayOk(st.cal, market, b.bar_date); });   // gold: no weekend or closed-day bar
      return { bars: bars.slice().reverse(), ticks: r[1] || [], noTicksTable: !!r.noTicks };
    });
    seriesCache[k] = { at: Date.now(), p: p }; return p;
  }
  function show3d() {
    document.body.classList.add('o3d');
    // Already showing (the 2-minute refresh, a live repaint): new figures only. resume() is for coming back from 2D; it is
    // not a touch any more, but the office need not wake for a refresh (perf-3d-live §6 fix 2).
    if (office && !$('office3d').hidden) { office.update(); return; }
    if (office) { $('o3d-css').disabled = false; $('office3d').hidden = false; office.resume(); office.update(); return; }
    if (officeLoading) return;
    var css = h('link', { rel: 'stylesheet', href: OFFICE_CSS, id: 'o3d-css' });
    var cssReady = new Promise(function (res) { css.addEventListener('load', res); css.addEventListener('error', res); });
    document.head.appendChild(css);
    var host = h('div', { id: 'office3d' }); document.body.appendChild(host);
    // any failure to load or to start the 3D (a missing price, a WebGL error, anything) falls back to the 2D view with a
    // short note: never a blank page under the 3D top bar
    var giveUp = function (e, words2) {
      officeLoading = null; office = null; host.remove(); css.remove(); document.body.classList.remove('o3d');
      try { console.error('3D office:', e); } catch (x) { /* no console */ }
      setView('2d', words2);
    };
    officeLoading = Promise.all([cssReady, loadScripts(SCENE_SCRIPTS).then(function () { return import(OFFICE_MODULE); })]).then(function (r) {
      if (st.view !== '3d') { officeLoading = null; host.remove(); css.remove(); return; }
      try {
        office = r[1].start({ root: host, fake: FAKE, data: officeData, base: 'assets/office/',
          on2D: function (why) { setView('2d', why); },
          onHoldings: function () { setView('2d'); var f = $('holding-form'); if (f) { f.scrollIntoView({ block: 'start' }); var s = $('f-symbol'); if (s) s.focus({ preventScroll: true }); } } });
      } catch (e) { giveUp(e, 'The 3D office could not start: showing the 2D view. Your figures are all here.'); return; }
      drawPopup();      // the Strategist's glow, now that the 3D is there
    }, function (e) { giveUp(e, 'The 3D office could not load here: showing the 2D view.'); });
  }
  function hide3d() {
    document.body.classList.remove('o3d');
    if (office) { office.pause(); $('office3d').hidden = true; $('o3d-css').disabled = true; }
  }

  function words(e) {
    var m = String(e && e.message || '') + ' ' + String(e && e.code || '');
    if (/invalid login credentials|invalid_credentials/i.test(m)) return 'Wrong e-mail or password.';
    if (/email not confirmed/i.test(m)) return 'This e-mail is not confirmed yet: use the link Supabase sent, then sign in.';
    if (e && e.status === 429) return 'Too many tries: wait a while, then try again.';
    if (e instanceof TypeError || /failed to fetch|networkerror|load failed/i.test(m)) return 'Cannot reach Supabase: check the connection. A free project pauses after a week without use (Restore it in the Supabase dashboard).';
    if (/PGRST205|42P01|schema cache|does not exist/i.test(m)) return 'The office tables are not set up yet (supabase/invest). Nothing is lost.';
    if (/23505|duplicate/i.test(m)) return 'You already have this symbol in this account: edit that row instead.';
    if (/23514|check constraint|violates/i.test(m)) return 'The database refused this holding: check the market, symbol, units and cost.';
    if (e && (e.status === 401 || e.status === 403)) return 'Your sign-in has expired: sign in again.';
    return 'That did not work (' + m.trim().slice(0, 80) + ').';
  }

  // ---------------------------------------------------------------- loading
  function loadCal() {
    return fetch('data/invest-markets.json', { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  }
  function refresh() {
    $('app').setAttribute('aria-busy', 'true');
    var need = FAKE || (key() && sess());
    return (st.cal ? Promise.resolve(st.cal) : loadCal()).then(function (cal) {
      st.cal = cal;
      if (!need) { st.data = null; return; }
      return api.load().then(function (d) { st.data = d; st.err = ''; return loadTrading().then(startLive); }, function (e) { st.err = words(e); if (e && (e.status === 401 || e.status === 403)) { setSess(null); st.data = null; stopLive(); } });
    }, function () { st.err = 'The market hours file (data/invest-markets.json) did not load: reload the page.'; }).then(render);
  }

  // ---------------------------------------------------------------- the figures: assets/invest-data.js, with the shared module only
  function compute() { return window.InvestData.compute(st.cal, withLive(st.data), now()); }

  // ---------------------------------------------------------------- live display prices (assets/invest-live.js): coins and gold
  // Real page only. Binance (coins) and gold-api.com (gold) give a live price in this browser; a fresh one replaces the stored
  // price for display and the figures, a stale or failed one gives the stored price with its age, as before. Nothing is
  // ever stored: the price job's rows stay the record and the snapshots' source. Practice mode stays as it is.
  var live = null, livePaintAt = 0, livePaintT = null, liveOfficeAt = 0;
  function followList() {                  // holdings, the watchlist and any instrument with a fresh signal (one socket for all)
    var d = st.data || {}, since = now() - 2 * 864e5;
    return (d.holdings || []).concat(d.watch || []).map(function (x) { return { market: x.market, symbol: x.symbol }; })
      .concat((d.briefs || []).filter(function (b) { return b.kind === 'signal' && Date.parse(b.created_at) > since && b.payload && b.payload.symbol; }).map(function (b) { return { market: b.payload.market || b.market, symbol: String(b.payload.symbol) }; }));
  }
  // ---------------------------------------------------------------- "your price": a price the owner types for a holding with no
  // source price (SG mainly: Marketstack's free plan may not cover SGX), with the date it is from. Kept in this browser only
  // (localStorage), never sent to Supabase, never in a snapshot (the job never sees it). A source price from that date or
  // later replaces it, and it is then forgotten. Labelled "your price · <date> · saved on this device" wherever it shows.
  var YOURS = 'inv.yourprice.v1';
  function yourOk(v) {                       // a price above 0 and a real date, not in the future
    if (!v || typeof v !== 'object' || !/^\d+(\.\d{1,8})?$/.test(String(v.price)) || !(Number(v.price) > 0) || !/^\d{4}-\d\d-\d\d$/.test(String(v.date))) return false;
    var t = Date.parse(v.date + 'T00:00:00+08:00'); return isFinite(t) && new Date(t + 8 * 3600000).toISOString().slice(0, 10) === v.date && t <= now();
  }
  function yours() {
    var y; try { y = JSON.parse(ls(YOURS) || '{}'); } catch (e) { y = {}; }
    if (!y || typeof y !== 'object' || Array.isArray(y)) y = {};
    var out = {}, bad = false; Object.keys(y).forEach(function (k) { if (yourOk(y[k])) out[k] = y[k]; else bad = true; });
    if (bad) ls(YOURS, JSON.stringify(out));                         // drop what can't be right
    return out;
  }
  function setYours(k, v) { var y = yours(); if (v) y[k] = v; else delete y[k]; ls(YOURS, JSON.stringify(y)); }
  function withYours(d) {
    if (!d || FAKE) return d;
    try { return withYours0(d); } catch (e) { return d; }       // a fault here never blanks the page
  }
  function withYours0(d) {
    var y = yours(), keys = Object.keys(y); if (!keys.length) return d;
    var prices = (d.prices || []).slice(), changed = false;
    (d.holdings || []).forEach(function (hd) {
      var k = hd.market + '/' + hd.symbol, v = y[k]; if (!v) return;
      var at = Date.parse(v.date + 'T12:00:00+08:00'), src = prices.filter(function (p) { return p.market === hd.market && p.symbol === hd.symbol && p.price; })[0];
      if (src && Date.parse(src.as_of) >= at - 12 * 3600000) { setYours(k, null); return; }      // a source price from that day or later: it wins
      prices = prices.filter(function (p) { return !(p.market === hd.market && p.symbol === hd.symbol); });
      prices.push({ market: hd.market, symbol: hd.symbol, price: v.price, prev_close: null, currency: hd.currency, unit: hd.unit === 'g' ? 'oz' : hd.unit || 'unit',
        as_of: new Date(at).toISOString(), source: 'YOUR', delayed_by: 0, status: 'ok', yours: true, yours_date: v.date });
      changed = true;
    });
    return changed ? Object.assign({}, d, { prices: prices }) : d;
  }
  function yourWords(p) { return 'your price · ' + dayLabel(p.yours_date) + ' · saved on this device'; }
  function yourForm(hd) {                   // "Enter your price": the price and the date it is from (e.g. from the broker's app)
    var k = hd.market + '/' + hd.symbol, err = h('span', { class: 'err' });
    var pr = h('input', { id: 'yp-price-' + hd.id, inputmode: 'decimal', autocomplete: 'off', placeholder: 'Price in ' + hd.currency, 'aria-label': 'Your price for ' + hd.symbol + ' in ' + hd.currency });
    var dt = h('input', { id: 'yp-date-' + hd.id, type: 'date', 'aria-label': 'The date of that price' }); dt.value = new Date(now() + 8 * 3600000).toISOString().slice(0, 10);
    return h('div', { class: 'row-btns yp-form' }, [pr, dt, h('button', { class: 'primary', text: 'Save on this device', onclick: function () {
      var v = String(pr.value || '').trim(), d = String(dt.value || '');
      if (!/^\d+(\.\d{1,8})?$/.test(v) || !(Number(v) > 0)) { err.textContent = 'A price above 0, e.g. 3.95'; return; }
      var t = Date.parse(d + 'T00:00:00+08:00'); if (!/^\d{4}-\d\d-\d\d$/.test(d) || !(t <= now()) || !yourOk({ price: v, date: d })) { err.textContent = 'A real date up to today'; return; }
      setYours(k, { price: v, date: d, saved: new Date().toISOString() }); st.yourOpen = null; st.note = hd.symbol + ': your price is saved on this device only.'; render();
    } }), h('button', { text: 'Cancel', onclick: function () { st.yourOpen = null; render(); } }), err]);
  }
  function withLive(d, noYours) { if (!noYours) d = withYours(d); if (!d || !live) return d; try { return Object.assign({}, d, { prices: live.overlay(d.prices || [], followList()) }); } catch (e) { return d; } }
  function startLive() {                     // a live-layer fault never stops the page: the stored prices stay
    if (FAKE || !window.InvestLive || !st.cal || !st.data || !st.data.owner) return;
    try { if (!live) live = window.InvestLive.create({ cal: st.cal, onChange: liveRepaint }); live.follow(followList()); }
    catch (e) { stopLive(); }
  }
  function stopLive() { if (live) { live.stop(); live = null; } if (livePaintT) { clearTimeout(livePaintT); livePaintT = null; } }
  function liveRepaint() {                   // at most every 3 s on the 2D page, every 5 s in 3D; never while typing or deciding
    if (st.view === '3d' && office) { if (Date.now() - liveOfficeAt >= 5000) { liveOfficeAt = Date.now(); office.update(); } return; }
    var a = document.activeElement, busy = st.editing || st.confirmDelete || (a && a.closest && a.closest('#holding-form, #key-form, #sign-in, .tr-search, .tr-sheet')) || (window.InvestUI && window.InvestUI.sheetOpen());
    var wait = Math.max(0, livePaintAt + 3000 - Date.now());
    if (busy || wait) { if (!livePaintT) livePaintT = setTimeout(function () { livePaintT = null; liveRepaint(); }, busy ? 3000 : wait); return; }
    livePaintAt = Date.now(); var y = window.scrollY; render(); if (window.scrollY !== y) window.scrollTo(0, y);
  }

  // ---------------------------------------------------------------- drawing
  function render() {
    var on3d = st.view === '3d' && !!st.data && !!st.data.owner && !!st.cal;
    if (on3d && !webgl()) { st.view = '2d'; on3d = false; st.note = '3D is not available on this device: showing the 2D view.'; }
    if (on3d) show3d(); else hide3d();
    drawPopup();
    var app = $('app'); app.textContent = ''; app.setAttribute('aria-busy', 'false');
    drawWho(); drawBanner();
    if (st.err && !st.data) app.appendChild(h('p', { class: 'card err', text: st.err }));
    if (!FAKE && !key()) { app.appendChild(keyForm()); return; }
    if (!FAKE && !sess()) { app.appendChild(signInForm()); return; }
    if (!st.data) return;
    if (!st.data.owner) {
      app.appendChild(h('div', { class: 'card panel stack', id: 'not-owner' }, [h('h2', { text: 'Not the office owner yet' }),
        h('p', { text: 'This account can sign in, but the office shows holdings to its owner only. Account id (for the owner to add once, in the database): ' + st.data.userId }),
        h('button', { text: 'Sign out', onclick: signOut })]));
      return;
    }
    var pc = practiceCopyCard(); if (pc) app.appendChild(pc);
    app.appendChild(tabBar());
    if (st.tab !== 'holdings' && drawTab(app)) return;
    var fig = compute();
    app.appendChild(briefPanel());
    if (fig.cross) app.appendChild(crossCard(fig.cross, fig.blocks));
    var grid = h('section', { class: 'blocks', id: 'blocks', 'aria-label': 'Markets' });
    fig.blocks.forEach(function (b) { grid.appendChild(blockCard(b)); });
    if (!fig.blocks.length) grid.appendChild(h('p', { class: 'card muted', text: 'No holdings yet: add your first one below.' }));
    app.appendChild(grid);
    app.appendChild(holdingForm());
  }
  function drawWho() {
    var w = $('who'); w.textContent = '';
    if (st.data && st.data.owner) w.appendChild(h('button', { id: 'to3d', text: '3D office', title: 'The same figures in the 3D office', onclick: function () { setView('3d'); } }));
    if (FAKE) { w.appendChild(h('span', { class: 'badge', text: 'PRACTICE' })); w.appendChild(h('button', { class: 'link', text: 'Reset the made-up holdings', onclick: function () { window.InvestData.fake.reset(); refresh(); } })); return; }
    var s = sess();
    if (s) { w.appendChild(h('span', { text: 'Signed in' + (s.user.email ? ' as ' + s.user.email : '') })); w.appendChild(h('button', { text: 'Sign out', onclick: signOut })); }
  }
  function drawBanner() {
    var b = $('banner'); b.textContent = '';
    if (st.data && st.data.owner && st.cal) {
      var job = (st.data.sync || []).filter(function (s) { return s.source === '_job'; })[0];
      var open = Object.keys(st.cal.markets).some(function (m) { return m !== 'CRYPTO' && F.marketState(st.cal, m, now()).state === 'OPEN'; });
      var limit = ((st.cal.job && (open ? st.cal.job.stoppedAfterMinOpen : st.cal.job.stoppedAfterMinClosed)) || 60) * 60000;
      var last = job && job.last_ok_at ? Date.parse(job.last_ok_at) : 0;
      if (!last) b.appendChild(h('div', { id: 'job-stopped', text: 'PRICE JOB NOT RUN YET: prices appear after its first run.' }));
      else if (now() - last > limit) b.appendChild(h('div', { id: 'job-stopped', text: 'PRICE JOB STOPPED: the last price run was at ' + sgt(last, true) + ' SGT. The figures use the last prices it wrote.' }));
      else if (window.InvestFeed && !FAKE) {
        // S7 (design §3.4): the job runs, but a held market's source has stalled or is down: one line each (assets/invest-feed.js).
        // Not in practice mode: its made-up prices have no source to be down.
        var held = (st.data.holdings || []).map(function (x) { return x.market; });
        // FX too, when the ≈ S$ total converts at a stored rate: a rate that stopped coming gets its line (CR 2026-12-28)
        try { var fxc = compute().cross; if (fxc && fxc.parts.some(function (q) { return !!q.pair; })) held.push('FX'); } catch (e) { /* no line */ }
        window.InvestFeed.lines(st.cal, held, st.data.prices, st.data.sync, now()).forEach(function (l) {
          b.appendChild(h('div', { class: 'feed-line feed-' + l.state, 'data-market': l.market, text: l.text }));
        });
      }
    }
    if (st.note) { b.appendChild(h('div', { class: 'fake', id: 'note', text: st.note })); st.note = ''; }   // shown once
    b.hidden = !b.firstChild;
  }
  function crossCard(c, blocks) {
    // the owner's own prices in the total, by symbol: "· includes your price for DBS"
    var mine = []; (blocks || []).forEach(function (b) { b.items.forEach(function (x) { if (x.p && x.p.yours && x.l.status === 'OK' && mine.indexOf(x.h.symbol) < 0) mine.push(x.h.symbol); }); });
    var colors = ['#6aa8ff', '#3ecf8e', '#ffbf47', '#c792ea', '#ff9e64', '#7dcfff'];
    var bar = h('div', { class: 'bar', role: 'img', 'aria-label': 'Share of each market, approximate' });
    var legend = h('div', { class: 'legend' });
    c.shares.forEach(function (s, i) {
      bar.appendChild(h('span', { style: { width: s.pct + '%', background: colors[i % colors.length] } }));
      legend.appendChild(h('span', { text: s.symbol.replace('/', ' ') + ' ' + s.pct + '%' }));
    });
    // each rate once (several blocks can use the same pair), with its own time and source
    var seen = {}, rates = [];
    c.parts.forEach(function (p) {
      if (!p.pair || seen[p.pair]) return;
      seen[p.pair] = 1;
      var when = p.as_of ? sgt(Date.parse(p.as_of), true) + ' SGT' : 'time unknown';
      rates.push(p.pair + ' ' + F.fmtPrice(p.rate, 'FX') + ' (' + sourceName(p.source) + ', ' + when + ')');
    });
    return h('section', { class: 'card cross', id: 'cross' }, [
      h('h2', { text: 'All markets ≈ ' + F.fmtMoney(c.total, c.currency) + (mine.length ? ' · includes your price for ' + mine.join(', ') : '') }),
      h('p', { class: 'hint', text: 'Approximate, converted only for this view at reference rates (' + (rates.join('; ') || 'no conversion needed') + '). Each market below stays in its own currency.' }),
      bar, legend,
      c.missing.length ? h('p', { class: 'notes', text: 'Not included (no rate yet): ' + c.missing.map(function (m) { return m.market + ' ' + m.currency; }).join(', ') + '.' }) : null]);
  }
  function stateBadge(b) {
    var s = b.state.state;
    var label = s + (s === 'CLOSED' && b.state.why === 'holiday' ? ' · holiday' : '');
    // past the market's holiday list (data/invest-markets.json holidaysThrough): the state is a guess, and says so
    if (b.state.calendarOld) return h('span', { class: 'badge warn cal-old', text: label + ' · ' + F.CALENDAR_OLD });
    return h('span', { class: 'badge ' + s.toLowerCase(), text: label });
  }
  // trading days between a price's own session and the market's latest one (weekdays; 0 = up to date). MY and SG prices
  // rotate on the free plan (review/invest-unlimited-my.md), so an older close says how old it is.
  function sessionsBehind(market, date) {
    if (market !== 'MY' && market !== 'SG' && market !== 'US') return 0;
    var last = (F.marketState(st.cal, market, now()) || {}).session; if (!last || !date || date >= last) return 0;
    var n = 0, t = Date.parse(date + 'T12:00:00Z'), end = Date.parse(last + 'T12:00:00Z');
    while (t < end && n < 60) { t += 864e5; var wd = new Date(t).getUTCDay(); if (wd > 0 && wd < 6) n++; }
    return n;
  }
  // the free plan's pace for a market with many stocks: one line, e.g. "Free plan: 30 MY stocks -> each updates every 2 trading days"
  function planLine(market, count) {
    // MY: EODHD's 18 a day less gold's daily bar 1 (its price comes from gold-api.com), KLCI 1 and 2 kept for adds = 14 closes an
    // evening; SG: Marketstack's 90 a month = about 4 a day
    var per = market === 'MY' ? 14 : market === 'SG' ? 4 : 0; if (!per || !count) return '';
    var every = Math.ceil(count / per), cal = st.cal || {}, S = cal.sources || {}, fb = S[((cal.markets || {})[market] || {}).source] || {};
    // the sources' own words (data/invest-markets.json): a near-live source for this market first (Yahoo), the end-of-day
    // free plan as its fallback
    var live = Object.keys(S).map(function (id) { return S[id]; }).filter(function (x) { return x && !x.eod && (x.markets || []).indexOf(market) >= 0; })[0];
    var when = fb.mode === 'eod' && fb.slots ? ' (the close, about ' + fb.slots[0] + ' SGT).' : ' (end of day).';
    return (live ? F.srcLabel(live, market) + ': every price run (30 min) while it trades' + (live.maxPerRun && count > live.maxPerRun ? ', up to ' + live.maxPerRun + ' a run' : '') + '. If it fails, ' + (fb.name || 'the end-of-day source') + ' · ' : '') +
      'Free plan: ' + count + ' ' + market + ' stock' + (count > 1 ? 's' : '') + ' → ' + (every <= 1 ? 'each updates every trading day' : 'each updates every ' + every + ' trading days') + when;
  }
  function blockCard(b) {
    var market = b.items[0].h.market, cur = b.currency, name = (MARKETS[market] || {}).name || market;
    // The day change is one day's (assets/invest-figures.js, oneDay): the block's latest price date, shown in its label.
    // Rows priced on another day are listed, never mixed in; outside the session, say when that date is not the
    // market's last session.
    var closedDay = '', dateNote = '', waitNote = '';
    // the base the day change is measured from, in words (assets/invest-live.js baseWords): "vs Wed 9 Dec close", "Binance
    // daily open"; one for the block when its counted rows share it. Practice prices have none.
    var counted = b.items.filter(function (x) { return x.l.status === 'OK' && x.l.dayChg != null && x.p && (!b.dayDate || x.p.price_date === b.dayDate); });
    var bases = {}; counted.forEach(function (x) { if (x.p.source === 'FAKE' || !window.InvestLive) return; var w = market === 'CRYPTO' ? (x.p.live ? 'Binance daily open' : 'Coinbase daily open') : window.InvestLive.baseWords(x.p, st.cal, F); if (w) bases[w] = 1; });
    var baseW = Object.keys(bases).length === 1 ? Object.keys(bases)[0] : Object.keys(bases).length > 1 ? 'vs each one\'s previous close' : '';
    var waiting = b.items.filter(function (x) { return x.l.status === 'OK' && x.p && x.p.base_wait; }).map(function (x) { return x.h.symbol; });
    if (waiting.length) waitNote = waiting.join(', ') + ': no day change yet, waiting for today\'s base (' + (market === 'CRYPTO' ? 'Binance\'s open at 08:00 SGT' : 'the day before\'s close') + ').';
    if (b.dayDate) {
      closedDay = ' (' + dayLabel(b.dayDate) + (baseW ? ', ' + baseW : '') + ')';
      if (b.dayOthers.length) {
        var byDate = {}; b.dayOthers.forEach(function (o) { var k = o.date || ''; (byDate[k] = byDate[k] || []).push(o.symbol + (o.account ? ' · ' + o.account : '')); });
        dateNote = Object.keys(byDate).sort().map(function (k) { var n = byDate[k].length;
          return n + ' holding' + (n > 1 ? 's' : '') + ' priced ' + (k ? dayLabel(k) : 'with no date') + ' (' + byDate[k].join(', ') + '), not in this day\'s change'; }).join('; ') + '.';
      } else if (b.state.state !== 'OPEN' && b.state.session && b.dayDate !== b.state.session) dateNote = 'The prices are from ' + dayLabel(b.dayDate) + '; the market\'s last session was ' + dayLabel(b.state.session) + '.';
    }
    var dayNote = market === 'CRYPTO' ? ' since 08:00 SGT' : '';
    var figs = h('div', { class: 'blk-figs' }, [
      fig('Value', F.fmtMoney(b.value, cur), 'v-value'),
      fig('Cost (fees in)', F.fmtMoney(b.cost, cur), 'v-cost'),
      fig(F.PNL_LABEL, F.fmtMoney(b.pnl, cur, { sign: true }) + (b.pnlPct ? ' (' + F.fmtPct(b.pnlPct) + ')' : ''), 'v-pnl', signCls(b.pnl), true),
      fig('Day change' + dayNote + closedDay, b.dayChange == null ? '—' : F.fmtMoney(b.dayChange, cur, { sign: true }) + (b.dayReturn ? ' (' + F.fmtPct(b.dayReturn) + ')' : ''), 'v-day', signCls(b.dayChange || 0), true)]);
    var alloc = h('div', { class: 'alloc', 'aria-label': 'Allocation in this market' });
    b.alloc.forEach(function (a) {
      alloc.appendChild(h('div', { class: 'row' }, [h('span', { text: a.symbol + (a.account ? ' · ' + a.account : '') }),
        h('div', { class: 'track' }, [h('div', { class: 'fill', style: { width: a.pct + '%' } })]), h('span', { class: 'pct', text: a.pct + '%' })]));
    });
    var notes = [];
    if (waitNote) notes.push(waitNote);
    if (b.leftOut.count) notes.push(b.leftOut.count + ' holding' + (b.leftOut.count > 1 ? 's' : '') + ' left out (cost ' + F.fmtMoney(b.leftOut.cost, cur) + '): ' + Object.keys(b.leftOut.reasons).map(function (r) { return reasonWords(r); }).join('; ') + '.');
    var mine = b.items.filter(function (x) { return x.p && x.p.yours && x.l.status === 'OK'; }).map(function (x) { return x.h.symbol; });
    if (mine.length) notes.push('Includes your price for ' + mine.join(', ') + ' (saved on this device, not from a source).');
    if (b.delayedCount) notes.push('Includes ' + b.delayedCount + ' delayed price' + (b.delayedCount > 1 ? 's' : '') + '.');
    if (dateNote) notes.push(dateNote);
    if (b.suspectCount) notes.push(b.suspectCount + ' price' + (b.suspectCount > 1 ? 's' : '') + ' marked suspect by the price job.');
    // R6 v2 (figures 1.2.0): a move over 20% that is not split-like is counted, and the owner is asked to check it
    if (b.bigMoveCount) notes.push(b.bigMoveCount + (b.bigMoveCount > 1 ? ' holdings moved over 20% since the last close and are counted: check them (Big move).' : ' holding moved over 20% since the last close and is counted: check it (Big move).'));
    if (!FAKE && (market === 'MY' || market === 'SG')) { var nSym = {}; ((st.data && st.data.holdings) || []).forEach(function (x) { if (x.market === market) nSym[x.symbol] = 1; }); var pl = planLine(market, Object.keys(nSym).length); if (pl) notes.push(pl); }
    var lines = h('div', { class: 'lines' });
    b.items.slice().sort(function (x, y) { return (x.l.status === 'WATCH') - (y.l.status === 'WATCH') || (x.h.symbol < y.h.symbol ? -1 : 1); })
      .forEach(function (x) { lines.appendChild(lineRow(x)); });
    return h('article', { class: 'card blk', 'data-key': b.key, 'aria-label': name + ' ' + cur }, [
      h('div', { class: 'blk-head' }, [h('h2', { text: name + ' · ' + cur }), stateBadge(b)]),
      figs, b.alloc.length ? alloc : null,
      notes.length ? h('p', { class: 'notes', text: notes.join(' ') }) : null, lines]);
  }
  function sourceName(id) {
    if (!id) return 'source unknown';
    if (id === 'FAKE') return 'sample price';
    var s = st.cal && st.cal.sources && st.cal.sources[id];
    return s && s.name ? s.name : id;
  }
  function fig(k, v, cls, color, wide) { return h('div', { class: 'fig ' + cls + (wide ? ' wide' : '') }, [h('div', { class: 'k', text: k }), h('div', { class: 'v ' + (color || ''), text: v })]); }
  // ratio: the line's flags.splitRatio ('1/2'), for the row's own note; the block's list names the reason only
  function reasonWords(r, ratio) {
    if (r === 'split?') {
      if (ratio) { var ab = ratio.split('/'); return 'the price moved like a ' + ab[0] + ':' + ab[1] + ' or ' + ab[1] + ':' + ab[0] + ' share split or consolidation since the last close: check the shares and cost'; }
      return ratio === null ? 'the price job marked this price suspect (a split or bonus issue?): check the shares and cost' : 'the price moved like a share split or consolidation since the last close: check the shares and cost';
    }
    return r === 'no price' ? 'no price' : r === 'currency mismatch' ? "the price is in another currency than the holding's" :
      r === 'check holding' ? 'the price moved over 20% since the last close (a split or bonus issue?): check the holding' : r === 'unit' ? 'the price is in another unit' : r;
  }
  // A holding with no price on the real page: the real reason from the job's own status rows (inv_sync_status, and for MY
  // the Bursa number's state in inv_symbol_status), with its time (SGT) and when the job tries again. No row: no guess.
  var ERRW = { 'HTTP 401': 'refused the key', 'HTTP 403': 'refused the key', 'HTTP 402': 'refused: the plan limit is reached', 'HTTP 429': 'refused: too many requests',
    'HTTP 5xx': 'was down', timeout: 'was too slow to answer', network: 'could not be reached', 'bad data': 'sent data that could not be read', 'no key': 'has no key set yet' };
  function errWords(e) {
    if (/^no data \d+: Marketstack not covered/.test(e)) return 'had no data for it (not covered on the free plan, or a wrong SGX code)';
    if (/^Marketstack: /.test(e)) return 'answered: ' + e.replace(/^Marketstack: /, '');
    if (/^no data/.test(e)) return 'had no price for it';
    if (/^end of day not out yet/.test(e)) return 'had no close for the day yet';
    return ERRW[e] || (/^HTTP 4/.test(e) ? 'refused (' + e + ')' : 'failed (' + String(e).slice(0, 24) + ')');
  }
  function sgtDay(ms) { return new Date(ms + 8 * 3600000).toISOString().slice(0, 10); }
  function atWords(ms) { return sgt(ms, sgtDay(ms) !== sgtDay(now())); }               // 14:20, or Thu 17 Dec, 20:45
  function nextTry(market, src, s) {
    var t = now(), m = (st.cal.markets || {})[market] || {}, back = s && s.backoff_until ? Date.parse(s.backoff_until) : 0;
    if (back > t) return atWords(back);
    if (src.slots && src.slots.length) {                                                 // the job's own slots (SGT), trading days only
      var ok = s && s.last_ok_at ? Date.parse(s.last_ok_at) : 0;
      for (var k = 0; k < 10; k++) {
        var d = sgtDay(t + k * 864e5), wd = new Date(d + 'T12:00:00Z').getUTCDay();
        if (m.kind === 'exchange' && (wd === 0 || wd === 6 || (m.closed && m.closed[d]))) continue;
        var first = Date.parse(d + 'T' + src.slots[0] + ':00+08:00');
        if (src.mode === 'eod' && ok >= first) continue;                                   // the day's close is in: tomorrow
        for (var i = 0; i < src.slots.length; i++) { var at = Date.parse(d + 'T' + src.slots[i] + ':00+08:00'); if (at > t) return atWords(at); }
      }
      return null;
    }
    var ms = F.marketState(st.cal, market, t);
    if (m.kind === 'exchange' && ms.state !== 'OPEN') return 'when the market opens';
    return atWords(Math.ceil((t + 60000) / 1800000) * 1800000);                            // the job runs every 30 minutes
  }
  function noPriceWhy(hd) {
    var cal = st.cal || {}, srcId = ((cal.markets || {})[hd.market] || {}).source, src = (cal.sources || {})[srcId] || {}, name = src.name ? String(src.name).replace(/ \(.*\)$/, '') : 'The price source';
    var s = ((st.data && st.data.sync) || []).filter(function (x) { return x.source === srcId; })[0] || null, nx = nextTry(hd.market, src, s), next = nx ? ' · next try ' + nx : '';
    var code = (hd.market === 'MY' || hd.market === 'SG') && !hd.quote_code && ((st.data && st.data.symbols) || []).filter(function (x) { return x.market === hd.market && x.symbol === String(hd.symbol).toUpperCase(); })[0];
    if (code && hd.market === 'SG' && code.state === 'unknown') return 'no price: no SGX code for this name; edit it and type its SGX code in Exchange code (e.g. D05 for DBS)';
    if (code && code.state === 'needs_code') return 'no price: several Bursa numbers match this name; edit it and pick one';
    if (code && code.state === 'unknown') return 'no price: no Bursa number found for this name; edit it and type the number';
    if (code && code.state === 'over_limit') return 'no price: over the free plan\'s limit' + next;
    var errAt = s && s.last_error && s.last_error_at ? Date.parse(s.last_error_at) : 0, okAt = s && s.last_ok_at ? Date.parse(s.last_ok_at) : 0;
    if (errAt && errAt >= okAt) return 'no price: ' + name + ' ' + errWords(s.last_error) + ' at ' + atWords(errAt) + next + (hd.market === 'SG' && /^no data/.test(s.last_error) ? ' · check its SGX code in Exchange code (e.g. D05 for DBS)' : '');
    if (okAt) return 'no price yet: last price run ' + atWords(okAt) + next;
    return 'no price yet: waiting for the first price run' + next;
  }
  // ---------------------------------------------------------------- Release 2: Signals, Trades, Watchlist (assets/invest-signals.js,
  // invest-trades.js, invest-watchlist.js; stores in invest-trading-store.js). Holdings stay the first tab. Real page: real rows
  // only; practice mode: an in-memory store, labelled PRACTICE by the screens.
  var TABS = [['holdings', 'Holdings'], ['signals', 'Signals'], ['trades', 'Trades'], ['watchlist', 'Watchlist']];
  st.tab = (function () { var t = ls('inv.tab'); return TABS.some(function (x) { return x[0] === t; }) ? t : 'holdings'; })();
  var tstore = null;
  function tradingStore() {
    if (tstore || !window.InvestTradingStore) return tstore;
    tstore = FAKE ? window.InvestTradingStore.practice({ watch: [{ id: 'p-w1', market: 'CRYPTO', symbol: 'ETH', added_at: '2026-12-01T00:00:00Z' }, { id: 'p-w2', market: 'FX', symbol: 'EURUSD', added_at: '2026-12-01T00:00:00Z' }],
      trades: [{ id: 'p-t1', market: 'GOLD', symbol: 'XAUUSD', direction: 'long', entry: '3990.00', sl: '3950.00', tp: '4070.00', size: '0.10', size_unit: 'lot', contract_size: '100', quote_currency: 'USD', platform: 'Practice', opened_at: '2026-12-08T02:00:00Z' }] })
      : window.InvestTradingStore.cloud({ call: call, token: token });
    return tstore;
  }
  function loadTrading() {
    var s = tradingStore(); if (!s || !st.data) return Promise.resolve();
    return Promise.all([s.loadWatch(), s.loadTrades()]).then(function (r) { if (st.data) { st.data.watch = r[0] || []; st.data.trades = r[1] || []; } }, function () { /* the tabs say nothing yet */ });
  }
  function setTab(t) { st.tab = t; ls('inv.tab', t); render(); window.scrollTo(0, 0); }
  function tabBar() {
    var n = 0; try { n = window.InvestSignals ? window.InvestSignals.counts(window.InvestSignals.board(withLive(st.data, true), now())).SIGNAL : 0; } catch (e) { n = 0; }
    var bar = h('nav', { class: 'tabs', 'aria-label': 'Office pages' });
    TABS.forEach(function (x) { bar.appendChild(h('button', { type: 'button', 'data-tab': x[0], 'aria-current': st.tab === x[0] ? 'page' : 'false', text: x[1] + (x[0] === 'signals' && n ? ' (' + n + ')' : ''), onclick: function () { setTab(x[0]); } })); });
    return bar;
  }
  function drawTab(app) {                    // true when a Release 2 screen was drawn
    var mod = { signals: window.InvestSignals, trades: window.InvestTrades, watchlist: window.InvestWatchlist }[st.tab];
    if (!mod || !window.InvestUI) return false;
    var sec = h('section', { class: 'card panel', id: 'tab-' + st.tab }), d = withLive(st.data, true);   // never "your price": it could reach a pre-fill
    var ctx = { lang: 'en', cal: st.cal, F: F, now: now, fake: FAKE, store: tradingStore(), refresh: function () { loadTrading().then(render); },
      data: { holdings: d.holdings || [], prices: d.prices || [], briefs: d.briefs || [], watch: d.watch || [], trades: d.trades || [], symbols: d.symbols || [], sync: d.sync || [] } };
    if (st.tab === 'signals') { ctx.series = FAKE ? null : series; ctx.onAddTrade = function (p) { st.prefill = p; setTab('trades'); }; }
    if (st.tab === 'trades') { ctx.prefill = st.prefill || null; st.prefill = null; }
    app.appendChild(sec); mod.render(sec, ctx);
    return true;
  }
  // only the code is sent (never the whole holding: an edit made in another tab stays)
  function confirmCode(hd, code) { return token().then(function (t) { return call('/rest/v1/inv_holdings?id=eq.' + encodeURIComponent(hd.id), { method: 'PATCH', token: t, body: { quote_code: code }, prefer: 'return=minimal' }); }); }
  // a Bursa number or SGX code the job found by name ("auto"): the owner confirms it once, and it is kept on the holding
  function autoNote(hd) {
    if (FAKE || hd.quote_code || (hd.market !== 'MY' && hd.market !== 'SG')) return null;
    var a = ((st.data && st.data.symbols) || []).filter(function (x) { return x.market === hd.market && x.symbol === String(hd.symbol).toUpperCase() && x.state === 'auto' && x.code; })[0];
    if (!a) return null;
    return h('div', { class: 'notes auto-code' }, [(hd.market === 'MY' ? 'Bursa number ' : 'SGX code ') + a.code + ' was found by name' + (a.reason ? ' (' + String(a.reason).replace(/: confirm$/, '') + ')' : '') + '. ',
      h('button', { class: 'link', text: 'Confirm ' + a.code, onclick: function () { confirmCode(hd, a.code).then(function () { st.note = hd.symbol + ': ' + a.code + ' confirmed.'; refresh(); }, function (e) { st.note = 'Could not confirm: ' + words(e); render(); }); } }),
      ' or Edit to pick another.']);
  }
  function lineRow(x) {
    var l = x.l, hd = x.h, p = x.p, cur = hd.currency;
    var unit = hd.unit === 'g' ? ' g' : hd.unit === 'oz' ? ' oz' : hd.market === 'CRYPTO' ? '' : ' units';
    var priceTxt = p ? F.fmtPrice(p.price, hd.market) + ' ' + p.currency + (p.unit === 'oz' ? '/oz' : '') + (p.source === 'FAKE' ? ' (sample price)' : '') : '';
    // a price from an earlier session (an end-of-day price while the market is open) says its day, never just a time; a
    // close more than a session behind says how old it is (MY and SG rotate on the free plan)
    var earlier = p && p.price_date && (F.marketState(st.cal, hd.market, now()) || {}).session > p.price_date;
    var behind = earlier ? sessionsBehind(hd.market, p.price_date) : 0;
    // a source with its own label (Yahoo: its delay, unofficial) is named with the price's time, never "last close"; an
    // end-of-day source's price is the last close (data/invest-markets.json)
    var lab = p && st.cal && st.cal.sources && (st.cal.sources[p.source] || {}).label ? F.srcLabel(st.cal.sources[p.source], hd.market) : '', old = behind > 1 ? ' · ' + behind + ' trading days old' : '';
    var when = p && p.yours ? yourWords(p) : p && p.live && window.InvestLive ? window.InvestLive.label(p) : p && p.as_of ? (lab ? lab + ' · as of ' + atWords(Date.parse(p.as_of)) + ' SGT' + old
      : l.flags.closed || earlier ? 'last close ' + dayLabel(p.price_date) + old : 'as of ' + sgt(Date.parse(p.as_of)) + ' SGT') : '';
    var badges = [];
    if (l.flags.delayed) badges.push(h('span', { class: 'badge delayed', text: 'DELAYED' }));
    else if (l.flags.quiet && p && p.as_of) badges.push(h('span', { class: 'badge quiet', text: 'no trade since ' + sgt(Date.parse(p.as_of)) }));   // data fix 5
    if (l.flags.suspect) badges.push(h('span', { class: 'badge warn', text: 'SUSPECT' }));
    if (l.flags.bigMove) badges.push(h('span', { class: 'badge warn bigmove', text: 'Big move: check', title: 'Moved over 20% since the last close and counted in the totals: check the holding' }));
    var right;
    if (l.status === 'OK') right = [h('div', { text: F.fmtMoney(l.value, cur) }), h('div', { class: signCls(l.pnl), text: F.fmtMoney(l.pnl, cur, { sign: true }) + (l.pnlPct ? ' (' + F.fmtPct(l.pnlPct) + ')' : '') })];
    else if (l.status === 'WATCH') right = [h('div', { class: 'muted', text: 'not in totals' })];
    else right = [h('div', { class: 'muted', text: 'left out' }), h('div', { class: 'muted', text: 'cost ' + F.fmtMoney(l.cost, cur) })];
    var acts = h('div', { class: 'acts' });
    if (!FAKE && l.reason === 'no price' && st.yourOpen !== hd.id) acts.appendChild(h('button', { class: 'yp-open', text: 'Enter your price', 'aria-label': 'Enter your price for ' + hd.symbol, onclick: function () { st.yourOpen = hd.id; render(); var f = $('yp-price-' + hd.id); if (f) f.focus(); } }));
    if (p && p.yours) acts.appendChild(h('button', { class: 'link', text: 'Remove your price', onclick: function () { setYours(hd.market + '/' + hd.symbol, null); render(); } }));
    if (st.confirmDelete === hd.id) {
      acts.appendChild(h('span', { class: 'muted', text: 'Delete ' + hd.symbol + '?' }));
      acts.appendChild(h('button', { class: 'danger', text: 'Yes, delete', onclick: function () { remove(hd.id); } }));
      acts.appendChild(h('button', { text: 'Keep it', onclick: function () { st.confirmDelete = null; render(); } }));
    } else {
      acts.appendChild(h('button', { text: 'Edit', 'aria-label': 'Edit ' + hd.symbol, onclick: function () { edit(hd); } }));
      acts.appendChild(h('button', { text: 'Delete', 'aria-label': 'Delete ' + hd.symbol, onclick: function () { st.confirmDelete = hd.id; render(); } }));
    }
    return h('div', { class: 'ln' + (l.status === 'WATCH' ? ' watch' : '') + (l.status === 'LEFT_OUT' ? ' out' : ''), 'data-symbol': hd.symbol, 'data-status': l.status }, [
      h('div', {}, [h('div', { class: 'sym', text: hd.symbol + (hd.account ? ' · ' + hd.account : '') }),
        h('div', { class: 'meta', text: F.fmtQty(hd.shares) + unit + (hd.avg_cost != null && hd.avg_cost !== '' ? ' at ' + F.fmtPrice(hd.avg_cost, hd.market) + ' avg' : '') }),
        h('div', { class: 'meta' }, [priceTxt ? priceTxt + (when ? ' · ' + when : '') + ' ' : (l.reason === 'no price' ? (FAKE ? reasonWords('no price') : noPriceWhy(hd)) : '')].concat(badges)),
        l.status === 'LEFT_OUT' && l.reason !== 'no price' ? h('div', { class: 'notes', text: reasonWords(l.reason, l.reason === 'split?' ? l.flags.splitRatio : undefined) }) : null,
        autoNote(hd), st.yourOpen === hd.id ? yourForm(hd) : null]),
      h('div', { class: 'right' }, right), acts]);
  }

  // ---------------------------------------------------------------- the holdings form: type once, edit later
  function holdingForm() {
    var e = st.editing || { market: 'MY', currency: 'MYR', unit: 'unit', account: '' };
    var adv = !!e.quote_code || !!st.advOpen;
    var mk = MARKETS[e.market] || MARKETS.MY;
    var market = h('select', { id: 'f-market', 'aria-label': 'Market', onchange: function () {
      var m = MARKETS[this.value]; st.editing = Object.assign({}, readForm(), { market: this.value, currency: m.ccy[0], unit: this.value === 'GOLD' ? 'oz' : 'unit' }); st.confirmUnits = ''; render();
      var f = $('f-symbol'); if (f) f.focus(); } }, Object.keys(MARKETS).map(function (m) { return h('option', { value: m, text: MARKETS[m].name, selected: m === e.market }); }));
    var currency = h('select', { id: 'f-currency', 'aria-label': 'Currency' }, mk.ccy.map(function (c) { return h('option', { value: c, text: c, selected: c === e.currency }); }));
    var unitSel = e.market === 'GOLD' ? h('label', {}, ['Unit', h('select', { id: 'f-unit' }, [h('option', { value: 'oz', text: 'troy ounces (oz)', selected: e.unit !== 'g' }), h('option', { value: 'g', text: 'grams (g)', selected: e.unit === 'g' })])]) : null;
    var unitWord = e.market === 'GOLD' ? (e.unit === 'g' ? 'gram' : 'ounce') : 'unit';
    var form = h('section', { class: 'card form stack', id: 'holding-form', 'aria-label': 'Add or edit a holding' }, [
      h('h2', { text: e.id ? 'Edit ' + e.symbol : 'Add a holding' }),
      h('div', { class: 'grid2' }, [
        h('label', {}, ['Market', market]),
        h('label', {}, ['Currency', currency]),
        h('label', {}, ['Symbol', h('input', { id: 'f-symbol', value: e.symbol || '', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false', maxlength: '20', placeholder: e.market === 'MY' ? 'e.g. MAYBANK' : e.market === 'GOLD' ? 'e.g. XAU' : 'e.g. D05',
          onchange: function () { var m = ($('f-market') || {}).value; if (m === 'MY' || m === 'SG') lookCode(this.value); } })]),
        e.market === 'MY' || e.market === 'SG' ? h('div', { id: 'code-pick', class: 'code-pick', 'aria-live': 'polite' }) : null,
        unitSel,
        h('label', {}, [e.market === 'MY' || e.market === 'SG' ? 'Units held (not lots)' : e.market === 'GOLD' ? 'Amount held' : 'Quantity held', h('input', { id: 'f-shares', value: e.shares || '', inputmode: 'decimal', autocomplete: 'off', placeholder: '0 = watch only' })]),
        h('label', {}, ['Average cost per ' + unitWord + ', fees included', h('input', { id: 'f-cost', value: e.avg_cost || '', inputmode: 'decimal', autocomplete: 'off' })]),
        h('label', {}, ['Account (optional)', h('input', { id: 'f-account', value: e.account || '', maxlength: '40', autocomplete: 'off' })]),
        h('label', {}, ['Note (optional)', h('input', { id: 'f-note', value: e.note || '', maxlength: '500', autocomplete: 'off' })])]),
      // "Advanced": a plain toggle, not <details> (WebKit applies the page's CSP to <details>' built-in style and logs a refusal)
      h('div', { class: 'adv' }, [
        h('button', { type: 'button', class: 'link', id: 'f-adv', 'aria-expanded': adv ? 'true' : 'false', 'aria-controls': 'f-adv-box', text: (adv ? '▾ ' : '▸ ') + 'Advanced: exchange code',
          onclick: function () { st.advOpen = !adv; st.editing = Object.assign({}, st.editing || {}, readForm()); render(); var b = $('f-adv'); if (b) b.focus(); } }),
        h('label', { id: 'f-adv-box', hidden: !adv }, ['Exchange code for the price source (Bursa: the 4-digit code, e.g. 1155)', h('input', { id: 'f-quote', value: e.quote_code || '', autocomplete: 'off', maxlength: '40' })])]),
      h('p', { class: 'hint', text: 'Average cost includes buying fees, e.g. 1,000 units at RM 9.80 plus RM 12 fees: type 9.812. A new symbol shows "no price yet" until the price job runs.' }),
      st.confirmUnits ? h('p', { class: 'warnbox', id: 'units-hint', text: st.confirmUnits + ' Press Save again to keep it.' }) : null,
      st.confirmCode ? h('p', { class: 'warnbox', id: 'code-hint', text: st.confirmCode }) : null,
      st.formErr ? h('p', { class: 'err', id: 'form-err', role: 'alert', text: st.formErr }) : null,
      h('div', { class: 'row-btns' }, [h('button', { class: 'primary', id: 'f-save', text: e.id ? 'Save changes' : 'Save', onclick: save }),
        e.id ? h('button', { text: 'Cancel', onclick: function () { st.editing = null; st.formErr = ''; st.confirmUnits = ''; render(); } }) : null])]);
    if (e.market === 'MY' && st.codeLook) setTimeout(function () { drawCodePick(); }, 0);     // keep what was found across a redraw
    return form;
  }
  // ---------------------------------------------------------------- MY: a name -> its Bursa number (008, the job's list)
  // When a MY symbol is typed: the owner's saved name (alias), else the Bursa list (inv_symbol_dir, filled by the price
  // job): one match fills the Exchange code; several give a pick-list; none offer a search by company name. A pick is kept
  // as an alias on Save, so the same name is found at once next time. Before 008 or its list: nothing shows, as before.
  function codeRest(path) { return token().then(function (t) { return call('/rest/v1/' + path, { token: t }); }); }
  function lookCode(sym, byName) {
    sym = String(sym || '').trim().toUpperCase();
    // SG: the built-in SGX list (assets/invest-sgx.js), in the page, no call: DBS -> D05; a code (D05, C38U) needs nothing
    if (($('f-market') || {}).value === 'SG' && window.InvestSGX) {
      var X = window.InvestSGX, typed = (($('f-quote') || {}).value || '').trim();
      if (!sym || typed || (X.sgCode(sym).state === 'ok' && !byName)) { st.codeLook = null; drawCodePick(); return Promise.resolve(null); }
      var its = X.candidates(byName || sym), sl = { symbol: sym, market: 'SG', items: its.slice(0, 5), more: its.length > 5, state: its.length === 1 && !byName ? 'one' : its.length ? 'many' : 'none', picked: null };
      if (sl.state === 'one') sl.picked = its[0];
      st.codeLook = sl; if (sl.picked) fillCode(sl.picked.code); drawCodePick(); return Promise.resolve(sl);
    }
    // only a valid symbol goes into a filter (a comma or a bracket could add PostgREST conditions); a name search keeps letters,
    // digits, spaces, dots and & only
    if (FAKE || !SYMBOL_RE.test(sym) || /^\d{4}[A-Z0-9]{0,2}$/.test(sym) || (($('f-quote') || {}).value || '').trim()) { if (!byName) { st.codeLook = null; drawCodePick(); } return Promise.resolve(st.codeLook); }
    if (byName) { byName = String(byName).replace(/[^A-Za-z0-9 .&]/g, ' ').replace(/\s+/g, ' ').trim(); if (byName.length < 2) return Promise.resolve(st.codeLook); }
    var shortName = !byName && st.cal && st.cal.bursaShortNames && st.cal.bursaShortNames[sym];   // MAYBANK -> Malayan Banking
    var q = encodeURIComponent, look = { symbol: sym, state: 'busy', items: [], picked: null };
    st.codeLook = look; drawCodePick();
    var aliasP = byName ? Promise.resolve([]) : codeRest('inv_symbol_alias?select=code&market=eq.MY&alias=eq.' + q(sym) + '&limit=1');
    return aliasP.then(function (a) {
      if (a && a.length) { look.state = 'alias'; look.picked = { code: a[0].code, name: '' }; return look; }
      var find = byName ? 'name=ilike.' + q('*' + byName + '*') : 'or=(' + q('code.eq.' + sym + ',name.ilike.' + sym + '*') + ')';
      return codeRest('inv_symbol_dir?select=code,name&market=eq.MY&' + find + '&order=name&limit=6').then(function (d) {
        if ((!d || !d.length) && shortName) return codeRest('inv_symbol_dir?select=code,name&market=eq.MY&name=ilike.' + q(shortName + '*') + '&order=name&limit=6');
        return d;
      }).then(function (d) {
        look.items = (d || []).slice(0, 5); look.more = (d || []).length > 5;
        look.state = look.items.length === 1 && !byName ? 'one' : look.items.length ? 'many' : 'none';
        if (look.state === 'one') look.picked = look.items[0];
        return look;
      });
    }).then(function (lk) { if (st.codeLook === lk) { if (lk.picked) fillCode(lk.picked.code); drawCodePick(); } return lk; },
      function () { if (st.codeLook === look) { st.codeLook = null; drawCodePick(); } return null; });   // 008 not run, or offline: as before
  }
  function fillCode(code) {
    var f = $('f-quote'); if (f) f.value = code;
    var box = $('f-adv-box'), b = $('f-adv'); if (box && box.hidden) { box.hidden = false; st.advOpen = true; if (b) { b.setAttribute('aria-expanded', 'true'); b.textContent = '▾ Advanced: exchange code'; } }
  }
  function drawCodePick() {
    var box = $('code-pick'), lk = st.codeLook; if (!box) return;
    box.textContent = '';
    if (!lk) return;
    var pick = function (it) { lk.picked = it; lk.state = 'picked'; st.confirmCode = ''; var c = $('code-hint'); if (c) c.remove(); fillCode(it.code); drawCodePick(); };
    if (lk.market === 'SG') {          // the SGX list: a pick, or type the code
      if (lk.picked) box.appendChild(h('p', { class: 'hint', id: 'code-found' }, ['SGX code ' + lk.picked.code + ' · ' + lk.picked.name + ' ', h('button', { type: 'button', class: 'link', text: 'Not this one', onclick: function () { lk.picked = null; lk.state = lk.items.length > 1 ? 'many' : 'none'; fillCode(''); drawCodePick(); } })]));
      else {
        box.appendChild(h('p', { class: 'hint', text: lk.state === 'many' ? 'Several SGX listings match ' + lk.symbol + ': pick one.' : 'No listing in our SGX list matches ' + lk.symbol + ': type its SGX code in "Exchange code" (e.g. D05 for DBS).' }));
        if (lk.items.length) box.appendChild(h('div', { class: 'row-btns', id: 'code-list' }, lk.items.map(function (it) { return h('button', { type: 'button', 'data-code': it.code, text: it.code + ' · ' + it.name, onclick: function () { pick(it); } }); })));
      }
      return;
    }
    if (lk.state === 'busy') box.appendChild(h('p', { class: 'hint', text: 'Looking up ' + lk.symbol + ' in the Bursa list…' }));
    else if (lk.state === 'alias') box.appendChild(h('p', { class: 'hint', text: 'Bursa number ' + lk.picked.code + ' (as you chose for ' + lk.symbol + ' before).' }));
    else if (lk.picked) box.appendChild(h('p', { class: 'hint', id: 'code-found' }, ['Bursa number ' + lk.picked.code + ' · ' + lk.picked.name + ' ',
      h('button', { type: 'button', class: 'link', text: 'Not this one', onclick: function () { lk.picked = null; lk.state = lk.items.length > 1 ? 'many' : 'none'; fillCode(''); drawCodePick(); } })]));
    else {
      box.appendChild(h('p', { class: 'hint', text: lk.state === 'many' ? 'Several Bursa names match ' + lk.symbol + ': pick one.' : 'No Bursa name starts with ' + lk.symbol + '. Search by company name (e.g. Malayan for MAYBANK):' }));
      if (lk.items.length) box.appendChild(h('div', { class: 'row-btns', id: 'code-list' }, lk.items.map(function (it) { return h('button', { type: 'button', 'data-code': it.code, text: it.code + ' · ' + it.name, onclick: function () { pick(it); } }); })));
      var qi = h('input', { id: 'code-q', autocomplete: 'off', maxlength: '40', 'aria-label': 'Company name to search', placeholder: 'Company name' });
      box.appendChild(h('div', { class: 'row-btns' }, [qi, h('button', { type: 'button', id: 'code-go', text: 'Search', onclick: function () { var v = qi.value.trim(); if (v.length >= 2) lookCode(lk.symbol, v); } })]));
    }
  }
  // the owner's pick, kept as an alias for next time (008); a failure here never undoes the saved holding
  function keepAlias(sym, code) {
    return token().then(function (t) { return call('/rest/v1/inv_symbol_alias?on_conflict=user_id,market,alias', { method: 'POST', token: t, body: { market: 'MY', alias: sym, code: code }, prefer: 'resolution=merge-duplicates,return=minimal' }); }).catch(function () {});
  }
  function readForm() {
    var v = function (id) { var el = $(id); return el ? el.value : ''; };
    var e = st.editing || {};
    return { id: e.id, market: v('f-market') || e.market, currency: v('f-currency'), unit: v('f-market') === 'GOLD' ? (v('f-unit') || 'oz') : 'unit',
      symbol: v('f-symbol').trim().toUpperCase(), shares: v('f-shares').trim(), avg_cost: v('f-cost').trim(), account: v('f-account').trim(), note: v('f-note').trim(), quote_code: v('f-quote').trim() };
  }
  // the form's checks, also used on practice holdings before they may be copied to the real account
  function problem(r) {
    var sh = F.parseNum(r.shares === '' ? '0' : r.shares, 'Units');
    if (!MARKETS[r.market]) return 'Market: not one of this office\'s markets.';
    if (!SYMBOL_RE.test(r.symbol)) return 'Symbol: capital letters and digits (e.g. MAYBANK, D05, XAU), up to 20.';
    if (sh.error) return sh.error;
    if (Number(sh.value) > 0 && r.avg_cost === '') return 'Average cost: needed for a holding (leave units at 0 to only watch the price).';
    if (r.avg_cost !== '' && F.parseNum(r.avg_cost, 'Average cost').error) return F.parseNum(r.avg_cost, 'Average cost').error;
    if (r.quote_code && !QUOTE_RE.test(r.quote_code)) return 'Exchange code: letters, digits and . ^ = / _ : - only.';
    if (r.account.length > 40) return 'Account: up to 40 characters.';
    if (r.note.length > 500) return 'Note: up to 500 characters.';
    return '';
  }
  function save() {
    var r = readForm(), err = problem(r);
    var sh = F.parseNum(r.shares === '' ? '0' : r.shares, 'Units');
    st.formErr = err;
    if (err) { st.editing = r; render(); return; }
    r.shares = sh.value; r.avg_cost = r.avg_cost === '' ? null : F.parseNum(r.avg_cost, 'Average cost').value; r.quote_code = r.quote_code || null;
    var hint = F.unitsHint(r.market, r.shares);
    if (hint && st.confirmUnits !== hint) { st.confirmUnits = hint; st.editing = r; render(); return; }
    // a MY name with no Bursa number: look it up first (once); one match fills it, several ask once, none save as is
    if (r.market === 'MY' && !r.quote_code && !FAKE && !/^\d{4}[A-Z0-9]{0,2}$/.test(r.symbol)) {
      var lk = st.codeLook;
      if (!lk || lk.symbol !== r.symbol || lk.state === 'busy') { lookCode(r.symbol).then(function (x) { if (x && x.picked) save(); else if (x && x.state === 'many') { st.confirmCode = 'Several Bursa names match ' + r.symbol + ': pick one above, or press Save again to keep it without a number.'; st.editing = readForm(); render(); } else { st.codeLook = x || { symbol: r.symbol, state: 'none', items: [] }; save(); } }); return; }
      if (lk.state === 'many' && !st.confirmCode) { st.confirmCode = 'Several Bursa names match ' + r.symbol + ': pick one above, or press Save again to keep it without a number.'; st.editing = readForm(); render(); return; }
    }
    var alias = r.market === 'MY' && r.quote_code && st.codeLook && st.codeLook.picked && st.codeLook.symbol === r.symbol && st.codeLook.state !== 'alias' && !/^\d{4}[A-Z0-9]{0,2}$/.test(r.symbol) ? st.codeLook.picked : null;
    var btn = $('f-save'); if (btn) btn.disabled = true;
    var isNew = !FAKE && !havePrice(r.market, r.symbol);       // a symbol with no price yet: ask for one at once
    api.save(r).then(function () {
      st.editing = null; st.confirmUnits = ''; st.confirmCode = ''; st.formErr = ''; st.codeLook = null; st.note = 'Saved ' + r.symbol + '.';
      if (alias) keepAlias(r.symbol, alias.code);
      if (!isNew) return refresh();
      st.note = 'Saved ' + r.symbol + '. Getting its price…'; render();
      return priceNow(r.market, r.symbol).then(function (res) {
        if (res && res.ok && res.price) { mergePrice(res.price); st.note = 'Saved ' + r.symbol + '. ' + (res.eod ? 'End-of-day price ' : 'Price ') + F.fmtPrice(res.price.price, r.market) + ' ' + res.price.currency + ', ' + priceTime(res.price, r.market) + '.'; }
        else st.note = 'Saved ' + r.symbol + '. ' + (res && res.message ? res.message : 'Its price comes with the next price run.');
        return refresh();                                  // one render with the note, the price already in place
      });
    },
      function (e) { st.formErr = words(e); st.editing = r; render(); });
  }
  // ---------------------------------------------------------------- practice holdings -> the real account (offered once)
  // After a real sign-in, if this browser holds rows the owner typed in practice mode (?fake=1), offer to copy them, with a
  // review: each row ticked or not, and rows that are already in the account or fail the form's checks shown, never copied.
  // Nothing is copied until Copy is pressed; Copy or No thanks ends the offer for this browser.
  var PRACTICE_DONE = 'inv.practice.copy.v1';
  function practiceCopyCard() {
    if (FAKE || ls(PRACTICE_DONE) === 'done' || !window.InvestData || !window.InvestData.fake.practiceRows) return null;
    var rows = window.InvestData.fake.practiceRows(); if (!rows.length) return null;
    var have = {}; (st.data.holdings || []).forEach(function (x) { have[x.market + '|' + x.symbol + '|' + (x.account || '')] = 1; });
    var str = function (v) { return v == null ? '' : String(v); }, seen = {};
    var items = rows.map(function (x) {
      var r = { market: str(x.market), symbol: str(x.symbol).trim().toUpperCase(), quote_code: str(x.quote_code).trim(), shares: str(x.shares).trim(), unit: str(x.unit) || 'unit',
        avg_cost: str(x.avg_cost).trim(), currency: str(x.currency), account: str(x.account).trim(), note: str(x.note).trim() };
      var k = r.market + '|' + r.symbol + '|' + r.account;
      // one row per market, symbol and account: a second would overwrite the first on save, so only the first may be ticked
      var why = have[k] ? 'Already in your real account: not copied.' : seen[k] ? 'Duplicate of the row above (same market, symbol and account): not copied.' : problem(r) ? "Can't copy: " + problem(r) : '';
      seen[k] = 1;
      return { r: r, why: why };
    });
    var ok = items.filter(function (it) { return !it.why; }).length;
    var copyBtn = h('button', { class: 'primary', id: 'pc-copy', text: 'Copy selected (' + ok + ')', disabled: !ok });
    var list = h('ul', {}, items.map(function (it, i) {
      var cb = h('input', { type: 'checkbox', id: 'pc-' + i, checked: !it.why, disabled: !!it.why });
      cb.addEventListener('change', function () { var n = list.querySelectorAll('input:checked').length; copyBtn.textContent = 'Copy selected (' + n + ')'; copyBtn.disabled = !n; });
      var r = it.r, what = (MKT_NAME[r.market] || r.market) + ' · ' + SG(r.symbol) + ' · ' + (r.shares || '0') + ' ' + (r.unit === 'unit' ? 'units' : r.unit) +
        (r.avg_cost ? ' · average cost ' + r.avg_cost + ' ' + r.currency : '') + (r.account ? ' · ' + r.account : '');
      return h('li', { 'data-symbol': r.symbol }, [h('label', { for: 'pc-' + i }, [cb, ' ' + what]), it.why ? h('span', { class: 'why', text: it.why }) : null]);
    }));
    var err = h('p', { class: 'err', role: 'alert' });
    copyBtn.addEventListener('click', function () {
      var pick = items.filter(function (it, i) { var c = $('pc-' + i); return c && c.checked && !it.why; });
      if (!pick.length) return;
      copyBtn.disabled = true;
      pick.reduce(function (p, it) { var r = it.r, sh = F.parseNum(r.shares === '' ? '0' : r.shares, 'Units').value;
        return p.then(function () { return api.save({ market: r.market, symbol: r.symbol, quote_code: r.quote_code || null, shares: sh, unit: r.unit, currency: r.currency,
          avg_cost: r.avg_cost === '' ? null : F.parseNum(r.avg_cost, 'Average cost').value, account: r.account, note: r.note }); }); }, Promise.resolve())
        .then(function () { ls(PRACTICE_DONE, 'done'); st.note = 'Copied ' + pick.length + ' practice holding' + (pick.length > 1 ? 's' : '') + ' to your real account. The practice copy in this browser is unchanged.'; return refresh(); },
          function (e) { err.textContent = 'Copy stopped: ' + words(e) + ' Rows copied before the error stay; press Copy again for the rest.'; copyBtn.disabled = false; });
    });
    return h('section', { class: 'card panel stack', id: 'practice-copy', 'aria-label': 'Copy practice holdings' }, [
      h('h2', { text: 'Copy my practice holdings to my real account?' }),
      h('p', { text: 'This browser has ' + rows.length + ' holding' + (rows.length > 1 ? 's' : '') + ' you typed in practice mode, where prices are made up. Nothing is copied unless you choose: tick the ones to copy, check the figures, then press Copy. Prices in your real account come from the price job.' }),
      list, err, h('div', { class: 'row-btns' }, [copyBtn, h('button', { id: 'pc-no', text: 'No thanks', onclick: function () { ls(PRACTICE_DONE, 'done'); render(); } })])]);
  }
  // ---------------------------------------------------------------- a price right after adding (Edge Function inv-price-now)
  // One quote, fetched in Supabase with the keys held there (never here), from the same free limits as the price job.
  // Not set up, slow or refused: the page says so in one line and the price job prices it as before.
  function havePrice(market, symbol) { return ((st.data && st.data.prices) || []).some(function (p) { return p.market === market && p.symbol === symbol; }); }
  function mergePrice(p) { st.data.prices = (st.data.prices || []).filter(function (x) { return !(x.market === p.market && x.symbol === p.symbol); }).concat([p]); }
  function priceTime(p, market) {
    var c = F.marketState(st.cal, market, now()), pd = F.priceDate(st.cal, market, p.as_of), closed = (c.state !== 'OPEN' && market !== 'CRYPTO') || (c.session && pd && pd < c.session);
    return closed ? 'last close ' + dayLabel(pd) : 'as of ' + sgt(Date.parse(p.as_of)) + ' SGT';
  }
  function priceNow(market, symbol) {
    return token().then(function (t) {
      var ac = typeof AbortController === 'function' ? new AbortController() : null, timer = ac ? setTimeout(function () { ac.abort(); }, 12000) : 0;
      return fetch(String(CFG.url).replace(/\/+$/, '') + '/functions/v1/inv-price-now', { method: 'POST', cache: 'no-store', signal: ac ? ac.signal : undefined,
        headers: { apikey: key(), Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ market: market, symbol: symbol }) })
        .then(function (r) { clearTimeout(timer); return r.json().catch(function () { return null; }).then(function (j) { return j && typeof j.ok === 'boolean' ? j : null; }); },
          function () { clearTimeout(timer); return null; });
    }).catch(function () { return null; });
  }
  function edit(hd) { st.editing = Object.assign({}, hd); st.formErr = ''; st.confirmUnits = ''; render(); var f = $('holding-form'); if (f) f.scrollIntoView({ block: 'start' }); var s = $('f-symbol'); if (s) s.focus({ preventScroll: true }); }
  function remove(id) {
    st.confirmDelete = null;
    api.remove(id).then(function () { st.note = 'Deleted.'; return refresh(); }, function (e) { st.err = words(e); render(); });
  }

  // ---------------------------------------------------------------- the Strategist's brief (inv_briefs): panel, popup, alerts
  // Rules: review/invest-strategist-rules.md; pipeline §4. Text is set with textContent only.
  var MKT_NAME = { US: 'US', SG: 'Singapore', MY: 'Malaysia', CRYPTO: 'Crypto', GOLD: 'XAUUSD', FX: 'Forex', ASIA: 'Asia', ALL: 'All markets' };
  var LABEL1 = 'For your own decisions; not financial advice. Markets can move against any signal.', LABEL2 = 'Rule-based brief made by code (no AI). Nothing trades automatically: you decide and place any order.';
  function nfmt(x) { return x == null || !isFinite(x) ? '—' : Number(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(x) < 1 ? 4 : 2 }); }
  function briefs() { return (st.data && st.data.briefs) || []; }
  function unseen() { return briefs().filter(function (r) { return !r.seen_at; }).sort(function (a, b) { return Date.parse(a.created_at) - Date.parse(b.created_at); }); }
  // Each run expected today (from the calendar); past open + 90 min with no brief: "analysis missed" (pipeline §4)
  function instantOf(date, hhmm, tz) {
    var guess = Date.parse(date + 'T' + hhmm + ':00Z'), p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(guess)).forEach(function (x) { p[x.type] = x.value; });
    var seen = Date.parse(p.year + '-' + p.month + '-' + p.day + 'T' + (Number(p.hour) % 24 < 10 ? '0' : '') + (Number(p.hour) % 24) + ':' + p.minute + ':00Z');
    return guess - (seen - guess);
  }
  function missed() {
    var cal = st.cal, t = now(), out = [];
    [['asia_open', ['SG', 'MY'], 'SG/MY'], ['us_open', ['US'], 'US']].forEach(function (r) {
      r[1].some(function (m) {
        var mk = cal.markets[m], s = F.marketState(cal, m, t);
        if (!mk || s.why === 'holiday' || s.why === 'weekend' || s.why === 'before the open') return false;
        var open = instantOf(s.session, ((mk.half || {})[s.session] || mk.sessions)[0][0], mk.tz);
        if (t < open + 90 * 60000) return true;
        var got = briefs().some(function (b) { return b.run === r[0] && b.kind === 'brief' && b.session_date === s.session; });
        var why = briefs().filter(function (b) { return b.run === r[0] && b.kind === 'status' && b.session_date === s.session; })[0];
        if (!got) out.push(r[2] + ' ' + sgt(open) + ' analysis missed' + (why ? ': ' + why.title : '') + '.');
        return true;
      });
    });
    return out;
  }
  // gold reads "XAUUSD" in every brief text shown (display only; InvestData.showGold)
  function SG(t) { return window.InvestData && window.InvestData.showGold ? window.InvestData.showGold(t) : t; }
  function itemLines(r) {
    var p = r.payload || {};
    if (r.kind === 'signal') return [(p.direction || '') + ' ' + (p.symbol || '') + ' (S2)' + (p.short_note ? ' · ' + p.short_note : ''),
      'Entry ' + nfmt(p.entry) + (p.entry_zone ? ' (' + nfmt(p.entry_zone[0]) + '–' + nfmt(p.entry_zone[1]) + ')' : '') + ' · stop ' + nfmt(p.stop) + ' · target ' + nfmt(p.target) + (p.targets && p.targets[1] ? ' (T2 ' + nfmt(p.targets[1]) + ')' : ''),
      'Risk ' + (p.risk_pct != null ? p.risk_pct + '%' : '—') + ' · reward to risk ' + (p.rr || 2) + ' · confidence ' + (p.confidence || '—') + (p.confidence_why ? ' (' + p.confidence_why + ')' : ''),   // a missing figure reads "—", never "undefined"
      'Wrong if ' + (p.invalidation || '—') + (p.time_stop_date ? '; time stop ' + p.time_stop_date : '') + '.'];
    if (r.market === 'ALL') return [p.pattern || r.title, p.reliability || ''];
    var first = (p.instruments || [])[0];
    return first ? first.lines.slice(0, 1).concat(first.lines.slice(-1)) : [r.title];
  }
  function briefPanel() {
    var box = h('section', { class: 'card brief', id: 'brief-panel', 'aria-label': "Today's brief" }, [
      h('div', { class: 'blk-head' }, [h('h2', { text: "Today's brief · Market Strategist" }), FAKE ? h('span', { class: 'badge warn', text: 'SAMPLE' }) : null])]);
    missed().forEach(function (m) { box.appendChild(h('p', { class: 'notes', text: m })); });
    var rows = briefs().slice().sort(function (a, b) { return Date.parse(b.created_at) - Date.parse(a.created_at); }), got = {};
    if (!rows.length) box.appendChild(h('p', { class: 'muted', text: 'No brief yet: one comes at each market open.' }));
    rows.forEach(function (r) {
      if (r.kind === 'brief' && got[r.market]) return; got[r.market] = 1;
      var lines = r.kind === 'brief' && r.market !== 'ALL' ? [].concat.apply([], (r.payload.instruments || []).map(function (i) { return i.lines; })).concat((r.payload.holdings || []).map(function (x) { return x.symbol + ': ' + x.text + ' Options: ' + (x.options.join(' · ') || 'none') + '. ' + x.own; })).concat(r.payload.breadth ? [r.payload.breadth] : []).concat(r.payload.news || []) : itemLines(r);
      box.appendChild(h('div', { class: 'brief-item' + (r.seen_at ? '' : ' new') + (r.kind === 'signal' ? ' sig' : ''), 'data-id': r.id, 'data-kind': r.kind }, [
        h('div', { class: 'sym', text: (MKT_NAME[r.market] || r.market) + ' · ' + SG(r.title) + (r.seen_at ? '' : ' · new') }),
        h('ul', {}, lines.map(function (l) { return h('li', { text: SG(l) }); }))]));
    });
    box.appendChild(h('p', { class: 'hint', text: LABEL1 + ' ' + LABEL2 }));
    return box;
  }
  // The popup: the oldest unseen item, one at a time (a bottom sheet on a phone). Mark seen · Open · Later.
  var later = {}, chimed = {};
  function chime() {
    if (ls('inv.chime') !== '1') return;
    try { var A = window.AudioContext || window.webkitAudioContext, c = new A(), t0 = c.currentTime + 0.02;
      [880, 1320].forEach(function (f, i) { var o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0 + i * 0.09); g.gain.exponentialRampToValueAtTime(0.05, t0 + i * 0.09 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.09 + 0.4); o.connect(g); g.connect(c.destination); o.start(t0 + i * 0.09); o.stop(t0 + i * 0.09 + 0.45); });
    } catch (e) { /* no sound */ }
  }
  function notify(r) {
    var done = []; try { done = JSON.parse(ls('inv.notified') || '[]'); } catch (e) { done = []; }
    if (done.indexOf(r.id) >= 0 || !('Notification' in window) || Notification.permission !== 'granted') return;
    done.push(r.id); ls('inv.notified', JSON.stringify(done.slice(-100)));
    try { new Notification('MY Investment · ' + (MKT_NAME[r.market] || r.market), { body: SG(r.title) + ' — ' + LABEL1, tag: r.id }); } catch (e) { /* not shown */ }
  }
  function drawPopup() {
    var pop = $('brief-pop');
    if (!pop) { pop = h('aside', { id: 'brief-pop', class: 'brief-pop', role: 'dialog', 'aria-live': 'polite', 'aria-label': 'New from the Market Strategist', hidden: true }); document.body.appendChild(pop); }
    var list = st.data && st.data.owner ? unseen() : [], n = list.length;
    if (office && office.alert) office.alert(n);
    var r = list.filter(function (x) { return !later[x.id]; })[0];
    pop.textContent = '';
    if (!r) { pop.hidden = true; return; }
    if (!chimed[r.id]) { chimed[r.id] = 1; chime(); }
    list.forEach(notify);
    var when = sgt(Date.parse(r.created_at));
    pop.appendChild(h('div', { class: 'pop-head' }, [h('span', { class: 'badge open', text: r.kind === 'signal' ? 'SIGNAL' : r.market === 'ALL' ? 'PATTERN' : 'BRIEF' }),
      h('b', { text: (MKT_NAME[r.market] || r.market) + ' · ' + when + ' SGT' }), n > 1 ? h('span', { class: 'muted', text: ' 1 of ' + n + ' new' }) : null, FAKE ? h('span', { class: 'badge warn', text: 'SAMPLE' }) : null]));
    pop.appendChild(h('p', { class: 'pop-title', id: 'pop-title', text: SG(r.title) }));
    pop.appendChild(h('ul', {}, itemLines(r).filter(Boolean).map(function (l) { return h('li', { text: SG(l) }); })));
    pop.appendChild(h('p', { class: 'hint', text: LABEL1 }));
    var perm = 'Notification' in window ? Notification.permission : 'unsupported';
    pop.appendChild(h('div', { class: 'row-btns' }, [
      h('button', { class: 'primary', id: 'pop-seen', text: 'Mark seen', onclick: function () { api.markSeen(r.id).then(function () { r.seen_at = new Date().toISOString(); drawPopup(); if (!st.editing && $('brief-panel')) { var p = briefPanel(); $('brief-panel').replaceWith(p); } }, function (e) { st.err = words(e); render(); }); } }),
      h('button', { id: 'pop-open', text: 'Open', onclick: function () { if (st.view === '3d' && office && office.openDesk) office.openDesk(); else { var p = $('brief-panel'); if (p) p.scrollIntoView({ block: 'start' }); } } }),
      h('button', { id: 'pop-later', text: 'Later', onclick: function () { later[r.id] = 1; drawPopup(); } }),
      perm === 'default' && ls('inv.notify.asked') !== '1' ? h('button', { id: 'pop-notify', text: 'Alerts on this device', onclick: function () { ls('inv.notify.asked', '1'); Notification.requestPermission().then(function () { drawPopup(); }); } }) : null,
      h('button', { id: 'pop-chime', class: 'link', 'aria-pressed': ls('inv.chime') === '1' ? 'true' : 'false', text: ls('inv.chime') === '1' ? 'Chime: on' : 'Chime: off', onclick: function () { ls('inv.chime', ls('inv.chime') === '1' ? null : '1'); drawPopup(); } })]));
    pop.hidden = false;
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && (FAKE || sess())) refresh(); });

  // ---------------------------------------------------------------- sign-in (no sign-up here)
  function keyForm() {
    var err = h('p', { class: 'err', role: 'alert' });
    var inp = h('input', { id: 'k-key', autocomplete: 'off', spellcheck: 'false', placeholder: 'sb_publishable_…' });
    return h('div', { class: 'card panel stack', id: 'key-form' }, [h('h2', { text: 'Connect to your Supabase project' }),
      h('p', { text: 'Paste the project\'s Publishable key once (Supabase → Project Settings → API keys). It is made for web pages; never paste a secret key.' }),
      h('label', {}, ['Publishable key', inp]), err,
      h('button', { class: 'primary', text: 'Connect', onclick: function () {
        var k = inp.value.trim();
        if (secretKey(k)) { err.textContent = 'That is a SECRET key: it must never go in a web page. Copy the Publishable key instead, and rotate this secret key in Supabase.'; return; }
        if (!okKey(k)) { err.textContent = 'That does not look like a Publishable key (it starts with sb_publishable_).'; return; }
        ls(CKEY, k); render();
      } })]);
  }
  function signInForm() {
    var err = h('p', { class: 'err', role: 'alert', id: 'si-err' });
    var em = h('input', { id: 'si-email', type: 'email', autocomplete: 'username', inputmode: 'email' });
    var pw = h('input', { id: 'si-pw', type: 'password', autocomplete: 'current-password' });
    var go = h('button', { class: 'primary', text: 'Sign in', onclick: function () {
      var email = em.value.trim();
      if (!/^\S+@\S+\.\S+$/.test(email) || !pw.value) { err.textContent = 'Enter your e-mail and password.'; return; }
      go.disabled = true;
      call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: email, password: pw.value } }).then(function (r) {
        setSess(keep(r)); pw.value = ''; st.err = ''; refresh();
      }, function (e) { go.disabled = false; err.textContent = words(e); });
    } });
    return h('div', { class: 'card panel stack', id: 'signin' }, [h('h2', { text: 'Sign in' }),
      h('p', { text: 'Use the same account as the journal. Only the office owner sees holdings here.' }),
      h('label', {}, ['E-mail', em]), h('label', {}, ['Password', pw]), err, go,
      h('p', { class: 'hint' }, ['Forgot the password? ', h('a', { href: 'journal.html#cloud', text: 'Reset it on the journal page' }), '.'])]);
  }
  function signOut() {
    stopLive();
    var s = sess(); if (s) call('/auth/v1/logout', { method: 'POST', token: s.access_token }).catch(function () {});
    setSess(null); st.data = null; st.note = ''; render();
  }

  // practice mode (?fake=1) is unmistakable: one bold banner over every view (2D and 3D); the page keeps clear of it
  function practiceBanner() {
    var b = h('div', { id: 'practice-banner', role: 'status' }, [h('span', { text: 'PRACTICE MODE' }), ': made-up prices; your entries are saved only in this browser']);
    document.body.insertBefore(b, document.body.firstChild); document.body.classList.add('practice');
    var fit = function () { document.documentElement.style.setProperty('--practice-h', b.offsetHeight + 'px'); };
    fit(); window.addEventListener('resize', fit);
  }
  if (FAKE) practiceBanner();
  refresh();
  if (!FAKE) setInterval(function () { if (document.visibilityState === 'visible' && sess() && !st.editing) refresh(); }, 120000);
})();

/* Investment Office, Release 2: the small DOM kit the three trading screens share (invest-watchlist.js, invest-signals.js,
   invest-trades.js). Plain DOM, text only (textContent, never innerHTML), one sheet (a right panel on a laptop, a bottom
   sheet on a phone) and one toast with Undo. Look: assets/invest-trading.css. Spec: review/invest-trading-ux-spec.md. */
(function (root, factory) {
  var U = factory();
  if (typeof module === 'object' && module.exports) module.exports = U;
  else root.InvestUI = U;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ap(p) { for (var i = 1; i < arguments.length; i++) { var k = arguments[i]; if (Array.isArray(k)) k.forEach(function (x) { if (x) p.appendChild(x); }); else if (k) p.appendChild(k); } return p; }
  function btn(cls, text, on, label) { var b = el('button', cls, text); b.type = 'button'; if (on) b.addEventListener('click', on); if (label) b.setAttribute('aria-label', label); return b; }
  function trOf(lang) { return function (en, zh) { return lang === 'zh' && zh != null ? zh : en; }; }
  function sgt(ms, day) {
    return new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: 'Asia/Singapore', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }, day ? { weekday: 'short', day: 'numeric', month: 'short' } : {})).format(new Date(ms));
  }
  function ago(ms, now, tr) {
    var m = Math.max(0, Math.round((now - ms) / 60000));
    return m < 60 ? tr(m + ' min ago', m + ' 分钟前') : m < 2880 ? tr(Math.round(m / 60) + ' h ago', Math.round(m / 60) + ' 小时前') : tr(Math.round(m / 1440) + ' d ago', Math.round(m / 1440) + ' 天前');
  }
  var minus = function (s) { return String(s).replace(/^-/, '−'); };

  // ---------------------------------------------------------------- the sheet: one at a time; Escape and the scrim close it
  var sheet = null, scrim = null, lastFocus = null;
  function ensure() {
    if (sheet && sheet.isConnected) return;
    scrim = el('div', 'tr-scrim'); scrim.hidden = true; scrim.addEventListener('click', closeSheet);
    sheet = el('aside', 'tr-sheet'); sheet.hidden = true; sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-modal', 'true'); sheet.setAttribute('aria-labelledby', 'trSheetT');
    document.body.appendChild(scrim); document.body.appendChild(sheet);
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && sheet && !sheet.hidden) { e.stopPropagation(); closeSheet(); } });
  }
  // body: an element; foot: buttons kept on screen (sticky)
  function openSheet(title, body, foot, closeLabel) {
    ensure(); lastFocus = document.activeElement; sheet.textContent = '';
    var head = el('div', 'tr-sheet-head'), h = el('h2', null, title); h.id = 'trSheetT';
    ap(head, h, btn('tr-x', '×', closeSheet, closeLabel || 'Close'));
    ap(sheet, head, ap(el('div', 'tr-sheet-body'), body), foot ? ap(el('div', 'tr-sheet-foot'), foot) : null);
    sheet.hidden = false; scrim.hidden = false;
    var f = sheet.querySelector('input, select, button:not(.tr-x)'); (f || h).focus({ preventScroll: true });
  }
  function closeSheet() { if (!sheet || sheet.hidden) return; sheet.hidden = true; scrim.hidden = true; sheet.textContent = ''; if (lastFocus && lastFocus.isConnected) lastFocus.focus({ preventScroll: true }); }
  function sheetOpen() { return !!sheet && !sheet.hidden; }

  // ---------------------------------------------------------------- the toast: a line and, for 6 s, Undo
  var toastEl = null, toastT = null;
  function toast(text, undo, undoLabel) {
    if (!toastEl || !toastEl.isConnected) { toastEl = el('p', 'tr-toast'); toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    clearTimeout(toastT); toastEl.textContent = ''; ap(toastEl, el('span', null, text));
    if (undo) ap(toastEl, btn('tr-undo', undoLabel || 'Undo', function () { clearTimeout(toastT); toastEl.hidden = true; undo(); }));
    toastEl.hidden = false; toastT = setTimeout(function () { toastEl.hidden = true; }, undo ? 6000 : 3500);
  }

  // a labelled field; opt: { type, inputmode, select: [[value, text]], value, hint }
  function field(id, label, opt) {
    opt = opt || {};
    var f = el('div', 'tr-f'), l = el('label', null, label), i = el(opt.select ? 'select' : 'input');
    l.htmlFor = i.id = id;
    if (opt.select) opt.select.forEach(function (o) { var x = el('option', null, o[1]); x.value = o[0]; i.appendChild(x); });
    else { i.type = opt.type || 'text'; if (opt.inputmode) i.setAttribute('inputmode', opt.inputmode); i.autocomplete = 'off'; i.spellcheck = false; }
    if (opt.value != null) i.value = opt.value;
    ap(f, l, i, opt.hint ? el('small', null, opt.hint) : null);
    return f;
  }
  return { el: el, ap: ap, btn: btn, trOf: trOf, sgt: sgt, ago: ago, minus: minus, openSheet: openSheet, closeSheet: closeSheet, sheetOpen: sheetOpen, toast: toast, field: field };
});

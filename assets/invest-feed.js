/* Investment Office: a source down for hours or days (design §3.4, S7; rev 4). One line per held market when its prices
   have stalled while it trades, or are down (no price for its last completed session), with the reason words from that
   market's sources and when the job tries again. Page only, no schema change; the 2D page shows the lines under the top bar.
   - The age is measured from the later of the newest price (benchmark or held row) and the market's last (re)open, taken
     from the calendar (data/invest-markets.json): each part of an exchange's sessions (or a half day's), gold's daily
     reopen after its break and its weekly open (both 18:00 New York). So a close from before the open, a lunch break or
     gold's daily break never reads as "stalled". Crypto: the price's own time only. FX (reference rates): only "down",
     when no new ECB rate has come for 2 ECB days.
   - ok: age <= delay + chain interval + 20 min; delayed: up to delay + 2 x interval + 20 min (the page's badge, as before);
     stalled: older than that, while open. The interval is the price chain's wait: 5 min while the US trades, else 15
     (scripts/invest/next.sh). SG on the slow chain: 20 + 30 + 20 = 70 min after 09:00.
   - down: no price of that market dated in its last completed session, once that session settled (close + delay + 5 min)
     plus 1 hour. From the market's own rows, never from a shared status row (SRC_YAHOO serves SG and MY together).
   - Reason words: every source whose `markets` list has the market, then markets[m].source as the fallback.
   Times are SGT. Nothing here is a figure; no line is made up: a market with no price at all gets no line (each holding
   already says why it has no price). */
(function (root, factory) {
  var F = typeof module === 'object' && module.exports ? require('./invest-figures.js') : root.InvestFigures;
  var api = factory(F);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.InvestFeed = api;
})(typeof self !== 'undefined' ? self : this, function (F) {
  'use strict';
  var MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  var LABEL = { US: 'US', SG: 'SG', MY: 'MY', GOLD: 'Gold', CRYPTO: 'Crypto', FX: 'FX' };
  var WD = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  var msOf = function (v) { var t = v ? Date.parse(v) : NaN; return isFinite(t) ? t : 0; };
  var hm = function (s) { var m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
  var addDays = function (date, n) { return new Date(Date.parse(date + 'T12:00:00Z') + n * DAY).toISOString().slice(0, 10); };
  var weekday = function (date) { return new Date(Date.parse(date + 'T12:00:00Z')).getUTCDay(); };

  // the wall date and minutes of an instant in a time zone, and the instant of a wall time (DST-safe: two passes)
  function wall(ms, tz) {
    var p = {};
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(ms)).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, min: Number(p.hour) * 60 + Number(p.minute) };
  }
  function zoned(date, hhmm, tz) {
    var target = Date.parse(date + 'T00:00:00Z') + hm(hhmm) * MIN, t = target;
    for (var i = 0; i < 2; i++) { var w = wall(t, tz); t += target - (Date.parse(w.date + 'T00:00:00Z') + w.min * MIN); }
    return t;
  }
  var tradingDay = function (m, date) { var w = weekday(date); return w !== 0 && w !== 6 && !(m.closed && m.closed[date]); };
  function lastTradingDay(m, date) { for (var i = 0; i < 15; i++) { if (tradingDay(m, date)) return date; date = addDays(date, -1); } return date; }
  var sessionsOf = function (m, date) { return (m.half && m.half[date]) || m.sessions || []; };

  // the price chain's wait between runs (next.sh: inv-fast while the US is OPEN)
  function intervalMin(cal, nowMs) { return F.marketState(cal, 'US', nowMs).state === 'OPEN' ? 5 : 15; }
  // the market's sources, in order: every source whose markets list has it, then markets[m].source
  function sourcesOf(cal, market) {
    var out = Object.keys(cal.sources || {}).filter(function (id) { return id.charAt(0) !== '_' && (cal.sources[id].markets || []).indexOf(market) >= 0; });
    var own = ((cal.markets || {})[market] || {}).source;
    if (own && out.indexOf(own) < 0) out.push(own);
    return out;
  }
  function delayMin(cal, market) { var s = sourcesOf(cal, market)[0]; return F.srcDelayMin((cal.sources || {})[s], market); }

  // the market's last (re)open at or before now, from the calendar (0: none, e.g. crypto)
  function lastReopen(cal, market, nowMs) {
    var m = cal.markets[market];
    if (!m || m.kind === 'always') return 0;
    var w = wall(nowMs, m.tz), best = 0;
    if (m.kind === 'exchange') {
      sessionsOf(m, w.date).forEach(function (s) { var t = zoned(w.date, s[0], m.tz); if (t <= nowMs && t > best) best = t; });
      return best;
    }
    for (var i = 0; i < 4; i++) {                       // weekly (gold): each day's reopen after the break, and the weekly open
      var d = addDays(w.date, -i);
      if (m.dailyBreak) { var a = zoned(d, m.dailyBreak[1], m.tz); if (a <= nowMs && a > best) best = a; }
      if (m.open && weekday(d) === WD[m.open[0]]) { var b = zoned(d, m.open[1], m.tz); if (b <= nowMs && b > best) best = b; }
    }
    return best;
  }
  // the last completed session (trade date) and the instant it closed
  function lastCompleted(cal, market, nowMs) {
    var m = cal.markets[market], ms = F.marketState(cal, market, nowMs);
    var w = wall(nowMs, m.tz), session;
    if (m.kind === 'exchange') session = (ms.state === 'OPEN' || ms.state === 'LUNCH' || ms.why === 'before the open') ? lastTradingDay(m, addDays(w.date, -1)) : ms.session;
    else session = ms.state === 'OPEN' ? lastTradingDay(m, addDays(ms.session, -1)) : ms.session;   // gold: its trade date
    if (!session) return null;
    var end = m.kind === 'exchange' ? sessionsOf(m, session).slice(-1)[0][1] : (m.close && m.close[1]) || (m.dailyBreak && m.dailyBreak[0]) || '17:00';
    return { session: session, closeMs: zoned(session, end, m.tz) };
  }

  // ECB (Frankfurter) publishes on TARGET days: weekdays except 1 Jan, Good Friday, Easter Monday, 1 May, 25 and 26 Dec
  function easter(y) {
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    var h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, mm = Math.floor((a + 11 * h + 22 * l) / 451);
    var month = Math.floor((h + l - 7 * mm + 114) / 31), day = ((h + l - 7 * mm + 114) % 31) + 1;
    return y + '-' + String(month).padStart(2, '0') + '-' + String(day).padStart(2, '0');
  }
  function targetDay(date) {
    var w = weekday(date), md = date.slice(5), e = easter(Number(date.slice(0, 4)));
    return w !== 0 && w !== 6 && ['01-01', '05-01', '12-25', '12-26'].indexOf(md) < 0 && date !== addDays(e, -2) && date !== addDays(e, 1);
  }

  /** The feed state of one market: { state: 'ok'|'delayed'|'stalled'|'down'|'closed'|'none', newest, session? }. */
  function state(cal, market, prices, nowMs) {
    var m = (cal.markets || {})[market];
    var rows = (prices || []).filter(function (p) { return p.market === market && msOf(p.as_of); });
    if (!m || !rows.length) return { state: 'none', newest: 0 };
    var newest = Math.max.apply(null, rows.map(function (p) { return msOf(p.as_of); }));
    if (market === 'FX') {                              // reference rates: only "down", after 2 ECB days with no new rate
      var d = wall(nowMs, 'Europe/Berlin'), days = [], t = d.min >= 16 * 60 + 30 ? d.date : addDays(d.date, -1);
      for (var i = 0; days.length < 2 && i < 15; i++, t = addDays(t, -1)) if (targetDay(t)) days.push(t);
      return new Date(newest).toISOString().slice(0, 10) < days[1] ? { state: 'down', newest: newest, session: days[1] } : { state: 'ok', newest: newest };
    }
    var delay = delayMin(cal, market), iv = intervalMin(cal, nowMs), ms = F.marketState(cal, market, nowMs);
    // down first: a whole session missed (no price dated in it or later), once it settled plus an hour
    var done = m.kind === 'always' ? null : lastCompleted(cal, market, nowMs);
    if (done && nowMs > done.closeMs + (delay + 5) * MIN + HOUR
        && !rows.some(function (p) { return String(F.priceDate(cal, market, p.as_of)) >= done.session; })) return { state: 'down', newest: newest, session: done.session };
    if (ms.state !== 'OPEN') return { state: 'closed', newest: newest };
    var age = nowMs - Math.max(newest, lastReopen(cal, market, nowMs));
    if (age <= (delay + iv + 20) * MIN) return { state: 'ok', newest: newest };
    if (age <= (delay + 2 * iv + 20) * MIN) return { state: 'delayed', newest: newest };
    return { state: 'stalled', newest: newest };
  }

  var sgtTime = function (ms) { var d = new Date(ms + 8 * HOUR); return d.toISOString().slice(11, 16); };
  var dayText = function (date) { var d = new Date(Date.parse(date + 'T12:00:00Z')); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + d.getUTCDate() + ' ' + ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]; };
  var sgtStamp = function (ms) { return dayText(new Date(ms + 8 * HOUR).toISOString().slice(0, 10)) + ' ' + sgtTime(ms); };
  var nameOf = function (cal, id) { return String(((cal.sources || {})[id] || {}).name || id).split(' ·')[0]; };

  // the reason words: the main source's last error (or "no status yet"), when it tries again, then each fallback's state
  function reasons(cal, market, sync, nowMs) {
    var byId = {}; (sync || []).forEach(function (s) { byId[s.source] = s; });
    var ids = sourcesOf(cal, market), out = [];
    ids.forEach(function (id, i) {
      var s = byId[id], name = nameOf(cal, id);
      var failing = s && s.last_error && (!s.last_ok_at || msOf(s.last_error_at) >= msOf(s.last_ok_at));
      var err = failing ? String(s.last_error).replace(new RegExp('^' + name + ':\\s*'), '') : '';
      if (i === 0) {
        if (!s) out.push(name + ': no status from the price job yet');
        else if (failing) out.push(name + ' not answering (' + err + ') since ' + sgtStamp(msOf(s.last_error_at)));
        else out.push(name + ' last answered ' + (s.last_ok_at ? sgtStamp(msOf(s.last_ok_at)) : 'never'));
        if (s && msOf(s.backoff_until) > nowMs) out.push('next try ' + sgtTime(msOf(s.backoff_until)));
      } else out.push('fallback: ' + name + ' ' + (!s ? 'not run yet' : failing ? err : 'answered ' + (s.last_ok_at ? sgtStamp(msOf(s.last_ok_at)) : 'never')));
    });
    return out;
  }

  /** The lines for the held markets that are stalled or down: [{ market, state, text }]. */
  function lines(cal, markets, prices, sync, nowMs) {
    var out = [];
    (markets || []).forEach(function (mk) {
      if (out.some(function (x) { return x.market === mk; })) return;
      var s = state(cal, mk, prices, nowMs), label = LABEL[mk] || mk;
      if (s.state !== 'stalled' && s.state !== 'down') return;
      var head = s.state === 'stalled' ? label + ' prices stopped at ' + sgtStamp(s.newest) + ' SGT'
        : mk === 'FX' ? 'FX rates down: no new ECB rate since ' + dayText(new Date(s.newest).toISOString().slice(0, 10))
        : label + ' prices down: no price for ' + dayText(s.session) + "'s session";
      var tail = mk === 'FX' ? '≈ S$ totals use the last rate' : s.state === 'stalled' ? 'figures use those prices' : 'figures use the last prices';
      out.push({ market: mk, state: s.state, text: [head].concat(reasons(cal, mk, sync, nowMs), [tail]).join(' · ') });
    });
    return out;
  }

  return { state: state, lines: lines, lastReopen: lastReopen, sourcesOf: sourcesOf, targetDay: targetDay };
});

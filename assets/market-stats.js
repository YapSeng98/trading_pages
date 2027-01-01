// Market statistics: one engine and one set of charts for gold, Bitcoin, the forex pairs and every stock (2026-11-30,
// owner: "make it more statistics chart and accurate details for every single stock, forex, bitcoin and gold").
// It reads daily candles the page already holds (rows [openMs, open, high, low, close, volume?]) and, where there are
// any, hourly ones, and describes the past: returns over set periods, the 52-week range, volatility and its rank, ATR
// and its rank, drawdowns, how big a normal day is, the spread of daily moves, months, weekdays and hours of the day.
// Every figure is arithmetic on those candles; nothing here is a forecast or a signal, and the panel says so.
// A day is labelled by the Singapore date of its open: a broker day (17:00 New York) opens early on its own date in
// Singapore, a UTC day at 08:00 SGT, and a stock's row is built at midnight UTC of its trading date.
(function () {
  var EN = window.LANG === "en", T = window.T || function (zh, en) { return EN ? en : zh; };
  var NS = "http://www.w3.org/2000/svg", DAY = 86400000;
  var C = { up: "#16C78C", dn: "#F2475E", upT: "#2FE0A2", dnT: "#FF6F80", gold: "#FFD06A", bar: "#5B6B82", barHi: "#7C8BA1", ink: "#EEF4FB", text: "#B7C6D8", dim: "#8499B3", grid: "#1F2631", ma50: "#6FB8FF", ma200: "#A3ACBA" };
  var NF = {}, nf = function (d) { return NF[d] || (NF[d] = new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })); };
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  function fmt(v, d) { return isNum(v) ? nf(d === undefined ? 2 : d).format(v) : "—"; }
  function pct(v, d) { return isNum(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + nf(d === undefined ? 2 : d).format(Math.abs(v * 100)) + "%" : "—"; }
  function upct(v, d) { return isNum(v) ? nf(d === undefined ? 1 : d).format(v * 100) + "%" : "—"; }
  function sgt(ms) { return new Date(ms + 8 * 3600000); }
  function ymd(ms) { var d = sgt(ms); return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2); }
  function md(ms) { var d = sgt(ms); return (d.getUTCMonth() + 1) + "/" + d.getUTCDate(); }
  var MON = EN ? ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] : ["1月", "2月", "3月", "4月", "5月", "6月", "7月", "8月", "9月", "10月", "11月", "12月"];
  var WD = EN ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] : ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  function mean(a) { if (!a.length) return null; var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function sd(a) { if (a.length < 2) return null; var m = mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / (a.length - 1)); }
  function rankOf(v, arr) { if (!isNum(v) || !arr.length) return null; var below = 0; arr.forEach(function (x) { if (x <= v) below++; }); return below / arr.length; }

  // ---------- the numbers ----------
  // rows: daily candles, oldest first. o.annual: trading days a year (252; Bitcoin 365). o.closesOnly: no usable
  // high and low (then the range figures are left out).
  function compute(rows, o) {
    o = o || {};
    var R = (rows || []).filter(function (r) { return r && isNum(r[4]) && r[4] > 0; }).map(function (r) { return { t: r[0], o: r[1], h: isNum(r[2]) ? r[2] : r[4], l: isNum(r[3]) ? r[3] : r[4], c: r[4], v: isNum(r[5]) ? r[5] : null }; });
    if (R.length < 30) return null;
    var n = R.length, last = R[n - 1], A = o.annual || 252, out = { n: n, last: last.c, t: last.t, date: ymd(last.t), first: ymd(R[0].t), annual: A };
    var at = function (ms) { for (var i = n - 1; i >= 0; i--) if (R[i].t <= ms) return R[i]; return null; };
    var back = function (days) { var tg = last.t - days * DAY + DAY / 2, r = at(tg) || (R[0].t - tg < 5 * DAY ? R[0] : null); return r && r !== last && last.t - r.t >= days * DAY * 0.8 ? last.c / r.c - 1 : null; };
    var dLast = sgt(last.t), y0 = Date.UTC(dLast.getUTCFullYear(), 0, 1) - 8 * 3600000, prevYear = at(y0 - 1);
    out.ret = { d1: n > 1 ? last.c / R[n - 2].c - 1 : null, w1: back(7), m1: back(30.4), m3: back(91.3), m6: back(182.6), ytd: prevYear ? last.c / prevYear.c - 1 : null, y1: back(365) };
    out.prevClose = n > 1 ? R[n - 2].c : null;
    // the last year
    var Y = R.filter(function (r) { return r.t > last.t - 365 * DAY; }), yr = Y.length;
    out.yearFrom = ymd(Y[0].t); out.yearN = yr;
    var hi = -Infinity, lo = Infinity, hiT = null, loT = null;
    Y.forEach(function (r) { var H = o.closesOnly ? r.c : r.h, L = o.closesOnly ? r.c : r.l; if (H > hi) { hi = H; hiT = r.t; } if (L < lo) { lo = L; loT = r.t; } });
    out.hi52 = hi; out.lo52 = lo; out.hi52T = hiT; out.lo52T = loT; out.pos52 = hi > lo ? (last.c - lo) / (hi - lo) : null; out.fromHi = last.c / hi - 1; out.fromLo = last.c / lo - 1;
    // daily moves
    var rets = [], retT = [];
    for (var i = 1; i < n; i++) { rets.push(R[i].c / R[i - 1].c - 1); retT.push(R[i].t); }
    var yRets = rets.filter(function (_, k) { return retT[k] > last.t - 365 * DAY; }), yRetT = retT.filter(function (t) { return t > last.t - 365 * DAY; });
    var s = sd(yRets); out.sdDay = s; out.vol1y = s === null ? null : s * Math.sqrt(A);
    var v20 = []; for (i = 20; i <= rets.length; i++) v20.push(sd(rets.slice(i - 20, i)) * Math.sqrt(A));
    out.vol20 = v20.length ? v20[v20.length - 1] : null; out.volRank = rankOf(out.vol20, v20.slice(-yr));
    out.lastZ = s ? out.ret.d1 / s : null;
    out.upPct = yRets.length ? yRets.filter(function (x) { return x > 0; }).length / yRets.length : null;
    var bi = 0, wi = 0; yRets.forEach(function (x, k) { if (x > yRets[bi]) bi = k; if (x < yRets[wi]) wi = k; });
    out.best = yRets.length ? { v: yRets[bi], t: yRetT[bi] } : null; out.worst = yRets.length ? { v: yRets[wi], t: yRetT[wi] } : null;
    var st = 0; for (i = rets.length - 1; i >= 0; i--) { var sg = rets[i] > 0 ? 1 : rets[i] < 0 ? -1 : 0; if (!sg || (st && Math.sign(st) !== sg)) break; st += sg; } out.streak = st;
    // the spread of daily moves over the year, in bins of half a standard deviation (outer bins hold the tails)
    if (s) {
      var w = s / 2, K = 8, bins = []; for (i = -K; i < K; i++) bins.push({ a: i * w, b: (i + 1) * w, n: 0 });
      var put = function (x) { var k = Math.floor(x / w) + K; return Math.max(0, Math.min(2 * K - 1, k)); };
      yRets.forEach(function (x) { bins[put(x)].n++; }); out.hist = { bins: bins, w: w, lastBin: isNum(out.ret.d1) ? put(out.ret.d1) : null, within1: yRets.filter(function (x) { return Math.abs(x) <= s; }).length / yRets.length, beyond2: yRets.filter(function (x) { return Math.abs(x) > 2 * s; }).length / yRets.length };
    }
    // range of a day, ATR (Wilder, 14) and where today's ATR sits in the year
    if (!o.closesOnly) {
      var tr = [], atr = [], a = null;
      for (i = 1; i < n; i++) { var x = Math.max(R[i].h - R[i].l, Math.abs(R[i].h - R[i - 1].c), Math.abs(R[i].l - R[i - 1].c)); tr.push(x); if (tr.length === 14) a = mean(tr); else if (tr.length > 14) a = (a * 13 + x) / 14; atr.push(a); }
      out.atr = a; out.atrPct = a / last.c; out.atrRank = rankOf(a, atr.slice(-yr).filter(isNum));
      out.adr = mean(R.slice(-20).map(function (r) { return (r.h - r.l) / r.c; }));
    }
    // drawdown from the running peak over the year, the worst one, and today's
    var peak = 0, peakT = null, mdd = 0, mddPeakT = null, mddT = null, dd = [];
    Y.forEach(function (r) { if (r.c > peak) { peak = r.c; peakT = r.t; } var d = r.c / peak - 1; dd.push({ t: r.t, v: d }); if (d < mdd) { mdd = d; mddT = r.t; mddPeakT = peakT; } });
    out.mdd = { v: mdd, t: mddT, peakT: mddPeakT }; out.dd = dd; out.ddNow = dd[dd.length - 1].v;
    // averages and RSI on closes
    var ma = function (k, upto) { if (upto + 1 < k) return null; var s2 = 0; for (var j = upto - k + 1; j <= upto; j++) s2 += R[j].c; return s2 / k; };
    out.ma50 = ma(50, n - 1); out.ma200 = ma(200, n - 1);
    var off = n - yr; out.series = Y.map(function (r, k) { var j = off + k; return { t: r.t, c: r.c, ma50: ma(50, j), ma200: ma(200, j), v: r.v }; });
    var g = 0, l = 0; for (i = 1; i < n; i++) { var ch = R[i].c - R[i - 1].c, up = Math.max(ch, 0), dn = Math.max(-ch, 0); if (i <= 14) { g += up / 14; l += dn / 14; } else { g = (g * 13 + up) / 14; l = (l * 13 + dn) / 14; } }
    out.rsi = n > 15 ? (l === 0 ? 100 : 100 - 100 / (1 + g / l)) : null;
    // volume: the last day against the 50-day average
    var vols = R.slice(-51, -1).map(function (r) { return r.v; }).filter(function (v) { return isNum(v) && v > 0; });
    out.relVol = isNum(last.v) && vols.length >= 20 ? last.v / mean(vols) : null;
    // months: each month's close against the month before (up to 24, the current one to date)
    var ends = {}; R.forEach(function (r) { var d = sgt(r.t); ends[d.getUTCFullYear() * 12 + d.getUTCMonth()] = r; });
    var keys = Object.keys(ends).map(Number).sort(function (p, q) { return p - q; }), months = [];
    for (i = 1; i < keys.length; i++) if (keys[i] - keys[i - 1] === 1) months.push({ y: Math.floor(keys[i] / 12), m: keys[i] % 12, r: ends[keys[i]].c / ends[keys[i - 1]].c - 1, open: i === keys.length - 1 });
    out.months = months.slice(-24);
    // weekdays over the year: the average move and the average range
    var wd = []; for (i = 0; i < 7; i++) wd.push({ d: i, r: [], g: [] });
    Y.forEach(function (r, k2) { var j = off + k2; if (j < 1) return; var k = sgt(r.t).getUTCDay(); wd[k].r.push(r.c / R[j - 1].c - 1); if (!o.closesOnly) wd[k].g.push((r.h - r.l) / r.c); });
    out.weekdays = wd.filter(function (x) { return x.r.length >= 8; }).map(function (x) { return { d: x.d, n: x.r.length, avg: mean(x.r), up: x.r.filter(function (v) { return v > 0; }).length / x.r.length, range: x.g.length ? mean(x.g) : null }; });
    return out;
  }
  // hourly candles over the last `days` days: the average range of each hour of the day in Singapore time
  function hourly(rows, days) {
    if (!rows || rows.length < 100) return null;
    var lastT = rows[rows.length - 1][0]; days = Math.min(days || 90, Math.floor((lastT - rows[0][0]) / DAY)); var from = lastT - days * DAY, H = []; for (var i = 0; i < 24; i++) H.push({ h: i, g: [] });
    rows.forEach(function (r) { if (r[0] < from || !isNum(r[2]) || !isNum(r[3]) || !(r[4] > 0)) return; H[sgt(r[0]).getUTCHours()].g.push((r[2] - r[3]) / r[4]); });
    var hours = H.map(function (x) { return { h: x.h, n: x.g.length, range: x.g.length >= 5 ? mean(x.g) : null }; });
    return hours.some(function (x) { return x.range !== null; }) ? { hours: hours, days: days } : null;
  }

  // ---------- drawing ----------
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined && text !== null) e.textContent = text; return e; }
  function sv(tag, at, parent) { var e = document.createElementNS(NS, tag); for (var k in at) if (at[k] !== undefined && at[k] !== null) e.setAttribute(k, at[k]); if (parent) parent.appendChild(e); return e; }
  function tip(node, text) { sv("title", {}, node).textContent = text; return node; }
  function svg(w, h, label) { var s = sv("svg", { viewBox: "0 0 " + w + " " + h, class: "ms-svg", role: "img", "aria-label": label }); return s; }
  function txt(s, x, y, t, at) { var e = sv("text", Object.assign({ x: x, y: y, fill: C.dim, "font-size": 11 }, at || {}), s); e.textContent = t; return e; }
  function css() {
    if (document.getElementById("ms-css")) return;
    var st = document.createElement("style"); st.id = "ms-css";
    st.textContent = ".ms{display:grid;gap:14px}.ms-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--border,#1D3048);border:1px solid var(--border,#1D3048);border-radius:4px;overflow:hidden}" +
      ".ms-k{background:var(--bg2,#0D1828);padding:11px 13px;min-width:0}.ms-k .k{font:500 11px/1.3 'Saira','Noto Sans SC',sans-serif;letter-spacing:.6px;color:var(--dim,#8499B3)}" +
      ".ms-k .v{font:600 18px/1.25 'Saira','Noto Sans SC',sans-serif;color:var(--ink,#EEF4FB);margin-top:5px;white-space:nowrap}.ms-k .v.up{color:#2FE0A2}.ms-k .v.dn{color:#FF6F80}.ms-k .d{font-size:11.5px;line-height:1.5;color:var(--text,#B7C6D8);margin-top:3px}" +
      ".ms-k .rb{position:relative;height:6px;border-radius:3px;background:var(--bg4,#1A2C45);margin:8px 0 4px}.ms-k .rb i{position:absolute;top:-3px;width:3px;height:12px;border-radius:2px;background:#FFD06A;transform:translateX(-1px)}" +
      ".ms-k .rl{display:flex;justify-content:space-between;font:400 11px/1.3 'Saira','Noto Sans SC',sans-serif;color:var(--dim,#8499B3)}" +
      ".ms-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}.ms-c{border:1px solid var(--border,#1D3048);border-radius:4px;background:var(--bg2,#0D1828);padding:12px 14px;min-width:0}.ms-c.wide{grid-column:1/-1}" +
      ".ms-c h4{margin:0 0 2px;font:600 13px/1.4 'Inter','Noto Sans SC',sans-serif;color:var(--ink,#EEF4FB)}.ms-c .sub{font-size:11.5px;line-height:1.55;color:var(--dim,#8499B3);margin:0 0 8px}.ms-c .sub b{color:var(--text,#B7C6D8);font-weight:600}" +
      ".ms-svg{display:block;width:100%;height:auto;overflow:visible}.ms-svg text{font-family:'Saira','Noto Sans SC',sans-serif}.ms-leg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11px;color:var(--dim,#8499B3);margin-top:4px}.ms-leg i{display:inline-block;width:12px;height:2px;border-radius:1px;margin-right:5px;vertical-align:3px}" +
      ".ms-hm{display:grid;grid-template-columns:44px repeat(12,minmax(0,1fr));gap:2px;font:500 11px/1 'Saira','Noto Sans SC',sans-serif}.ms-hm span{display:flex;align-items:center;justify-content:center;min-height:26px;border-radius:4px;color:var(--ink,#EEF4FB);background:var(--bg3,#122136)}.ms-hm span.h{background:none;color:var(--dim,#8499B3);min-height:16px}.ms-hm span.y{background:none;color:var(--dim,#8499B3);justify-content:flex-start}.ms-hm span.o{outline:1px solid #FFD06A;outline-offset:-1px}" +
      ".ms-note{font-size:11.5px;line-height:1.65;color:var(--dim,#8499B3);margin:0}.ms-note b{color:var(--text,#B7C6D8)}" +
      ".ms-x{position:absolute;pointer-events:none;background:#14243B;border:1px solid var(--border-2,#2A4362);border-radius:6px;padding:4px 8px;font:500 11px/1.4 'Saira','Noto Sans SC',sans-serif;color:var(--ink,#EEF4FB);white-space:nowrap;z-index:3}" +
      ".ms-tw{overflow-x:auto;border:1px solid var(--border,#1D3048);border-radius:4px}.ms-tab{width:100%;border-collapse:collapse;font-size:12.5px;min-width:640px}.ms-tab th{position:sticky;top:0;background:var(--bg3,#122136);color:var(--dim,#8499B3);font:500 11px/1.3 'Saira','Noto Sans SC',sans-serif;letter-spacing:.4px;text-align:right;padding:9px 10px;white-space:nowrap;border-bottom:1px solid var(--border,#1D3048)}" +
      ".ms-tab th:first-child,.ms-tab td:first-child{text-align:left}.ms-tab th button{all:unset;cursor:pointer}.ms-tab th button:focus-visible{outline:2px solid #FFD06A}.ms-tab th[aria-sort] button{color:var(--ink,#EEF4FB)}" +
      ".ms-tab td{padding:8px 10px;text-align:right;border-bottom:1px solid var(--border,#1D3048);font-family:'Saira','Noto Sans SC',sans-serif;font-variant-numeric:tabular-nums;color:var(--text,#B7C6D8);white-space:nowrap}.ms-tab tr:last-child td{border-bottom:0}" +
      ".ms-tab tbody tr{cursor:pointer}.ms-tab tbody tr:hover td{background:var(--bg3,#122136)}.ms-tab tbody tr.on td{background:rgba(240,185,58,.08)}.ms-tab tbody tr.on td:first-child{box-shadow:inset 3px 0 0 #F0B93A}" +
      ".ms-tab td b{color:var(--ink,#EEF4FB);font-family:'Inter','Noto Sans SC',sans-serif;font-weight:600}.ms-tab td small{display:block;color:var(--dim,#8499B3);font:400 11px/1.3 'Inter','Noto Sans SC',sans-serif}.ms-tab .up{color:#2FE0A2}.ms-tab .dn{color:#FF6F80}" +
      ".ms-pb{display:inline-block;width:56px;height:5px;border-radius:3px;background:var(--bg4,#1A2C45);position:relative;vertical-align:2px;margin-right:6px}.ms-pb i{position:absolute;top:-2px;width:2px;height:9px;background:#FFD06A;border-radius:1px}" +
      ".ms-one{margin-top:14px}.ms-oh{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin:0 0 10px}.ms-oh b{font:600 16px/1.3 'Inter','Noto Sans SC',sans-serif;color:var(--ink,#EEF4FB)}.ms-oh span{font-size:12px;color:var(--dim,#8499B3)}" +
      ".ms-dlg{margin:auto;width:min(1100px,calc(100vw - 32px));max-height:calc(100vh - 48px);padding:0;border:1px solid var(--border-2,#2A4362);border-radius:6px;background:var(--bg,#08101C);color:var(--text,#B7C6D8);box-shadow:0 24px 60px rgba(0,0,0,.6)}.ms-dlg::backdrop{background:rgba(5,7,10,.72)}" +
      ".ms-dh{position:sticky;top:0;z-index:4;display:flex;align-items:flex-start;gap:12px;padding:14px 18px;background:var(--bg2,#0D1828);border-bottom:1px solid var(--border,#1D3048)}.ms-dh h3{margin:0;font:600 17px/1.35 'Inter','Noto Sans SC',sans-serif;color:var(--ink,#EEF4FB)}.ms-dh p{margin:3px 0 0;font:400 12px/1.5 'Saira','Noto Sans SC',sans-serif;color:var(--dim,#8499B3)}" +
      ".ms-dh button{margin-left:auto;flex:none;width:36px;height:36px;border-radius:4px;border:1px solid var(--border-2,#2A4362);background:transparent;color:var(--text,#B7C6D8);font-size:18px;line-height:1;cursor:pointer}.ms-dh button:hover{color:var(--ink,#EEF4FB);background:var(--bg3,#122136)}.ms-db{padding:16px 18px 22px}" +
      "@media(max-width:640px){.ms-dlg{width:100vw;max-width:100vw;max-height:92vh;margin:auto 0 0;border-radius:6px 14px 0 0}.ms-db{padding:12px 12px 18px}}" +
      "@media(max-width:900px){.ms-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.ms-grid{grid-template-columns:minmax(0,1fr)}}@media(max-width:640px){.ms-k{padding:10px}.ms-k .v{font-size:16px}.ms-hm{grid-template-columns:34px repeat(12,minmax(0,1fr));font-size:11px}.ms-hm span{min-height:24px}}";
    document.head.appendChild(st);
  }
  function card(title, sub, wide) { var c = el("div", "ms-c" + (wide ? " wide" : "")); c.appendChild(el("h4", null, title)); if (sub) { var p = el("p", "sub"); p.textContent = sub; c.appendChild(p); } return c; }
  function kpi(box, k, v, cls, d, extra) { var t = el("div", "ms-k"); t.appendChild(el("div", "k", k)); t.appendChild(el("div", "v " + (cls || ""), v)); if (extra) t.appendChild(extra); if (d) t.appendChild(el("div", "d", d)); box.appendChild(t); return t; }
  function sign(v) { return v > 0 ? "up" : v < 0 ? "dn" : ""; }

  // performance over set periods: bars from a zero line, the value written beside each
  function perfChart(st, W) {
    var P = [[T("1 天", "1 day"), st.ret.d1], [T("1 周", "1 week"), st.ret.w1], [T("1 个月", "1 month"), st.ret.m1], [T("3 个月", "3 months"), st.ret.m3], [T("6 个月", "6 months"), st.ret.m6], [T("今年", "YTD"), st.ret.ytd], [T("1 年", "1 year"), st.ret.y1]].filter(function (p) { return isNum(p[1]); });
    var rowH = 26, H = P.length * rowH + 6, L = 64, Rm = 60, mx = Math.max.apply(null, P.map(function (p) { return Math.abs(p[1]); }).concat([0.001])), neg = P.some(function (p) { return p[1] < 0; }), pos = P.some(function (p) { return p[1] > 0; });
    var inner = W - L - 2 * Rm, z = neg && pos ? L + Rm + inner / 2 : neg ? W - Rm : L + Rm, span = neg && pos ? inner / 2 : inner, s = svg(W, H, T("各时段涨跌幅", "Change over each period"));
    sv("line", { x1: z, x2: z, y1: 0, y2: H, stroke: C.grid, "stroke-width": 1 }, s);
    P.forEach(function (p, i) {
      var y = 4 + i * rowH, w = Math.max(2, Math.abs(p[1]) / mx * span), x = p[1] >= 0 ? z : z - w;
      txt(s, 0, y + 15, p[0], { fill: C.text });
      tip(sv("rect", { x: x.toFixed(1), y: y + 4, width: w.toFixed(1), height: 14, rx: 3, fill: p[1] >= 0 ? C.up : C.dn }, s), p[0] + " " + pct(p[1]));
      txt(s, p[1] >= 0 ? x + w + 6 : x - 6, y + 15, pct(p[1]), { fill: C.ink, "text-anchor": p[1] >= 0 ? "start" : "end", "font-weight": 600 });
    });
    return s;
  }
  // the year's closes with the 50- and 200-day averages, and the drawdown under it on its own axis; a crosshair follows the pointer
  function priceChart(st, o, W) {
    var S = st.series, H = W < 480 ? 190 : 230, DH = 70, L = 8, R = 62, T0 = 10, B = 20, gap = 16, n = S.length;
    var vals = []; S.forEach(function (p) { vals.push(p.c); if (isNum(p.ma50)) vals.push(p.ma50); if (isNum(p.ma200)) vals.push(p.ma200); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), pad = (hi - lo) * 0.06 || hi * 0.01; lo -= pad; hi += pad;
    var X = function (i) { return L + i * (W - L - R) / (n - 1); }, Y = function (v) { return T0 + (hi - v) * (H - T0 - B) / (hi - lo); };
    var ddMin = Math.min(-0.01, st.mdd.v * 1.1), DY0 = H + gap, DY = function (v) { return DY0 + (v / ddMin) * DH; };
    var wrap = el("div"); wrap.style.position = "relative";
    var s = svg(W, H + gap + DH + 18, T("一年收盘价、均线与回撤", "One year of closes, moving averages and drawdown")); wrap.appendChild(s);
    for (var g = 0; g <= 4; g++) { var v = lo + (hi - lo) * g / 4, y = Y(v); sv("line", { x1: L, x2: W - R, y1: y, y2: y, stroke: C.grid, "stroke-width": 1 }, s); txt(s, W - R + 6, y + 4, fmt(v, o.dec)); }
    var line = function (key, col, wdt) { var d = "", on = false; S.forEach(function (p, i) { if (!isNum(p[key])) { on = false; return; } d += (on ? "L" : "M") + X(i).toFixed(1) + " " + Y(p[key]).toFixed(1); on = true; }); if (d) sv("path", { d: d, fill: "none", stroke: col, "stroke-width": wdt, "stroke-linejoin": "round", "stroke-linecap": "round" }, s); };
    line("ma200", C.ma200, 1.2); line("ma50", C.ma50, 1.2); line("c", C.gold, 1.8);
    // month ticks
    var lastM = -1; S.forEach(function (p, i) { var d = sgt(p.t), m = d.getUTCMonth(); if (m !== lastM && i > 3) { if (lastM !== -1 && (m % 2 === 0 || n < 120)) txt(s, X(i), H - 4, MON[m], { "text-anchor": "middle" }); } lastM = m; });
    // drawdown on its own scale under the price
    sv("line", { x1: L, x2: W - R, y1: DY0, y2: DY0, stroke: C.grid, "stroke-width": 1 }, s);
    var dd = "M" + X(0) + " " + DY0; st.dd.forEach(function (p, i) { dd += "L" + X(i).toFixed(1) + " " + DY(p.v).toFixed(1); }); dd += "L" + X(n - 1) + " " + DY0 + "Z";
    sv("path", { d: dd, fill: C.dn, "fill-opacity": 0.22, stroke: C.dn, "stroke-width": 1.2, "stroke-linejoin": "round" }, s);
    txt(s, W - R + 6, DY0 + 4, "0%"); txt(s, W - R + 6, DY(ddMin) + 2, pct(ddMin, 0));
    txt(s, L, DY0 + DH + 14, T("回撤：离一年内最高收盘价跌了多少", "Drawdown: how far below the year's highest close"), { "font-size": 10.5 });
    // crosshair
    var cross = sv("line", { y1: T0, y2: DY0 + DH, stroke: C.dim, "stroke-width": 1, visibility: "hidden" }, s), dot = sv("circle", { r: 3.5, fill: C.gold, visibility: "hidden" }, s);
    var box = el("div", "ms-x"); box.hidden = true; wrap.appendChild(box);
    var hit = sv("rect", { x: L, y: 0, width: W - L - R, height: H + gap + DH, fill: "transparent" }, s);
    var move = function (ev) {
      var r = s.getBoundingClientRect(), px = ((ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left) * W / r.width, i = Math.max(0, Math.min(n - 1, Math.round((px - L) / (W - L - R) * (n - 1)))), p = S[i];
      cross.setAttribute("x1", X(i)); cross.setAttribute("x2", X(i)); cross.setAttribute("visibility", "visible"); dot.setAttribute("cx", X(i)); dot.setAttribute("cy", Y(p.c)); dot.setAttribute("visibility", "visible");
      box.hidden = false; box.textContent = ymd(p.t) + "  " + fmt(p.c, o.dec) + (isNum(p.ma50) ? "  MA50 " + fmt(p.ma50, o.dec) : "") + "  " + T("回撤 ", "DD ") + pct(st.dd[i].v, 1);
      var bx = X(i) / W * r.width; box.style.left = Math.min(Math.max(0, bx - box.offsetWidth / 2), r.width - box.offsetWidth) + "px"; box.style.top = "-4px";
    };
    var out = function () { cross.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); box.hidden = true; };
    hit.addEventListener("mousemove", move); hit.addEventListener("touchmove", move, { passive: true }); hit.addEventListener("mouseleave", out); hit.addEventListener("touchend", out);
    var leg = el("div", "ms-leg");
    [[C.gold, T("收盘价", "Close")], [C.ma50, T("50 日均线", "50-day average")], [C.ma200, T("200 日均线", "200-day average")]].forEach(function (x) { if (x[1].indexOf("200") >= 0 && !isNum(st.ma200)) return; var s2 = el("span"), i2 = el("i"); i2.style.background = x[0]; s2.appendChild(i2); s2.appendChild(document.createTextNode(x[1])); leg.appendChild(s2); });
    wrap.appendChild(leg);
    return wrap;
  }
  // the spread of daily moves: one hue, the last day's bin in gold
  function histChart(st, W) {
    var H0 = st.hist, bins = H0.bins, H = 150, L = 4, R = 4, T0 = 8, B = 30, mx = Math.max.apply(null, bins.map(function (b) { return b.n; })), bw = (W - L - R) / bins.length;
    var s = svg(W, H, T("每日涨跌幅的分布", "Spread of daily moves"));
    sv("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.grid }, s);
    bins.forEach(function (b, i) {
      var h = b.n / mx * (H - T0 - B), x = L + i * bw, isLast = i === H0.lastBin;
      var lab = (i === 0 ? "≤ " + pct(b.b, 1) : i === bins.length - 1 ? "≥ " + pct(b.a, 1) : pct(b.a, 1) + " – " + pct(b.b, 1)) + T("：", ": ") + b.n + T(" 天", " days");
      if (b.n) tip(sv("rect", { x: (x + 1).toFixed(1), y: (H - B - h).toFixed(1), width: Math.max(1, bw - 2).toFixed(1), height: h.toFixed(1), rx: 2, fill: isLast ? C.gold : (b.a < 0 ? C.bar : C.barHi) }, s), lab);
    });
    var K = bins.length / 2;
    [-4, -2, 0, 2, 4].forEach(function (k) { var x = L + (K + k) * bw; sv("line", { x1: x, x2: x, y1: H - B, y2: H - B + 4, stroke: C.dim }, s); txt(s, x, H - B + 16, k === 0 ? "0" : (k > 0 ? "+" : "−") + Math.abs(k / 2) + "σ", { "text-anchor": "middle" }); });
    txt(s, W / 2, H - 2, "1σ = " + upct(st.sdDay, 2), { "text-anchor": "middle", fill: C.text });
    return s;
  }
  // months as a calendar grid, coloured by sign and size, each cell with its number
  function monthGrid(st) {
    var box = el("div", "ms-hm"), M = st.months, mx = Math.max.apply(null, M.map(function (m) { return Math.abs(m.r); }).concat([0.01]));
    box.appendChild(el("span", "h", "")); MON.forEach(function (m) { box.appendChild(el("span", "h", EN ? m.slice(0, 1) : m.replace("月", ""))); });
    var years = []; M.forEach(function (m) { if (years.indexOf(m.y) < 0) years.push(m.y); });
    years.forEach(function (y) {
      box.appendChild(el("span", "y", String(y)));
      for (var k = 0; k < 12; k++) {
        var m = M.filter(function (x) { return x.y === y && x.m === k; })[0], c = el("span", m && m.open ? "o" : "");
        if (m) { var a = Math.min(1, Math.abs(m.r) / mx), col = m.r >= 0 ? "10,176,116" : "219,41,67"; c.style.background = "rgba(" + col + "," + (0.12 + a * 0.6).toFixed(2) + ")"; c.textContent = (m.r >= 0 ? "+" : "−") + nf(1).format(Math.abs(m.r * 100)); c.title = y + "-" + ("0" + (k + 1)).slice(-2) + " " + pct(m.r) + (m.open ? T("（本月到目前）", " (month to date)") : ""); }
        box.appendChild(c);
      }
    });
    return box;
  }
  // a row of bars, one hue, with a label under each (weekdays, hours); `hi` marks one bar in gold
  function barRow(items, opt) {
    var W = opt.W || 520, H = 150, L = 4, R = 4, T0 = 16, B = 34, n = items.length, bw = (W - L - R) / n, vals = items.map(function (x) { return x.v; }).filter(isNum), mx = Math.max.apply(null, vals.concat([1e-9]));
    var s = svg(W, H, opt.label);
    sv("line", { x1: L, x2: W - R, y1: H - B, y2: H - B, stroke: C.grid }, s);
    items.forEach(function (x, i) {
      var cx = L + i * bw + bw / 2;
      if (isNum(x.v)) { var h = x.v / mx * (H - T0 - B); tip(sv("rect", { x: (L + i * bw + Math.min(3, bw * 0.15)).toFixed(1), y: (H - B - h).toFixed(1), width: Math.max(1, bw - 2 * Math.min(3, bw * 0.15)).toFixed(1), height: h.toFixed(1), rx: 2, fill: i === opt.hi ? C.gold : C.bar }, s), x.tip); if (opt.top) txt(s, cx, H - B - h - 4, opt.top(x), { "text-anchor": "middle", fill: C.text, "font-size": 10 }); }
      if (x.lab) txt(s, cx, H - B + 14, x.lab, { "text-anchor": "middle" });
      if (x.lab2) { var t2 = txt(s, cx, H - B + 27, x.lab2, { "text-anchor": "middle", "font-size": 10, fill: x.lab2c || C.dim }); }
    });
    return s;
  }

  // ---------- the panel ----------
  // o: { name, dec (price decimals), annual, pip (forex: the pip size), cur (a currency sign before prices),
  //      hourly ({hours, days} from hourly()), closesOnly, src (where the candles come from), extra (more key figures:
  //      [label, value, class, detail]) }
  function render(box, st, o) {
    css(); o = o || {}; while (box.firstChild) box.removeChild(box.firstChild);
    if (!st) { box.appendChild(el("p", "ms-note", T("历史数据不够，暂时算不出统计。", "Not enough history to work out the statistics yet."))); return; }
    var root = el("div", "ms"), cur = o.cur || "", P = function (v) { return cur + fmt(v, o.dec); }, pip = o.pip;
    // key figures
    var K = el("div", "ms-kpis");
    var rb = el("div"), bar = el("div", "rb"), mk = el("i"); mk.style.left = (Math.max(0, Math.min(1, st.pos52 || 0)) * 100) + "%"; bar.appendChild(mk); rb.appendChild(bar);
    var rl = el("div", "rl"); rl.appendChild(el("span", null, P(st.lo52))); rl.appendChild(el("span", null, P(st.hi52))); rb.appendChild(rl);
    kpi(K, T("52 周区间位置", "52-week position"), isNum(st.pos52) ? Math.round(st.pos52 * 100) + "%" : "—", "", T("离高点 ", "From high ") + pct(st.fromHi, 1) + T(" · 离低点 ", " · from low ") + pct(st.fromLo, 1), rb);
    kpi(K, T("年化波动率", "Volatility (annual)"), upct(st.vol20, 1), "", T("近 20 日；一年平均 ", "Last 20 days; year ") + upct(st.vol1y, 1) + (isNum(st.volRank) ? T("，排在一年的 ", "; ") + Math.round(st.volRank * 100) + T("% 分位", "th percentile of the year") : ""));
    if (isNum(st.atr)) kpi(K, "ATR (14)", pip ? fmt(st.atr / pip, 1) + T(" 点", " pips") : P(st.atr), "", upct(st.atrPct, 2) + T(" 的价格", " of price") + (isNum(st.atrRank) ? T(" · 一年 ", " · ") + Math.round(st.atrRank * 100) + T("% 分位", "th pct of the year") : "") + (isNum(st.adr) ? T(" · 近 20 日平均振幅 ", " · 20-day avg range ") + upct(st.adr, 2) : ""));
    kpi(K, T("最大回撤（1 年）", "Max drawdown (1 yr)"), pct(st.mdd.v, 1), "dn", (st.mdd.t ? md(st.mdd.peakT) + " → " + md(st.mdd.t) : "") + T(" · 现在离高点 ", " · now ") + pct(st.ddNow, 1));
    kpi(K, T("上一日", "Last day"), pct(st.ret.d1), sign(st.ret.d1), (isNum(st.lastZ) ? (st.lastZ >= 0 ? "+" : "−") + nf(1).format(Math.abs(st.lastZ)) + T(" 个标准差", "σ move") : "") + (st.streak ? T(" · 连续 ", " · ") + Math.abs(st.streak) + T(st.streak > 0 ? " 天收涨" : " 天收跌", st.streak > 0 ? " up days in a row" : " down days in a row") : "") + " · " + st.date);
    kpi(K, T("上涨天数（1 年）", "Up days (1 yr)"), upct(st.upPct, 0), "", st.best ? T("最好 ", "Best ") + pct(st.best.v, 1) + " " + md(st.best.t) + T("，最差 ", ", worst ") + pct(st.worst.v, 1) + " " + md(st.worst.t) : "");
    if (isNum(st.ma50)) kpi(K, T("均线", "Moving averages"), "MA50 " + pct(st.last / st.ma50 - 1, 1), sign(st.last - st.ma50), T("50 日 ", "50-day ") + P(st.ma50) + (isNum(st.ma200) ? T(" · 200 日 ", " · 200-day ") + P(st.ma200) + "（" + pct(st.last / st.ma200 - 1, 1) + "）" : T(" · 200 日：历史不够", " · 200-day: not enough history")));
    if (isNum(st.rsi)) kpi(K, "RSI (14)", fmt(st.rsi, 0), "", st.rsi >= 70 ? T("70 以上：近期涨得多", "Above 70: a strong run up") : st.rsi <= 30 ? T("30 以下：近期跌得多", "Below 30: a strong run down") : T("30 到 70 之间", "Between 30 and 70"));
    (o.extra || []).forEach(function (x) { kpi(K, x[0], x[1], x[2], x[3]); });
    while (K.children.length % 4) K.appendChild(el("div", "ms-k"));   // whole rows: an empty grid cell would show as a grey block
    root.appendChild(K);
    // charts, each drawn at its card's width (an SVG stretched to fit would blow its text up on a wide screen)
    var G = el("div", "ms-grid"); root.appendChild(G); box.appendChild(root);
    var put = function (c) { G.appendChild(c); var w = c.clientWidth - 28; return w > 200 ? Math.round(w) : 520; };
    var c1 = card(T("一年走势", "One year"), T("黄线是收盘价，蓝线 50 日均线，灰线 200 日均线；下面是回撤。", "Gold line: closes; blue: 50-day average; grey: 200-day average; below: the drawdown.") + " " + st.yearFrom + " → " + st.date, true); c1.appendChild(priceChart(st, o, put(c1)));
    var c2 = card(T("各时段涨跌", "Change by period"), T("到 ", "To the ") + st.date + T(" 收盘", " close")); c2.appendChild(perfChart(st, put(c2)));
    if (st.hist) {
      var c3 = card(T("每日涨跌分布（1 年）", "Daily moves (1 yr)"), "");
      c3.querySelector(".sub") || c3.appendChild(el("p", "sub"));
      var sb = c3.querySelector(".sub"); sb.appendChild(document.createTextNode(T("一个标准差 ", "One standard deviation is ") + upct(st.sdDay, 2) + T("；", "; ") + upct(st.hist.within1, 0) + T(" 的日子在 ±1σ 以内，", " of days stay within ±1σ, ") + upct(st.hist.beyond2, 1) + T(" 超过 ±2σ。", " go beyond ±2σ. "))); var bb = el("b", null, T("金色", "Gold")); sb.appendChild(bb); sb.appendChild(document.createTextNode(T("是上一日。", " is the last day.")));
      c3.appendChild(histChart(st, put(c3)));
    }
    if (st.months.length >= 3) { var c4 = card(T("月度涨跌", "Monthly change"), T("每个月收盘对上个月收盘；金框是本月到目前。", "Each month's close against the month before; the gold outline is this month so far.")); put(c4); c4.appendChild(monthGrid(st)); }
    if (st.weekdays.length >= 5) {
      var hasR = st.weekdays.some(function (w) { return isNum(w.range); });
      var items = st.weekdays.map(function (w) { var v = hasR ? w.range : Math.abs(w.avg); return { v: v, lab: WD[w.d], lab2: pct(w.avg, 2), lab2c: w.avg > 0 ? C.upT : w.avg < 0 ? C.dnT : C.dim, tip: WD[w.d] + T("：平均振幅 ", ": average range ") + upct(w.range, 2) + T("，平均涨跌 ", ", average move ") + pct(w.avg, 2) + T("，收涨 ", ", up ") + upct(w.up, 0) + T("（", " (") + w.n + T(" 天）", " days)") }; });
      var c5 = card(T("星期几（1 年）", "Weekdays (1 yr)"), hasR ? T("柱子是平均振幅（高减低），下面是平均涨跌。", "Bars: average range (high minus low); below: average move.") : T("柱子是平均涨跌的大小，下面是平均涨跌。", "Bars: size of the average move; below: the average move."));
      var w5 = put(c5); c5.appendChild(barRow(items, { W: w5, label: T("星期几的平均振幅", "Average range by weekday"), top: function (x) { return upct(x.v, 2); } }));
    }
    if (o.hourly) {
      var nowH = sgt(Date.now()).getUTCHours(), hs = o.hourly.hours, best = hs.slice().filter(function (x) { return isNum(x.range); }).sort(function (a, b) { return b.range - a.range; }).slice(0, 3).map(function (x) { return ("0" + x.h).slice(-2) + ":00"; });
      var hi2 = hs.map(function (x) { return { v: x.range, lab: x.h % 3 === 0 ? ("0" + x.h).slice(-2) : "", tip: ("0" + x.h).slice(-2) + ":00–" + ("0" + ((x.h + 1) % 24)).slice(-2) + ":00 SGT" + T("：平均振幅 ", ": average range ") + (pip ? fmt(x.range * st.last / pip, 1) + T(" 点", " pips") : upct(x.range, 3)) + T("（", " (") + x.n + T(" 根）", " candles)") }; });
      var c6 = card(T("一天里什么时候动得最多", "When in the day it moves"), T("近 ", "Average range of each 1-hour candle over the last ") + o.hourly.days + T(" 天每个小时 K 线的平均振幅（新加坡时间）。动得最多：", " days (Singapore time). Busiest: ") + best.join(T("、", ", ")) + T("。金色是现在这个小时。", ". Gold is the hour now."), true);
      var w6 = put(c6); c6.appendChild(barRow(hi2, { W: w6, label: T("每小时平均振幅", "Average range by hour"), hi: nowH }));
    }
    var note = el("p", "ms-note"); note.appendChild(el("b", null, T("参考，不是信号。", "Reference, not a signal. ")));
    note.appendChild(document.createTextNode(T("这些是过去的统计：", "These describe the past: ") + st.first + " → " + st.date + T("，", ", ") + st.n + T(" 根日线", " daily candles") + (o.src ? T("，来自 ", " from ") + o.src : "") + T("。波动率按每年 ", ". Volatility is annualised on ") + st.annual + T(" 个交易日折算。", " trading days a year.")));
    root.appendChild(note);
  }
  // a sortable table: cols [{k, label, get(row) -> number|null, cell(row) -> node|string, left}], rows, onPick(row)
  function table(box, cols, rows, opt) {
    css(); opt = opt || {}; while (box.firstChild) box.removeChild(box.firstChild);
    var sort = opt.sort || { k: null, dir: -1 }, wrap = el("div", "ms-tw"), t = el("table", "ms-tab"), thead = el("thead"), trh = el("tr"), tb = el("tbody");
    cols.forEach(function (c) {
      var th = el("th"); if (c.left) th.style.textAlign = "left";
      if (c.get) { var b = el("button", null, c.label + (sort.k === c.k ? (sort.dir > 0 ? " ▲" : " ▼") : "")); b.type = "button"; b.addEventListener("click", function () { sort = { k: c.k, dir: sort.k === c.k ? -sort.dir : -1 }; if (opt.onSort) opt.onSort(sort); table(box, cols, rows, Object.assign({}, opt, { sort: sort })); }); th.appendChild(b); if (sort.k === c.k) th.setAttribute("aria-sort", sort.dir > 0 ? "ascending" : "descending"); }
      else th.textContent = c.label;
      trh.appendChild(th);
    });
    thead.appendChild(trh); t.appendChild(thead);
    var sorted = rows.slice(), sc = cols.filter(function (c) { return c.k === sort.k; })[0];
    if (sc) sorted.sort(function (a, b) { var x = sc.get(a), y = sc.get(b); if (!isNum(x)) return 1; if (!isNum(y)) return -1; return (x - y) * sort.dir; });
    sorted.forEach(function (r) {
      var tr = el("tr", opt.isOn && opt.isOn(r) ? "on" : ""); tr.tabIndex = 0;
      cols.forEach(function (c) { var td = el("td"); if (c.left) td.style.textAlign = "left"; var v = c.cell(r); if (typeof v === "string") td.textContent = v; else if (v) td.appendChild(v); tr.appendChild(td); });
      if (opt.onPick) { tr.addEventListener("click", function () { opt.onPick(r); }); tr.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); opt.onPick(r); } }); }
      tb.appendChild(tr);
    });
    t.appendChild(tb); wrap.appendChild(t); box.appendChild(wrap);
  }
  // small pieces for table cells
  function cellPct(v, d) { var e = el("span", sign(v), pct(v, d === undefined ? 2 : d)); return e; }
  function cellPos(p) { var w = el("span"), b = el("span", "ms-pb"), i = el("i"); i.style.left = (Math.max(0, Math.min(1, p || 0)) * 100) + "%"; b.appendChild(i); w.appendChild(b); w.appendChild(document.createTextNode(isNum(p) ? Math.round(p * 100) + "%" : "—")); return w; }
  // one dialog, reused: the panel of one market opened from a list (stocks). Returns the body to render into; it is open
  // before anything is drawn, so the charts can take their card's width.
  function dialog(title, sub) {
    css();
    var d = document.getElementById("ms-dlg");
    if (!d) {
      d = el("dialog", "ms-dlg"); d.id = "ms-dlg"; d.setAttribute("aria-labelledby", "ms-dt");
      var hd = el("div", "ms-dh"), tt = el("div"), h3 = el("h3"); h3.id = "ms-dt"; tt.appendChild(h3); tt.appendChild(el("p")); hd.appendChild(tt);
      var x = el("button", null, "×"); x.type = "button"; x.setAttribute("aria-label", T("关闭", "Close")); x.addEventListener("click", function () { d.close(); }); hd.appendChild(x);
      d.appendChild(hd); d.appendChild(el("div", "ms-db"));
      d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
      document.body.appendChild(d);
    }
    d.querySelector("h3").textContent = title; d.querySelector(".ms-dh p").textContent = sub || "";
    var body = d.querySelector(".ms-db"); while (body.firstChild) body.removeChild(body.firstChild);
    if (!d.open) d.showModal(); d.scrollTop = 0;
    return body;
  }
  window.MStats = { compute: compute, hourly: hourly, render: render, table: table, dialog: dialog, cellPct: cellPct, isNum: isNum, cellPos: cellPos, fmt: fmt, pct: pct, upct: upct, ymd: ymd, el: el };
})();

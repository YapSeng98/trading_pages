// Fills the home page's market summary from data files, so none of it is typed by hand and none of it goes stale:
//   data/xau-state.json   the report page's engine, run on a server by a timed job (scripts/update_gold.js)
//   data/calendar.json    this week's US releases (scripts/update_calendar.py)
// The live price comes from assets/gold-live.js (PAXG ticks calibrated on spot one-minute candles), or from
// api.gold-api.com once a minute when that is missing; today's change is measured from the previous close in
// the state file. If a file cannot be read, the block says so instead of showing an old figure.
// The verdict: the state file is written by a job GitHub runs about every 5 hours, so when this browser already holds
// gold's candles (it has opened the gold page this week) the page loads the gold page's engine and works the answer
// out itself from the newest closed candles, again after each 15-minute close; otherwise it shows the file's, with its age.
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg", S = { state: null, cal: null, live: null, lv: null };
  function $(id) { return document.getElementById(id); }
  function set(id, text) { var e = $(id); if (e) e.textContent = text; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  var NF = {}, nf = function (d) { return NF[d] || (NF[d] = new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })); };   // one formatter per precision: creating one per number is slow
  function fmt(v, d) { return typeof v === "number" && isFinite(v) ? nf(d === undefined ? 1 : d).format(v) : "—"; }
  function sgn(v, d) { var t = fmt(Math.abs(v), d); return (v > 0 ? "+" : v < 0 ? "−" : "") + t; }
  function mk(t, at, parent) { var e = document.createElementNS(NS, t); for (var k in at) e.setAttribute(k, at[k]); if (parent) parent.appendChild(e); return e; }
  function chips(id, list) { var box = $(id); if (!box) return; while (box.firstChild) box.removeChild(box.firstChild); list.forEach(function (c) { if (c) box.appendChild(el("span", "chip " + c[0], c[1])); }); }
  function get(url) { return fetch(url, { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(function () { return null; }); }
  // English (assets/i18n.js): the data file and the engine write their words in Chinese, so the English sentences are
  // built from the same values (trend, level, prices) rather than translated from the Chinese ones
  var EN = window.LANG === "en", tr = window.T || function (zh) { return zh; }, I = window.I18N || { trend: function (w) { return w; }, wd: function (w) { return w; }, level: function (w) { return w; }, tfName: function (w) { return w; } };
  var ARROW = { "向上": "↑", "向下": "↓", "不明": "–" }, SHORT = EN ? { W: "W", D: "D", "4H": "4H", "1H": "1H", "15M": "15M" } : { W: "周", D: "日", "4H": "4H", "1H": "1H", "15M": "15M" };
  function scoreWord(sc) { return sc >= 7 ? tr("强烈看多", "Strongly bullish") : sc >= 4 ? tr("看多", "Bullish") : sc >= 1 ? tr("略偏多", "Slightly bullish") : sc === 0 ? tr("中性", "Neutral") : sc >= -3 ? tr("略偏空", "Slightly bearish") : sc >= -6 ? tr("看空", "Bearish") : tr("强烈看空", "Strongly bearish"); }
  function left(ms) { var m = Math.max(0, Math.round(ms / 60000)); if (m < 60) return m + tr(" 分钟", " min"); var h = Math.floor(m / 60); return h < 48 ? h + tr(" 小时", " h") : Math.floor(h / 24) + tr(" 天", " days"); }
  // the big three's common direction from the timeframes list (trend words as the file writes them)
  function bigDir(tfs) { var t = tfs.slice(0, 3).map(function (x) { return x.trend; }); return t.length === 3 && t.every(function (w) { return w === "向上"; }) ? 1 : t.length === 3 && t.every(function (w) { return w === "向下"; }) ? -1 : 0; }
  function tagEn(v, tfs) {
    var tag = v.tag || "", d = bigDir(tfs), pre = (/休市/.test(tag) ? "Market closed · " : "") + (/仅观察/.test(tag) ? "Watch only · " : "");
    if (v.level === "go") return pre + ((d < 0 || /做空/.test(tag)) ? "Sell with the trend" : "Buy with the trend");
    if (v.level === "none") return pre + "Stand aside";
    return pre + (d < 0 ? "Wait: big trend down" : d > 0 ? "Wait: big trend up" : "Wait");
  }
  function titleEn(v, tfs) {
    var d = bigDir(tfs), way = d < 0 ? "down" : "up";
    if (v.level === "go") return "All five timeframes point " + way + ": the rule says " + (d < 0 ? "sell" : "buy") + " with the trend";
    if (v.level === "none") return "Stand aside: the weekly, daily and 4-hour trends do not agree";
    return "The weekly, daily and 4-hour point " + way + "; waiting for the 1-hour and 15-minute to turn " + way;
  }
  // a watch line ("4 小时收盘站上这里，…") as: a 4-hour close above here changes the answer
  function watchEn(w) {
    var m = /^(周线|日线|4\s*小时|1\s*小时|15\s*分钟)/.exec(w.text || ""), tf = m ? I.tfName(m[1]) : "candle", up = w.dir === "up" || /站上/.test(w.text || "");
    return "a " + tf.toLowerCase() + " close " + (up ? "above" : "below") + " here changes the answer";
  }

  // upcoming releases, one entry per release time
  function upcoming(cal, onlyHigh) {
    var now = Date.now(), by = {}, out = [];
    ((cal && cal.events) || []).forEach(function (e) {
      if (e.allDay || e.ms <= now || (onlyHigh && e.impact !== "high")) return;
      var k = e.ms + "|" + e.impact, g = by[k], day = e.date.replace("月", "/").replace("日", "");
      if (!g) { g = by[k] = { ms: e.ms, when: EN ? day + " (" + I.wd(e.weekday) + ") " + e.time : day + "（" + e.weekday + "）" + e.time, names: [], high: e.impact === "high" }; out.push(g); }
      g.names.push(EN ? e.title || e.zh : e.zh || e.title);
    });
    out.forEach(function (g) { g.name = g.names.slice(0, 2).join(tr("、", ", ")) + (g.names.length > 2 ? tr(" 等", " and more") : ""); });
    return out.sort(function (a, b) { return a.ms - b.ms; });
  }

  // Gold day by day (data/xau-days.json, finished broker days): each bar is the day's range, its body runs from the close
  // before to that day's close. 1M / 3M / 1Y, a crosshair that reads out the day, and the price now as a line.
  var CH = { n: 0, days: null, hit: null };
  try { CH.n = +localStorage.getItem("hub.chart") || 66; } catch (e) { CH.n = 66; }
  get("data/xau-days.json").then(function (d) { CH.days = (d && d.days || []).map(function (r) { return { d: r[0], h: r[2], l: r[3], c: r[4] }; }); if (S.state) drawDays(S.state); }).catch(function () {});
  function dayTxt(d) { var t = new Date(d + "T12:00Z"); return EN ? t.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: CH.n > 200 ? "numeric" : undefined, timeZone: "UTC" }) : (t.getUTCMonth() + 1) + "/" + t.getUTCDate(); }
  function drawDays(st) {
    var svg = $("g7svg"); if (!svg || !CH.days || CH.days.length < 5) return;
    var all = CH.days, from = Math.max(1, all.length - CH.n), K = all.slice(from).map(function (k, i) { return { d: k.d, h: k.h, l: k.l, c: k.c, o: all[from + i - 1].c }; });
    // wide: the levels the rule watches are named in a column on the right and the scale goes to the left; narrow: only the
    // close that changes the answer and a running plan's stop and target, as lines with their prices (S.lvl, from paint)
    var W = Math.max(240, svg.clientWidth || 340), H = Math.max(170, svg.clientHeight || 190), wide = W > 620, Lt = wide ? 46 : 0, Rt = wide ? 196 : 52, T = 10, B = 22, now = S.live !== null && st.marketOpen ? S.live : st.price;
    var lo = Math.min.apply(null, K.map(function (k) { return Math.min(k.l, k.o); }).concat(now)), hi = Math.max.apply(null, K.map(function (k) { return Math.max(k.h, k.o); }).concat(now)), room = (hi - lo) * 0.2, LV = (S.lvl || []).filter(function (l) { return l.cls !== "now" && (wide || l.cls === "watch" || l.cls === "stop" || l.cls === "tgt") && l.p > lo - room && l.p < hi + room; });
    LV.forEach(function (l) { lo = Math.min(lo, l.p); hi = Math.max(hi, l.p); });
    var pad = (hi - lo) * 0.05, mn = lo - pad, mx = hi + pad;
    var step = (W - Rt - Lt) / K.length, X = function (i) { return Lt + step * (i + 0.5); }, Y = function (v) { return T + (mx - v) * (H - T - B) / (mx - mn); }, txt = function (x, y, t, col, anc) { mk("text", { x: x.toFixed(1), y: y.toFixed(1), fill: col || "#8499B3", "font-size": "11", "font-family": "'Saira','Noto Sans SC',sans-serif", "text-anchor": anc || "start" }, svg).textContent = t; };
    while (svg.firstChild) svg.removeChild(svg.firstChild); svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    var raw = (mx - mn) / 4, mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), g = [1, 2, 2.5, 5, 10].map(function (m) { return m * mag; }).filter(function (m) { return m >= raw; })[0], ny = Y(now), gl = [];
    for (var v = Math.ceil(mn / g) * g; v < mx; v += g) { mk("line", { x1: Lt, x2: W - Rt, y1: Y(v).toFixed(1), y2: Y(v).toFixed(1), stroke: "#1D3048" }, svg); if (wide) txt(Lt - 8, Y(v) + 4, fmt(v, 0), null, "end"); else gl.push(v); }
    K.forEach(function (k, i) {
      var up = k.c >= k.o, col = up ? "#2FE0A2" : "#FF6F80", y0 = Y(Math.max(k.o, k.c)), y1 = Y(Math.min(k.o, k.c)), bw = Math.max(1, step * 0.62);
      mk("line", { x1: X(i).toFixed(1), x2: X(i).toFixed(1), y1: Y(k.h).toFixed(1), y2: Y(k.l).toFixed(1), stroke: col, "stroke-width": step < 2.5 ? 0.8 : 1 }, svg);
      if (step > 2) mk("rect", { x: (X(i) - bw / 2).toFixed(1), y: y0.toFixed(1), width: bw.toFixed(1), height: Math.max(1, y1 - y0).toFixed(1), fill: col }, svg);
    });
    [0, Math.floor(K.length / 2), K.length - 1].forEach(function (i, j) { txt(j === 0 ? Lt : j === 1 ? X(i) : W - Rt, H - 4, dayTxt(K[i].d), null, j === 0 ? "start" : j === 1 ? "middle" : "end"); });
    // the labels keep 19px apart whatever the prices are, each tied to its line; the price now never moves from its own
    var LC = { res: "#FF6F80", sup: "#2FE0A2", watch: "#7CC9FF", stop: "#FF6F80", tgt: "#2FE0A2" }, LB = LV.map(function (l) { return { l: l, y: Y(l.p), at: Y(l.p) }; }).concat([{ y: ny, at: ny }]).sort(function (a, b) { return a.y - b.y || (a.l ? a.l.p < now : 0) - (b.l ? b.l.p < now : 0); }), me = LB.map(function (q) { return !q.l; }).indexOf(true), gap = 19;
    for (var u = me - 1; u >= 0; u--) LB[u].at = Math.min(LB[u].at, LB[u + 1].at - gap);
    for (u = me + 1; u < LB.length; u++) LB[u].at = Math.max(LB[u].at, LB[u - 1].at + gap);
    if (LB.length && LB[LB.length - 1].at > H - B + 4) { LB[LB.length - 1].at = H - B + 4; for (u = LB.length - 2; u >= 0; u--) LB[u].at = Math.min(LB[u].at, LB[u + 1].at - gap); }
    gl.forEach(function (v) { if (LB.every(function (q) { return Math.abs(Y(v) - q.at) > 15; })) txt(W - Rt + 7, Y(v) + 4, fmt(v, 0)); });
    LB.forEach(function (q) {
      var e = W - Rt, c = q.l ? LC[q.l.cls] : "#F0B93A";
      mk("line", { x1: Lt, x2: e, y1: q.y.toFixed(1), y2: q.y.toFixed(1), stroke: c, "stroke-dasharray": q.l && q.l.cls === "watch" ? "none" : "3 3", "stroke-opacity": q.l && q.l.cls !== "watch" ? 0.6 : 1 }, svg);
      if (wide) mk("path", { d: "M" + e + " " + q.y.toFixed(1) + "L" + (e + 14) + " " + q.at.toFixed(1), stroke: c, fill: "none", "stroke-opacity": q.l ? 0.6 : 1 }, svg);
      var x = wide ? e + 16 : e + 2, w = wide ? 50 : Rt - 3;
      if (!q.l) { mk("rect", { x: x, y: (q.at - 9).toFixed(1), width: w, height: 18, rx: 2, fill: "#F0B93A" }, svg); txt(x + w / 2, q.at + 4, fmt(now, 0), "#14100A", "middle"); if (wide) txt(x + w + 7, q.at + 4, st.marketOpen ? tr("现价", "Price now") : tr("收盘价", "Last close"), "#FFD06A"); }
      else { txt(wide ? x + 7 : x + 5, q.at + 4, fmt(q.l.p, 0), c); if (wide) txt(x + w + 7, q.at + 4, q.l.name, "#B7C6D8"); }
    });
    var cr = mk("g", { visibility: "hidden" }, svg), vl = mk("line", { y1: T, y2: H - B, stroke: "#7CC9FF" }, cr), hl = mk("line", { x1: Lt, x2: W - Rt, stroke: "#7CC9FF", "stroke-opacity": ".5" }, cr), rd = function (k) { var p = (k.c / k.o - 1) * 100; set("g7-range", dayTxt(k.d) + tr("  高 ", "  high ") + fmt(k.h, 0) + tr("  低 ", "  low ") + fmt(k.l, 0) + tr("  收 ", "  close ") + fmt(k.c, 0) + "  " + sgn(p, 2) + "%"); };
    rd(K[K.length - 1]);
    svg.onpointermove = function (ev) { var r = svg.getBoundingClientRect(), i = Math.max(0, Math.min(K.length - 1, Math.floor(((ev.clientX - r.left) * W / r.width - Lt) / step))), k = K[i]; cr.setAttribute("visibility", "visible"); vl.setAttribute("x1", X(i)); vl.setAttribute("x2", X(i)); hl.setAttribute("y1", Y(k.c)); hl.setAttribute("y2", Y(k.c)); rd(k); };
    svg.onpointerleave = function () { cr.setAttribute("visibility", "hidden"); rd(K[K.length - 1]); };
    [].forEach.call(document.querySelectorAll("[data-hc]"), function (b) { var n = +b.getAttribute("data-hc"); b.setAttribute("aria-pressed", String(n === CH.n)); b.onclick = function () { CH.n = n; try { localStorage.setItem("hub.chart", n); } catch (e) {} drawDays(S.state); }; });
  }
  window.addEventListener("resize", function () { clearTimeout(CH.t); CH.t = setTimeout(function () { if (S.state) drawDays(S.state); }, 150); });

  // New Year, Christmas: the file's job goes by the clock, so gold counts as shut when no 15-minute candle has closed for an hour
  function shutIfHoliday(st) {
    var F = window.XauFeed, at = st && Date.parse(String(st.priceTime || "").replace(" SGT", ":00+08:00").replace(" ", "T"));
    if (st && st.marketOpen && F && F.holiday && F.holiday(Date.now() / 1000) && Date.now() - at > 3600000) st.marketOpen = false;
    return st;
  }
  function paint() {
    paintSince();
    var st = S.state, cal = S.cal, ev = upcoming(cal, false), hi = ev.filter(function (e) { return e.high; }), now = Date.now();
    if (cal) {
      var nx = hi[0];
      set("pulse-event", nx ? nx.name + " " + (EN ? nx.when.split(") ")[0] + ")" : nx.when.split("）")[0] + "）") : tr("本周没有剩下的大数据", "No big releases left this week"));
      set("pulse-event-d", nx ? nx.when + tr(" SGT，还有 ", " SGT, in ") + left(nx.ms - now) + tr("。", ".") + (hi.length > 1 ? tr("之后：", " Then: ") + hi.slice(1, 4).map(function (e) { return e.name + " " + e.when; }).join(" · ") : "") : tr("日历每周日换到新的一周。", "The calendar moves to the new week every Sunday."));
      chips("hub-risk-chips", hi.length ? hi.slice(0, 2).map(function (e, i) { return [i ? "gold" : "bear", (i ? tr("之后：", "Then: ") : tr("下一个大数据：", "Next big release: ")) + e.name + " · " + e.when + " SGT"]; }) : []);
    } else { set("pulse-event", tr("日历暂时读不到", "Calendar not available right now")); set("pulse-event-d", tr("请打开风险计划页查看。", "Open the gold page's calendar tab.")); chips("hub-risk-chips", [["gold", tr("经济日历与风险计划", "Calendar and risk plan")]]); }
    if (!st) {
      ["pulse-gold", "pulse-verdict-d", "pulse-tf-d"].forEach(function (id) { set(id, tr("数据文件暂时读不到，请打开 4H 报告看实时结论。", "The data file is not available right now; open the gold page for the live answer.")); });
      set("pulse-verdict", "—"); set("pulse-tf", "—"); set("pulse-updated", tr("数据暂时读不到", "Data not available")); return;
    }
    var pd = st.previousDay || {}, pw = st.previousWeek || {}, td = st.today || {}, price = S.live !== null && st.marketOpen ? S.live : st.price;
    var chg = typeof pd.close === "number" ? price - pd.close : null, pct = chg === null ? null : chg / pd.close * 100;
    var L = S.lv, tfs = ((L ? L.timeframes : st.timeframes) || []).filter(function (t) { return !t.error; }), dirs = tfs.map(function (t) { return SHORT[t.tf] + (ARROW[t.trend] || "–"); }).join(" ");
    var big = tfs.slice(0, 3).map(function (t) { return EN ? I.tfName(t.name) + " " + I.trend(t.trend) : t.name.replace(" ", "") + t.trend; }).join(tr("、", ", ")), v = (L ? L.verdict : st.verdict) || {}, go = v.level === "go";
    var vTag = EN ? tagEn(v, tfs) : v.tag, vTitle = EN ? titleEn(v, tfs) : v.title;
    var dayHi = Math.max(td.high || price, price), dayLo = Math.min(td.low || price, price), dayOpen = td.open;
    // weekend: the day to show is the last full one (previousDay, Friday), measured against the day before it
    var shut = !st.marketOpen, rd = st.recentDays || [], pdKey = typeof pd.date === "string" ? (+pd.date.slice(5, 7)) + "/" + (+pd.date.slice(8, 10)) : null;
    var base = pd.close;
    if (shut && typeof pd.close === "number") {
      var k = rd.length && rd[rd.length - 1].date === pdKey ? rd.length - 2 : -1;
      base = k >= 0 ? rd[k].close : null; dayHi = pd.high; dayLo = pd.low; dayOpen = pd.open;
      chg = typeof base === "number" ? pd.close - base : null; pct = chg === null ? null : chg / base * 100;
    }
    var dayWord = shut ? tr("上一交易日", "Last session") + (pdKey ? tr("（" + pdKey + "）", " (" + pdKey + ")") : "") : tr("今日", "Today");
    // say plainly when the data file is old: the job that writes it runs on GitHub's timer, which can fall hours behind
    var at = Date.parse(String(st.updated).replace(" SGT", ":00+08:00").replace(" ", "T")), ageH = isFinite(at) ? (now - at) / 3600000 : 0, old = ageH >= 1, w0 = ((L ? L.watch : st.watch) || [])[0];
    // the verdict below is as old as the file; the live price can already have crossed the level that changes it
    var crossed = !!(w0 && S.live !== null && st.marketOpen && (/跌破/.test(w0.text) ? S.live < w0.price : S.live > w0.price)), ageTxt = old ? Math.round(ageH) + tr(" 小时前", " h ago") : "";
    set("pulse-updated", EN ? "⟳ Data " + st.updated + (old ? " (" + Math.round(ageH) + " h ago, the update is late)" : " · auto-updated") + " · price live" : "⟳ 数据 " + st.updated + (old ? "（" + Math.round(ageH) + " 小时前，自动更新晚了）" : " · 自动更新") + " · 价格实时");
    set("hub-upd", EN ? "⟳ Data file " + st.updated + (old ? ", " + Math.round(ageH) + " h old; take the direction and levels from the gold page" : "") + " · gold price and chart live" : "⟳ 数据文件 " + st.updated + (old ? "，已是 " + Math.round(ageH) + " 小时前；方向和价位请以 4H 报告为准" : "") + " · 金价与图表实时");
    [$("pulse-chg")].concat([].slice.call(document.querySelectorAll(".js-chg"))).forEach(function (e) { if (!e) return; e.textContent = chg === null ? "" : sgn(chg) + " (" + sgn(pct, 2) + "%)"; e.className = e.className.replace(/ (up|dn)\b/g, "") + (chg > 0 ? " up" : chg < 0 ? " dn" : ""); });
    set("pulse-gold", EN
      ? dayWord + (chg === null ? "" : " " + sgn(chg) + " USD (" + sgn(pct, 2) + "%)") + ", range " + fmt(dayLo) + "–" + fmt(dayHi) + ". " + (shut ? "" : "Yesterday closed " + fmt(pd.close) + ", range " + fmt(pd.low) + "–" + fmt(pd.high) + ". ") + "Last week's range " + fmt(pw.low) + "–" + fmt(pw.high) + "."
      : dayWord + (chg === null ? "" : " " + sgn(chg) + " 美元（" + sgn(pct, 2) + "%）") + "，区间 " + fmt(dayLo) + "–" + fmt(dayHi) + "。" + (shut ? "" : "昨日收 " + fmt(pd.close) + "，区间 " + fmt(pd.low) + "–" + fmt(pd.high) + "。") + "上周区间 " + fmt(pw.low) + "–" + fmt(pw.high) + "。");
    // shut, and no live price to move (a holiday: the weekend is handled by gold-live.js): the last close, said as such
    if (shut && S.live === null && typeof st.price === "number") {
      [].forEach.call(document.querySelectorAll(".js-live-price"), function (e) { e.textContent = "$" + fmt(st.price, 0); });
      [].forEach.call(document.querySelectorAll(".js-live-time"), function (e) { e.textContent = (st.priceTime || "") + tr(" · 最近收盘，休市中", " · last close, market shut"); });
    }
    if (shut && vTag && !/休市|Market closed/.test(vTag)) vTag = tr("休市中 · ", "Market closed · ") + vTag;   // the live answer knows weekends, not holidays
    var vOld = !L && old, vWhen = L ? tr("按 " + L.at + " 收盘的 K 线实时算的。", "Worked out live from the " + L.at + " close. ") : vOld ? tr("这是 " + ageTxt + "算的。", "Worked out " + ageTxt + ". ") : "";
    set("pulse-verdict", vTag || "—");
    set("pulse-verdict-d", EN
      ? vWhen + (vTitle || "") + "." + (w0 ? " Watch " + fmt(w0.price) + ": " + watchEn(w0) + "." + (crossed ? " Price is already past it; " + (L ? "it counts when that candle closes." : "the answer may have changed: open the gold page for the live one.") : "") : "")
      : vWhen + (vTitle || "") + "。" + (w0 ? "关注 " + fmt(w0.price) + "：" + w0.text + "。" + (crossed ? "现价已经越过它，" + (L ? "要看那根 K 线收盘。" : "结论可能已变，打开黄金页看实时结论。") : "") : ""));
    var tfBox = $("pulse-tf");
    if (tfBox) {            // five lights: one per timeframe, coloured by its direction, with the day that trend began
      while (tfBox.firstChild) tfBox.removeChild(tfBox.firstChild);
      tfs.forEach(function (t, i) {
        var up = t.trend === "向上", dn = t.trend === "向下", chip = el("span", "tfl " + (up ? "up" : dn ? "dn" : "un") + (i < 3 ? " big" : ""));
        chip.appendChild(el("i", null, SHORT[t.tf] || t.tf)); chip.appendChild(el("b", null, up ? "▲" : dn ? "▼" : "–"));
        var was = t.since ? t : (st.timeframes || []).filter(function (x) { return x.tf === t.tf && x.trend === t.trend; })[0] || t, sm = was.since && /^\d{4}-(\d{2})-(\d{2})/.exec(was.since); if (sm) chip.appendChild(el("small", null, tr("自 ", "since ") + (+sm[1]) + "/" + (+sm[2])));
        tfBox.appendChild(chip);
      });
      if (!tfs.length) tfBox.textContent = "—";
      var dl = $("hub-dial"), dd = {}; tfs.forEach(function (t) { dd[t.tf] = t.trend === "向上" ? 1 : t.trend === "向下" ? -1 : 0; });
      if (dl && window.AlignDial && tfs.length) { S.dial = S.dial || AlignDial.mount(dl); S.dial.set({ dirs: dd, open: !!st.marketOpen }); }
    }
    chips("hub-main-chips", [
      [chg === null ? "gold" : chg >= 0 ? "bull" : "bear", (st.marketOpen ? tr("今日 ", "Today ") : (pdKey ? pdKey + " " : "") + tr("收盘 ", "close ")) + (chg === null ? "" : sgn(chg) + tr("（" + sgn(pct, 2) + "%）· ", " (" + sgn(pct, 2) + "%) · ")) + tr("区间 ", "range ") + fmt(dayLo, 0) + "–" + fmt(dayHi, 0)],
      [go ? "bull" : "gold", tr("系统结论", "The rule") + (L ? tr("（实时）", " (live)") : vOld ? tr("（" + ageTxt + "）", " (" + ageTxt + ")") : "") + tr("：", ": ") + (vTag || "—") + " · " + dirs],
      hi[0] ? ["gold", tr("下一个大数据：", "Next big release: ") + hi[0].name + " " + hi[0].when] : null
    ]);
    chips("hub-news-chips", [["gold", tr("昨日收 ", "Yesterday's close ") + fmt(pd.close) + tr(" · 上周区间 ", " · last week's range ") + fmt(pw.low, 0) + "–" + fmt(pw.high, 0)]]);
    // key levels around the price, highest first: nearest resistance and support, the plan's stop and target while there
    // is a signal, and the price that would change the answer
    var lad = $("hub-levels");
    if (lad) {
      while (lad.firstChild) lad.removeChild(lad.firstChild);
      // the file's levels were sorted around the price at its run; the price now may have passed some of them
      var lvAll = (st.resistance || []).concat(st.support || []), lvUp = null, lvDn = null, rows = [];
      lvAll.forEach(function (l) { if (typeof l.price !== "number") return; if (l.price > price && (!lvUp || l.price < lvUp.price)) lvUp = l; if (l.price < price && (!lvDn || l.price > lvDn.price)) lvDn = l; });
      var what = function (l) { var two = String(l.what || "").split("、").slice(0, 2).join("、"); return EN ? I.level(two) : two; };
      var add = function (p, cls, name, note) { if (typeof p === "number" && isFinite(p)) rows.push({ p: p, cls: cls, name: name, note: note }); };
      var pl = L ? L.plan : st.plan;
      if (lvUp) add(lvUp.price, "res", tr("最近阻力", "Nearest resistance"), what(lvUp));
      if (lvDn) add(lvDn.price, "sup", tr("最近支撑", "Nearest support"), what(lvDn));
      if (go && pl) { add(pl.stop, "stop", tr("方案止损", "The plan's stop"), tr("3 倍小时波幅", "3 × the 1-hour ATR")); add(pl.target, "tgt", tr("方案目标", "The plan's target"), "3R"); }
      if (w0 && typeof w0.price === "number") add(w0.price, "watch", tr("会改变结论的价位", "Changes the answer"), EN ? watchEn(w0) : String(w0.text || "").split("，")[0]);
      add(price, "now", shut ? tr("收盘价", "Last close") : tr("现价", "Price now"), "");
      rows.sort(function (x, y) { return y.p - x.p; }); S.lvl = rows;
      rows.forEach(function (r) {
        var li = el("li", r.cls), mid = el("span"); li.appendChild(el("b", null, fmt(r.p)));
        mid.appendChild(el("strong", null, r.name)); if (r.note) mid.appendChild(el("small", null, r.note));
        li.appendChild(mid); li.appendChild(el("em", null, r.cls === "now" ? "" : sgn(r.p - price))); lad.appendChild(li);
      });
    }
    drawDays(st);
  }

  function livePrice() {
    fetch("https://api.gold-api.com/price/XAU", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      if (!d || !(d.price > 0)) return;
      S.live = d.price;
      [].forEach.call(document.querySelectorAll(".js-live-price"), function (e) { e.textContent = "$" + fmt(d.price, 0); });
      var t = new Date().toLocaleString(EN ? "en-GB" : "zh-CN", { timeZone: "Asia/Singapore", hour12: false });
      [].forEach.call(document.querySelectorAll(".js-live-time"), function (e) { e.textContent = t + " (SGT)"; });
      paint();
    }).catch(function () {});
  }
  // ---------- 市场行情: the market board (2026-11-29, owner: "make looks more professional and the data showing is useful") ----------
  // One row of the markets around gold, as on a terminal: Bitcoin (data/btc-state.json) and the six drivers
  // (data/drivers.json), each with its price, the day's move, the week's move, the last 20 closes, and for the dollar and
  // the two yields which way the week's move usually pushes gold. Gold itself is the card below it. A market that was
  // trading when the data job last ran shows that price and its move since the last close ("盘中 HH:MM"); while Yahoo has
  // not yet published the last session's close (`now.wait`) the cell keeps the last close, so a move is never mislabelled
  // as today's. Context, never a signal. It replaced the home page's drivers card, which listed the same markets.
  var BQ = [
    { id: "btc", zh: "比特币", en: "Bitcoin", sym: "BTCUSDT", d: 0, href: "btc.html" },
    { id: "dxy", zh: "美元指数", en: "Dollar index", sym: "DXY", d: 2, push: -1 },
    { id: "us10y", zh: "美债 10 年", en: "US 10-year", sym: "US10Y", d: 3, push: -1 },
    { id: "real10y", zh: "实际利率", en: "Real yield", sym: "DFII10", d: 2, push: -1 },
    { id: "oil", zh: "原油", en: "Crude oil", sym: "WTI", d: 2 },
    { id: "silver", zh: "白银", en: "Silver", sym: "SI", d: 2 },
    { id: "spx", zh: "标普 500", en: "S&P 500", sym: "SPX", d: 0 }
  ];
  function bqChg(kind, v) {
    if (typeof v !== "number" || !isFinite(v)) return { t: "—", c: "" };
    if (kind === "pp") { var bp = Math.round(v * 100); return { t: (bp > 0 ? "+" : bp < 0 ? "−" : "") + Math.abs(bp) + " bp", c: bp > 0 ? "up" : bp < 0 ? "dn" : "" }; }
    return { t: sgn(v, 2) + "%", c: v > 0 ? "up" : v < 0 ? "dn" : "" };
  }
  function spark(vals, color) {
    var svg = mk("svg", { viewBox: "0 0 100 24", preserveAspectRatio: "none", "aria-hidden": "true" }); if (!vals || vals.length < 2) return svg;
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), r = hi - lo || 1, pts = vals.map(function (v, i) { return (i * 100 / (vals.length - 1)).toFixed(1) + "," + (2 + 20 * (1 - (v - lo) / r)).toFixed(1); });
    mk("polygon", { points: "0,24 " + pts.join(" ") + " 100,24", fill: color, "fill-opacity": ".09", stroke: "none" }, svg);
    mk("polyline", { points: pts.join(" "), fill: "none", stroke: color, "stroke-width": "1.4", "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" }, svg);
    return svg;
  }
  function hm(t) { var m = String(t || "").match(/(\d{2}):(\d{2})/); return m ? m[1] + ":" + m[2] : ""; }
  function md(t) { var m = String(t || "").match(/\d{4}-(\d{2})-(\d{2})/); return m ? (+m[1]) + "/" + (+m[2]) : ""; }
  function bqCell(q, o) {
    var c = el(q.href ? "a" : "div", "bq" + (o ? "" : " ld")); if (q.href) c.href = q.href;
    var h = el("div", "bq-h"); h.appendChild(el("b", null, EN ? q.en : q.zh)); h.appendChild(el("small", null, q.sym)); c.appendChild(h);
    if (!o) { c.appendChild(el("div", "bq-p", "—")); c.appendChild(el("div", "bq-c", tr("载入中…", "Loading…"))); return c; }
    c.appendChild(el("div", "bq-p", fmt(o.px, q.d) + (o.kind === "pp" ? "%" : "")));
    var d1 = bqChg(o.kind, o.d1), row = el("div", "bq-c"); row.appendChild(el("b", d1.c, d1.t));
    var w = bqChg(o.kind, o.w1), ws = el("span", null, tr("1周 ", "1W ") + w.t); row.appendChild(ws); c.appendChild(row);
    var sp = (o.spark || []).slice(-20), col = sp.length > 1 && sp[sp.length - 1] < sp[0] ? "#FF6F80" : "#2FE0A2"; c.appendChild(spark(sp, col));
    var f = el("div", "bq-f", o.when);
    if (q.push && typeof o.w1 === "number" && o.w1 !== 0) { f.appendChild(document.createTextNode(" · ")); var hw = o.w1 * q.push < 0; f.appendChild(el("em", hw ? "hw" : "tw", hw ? tr("金价逆风", "headwind") : tr("金价顺风", "tailwind"))); f.title = tr("这一周的走向通常对金价" + (hw ? "不利" : "有利"), "This week's move usually " + (hw ? "weighs on" : "supports") + " gold"); }
    c.title = (EN ? q.en : q.zh) + " · " + o.src + (sp.length > 1 ? tr(" · 曲线：近 " + sp.length + " 个收盘", " · line: last " + sp.length + " closes") : "");
    c.appendChild(f); return c;
  }
  function paintBoard() {
    var box = $("hub-board"); if (!box) return;
    var d = S.drv, b = S.btc, rows = (d && d.series) || [], by = {};
    rows.forEach(function (r) { by[r.id] = r; });
    while (box.firstChild) box.removeChild(box.firstChild);
    BQ.forEach(function (q) {
      var o = null;
      if (q.id === "btc" && b && typeof b.price === "number") {
        var rd = (b.recentDays || []).map(function (x) { return x.close; }), t = b.today || {}, wk = rd.length >= 7 ? rd[rd.length - 7] : null;
        o = { px: b.price, kind: "pct", d1: t.changePct, w1: wk ? (b.price / wk - 1) * 100 : null, spark: rd.concat([b.price]), src: tr("币安", "Binance"),
          when: tr("UTC 日 · ", "UTC day · ") + hm(b.priceTime) + " SGT" };
      } else if (by[q.id]) {
        var s = by[q.id], n = s.now && typeof s.now.price === "number" && !s.now.wait && typeof s.now.chg === "number" ? s.now : null;
        o = { px: n ? n.price : s.last, kind: s.kind, d1: n ? n.chg : s.chg1d, w1: s.chg1w, spark: (s.spark || []).concat(n ? [n.price] : []), src: s.source + " " + s.symbol,
          when: n ? tr("盘中 ", "live ") + hm(n.at) : md(s.date) + (q.push && s.chg1w ? "" : tr(" 收盘", " close")) };   // the headwind tag needs the room
      }
      box.appendChild(bqCell(q, o));
    });
    var info = el("div", "bq info"), p1 = el("p"), p2 = el("p");
    p1.appendChild(el("b", null, tr("数据时间", "Data as of"))); p1.appendChild(el("br")); p1.appendChild(document.createTextNode(d ? String(d.updated || "").slice(5, 16) + " SGT" : "—"));
    p2.textContent = tr("Yahoo、FRED、币安。参考，不是信号。", "Yahoo, FRED, Binance. Context, not a signal.");
    info.appendChild(p1); info.appendChild(p2); box.appendChild(info);
  }
  // ---------- 规则成绩: the rule's paper record on the home page (2026-11-29) ----------
  // The paper trades scripts/xau_track.js has logged since the rule went live (data/xau-signals.json), each trade's result
  // in R, and the same health check as the gold page: the total against what the replay gives after as many trades
  // (average x n ± 1.96 x spread x √n, `proof` in data/xau-backtest.json), and the fall from the record's peak against the
  // replay's worst drawdown, the line agreed on 2026-10-26 for stopping the rule with real money. Never softened here.
  function paintRecord() {
    var top = $("hub-rec-top"), svg = $("hub-rec-bars"); if (!top || !svg) return;
    var sig = S.sig, bt = S.bt; if (!sig) return;
    var all = sig.signals || [], done = all.filter(function (x) { return (x.status === "target" || x.status === "stop") && typeof x.R === "number"; }).sort(function (a, b) { return a.ms - b.ms; });
    var open = all.filter(function (x) { return x.status === "open"; })[0], n = done.length, tot = 0, peak = 0, dd = 0, wins = 0;
    done.forEach(function (x) { tot += x.R; if (x.R > 0) wins++; peak = Math.max(peak, tot); dd = Math.max(dd, peak - tot); });
    var px = S.state && typeof S.state.price === "number" ? (S.live !== null && S.state.marketOpen ? S.live : S.state.price) : null;
    var oR = open && px !== null && open.risk ? (px - open.entry) / open.risk * (open.side === "做空" ? -1 : 1) : null, ddNow = Math.max(dd, peak - (tot + (oR || 0)));
    while (top.firstChild) top.removeChild(top.firstChild);
    top.appendChild(el("b", tot > 0 ? "up" : tot < 0 ? "dn" : "", n ? sgn(tot, 1) + "R" : "—"));
    top.appendChild(el("span", null, n ? (EN ? n + " finished: " + wins + " won, " + (n - wins) + " lost · " + sgn(tot / n, 2) + "R a trade" : n + " 笔已结束：" + wins + " 赚 " + (n - wins) + " 亏 · 平均每笔 " + sgn(tot / n, 2) + "R") : tr("还没有结束的纸面单", "No paper trade has finished yet")));
    // one bar per finished trade (the latest 24), with the open one hollow at its value now
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    var bars = done.slice(-24).map(function (x) { return { r: x.R, id: x.id }; }); if (oR !== null) bars.push({ r: oR, id: open.id, open: true });
    var W = 300, H = 74, mid = H / 2, mx = Math.max(3, Math.max.apply(null, bars.map(function (x) { return Math.abs(x.r); }).concat([1]))), bw = Math.min(22, (W - 4) / Math.max(bars.length, 1) - 4);
    mk("line", { x1: 0, x2: W, y1: mid, y2: mid, stroke: "#2A4362", "stroke-width": 1, "vector-effect": "non-scaling-stroke" }, svg);
    bars.forEach(function (x, i) {
      var hgt = Math.max(1.5, Math.abs(x.r) / mx * (mid - 3)), xx = 2 + i * (bw + 4), col = x.r >= 0 ? "#2FE0A2" : "#FF6F80";
      var r = mk("rect", { x: xx.toFixed(1), y: (x.r >= 0 ? mid - hgt : mid).toFixed(1), width: bw.toFixed(1), height: hgt.toFixed(1), rx: 1.5, fill: x.open ? "none" : col, stroke: x.open ? col : "none", "stroke-width": x.open ? 1.2 : 0, "stroke-dasharray": x.open ? "3 2" : "", "vector-effect": "non-scaling-stroke" }, svg);
      mk("title", {}, r).textContent = "#" + x.id + " " + sgn(x.r, 2) + "R" + (x.open ? tr("（持仓中，按现价）", " (open, at the price now)") : "");
    });
    var k = $("hub-rec-k"); if (k) { while (k.firstChild) k.removeChild(k.firstChild); k.appendChild(el("span", null, bars.length ? tr("每笔结果（R），旧 → 新", "Each trade (R), old → new") : "")); k.appendChild(el("span", null, bars.length ? tr("满刻度 ±", "scale ±") + fmt(mx, 1) + "R" : "")); }
    // health check, the gold page's rule and words
    var y = bt && bt.proof, hc = $("hub-rec-hc");
    if (hc && y) {
      var lo = y.avgR * n - 1.96 * y.sd * Math.sqrt(n), hi = y.avgR * n + 1.96 * y.sd * Math.sqrt(n);
      var lv = ddNow >= y.maxDD ? "stop" : !n ? "wait" : tot < lo ? "low" : "ok";
      var word = (EN ? { stop: "stop", wait: "waiting for the first trade", low: "low", ok: "normal" } : { stop: "停用", wait: "等第一笔结束", low: "偏低", ok: "正常" })[lv];
      var txt = EN ? (lv === "stop" ? " The record has fallen " + ddNow.toFixed(1) + "R from its peak, deeper than the replay's worst (" + (+y.maxDD.toFixed(1)) + "R): stop trading this rule with real money."
        : lv === "wait" ? " The comparison with the replay starts after the first trade. Stop line: a " + (+y.maxDD.toFixed(1)) + "R fall from the peak."
        : lv === "low" ? " Below the replay's normal range after " + n + " trades (" + sgn(lo, 1) + " to " + sgn(hi, 1) + "R): halve the size and keep watching."
        : " After " + n + " trades the replay is usually between " + sgn(lo, 1) + " and " + sgn(hi, 1) + "R. " + ddNow.toFixed(1) + "R below the peak; stop line " + (+y.maxDD.toFixed(1)) + "R.")
        : (lv === "stop" ? "纸面记录从高点回落 " + ddNow.toFixed(1) + "R，超过回放最深回撤 " + (+y.maxDD.toFixed(1)) + "R：先停止用真钱做这个规则。"
        : lv === "wait" ? "第一笔结束后开始和回放对照。停用线：从高点回落 " + (+y.maxDD.toFixed(1)) + "R。"
        : lv === "low" ? "低于回放里 " + n + " 笔后的正常范围（" + sgn(lo, 1) + " 到 " + sgn(hi, 1) + "R）：先把手数减半，继续观察。"
        : "回放里 " + n + " 笔后通常在 " + sgn(lo, 1) + " 到 " + sgn(hi, 1) + "R 之间。从高点回落 " + ddNow.toFixed(1) + "R，停用线 " + (+y.maxDD.toFixed(1)) + "R。");
      hc.className = "rec-hc " + lv; while (hc.firstChild) hc.removeChild(hc.firstChild);
      hc.appendChild(el("b", null, tr("健康检查：", "Health check: ") + word + tr("。", ". "))); hc.appendChild(document.createTextNode(txt));
    }
    var yr = function (t) { return String(t || "").slice(0, 4); };
    set("hub-rec-ft", (EN ? "Since " + String(sig.since || "").slice(0, 10) + " · " + (sig.summary ? sig.summary.signals : all.length) + " signals" : "从 " + String(sig.since || "").slice(0, 10) + " 起 · 信号 " + (sig.summary ? sig.summary.signals : all.length) + " 次")
      + (open ? tr(" · 持仓中 1 笔", " · 1 open") : "")
      + (y ? (EN ? " · replay " + yr(bt.from) + "–" + yr(bt.to) + ": " + sgn(y.avgR, 2) + "R a trade over " + y.n : " · 回放 " + yr(bt.from) + "–" + yr(bt.to) + "：" + y.n + " 笔平均 " + sgn(y.avgR, 2) + "R") : ""));
  }
  var ONCE = {}; function getOnce(u) { return ONCE[u] || (ONCE[u] = get(u)); }
  function loadFiles() {
    get("data/drivers.json").then(function (d) { S.drv = d; paintBoard(); paintSys(); });
    get("data/btc-state.json").then(function (d) { if (d) S.btc = d; paintBoard(); });
    getOnce("data/xau-signals.json").then(function (d) { S.sig = d; paintRecord(); });
    getOnce("data/xau-backtest.json").then(function (d) { S.bt = d; paintRecord(); });
    return Promise.all([get("data/xau-state.json"), get("data/calendar.json")]).then(function (r) { S.state = shutIfHoliday(r[0]); S.cal = r[1]; S.tried = true; paint(); paintSys(); paintRecord(); });
  }

  // ---------- 系统状态: is every part still updating itself? ----------
  // The owner asked to be able to confirm it (2026-11-15: "i want to confirm that entire system is auto updated").
  // One row per feed: when it last changed, how often it should, and whether that is on time. The gold state, calendar
  // and drivers files are already on the page; the rest (Bitcoin state, headlines, stock quotes, and the written brief's
  // date line read from news.html) are fetched only when the card comes near the screen, then every 10 minutes.
  var SYS = { asked: false, btc: null, news: null, quotes: null, briefAt: null, briefTried: false };
  function sgtMs(t) { var m = String(t || "").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]) : null; }
  function stampSgt(ms) { var d = new Date(ms + 8 * 3600000); return (d.getUTCMonth() + 1) + "/" + d.getUTCDate() + " " + ("0" + d.getUTCHours()).slice(-2) + ":" + ("0" + d.getUTCMinutes()).slice(-2); }
  function grade(ms, okH, lateH) { if (ms === null) return "none"; var h = (Date.now() - ms) / 3600000; return h <= okH ? "ok" : h <= lateH ? "late" : "stale"; }
  // the stock-quotes job's last due time: 08:20 SGT Tuesday to Saturday, 17:40 SGT Monday to Friday
  function quoteSlot(now) {
    var best = null;
    for (var back = 0; back < 8; back++) {
      var d = new Date(now + 8 * 3600000 - back * 86400000), wd = d.getUTCDay();
      [[8, 20, [2, 3, 4, 5, 6]], [17, 40, [1, 2, 3, 4, 5]]].forEach(function (x) {
        if (x[2].indexOf(wd) < 0) return;
        var t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), x[0] - 8, x[1]);
        if (t <= now && (best === null || t > best)) best = t;
      });
    }
    return best;
  }
  function loadSys() {
    get("data/btc-state.json").then(function (d) { SYS.btc = d; paintSys(); });
    get("data/news.json").then(function (d) { SYS.news = d; paintSys(); });
    get("data/quotes.json").then(function (d) { SYS.quotes = d; paintSys(); });
    fetch("news.html", { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (t) {
      var m = t.match(/class="hdate">\s*(\d{4})年(\d{1,2})月(\d{1,2})日[^<]*?(\d{1,2}):(\d{2})\s*SGT/);
      SYS.briefAt = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]) : null; SYS.briefTried = true; paintSys();
    }).catch(function () { SYS.briefTried = true; paintSys(); });
  }
  function paintSys() {
    var ul = $("sys-list"); if (!ul || !SYS.asked) return;
    var now = Date.now(), st = S.state, open = !!(st && st.marketOpen), wkOf = function (ms) { return Math.floor((ms - 5 * 3600000 - 3 * 86400000) / 604800000); };
    var rows = [];
    var add = function (key, name, what, ms, state, every, note) { rows.push({ key: key, name: name, what: what, ms: ms, state: state, every: every, note: note }); };
    add("live", tr("黄金 · 比特币 · 外汇页面", "Gold · Bitcoin · Forex pages"), tr("在你的浏览器里实时计算，不靠服务器：价格逐秒，结论和图表形态在每根 15 分钟 K 线收盘后重算", "worked out live in your browser, not on a server: price by the second, the answer and chart patterns again after every 15-minute close"), null, "live", tr("实时", "live"), tr("页面开着时", "while a page is open"));
    var gAt = st ? sgtMs(st.updated) : null;
    add("gold", tr("黄金结论文件 · 纸上记录", "Gold answer file · paper record"), tr("首页、导航栏的结论，纸上记录和趋势变化", "the answer on the home page and in the navbar, the paper record and the trend-change log"), gAt, st ? grade(gAt, open ? 1.5 : 8, open ? 8 : 30) : S.tried ? "none" : "wait", open ? tr("每 15 分钟", "every 15 min") : tr("休市：每 6 小时", "closed: every 6 h"));
    var bAt = SYS.btc ? sgtMs(SYS.btc.updated) : null;
    add("btc", tr("比特币结论文件", "Bitcoin answer file"), tr("首页的比特币卡片和它的纸上记录", "the Bitcoin tile on the home page and its paper record"), bAt, SYS.btc ? grade(bAt, open ? 1.5 : 8, open ? 8 : 30) : "wait", open ? tr("每 15 分钟", "every 15 min") : tr("周末：每 6 小时", "weekend: every 6 h"));   // the job's weekend pace, though Bitcoin trades: its page is live in the browser
    var nAt = SYS.news ? sgtMs(SYS.news.updated) : null, nN = SYS.news && SYS.news.items ? SYS.news.items.length : 0;
    add("news", tr("实时头条", "Live headlines"), EN ? "gold headlines on the news tab and in Ask Claude" + (SYS.news ? " · " + nN + " now" : "") : "快讯页和问 Claude 里的黄金头条" + (SYS.news ? " · 现在 " + nN + " 条" : ""), nAt, SYS.news ? grade(nAt, open ? 1.5 : 8, open ? 8 : 30) : "wait", open ? tr("每 15 分钟", "every 15 min") : tr("休市：每 6 小时", "closed: every 6 h"));
    var cal = S.cal, cHas = !!(cal && (cal.events || []).some(function (e) { return wkOf(e.ms) === wkOf(now); })), cNew = (now - 5 * 3600000 - 3 * 86400000) % 604800000 < 12 * 3600000;   // the first 12 hours of ForexFactory's week
    add("cal", tr("经济日历", "Economic calendar"), cal ? (cHas ? tr("本周的美国数据", "this week's US releases") : cNew ? tr("新一周刚开始，日历在下一次运行时换过来", "the new week has just begun; the calendar moves at the next run") : tr("还是上一周的日历", "still last week's calendar")) : tr("读不到", "not readable"), null, !cal ? (S.tried ? "none" : "wait") : cHas || cNew ? "ok" : "late", tr("每周换一次，每次运行都检查", "weekly; checked at every run"), cal && cal.updated ? tr("内容上次变化 ", "last changed ") + String(cal.updated).slice(5, 16) : "");
    var q = SYS.quotes, qAt = q ? sgtMs(q.checked || q.updated) : null,   // `checked`: the job's last run, also when no price changed (2026-11-29)
      slot = quoteSlot(now), qSt = !q ? "wait" : qAt === null ? "none" : qAt >= slot || now - slot < 2 * 3600000 ? "ok" : now - slot < 12 * 3600000 ? "late" : "stale";
    add("quotes", tr("股票行情", "Stock quotes"), EN ? "closing prices on the stocks page" + (q && q.failed && q.failed.length ? " · " + q.failed.length + " not fetched" : "") : "股票页的收盘价" + (q && q.failed && q.failed.length ? " · " + q.failed.length + " 只没取到" : ""), qAt, qSt, tr("工作日两次：08:20 和 17:40", "twice a weekday: 08:20 and 17:40"));
    var dv = S.drv, dAt = dv ? sgtMs(dv.updated) : null;
    add("drv", tr("驱动因素", "Gold's drivers"), tr("美元、收益率、原油、白银、标普：日收盘和盘中", "dollar, yields, oil, silver, S&P 500: daily closes and intraday"), dAt, dv ? grade(dAt, open ? 2 : 60, open ? 10 : 80) : (S.drv === undefined ? "wait" : "none"), open ? tr("每小时", "hourly") : tr("休市：收盘后一次", "closed: once after the close"));
    add("brief", tr("每日文字解读", "Daily written brief"), tr("黄金页「分析 · 消息 · 日历」里的文字，由每天 10:10 的 Claude 任务写", "the text in the gold page's «Brief · news · calendar», written by the Claude job at 10:10 every day"), SYS.briefAt, !SYS.briefTried ? "wait" : grade(SYS.briefAt, 26, 30), tr("每天 10:10", "daily at 10:10"));
    var WORD = { ok: tr("正常", "on time"), late: tr("晚了", "late"), stale: tr("停了", "stopped"), none: tr("读不到", "not readable"), wait: tr("检查中", "checking"), live: tr("实时", "live") };
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    rows.forEach(function (r) {
      var li = el("li", "s-" + r.state), when = r.ms !== null && r.ms !== undefined ? stampSgt(r.ms) + " · " + (EN ? left(now - r.ms) + " ago" : left(now - r.ms) + "前") : r.note || "—";
      li.appendChild(el("i")); var mid = el("div"); mid.appendChild(el("strong", null, r.name)); mid.appendChild(el("small", null, r.what)); li.appendChild(mid);
      var rt = el("div", "rt"); rt.appendChild(el("b", null, WORD[r.state])); rt.appendChild(el("em", null, when + (r.ms !== null && r.ms !== undefined && r.note ? " · " + r.note : ""))); if (r.key !== "live") rt.appendChild(el("span", null, tr("应 ", "due ") + r.every)); li.appendChild(rt);
      ul.appendChild(li);
    });
    var feeds = rows.filter(function (r) { return r.key !== "live"; }), waiting = feeds.some(function (r) { return r.state === "wait"; }), bad = feeds.filter(function (r) { return r.state !== "ok" && r.state !== "wait"; });
    var head = $("sys-head"); if (!head) return;
    head.className = "sys-head s-" + (waiting ? "wait" : bad.length ? (bad.some(function (r) { return r.state === "stale" || r.state === "none"; }) ? "stale" : "late") : "ok");
    while (head.firstChild) head.removeChild(head.firstChild);
    head.appendChild(el("i"));
    head.appendChild(el("b", null, waiting ? tr("检查中…", "Checking…") : !bad.length ? tr("全部在自动更新", "Everything is updating itself") : EN ? bad.length + " of " + feeds.length + " behind" : feeds.length + " 项里 " + bad.length + " 项没跟上"));
    head.appendChild(el("span", null, waiting ? "" : (!bad.length ? (EN ? feeds.length + " of " + feeds.length + " feeds on time" : feeds.length + " 项都正常") : bad.map(function (r) { return r.name + tr("：", ": ") + WORD[r.state]; }).join(tr("；", "; "))) + tr(" · 检查于 ", " · checked ") + stampSgt(now).split(" ")[1]));
    // a late server file does not make the gold page late: say so once, when that is the case
    var tip = $("sys-tip"); if (tip) tip.textContent = bad.some(function (r) { return r.key === "gold" || r.key === "btc"; }) ? tr("服务器文件晚了，不影响黄金、比特币、外汇页面本身：它们打开时在你的浏览器里实时计算。晚的只是首页卡片、导航栏和头条。", "A late server file does not make the gold, Bitcoin or forex pages late: they are worked out live in your browser when open. Only the home cards, the navbar pill and the headlines lag.") : "";
  }
  (function () {
    var card = $("hub-sys"); if (!card) return;
    var go = function () { if (SYS.asked) return; SYS.asked = true; paintSys(); loadSys(); setInterval(function () { if (document.visibilityState === "visible") loadSys(); }, 600000); setInterval(paintSys, 60000); };
    if (!("IntersectionObserver" in window)) { go(); return; }
    var io = new IntersectionObserver(function (es) { if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); go(); } }, { rootMargin: "400px 0px" });
    io.observe(card);
  })();
  // the gold page's own engine, loaded only for a browser that holds the candles; same versions as report.html
  function script(src) { return new Promise(function (ok, no) { var e = document.createElement("script"); e.src = src; e.onload = ok; e.onerror = no; document.head.appendChild(e); }); }
  var WAY = { bullish: "向上", bearish: "向下" }, TFN = { W: "周线", D: "日线", "4H": "4 小时", "1H": "1 小时", "15M": "15 分钟" };
  function liveVerdict() {
    if (!window.XauFeed || !XauFeed.hasCache) return;
    XauFeed.hasCache().then(function (has) {
      if (!has) return;
      return (window.XauPlan && window.runXauEngine ? Promise.resolve() : script("assets/xau-engine.js?v=6").then(function () { return script("assets/xau-plan.js?v=20"); })).then(function () {
        return XauFeed.load({ source: "spot" });                                // spot only: the backup feed's answer can differ, the file's is then the better one
      }).then(function (feed) {
        var now = Date.now(), E = runXauEngine(feed, now), V = XauPlan.verdict(E, now), P = V.plan && V.level === "go" ? V.plan : null, d = new Date(feed.priceAt + 8 * 3600000);
        S.lv = { at: ("0" + d.getUTCHours()).slice(-2) + ":" + ("0" + d.getUTCMinutes()).slice(-2), score: E.overall.score,
          verdict: { level: V.level, tag: (V.closed ? "休市中 · " : "") + V.tag, title: V.title, text: V.text },
          plan: P ? { side: P.side === "long" ? "做多" : "做空", stop: P.stop, target: P.tp1 } : null,
          watch: (V.lines || []).map(function (l) { return { price: l.price, text: l.text }; }),
          timeframes: ["W", "D", "4H", "1H", "15M"].map(function (tf) { var t = E.tfs[tf]; return !t || t.error ? { tf: tf, error: true } : { tf: tf, name: TFN[tf], trend: WAY[t.trend] || "不明" }; }) };
        paint();
      });
    }).catch(function () { S.lv = null; paint(); });                            // the file's answer, with its age, as before
  }
  // With assets/gold-live.js on the page the price is live (PAXG ticks calibrated on spot minutes); the summary
  // around it is repainted at most every 10 seconds.
  var lastPaint = 0;
  function fromGoldLive(p) {
    S.live = p.price;
    [].forEach.call(document.querySelectorAll(".js-live-price"), function (e) { e.textContent = "$" + fmt(p.price, 0); });
    var t = new Date().toLocaleString(EN ? "en-GB" : "zh-CN", { timeZone: "Asia/Singapore", hour12: false });
    [].forEach.call(document.querySelectorAll(".js-live-time"), function (e) { e.textContent = t + " (SGT)" + (p.how === "spot" || p.how === "state" ? tr(" · 按现货校准", " · calibrated to spot") : p.how === "closed" ? tr(" · 休市", " · market closed") : ""); });
    if (Date.now() - lastPaint > 10000) { lastPaint = Date.now(); paint(); }
  }
  // Bitcoin tile: its answer from data/btc-state.json (scripts/update_btc.js), its price straight from Binance
  function btc() {
    get("data/btc-state.json").then(function (b) {
      if (!b || !b.verdict) return;
      SN.btc = b; paintSince();
      var at = Date.parse(String(b.updated).replace(" SGT", ":00+08:00").replace(" ", "T")), ageH = isFinite(at) ? (Date.now() - at) / 3600000 : 0;   // written by the same late job as gold's file
      if (($("hub-btc-price") || {}).textContent === "—" && typeof b.price === "number") set("hub-btc-price", "$" + fmt(b.price, 0));
      set("hub-btc-ans", (EN ? tagEn(b.verdict, b.timeframes || []) : b.verdict.tag) + (ageH >= 1 ? tr("（" + Math.round(ageH) + " 小时前）", " (" + Math.round(ageH) + " h ago)") : ""));
    }).catch(function () {});
    fetch("https://data-api.binance.vision/api/v3/ticker/price?symbol=BTCUSDT", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (d) {
      var p = d && parseFloat(d.price); if (isFinite(p) && p > 0) set("hub-btc-price", "$" + fmt(p, 0));
    }).catch(function () {});
  }
  // ---------- since your last visit ----------
  // The owner took up the proposal on 2026-11-15. A returning visitor (this page last seen over 15 minutes ago,
  // localStorage "hub.seen") gets one card under the title: whether gold's answer changed and the price then and now,
  // the bigger timeframes' turns (and how many 15-minute ones), the paper trades opened or closed, Bitcoin's answer, and
  // how many headlines are new, all from the data files' own times. index.html shows the card's frame before the page
  // is drawn, so nothing moves when it fills. The visit is written down when the page is left, after a minute on it,
  // or when the card is closed.
  var SEEN = "hub.seen", seen0 = null, SN = { sig: null, btc: null, news: null };
  try { seen0 = JSON.parse(localStorage.getItem(SEEN)); } catch (e) {}
  function bareTag(t) { return String(t || "").replace("休市中 · ", "").replace("仅观察 · ", ""); }
  function fakeTfs(d) { var w = d > 0 ? "向上" : d < 0 ? "向下" : "不明"; return [{ trend: w }, { trend: w }, { trend: w }]; }
  function goldNow() {
    var st = S.state; if (!st) return null;
    var v = (S.lv ? S.lv.verdict : st.verdict) || {}, tfs = ((S.lv ? S.lv.timeframes : st.timeframes) || []).filter(function (t) { return !t.error; });
    return { v: v, tfs: tfs, px: S.live !== null && st.marketOpen ? S.live : st.price };
  }
  function saveSeen() {
    var g = goldNow(), b = SN.btc; if (!g) return;
    try { localStorage.setItem(SEEN, JSON.stringify({ at: Date.now(), gTag: bareTag(g.v.tag), gLevel: g.v.level, gDir: bigDir(g.tfs), gPx: g.px,
      bTag: b && b.verdict ? bareTag(b.verdict.tag) : null, bLevel: b && b.verdict ? b.verdict.level : null, bDir: b ? bigDir(b.timeframes || []) : 0, bPx: b ? b.price : null })); } catch (e) {}
  }
  function sinceWhen(ms) {
    var d = new Date(ms + 8 * 3600000), n = new Date(Date.now() + 8 * 3600000), hm = ("0" + d.getUTCHours()).slice(-2) + ":" + ("0" + d.getUTCMinutes()).slice(-2);
    return d.getUTCDate() === n.getUTCDate() && d.getUTCMonth() === n.getUTCMonth() ? hm : (d.getUTCMonth() + 1) + "/" + d.getUTCDate() + " " + hm;
  }
  function paintSince() {
    var box = $("hub-since"); if (!box || box.hidden || !seen0 || !S.state || !SN.sig) return;
    var at = seen0.at, g = goldNow(), lines = [], pct = function (a, b) { return sgn((b - a) / a * 100, 2) + "%"; };
    set("sn-t", (EN ? "Since your last visit · " : "自你上次来过 · ") + sinceWhen(at) + (EN ? " (" + left(Date.now() - at) + " ago)" : "（" + left(Date.now() - at) + "前）"));
    // gold's answer and price
    var nowTag = EN ? tagEn(g.v, g.tfs) : g.v.tag, oldTag = EN ? tagEn({ level: seen0.gLevel, tag: seen0.gTag }, fakeTfs(seen0.gDir)) : seen0.gTag, same = bareTag(g.v.tag) === seen0.gTag;
    var px = typeof seen0.gPx === "number" && typeof g.px === "number" ? (EN ? " Price " : "金价 ") + fmt(seen0.gPx) + " → " + fmt(g.px) + (EN ? " (" : "（") + sgn(g.px - seen0.gPx) + (EN ? ", " : "，") + pct(seen0.gPx, g.px) + (EN ? ")." : "）。") : "";
    lines.push([same ? "" : "chg", same ? (EN ? "Gold's answer is the same: " + nowTag + "." : "黄金结论没变：" + nowTag + "。") : (EN ? "Gold's answer changed: " + oldTag + " → " + nowTag + "." : "黄金结论变了：" + oldTag + " → " + nowTag + "。"), px]);
    // the trends, from the paper-record file's list of turns
    var ch = (SN.sig.changes || []).filter(function (c) { return c.ms > at; }), big = ch.filter(function (c) { return c.tf !== "15M"; }).reverse(), n15 = ch.length - big.length;
    var turn = function (c) { return (EN ? I.tfName(TFN[c.tf]) + (c.to === "bullish" ? " turned up" : c.to === "bearish" ? " turned down" : " became unclear") : TFN[c.tf] + (c.to === "bullish" ? "转多" : c.to === "bearish" ? "转空" : "变得不明")) + (EN ? " (" : "（") + sinceWhen(c.ms) + (EN ? ")" : "）"); };
    lines.push([big.length ? "chg" : "", (EN ? "Trends: " : "趋势：") + (big.length ? big.slice(0, 3).map(turn).join(EN ? ", " : "、") + (big.length > 3 ? (EN ? " and " + (big.length - 3) + " more" : " 等 " + big.length + " 次") : "") : tr("大周期都没变", "no change on the bigger timeframes")) + (n15 ? (EN ? "; the 15-minute turned " + n15 + (n15 > 1 ? " times" : " time") : "；15 分钟变了 " + n15 + " 次") : "") + tr("。", "."), ""]);
    // the paper record
    var sg = SN.sig.signals || [], opened = sg.filter(function (s) { return s.ms > at && s.status !== "skipped"; }), closed = sg.filter(function (s) { return s.exitMs > at; });
    var side = function (s) { return EN ? (s.side === "做空" ? "short" : "long") : s.side; };
    if (opened.length || closed.length) lines.push(["chg", (EN ? "Paper record: " : "纸面记录：") + opened.map(function (s) { return EN ? "new " + side(s) + " at " + fmt(s.entry) : "新开" + side(s) + " " + fmt(s.entry); }).concat(closed.map(function (s) {
      return "#" + s.id + (s.status === "target" ? tr(" 到目标 ", " hit its target ") : s.status === "stop" ? tr(" 止损 ", " stopped out ") : tr(" 平仓 ", " closed ")) + (typeof s.R === "number" ? sgn(s.R, 2) + "R" : "");
    })).join(EN ? "; " : "；") + tr("。", "."), ""]);
    // Bitcoin
    var b = SN.btc;
    if (b && b.verdict && seen0.bTag) {
      var bSame = bareTag(b.verdict.tag) === seen0.bTag, bNow = EN ? tagEn(b.verdict, b.timeframes || []) : b.verdict.tag, bOld = EN ? tagEn({ level: seen0.bLevel, tag: seen0.bTag }, fakeTfs(seen0.bDir)) : seen0.bTag;
      var bp = typeof seen0.bPx === "number" && typeof b.price === "number" ? (EN ? " " : "") + fmt(seen0.bPx, 0) + " → " + fmt(b.price, 0) + (EN ? " (" : "（") + pct(seen0.bPx, b.price) + (EN ? ")." : "）。") : "";
      lines.push([bSame ? "" : "chg", bSame ? (EN ? "Bitcoin's answer is the same (watch only)." : "比特币结论没变（仅观察）。") : (EN ? "Bitcoin's answer changed: " + bOld + " → " + bNow + "." : "比特币结论变了：" + bOld + " → " + bNow + "。"), bp]);
    }
    // the alerts this device was sent in between
    var al = window.AlertKit ? AlertKit.list().filter(function (r) { return r.at > at; }) : [];
    if (al.length) lines.push(["chg", (EN ? al.length + " alert" + (al.length > 1 ? "s" : "") + ", latest: " : "提醒 " + al.length + " 条，最近一条：") + al[0].title + tr("。", "."), "", "#hub-al"]);
    // headlines
    var nn = SN.news && SN.news.items ? SN.news.items.filter(function (i) { return i.ms > at; }).length : 0;
    if (nn) lines.push(["", EN ? nn + " new headline" + (nn > 1 ? "s" : "") + " on gold." : "黄金新头条 " + nn + " 条。", "", "report.html#read-news"]);
    var ul = $("sn-list"); while (ul.firstChild) ul.removeChild(ul.firstChild);
    lines.forEach(function (l) {
      var li = el("li", l[0]); li.appendChild(el("span", "", l[1])); if (l[2]) li.appendChild(el("span", "sn-px", l[2]));
      if (l[3]) { var a = el("a", "", tr(" 去看 →", " Read →")); a.href = l[3]; li.appendChild(a); }
      ul.appendChild(li);
    });
  }
  function startSince() {
    var box = $("hub-since");
    if (box && !box.hidden && seen0) {
      getOnce("data/xau-signals.json").then(function (d) { SN.sig = d || { changes: [], signals: [] }; paintSince(); });
      get("data/news.json").then(function (d) { SN.news = d; paintSince(); });
      var x = $("sn-x"); if (x) x.addEventListener("click", function () { saveSeen(); box.hidden = true; });
    }
    window.addEventListener("pagehide", saveSeen);
    document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") saveSeen(); });
    setTimeout(function () { if (document.visibilityState === "visible") saveSeen(); }, 60000);
  }
  // ---------- 提醒 · this device ----------
  // The market pages check for alerts themselves while they are open (assets/alert-kit.js), and each says every minute
  // that it is open and checking. This card shows which are, and the latest alerts of all three markets with the
  // picture that went with each, from this browser's own record (owner, 2026-11-18: alerts "clear for user", and the
  // whole system live).
  function paintAlerts() { if (window.AlertKit && AlertKit.status) AlertKit.status($("hub-al-st")); }
  // every market's alerts behind one button, in the same popup the market pages use (owner, 2026-11-18: "one button for
  // user to click and view")
  var ALPOP = null;
  function paintAlBtn() {
    var all = AlertKit.list(), n = AlertKit.unread ? AlertKit.unread() : 0, b = $("hub-al-n"), last = $("hub-al-last");
    if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : String(n); }
    if (last) last.textContent = all.length ? (EN ? all.length + " kept · latest " : "共 " + all.length + " 条 · 最近 ") + sinceWhen(all[0].at) + " " + all[0].title : tr("还没有提醒", "No alerts yet");
    if (ALPOP) ALPOP.badge("log", n);
  }
  function startAlerts() {
    if (!window.AlertKit || !$("hub-al")) return;
    paintAlerts(); setInterval(paintAlerts, 30000);
    window.addEventListener("storage", function (e) { if (e.key === "alerts.watch") paintAlerts(); });
    var log = el("div", "al-log");
    ALPOP = AlertKit.popup({ id: "hub-al-dlg", title: tr("🗂 提醒记录 · 这台设备", "🗂 Alert record · this device"), sub: tr("黄金 · 比特币 · 外汇", "Gold · Bitcoin · Forex"), markets: ["xau", "btc", "fx"], tabs: [{ id: "log", label: tr("提醒记录", "Record"), el: log }] });
    AlertKit.view(log, { limit: 30, others: true, noClear: true, empty: tr("还没有提醒。打开黄金、比特币或外汇页并开启提醒后，每条提醒都会记在这里，带上那一刻的图。", "No alerts yet. With the gold, Bitcoin or forex page open and its alerts on, each alert is kept here with its chart at that moment.") });
    $("hub-al-open").addEventListener("click", function () { ALPOP.open("log"); });
    AlertKit.onOpen(function () { ALPOP.open("log"); });
    AlertKit.onChange(paintAlBtn); paintAlBtn();
    window.AlertPopup = { open: function () { ALPOP.open("log"); }, state: function () { return { n: AlertKit.unread() }; } };   // the navbar's 🔔 (assets/site.js)
  }
  function start() {
    startSince(); startAlerts();
    btc(); setInterval(btc, 60000);
    loadFiles().then(function () { if (window.GoldLive) GoldLive.on(fromGoldLive); else { livePrice(); setInterval(livePrice, 60000); } liveVerdict(); });
    setInterval(loadFiles, 15 * 60000);
    // again after each 15-minute close (plus a minute for the feed), as the gold page asks
    (function next() { var q = 900000, w = q - Date.now() % q + 60000; setTimeout(function () { liveVerdict(); next(); }, w); })();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();

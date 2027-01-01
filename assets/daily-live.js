// daily.html in the browser: the written analysis is from the 10:10 SGT refresh, the market keeps moving. This keeps
// the text honest without touching it:
// - "写完之后" note: when the text was written and at what price, how far price has moved since, which of the page's
//   own levels it has crossed, which timeframes have turned (server data, data/xau-state.json) and whether the rule's
//   answer is still the one the text gives.
// - S/R table: distance to each level from the live price, levels crossed since writing marked, the current-price row
//   moved to where price is now. Multi-timeframe table: what each timeframe is now, when it differs from the text.
// - Page furniture: section links, folding cards (remembered per browser), long header lines clamped, the
//   TradingView chart loaded only when opened.
// Prices come from assets/gold-bar.js ("goldbar:update" events; it also fills the header price), so the page makes no requests of its own.
(function () {
  "use strict";
  var EN = window.LANG === "en", tx = function (zh, en) { return EN ? en : zh; }, I = window.I18N || { level: function (x) { return x; }, tfName: function (x) { return x; } };
  // verdict tags as the brief and the server write them, in English
  function tagEn(t) { return !EN ? t : String(t || "").replace("休市中 · ", "Market closed · ").replace("仅观察 · ", "Watch only · ").replace("可以顺势做空", "Go short with the trend").replace("可以顺势做多", "Go long with the trend")
    .replace("等小周期转多", "Waiting for the small timeframes to turn up").replace("等小周期转空", "Waiting for the small timeframes to turn down").replace(/回调中 · 大方向向上/, "Pullback · big trend up").replace(/反弹中 · 大方向向下/, "Bounce · big trend down").replace("先观望", "Wait"); }
  function trendEn(t) { return !EN ? t : t === "向上" ? "up" : t === "向下" ? "down" : t; }
  var css = "#since-note{min-width:0}" +
    ".since{background:var(--bg2,#0D1828);border:1px solid var(--border,#1D3048);border-left:3px solid var(--gold,#F0B93A);border-radius:6px;padding:14px 18px}" +
    ".since .hd{font-size:13.5px;color:var(--white,#EEF4FB);line-height:1.6}" +
    ".since .hd b{font-family:'Saira','Noto Sans SC',sans-serif;font-weight:600}" +
    ".since ul{list-style:none;margin:8px 0 0;padding:0}" +
    ".since li{position:relative;padding:5px 0 5px 18px;font-size:13px;line-height:1.65;color:var(--text,#B7C6D8);border-top:1px solid rgba(255,255,255,.05)}" +
    ".since li::before{content:'›';position:absolute;left:4px;top:4px;color:var(--gold,#F0B93A);font-weight:700}" +
    ".since li.hot{color:var(--white,#EEF4FB)} .since li.hot::before{content:'!';color:var(--bear,#FF6F80)}" +
    ".since .ft{font-size:11.5px;color:var(--dim,#8499B3);margin-top:8px}" +
    ".since .up,.lv-tag.up,.tf-now.up{color:var(--bull,#2FE0A2)} .since .dn,.lv-tag.dn,.tf-now.dn{color:var(--bear,#FF6F80)}" +
    ".lv-tag{display:inline-block;font:600 10.5px/1 'Inter','Noto Sans SC',sans-serif;padding:3px 7px;border-radius:3px;margin-left:6px;vertical-align:1px;background:rgba(255,255,255,.06)}" +
    ".lv-tag.dn{background:rgba(255,111,128,.13)} .lv-tag.up{background:rgba(47,224,162,.13)} .lv-tag.near{color:var(--gold-lt,#FFD06A);background:rgba(240,185,58,.12)}" +
    ".lvl-table tr.lv-now td{background:rgba(240,185,58,.09)} .lvl-table tr.lv-now .lvl-price{color:var(--gold-lt,#FFD06A)}" +
    ".lvl-table tr.lv-crossed .lvl-price{opacity:.75}" +
    ".tf-now{display:block;font:600 11px/1.4 'Inter','Noto Sans SC',sans-serif;margin-top:6px;white-space:nowrap}" +
    ".tf-now.same{color:var(--dim,#8499B3);font-weight:500}" +
    ".tf-table tr.tf-turned td{background:rgba(255,111,128,.06)}" +
    "@media(max-width:760px){.lvl-table tr.lv-now{background:rgba(240,185,58,.09);border-radius:4px}.tf-table tr.tf-turned{background:rgba(255,111,128,.06);border-radius:4px}" +
    ".lvl-table tr.lv-now td,.tf-table tr.tf-turned td{background:none}.biasbar.short .badge:not(.biaslabel + .badge){display:none}}" +
    ".bias-more{grid-column:1/-1;justify-self:start;background:none;border:0;color:var(--gold-lt,#FFD06A);font:600 12px/1 'Inter','Noto Sans SC',sans-serif;cursor:pointer;padding:2px 0}" +
    "@media(min-width:761px){.bias-more{display:none}}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);

  function num(v) { return typeof v === "number" && isFinite(v) ? v : null; }
  function fmt(v, d) { d = d === undefined ? 1 : d; return v.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function money(s) { var m = String(s || "").replace(/,/g, "").match(/\d+(?:\.\d+)?/g); if (!m) return null; var a = m.map(Number); return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  function sgtParts(ms) { var d = new Date(ms + 8 * 3600000); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), hh: ("0" + d.getUTCHours()).slice(-2), mm: ("0" + d.getUTCMinutes()).slice(-2) }; }
  function stamp(ms) { var p = sgtParts(ms); return p.m + "/" + p.d + " " + p.hh + ":" + p.mm; }
  function parseSgt(s) { var m = String(s || "").match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 8, +m[5]) : null; }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || "null"); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  // ── what the text says ──────────────────────────────────────────────────────────────────────────────────────────
  var W = { price: null, ms: null, verdict: null, rows: [], tfs: [] };
  (function readText() {
    var hd = document.querySelector("header .hdate"), t = hd ? hd.textContent : "";
    var dm = t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/), tm = t.match(/(\d{1,2}):(\d{2})\s*SGT/);
    if (!dm || !tm) { var dc = document.querySelector(".disclaimer"); t = dc ? dc.textContent : ""; dm = t.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/); tm = t.match(/(\d{1,2}):(\d{2})\s*SGT/); }
    if (dm && tm) W.ms = Date.UTC(+dm[1], +dm[2] - 1, +dm[3], +tm[1] - 8, +tm[2]);
    var vb = document.querySelector(".biaslabel + .badge"), vm = vb && vb.textContent.match(/结论[：:]\s*([^—\-，。；,;（(\s]+)/);
    if (vm) W.verdict = vm[1];
    [].forEach.call(document.querySelectorAll(".lvl-table tbody tr"), function (tr) {
      var tag = tr.querySelector(".lvl-type"), pc = tr.querySelector(".lvl-price"), dc = tr.querySelector(".dist-tag"), cells = tr.children;
      if (!tag || !pc) return;
      var lv = money(pc.textContent); if (lv === null) return;
      var cur = /\bP\b/.test(tag.className);
      if (cur) W.price = lv;
      W.rows.push({ tr: tr, name: tag.textContent.trim(), level: lv, cur: cur, dist: dc, priceCell: pc, why: cells[cells.length - 1], why0: cells[cells.length - 1] ? cells[cells.length - 1].textContent : "" });
    });
    [].forEach.call(document.querySelectorAll(".tf-table tbody tr"), function (tr) {
      var n = tr.querySelector(".tf"), sg = tr.querySelector(".sig");
      if (n && sg) W.tfs.push({ tr: tr, key: n.textContent.replace(/\s+/g, ""), trend: /向上/.test(sg.textContent) ? "向上" : /向下/.test(sg.textContent) ? "向下" : "", cell: sg.parentNode });
    });
  })();
  var sorted = W.rows.filter(function (r) { return !r.cur; }).every(function (r, i, a) { return i === 0 || a[i - 1].level >= r.level; });

  // ── live marks ──────────────────────────────────────────────────────────────────────────────────────────────────
  function markLevels(L) {
    var others = W.rows.filter(function (r) { return !r.cur; });
    var above = others.filter(function (r) { return r.level > L; }).sort(function (a, b) { return a.level - b.level; })[0];
    var below = others.filter(function (r) { return r.level <= L; }).sort(function (a, b) { return b.level - a.level; })[0];
    others.forEach(function (r) {
      var d = r.level - L, crossed = W.price !== null && (r.level - W.price) * d < 0;
      r.tr.classList.toggle("lv-crossed", crossed);
      if (!r.dist) return;
      r.dist.textContent = (d >= 0 ? "+$" : "−$") + fmt(Math.abs(d));
      if (crossed) r.dist.appendChild(el("span", "lv-tag " + (d > 0 ? "dn" : "up"), d > 0 ? tx("已跌破", "broken below") : tx("已突破", "broken above")));
      if (r === above) r.dist.appendChild(el("span", "lv-tag near", tx("最近压力", "nearest resistance")));
      if (r === below) r.dist.appendChild(el("span", "lv-tag near", tx("最近支撑", "nearest support")));
    });
    var cur = W.rows.filter(function (r) { return r.cur; })[0];
    if (!cur) return;
    cur.tr.classList.add("lv-now");
    cur.priceCell.textContent = "$" + fmt(L);
    if (cur.dist) cur.dist.textContent = tx("实时", "live");
    if (cur.why) cur.why.textContent = EN ? "Price now (live, every 30 s) · when written $" + fmt(W.price) + (W.ms ? " (" + stamp(W.ms) + " SGT)" : "") : "现价（实时，每 30 秒）· 写稿时 $" + fmt(W.price) + (W.ms ? "（" + stamp(W.ms) + " SGT）" : "");
    if (sorted) {   // put the current-price row where price is now
      var tb = cur.tr.parentNode, next = others.filter(function (r) { return r.level < L; })[0];
      tb.insertBefore(cur.tr, next ? next.tr : null);
    }
  }
  function markTimeframes(state, fresh) {
    var out = [];
    W.tfs.forEach(function (w) {
      var old = w.cell.querySelector(".tf-now"); if (old) old.remove();
      w.tr.classList.remove("tf-turned");
      if (!fresh) return;
      var s = (state.timeframes || []).filter(function (t) { return String(t.name || t.tf).replace(/\s+/g, "") === w.key; })[0];
      if (!s || !s.trend) return;
      var since = parseSgt(s.since), turned = w.trend && s.trend !== w.trend;
      var tag = el("span", "tf-now " + (turned ? (s.trend === "向上" ? "up" : "dn") : "same"), turned ? (EN ? "now " + trendEn(s.trend) + (since ? " · since " + stamp(since) : "") : "现在" + s.trend + (since ? " · " + stamp(since) + " 起" : "")) : (EN ? "still " + trendEn(s.trend) : "现在仍" + s.trend));
      w.cell.appendChild(tag);
      if (turned) { w.tr.classList.add("tf-turned"); out.push(EN ? I.tfName(w.key) + ": the text says " + trendEn(w.trend) + ", now " + trendEn(s.trend) + (since ? " (since " + stamp(since) + " SGT)" : "") : w.key.replace(/(\d)(小时|分钟)/, "$1 $2") + "：文中写" + w.trend + "，现在" + s.trend + (since ? "（" + stamp(since) + " SGT 起）" : "")); }
    });
    return out;
  }
  function note(state, L, isLive) {
    var host = document.getElementById("since-note"); if (!host || W.price === null) return;
    var upd = parseSgt(state && state.updated), fresh = upd !== null && W.ms !== null && upd > W.ms + 20 * 60000;
    var turned = markTimeframes(state || {}, fresh);
    var d = L - W.price, pct = d / W.price * 100, now = Date.now();
    var crossed = W.rows.filter(function (r) { return !r.cur && (r.level - W.price) * (r.level - L) < 0; })
      .sort(function (a, b) { return d < 0 ? b.level - a.level : a.level - b.level; });
    var box = el("div", "since"), hd = el("div", "hd");
    hd.appendChild(document.createTextNode(EN ? "The text below (in Chinese) was written " + (W.ms ? stamp(W.ms) + " SGT" : "this morning") + ", at " : "下面的文字写于 " + (W.ms ? stamp(W.ms) + " SGT" : "今早") + "，当时 "));
    hd.appendChild(el("b", null, "$" + fmt(W.price)));
    hd.appendChild(document.createTextNode(tx("。现在 ", ". Now ")));
    hd.appendChild(el("b", null, "$" + fmt(L)));
    hd.appendChild(document.createTextNode(tx("，", ", ")));
    hd.appendChild(el("b", d >= 0 ? "up" : "dn", (d >= 0 ? "▲ +$" : "▼ −$") + fmt(Math.abs(d)) + tx("（", " (") + (d >= 0 ? "+" : "−") + fmt(Math.abs(pct), 2) + tx("%）", "%)")));
    if (W.ms && now - W.ms > 26 * 3600000) hd.appendChild(el("b", "dn", EN ? " · the text is " + Math.floor((now - W.ms) / 86400000) + " days old" : " · 文字已是 " + Math.floor((now - W.ms) / 86400000) + " 天前写的"));
    box.appendChild(hd);
    var ul = el("ul");
    function li(text, hot) { var x = el("li", hot ? "hot" : null, text); ul.appendChild(x); }
    var sv = state && state.verdict && state.verdict.tag;
    // the same answer with "休市中 · " in front (the market shut since the text was written) is not a changed answer
    var bare = function (t) { return String(t || "").replace(/^(?:休市中|仅观察)\s*·\s*/, "").replace(/\s+/g, ""); };
    if (sv && W.verdict) {
      if (bare(sv) !== bare(W.verdict)) li(EN ? "The rule's answer has changed: the text says «" + tagEn(W.verdict) + "», the server worked out «" + tagEn(sv) + "» at " + String(state.updated).slice(11, 16) + ". Go by the live bar above and the gold page." : "规则的结论变了：文中写「" + W.verdict + "」，服务器 " + String(state.updated).slice(11, 16) + " 算出来是「" + sv + "」。以上面的实时栏和 4H 报告为准。", true);
      else li(EN ? "The rule's answer is the same: still «" + tagEn(sv) + "» (server data at " + String(state.updated).slice(11, 16) + ")." : "规则的结论没变：仍是「" + sv + "」（服务器 " + String(state.updated).slice(11, 16) + " 的数据）。");
    }
    if (crossed.length) li(EN ? "Since then price has broken " + (d < 0 ? "below " : "above ") + "the text's " + crossed.map(function (r) { return I.level(r.name) + " $" + fmt(r.level); }).join(", ") + (d < 0 ? ": these levels are now above the price, as resistance." : ": these levels are now below the price, as support.") : "之后" + (d < 0 ? "跌破" : "突破") + "了文中的 " + crossed.map(function (r) { return r.name + " $" + fmt(r.level); }).join("、") + (d < 0 ? "：这些价位现在在现价上方，变成压力。" : "：这些价位现在在现价下方，变成支撑。"), true);
    turned.forEach(function (t) { li(t, true); });
    var w = state && (state.watch || [])[0];
    if (w && num(w.price) !== null) {
      var below = /跌破/.test(w.text), through = below ? L < w.price : L > w.price;
      var wm = /^(周线|日线|4\s*小时|1\s*小时|15\s*分钟)/.exec(w.text || ""), wEn = "a " + (wm ? I.tfName(wm[1]).toLowerCase() : "candle") + " close " + (below ? "below" : "above") + " it changes the answer";
      li(EN ? (through ? "The price is already " + (below ? "below" : "above") + " the key level $" + fmt(w.price) + ", but the close decides: " : "Key level $" + fmt(w.price) + " ($" + fmt(Math.abs(L - w.price)) + " from the price): ") + wEn + "." : (through ? "现价已经" + (below ? "低于" : "高于") + "关键价 $" + fmt(w.price) + "，但要看收盘：" : "关键价 $" + fmt(w.price) + "（离现价 $" + fmt(Math.abs(L - w.price)) + "）：") + w.text + "。", through);
    }
    if (!crossed.length && !turned.length && Math.abs(d) < 15) li(tx("价格变化不大，文中的价位和场景仍然适用。", "Price has not moved much; the text's levels and scenarios still apply."));
    box.appendChild(ul);
    box.appendChild(el("div", "ft", EN ? "The level table's distances and «broken» marks follow the live price; the timeframe table's «now» comes from the server's data of " + (state && state.updated ? String(state.updated).slice(5) : "") + "." + (isLive ? "" : " (The live price cannot be read right now; using the server price.)") : "价位表的距离和“已跌破 / 已突破”按实时价格标注；周期表的“现在”来自服务器 " + (state && state.updated ? String(state.updated).slice(5) : "") + " 的数据。" + (isLive ? "" : "（实时价格暂时读不到，用的是服务器价格）")));
    host.innerHTML = ""; host.appendChild(box);
  }
  document.addEventListener("goldbar:update", function (e) {
    var dt = e.detail || {}, L = num(dt.price); if (L === null) return;
    if (W.price !== null) { markLevels(L); note(dt.state, L, dt.live); }
  });

  // ── page furniture ──────────────────────────────────────────────────────────────────────────────────────────────
  var nav = document.querySelector(".navbar");
  function navH() { document.documentElement.style.setProperty("--navh", (nav ? nav.offsetHeight : 0) + "px"); }
  navH(); window.addEventListener("resize", navH);

  // long header lines: three lines, then "展开"
  [].forEach.call(document.querySelectorAll("header .hdate, header .hprice-chg"), function (x) {
    x.classList.add("clamp");
    if (x.scrollHeight <= x.clientHeight + 4) { x.classList.remove("clamp"); return; }
    var b = el("button", "more-btn", tx("展开全文 ▾", "Show all ▾"));
    b.addEventListener("click", function () { var open = x.classList.toggle("clamp"); b.textContent = open ? tx("展开全文 ▾", "Show all ▾") : tx("收起 ▴", "Show less ▴"); });
    x.parentNode.insertBefore(b, x.nextSibling);
  });

  // bias bar on a phone: the written conclusion only, the per-timeframe lines on request
  var bias = document.querySelector(".biasbar"), extra = bias ? bias.querySelectorAll(".badge").length - 1 : 0;
  if (extra > 0) {
    bias.classList.add("short");
    var bmTxt = EN ? "Each timeframe's notes (" + extra + ") ▾" : "看各周期的文字说明（" + extra + " 条）▾";
    var bm = el("button", "bias-more", bmTxt); bm.type = "button";
    bm.addEventListener("click", function () { var s = bias.classList.toggle("short"); bm.textContent = s ? bmTxt : tx("收起 ▴", "Show less ▴"); });
    bias.appendChild(bm);
  }

  // snapshot cells: short figures big, long sentences across the row
  [].forEach.call(document.querySelectorAll(".snap-cell"), function (c) {
    var v = c.querySelector(".snap-val"), n = v ? v.textContent.trim().length : 0;
    if (v && n <= 14) v.classList.add("num");
    if (n > 150) c.classList.add("wide");
  });

  // TradingView only when the chart is opened
  function loadChart(card) {
    var host = card && card.querySelector(".tv-host"); if (!host || host.dataset.loaded) return;
    host.dataset.loaded = "1";
    var box = el("div", "tradingview-widget-container"), inner = el("div", "tradingview-widget-container__widget");
    box.style.height = "100%"; inner.style.height = "100%"; box.appendChild(inner);
    var sc = document.createElement("script"); sc.src = "https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js"; sc.async = true;
    sc.textContent = JSON.stringify({ autosize: true, symbol: host.dataset.symbol || "OANDA:XAUUSD", interval: host.dataset.interval || "60", timezone: "Asia/Singapore", theme: "dark", style: "1", locale: "en", backgroundColor: "#0D1828", hide_side_toolbar: false, allow_symbol_change: true, support_host: "https://www.tradingview.com" });
    box.appendChild(sc); host.appendChild(box);
  }

  // folding cards: data-fold="open|closed" is the default, the visitor's choice is remembered
  var folds = store("daily.fold") || {};
  function setFold(card, closed, save) {
    card.classList.toggle("folded", closed);
    var b = card.querySelector(".fold-btn"); if (b) { b.textContent = closed ? tx("展开 ▾", "Open ▾") : tx("收起 ▴", "Fold ▴"); b.setAttribute("aria-expanded", String(!closed)); }
    if (!closed) loadChart(card);
    if (save) { folds[card.id] = closed; store("daily.fold", folds); }
  }
  [].forEach.call(document.querySelectorAll(".card[data-fold]"), function (card) {
    var eb = card.querySelector(".card-eyebrow"); if (!eb || !card.id) return;
    var b = el("button", "fold-btn"); b.type = "button"; eb.appendChild(b);
    var toggle = function (ev) { if (ev.target.closest("a")) return; setFold(card, !card.classList.contains("folded"), true); };
    eb.addEventListener("click", toggle);
    var h2 = card.querySelector(":scope > h2"); if (h2) h2.addEventListener("click", toggle);
    setFold(card, typeof folds[card.id] === "boolean" ? folds[card.id] : card.getAttribute("data-fold") === "closed", false);
  });

  // section links: open a folded card when jumped to, light up the section in view
  var links = [].slice.call(document.querySelectorAll(".secnav a[href^='#']"));
  links.forEach(function (a) {
    a.addEventListener("click", function () { var t = document.querySelector(a.getAttribute("href")); if (t && t.classList.contains("folded")) setFold(t, false, true); });
  });
  if ("IntersectionObserver" in window && links.length) {
    var byId = {}; links.forEach(function (a) { byId[a.getAttribute("href").slice(1)] = a; });
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting || !byId[e.target.id]) return;
        links.forEach(function (a) { a.classList.remove("on"); });
        var a = byId[e.target.id]; a.classList.add("on");
        var bar = a.parentNode; if (bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: a.offsetLeft - 16, behavior: "smooth" });
      });
    }, { rootMargin: "-30% 0px -60% 0px" });
    Object.keys(byId).forEach(function (id) { var t = document.getElementById(id); if (t) io.observe(t); });
  }
})();

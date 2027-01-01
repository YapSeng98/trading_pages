// Headlines that keep coming in between the daily refreshes: data/news.json, collected by scripts/update_news.py
// every time the market job runs (every few hours). Original language, newest first, each linked to its source.
(function () {
  "use strict";
  var EN = window.LANG === "en", tx = function (zh, en) { return EN ? en : zh; };
  var host = document.getElementById("news-live"); if (!host) return;
  var css = ".nlive{background:var(--bg2,#0D1828);border:1px solid var(--border,#1D3048);border-radius:6px;overflow:hidden;margin-bottom:26px}" +
    ".nlive .hd{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:11.5px;color:var(--dim,#8499B3);padding:11px 16px;border-bottom:1px solid var(--border,#1D3048)}" +
    ".nlive a.it{display:grid;grid-template-columns:86px 104px minmax(0,1fr);gap:4px 12px;padding:10px 16px;border-bottom:1px solid var(--border,#1D3048);color:var(--text,#B7C6D8);text-decoration:none;font-size:13px;line-height:1.5}" +
    ".nlive a.it:last-child{border-bottom:0} .nlive a.it:hover{background:var(--bg3,#122136)}" +
    ".nlive .tm{font-family:'Saira','Noto Sans SC',sans-serif;font-size:11.5px;color:var(--dim,#8499B3);white-space:nowrap}" +
    ".nlive .src{font-size:11.5px;color:var(--gold-dk,#D9AE55);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}" +
    ".nlive .tt{color:var(--white,#EEF4FB)} .nlive .new{color:var(--gold-lt,#FFD06A);font-weight:700;margin-right:6px}" +
    "@media(max-width:640px){.nlive a.it{grid-template-columns:auto minmax(0,1fr)}.nlive .tt{grid-column:1/-1}}";
  var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  function ago(ms) { var m = Math.round((Date.now() - ms) / 60000); if (m < 60) return Math.max(1, m) + tx(" 分钟前", " min ago"); var h = Math.round(m / 60); return h < 48 ? h + tx(" 小时前", " h ago") : Math.round(h / 24) + tx(" 天前", " days ago"); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; }
  fetch("data/news.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(function (d) {
    var items = (d && d.items) || []; if (!items.length) return;
    host.appendChild(el("div", "sec-eyebrow", tx("实时头条 · 自动更新 · Live Headlines", "Live headlines · updated automatically")));
    var box = el("div", "nlive"), hd = el("div", "hd");
    hd.appendChild(el("span", null, tx("数据任务每次运行都会重新抓取（上次时间在右边），英文原文，点开看全文", "Fetched again on every run of the data job (last time on the right); original language; tap to read in full")));
    hd.appendChild(el("span", null, tx("上次抓取 ", "Last fetched ") + String(d.updated || "").slice(5)));
    box.appendChild(hd);
    items.slice(0, 12).forEach(function (x) {
      if (!/^https:\/\//.test(String(x.url || ""))) return;
      var a = el("a", "it"); a.href = x.url; a.target = "_blank"; a.rel = "noopener noreferrer";
      a.appendChild(el("span", "tm", ago(x.ms)));
      a.appendChild(el("span", "src", x.src || ""));
      var tt = el("span", "tt"); if (Date.now() - x.ms < 3 * 3600000) tt.appendChild(el("span", "new", tx("新", "new"))); tt.appendChild(document.createTextNode(x.t)); a.appendChild(tt);
      box.appendChild(a);
    });
    host.appendChild(box);
  }).catch(function () {});
})();

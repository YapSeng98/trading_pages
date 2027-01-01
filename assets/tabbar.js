/* The bar at the bottom on phones (2027-01-02, owner: "high tech like professional design, improve entire view"; agreed
   with ChatGPT): five places a thumb can reach, Home, Gold, Journal, Stocks and More. The links in the top bar were cut off
   at the screen's edge there; up to 860px wide they are hidden (assets/site.css) and this bar takes their place. More opens
   a sheet with the rest. It steps aside while something is being typed. Every page loads it, gold-signal.html too, so its
   styles are in here. Not inside the gold page's frames. */
(function () {
  "use strict";
  if (document.documentElement.classList.contains("embedded") || window.self !== window.top && /(daily|news|risk)\.html$/.test(location.pathname)) return;
  var here = location.pathname.split("/").pop() || "index.html", EN = window.LANG === "en" || here === "gold-signal.html";
  var I = {
    home: '<path d="M4 11.5 12 4l8 7.5"/><path d="M6 10v9.5h12V10"/>', gold: '<path d="M3 19h18l-2.2-5H5.2z"/><path d="M7 14l1.6-4h6.8l1.6 4"/><path d="M10 10l.8-3h2.4l.8 3"/>',
    day: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M16 2.5v4M8 2.5v4M3 10h18"/>', stk: '<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 6-6"/>', more: '<path d="M4 7h16M4 12h16M4 17h16"/>',
    btc: '<circle cx="12" cy="12" r="9"/><path d="M9.5 7.5v9M9.5 7.5h3.3a2.2 2.2 0 0 1 0 4.5H9.5M9.5 12h3.8a2.2 2.2 0 0 1 0 4.5H9.5"/>', fx: '<path d="M4 8h15l-3.5-3.5M20 16H5l3.5 3.5"/>',
    book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V2H6.5A2.5 2.5 0 0 0 4 4.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>', star: '<path d="M12 3l1.8 4.9 4.9 1.8-4.9 1.8L12 16.4l-1.8-4.9-4.9-1.8 4.9-1.8z"/>',
    sig: '<path d="M4 12h4l3-7 3 14 3-7h3"/>', news: '<path d="M4 5h13v14H6a2 2 0 0 1-2-2z"/><path d="M17 9h3v8a2 2 0 0 1-2 2M8 9h5M8 13h5"/>'
  };
  var MAIN = [["index.html", "首页", "Home", "home"], ["report.html", "黄金", "Gold", "gold"], ["journal.html", "盈亏", "Journal", "day"], ["stocks.html", "股票", "Stocks", "stk"]];
  var REST = [["gold-signal.html", "黄金简易版", "Gold, simple", "sig"], ["btc.html", "比特币", "Bitcoin", "btc"], ["forex.html", "外汇", "Forex", "fx"], ["report.html#read-news", "市场快讯", "Market news", "news"], ["strategy.html", "策略", "Strategy", "book"], ["potential.html", "潜力精选", "High Potential", "star"]];
  function el(t, at, kids) { var e = document.createElement(t), k; for (k in at) if (k === "text") e.textContent = at[k]; else if (k === "html") e.innerHTML = at[k]; else if (k.slice(0, 2) === "on") e.addEventListener(k.slice(2), at[k]); else e.setAttribute(k, at[k]); (kids || []).forEach(function (c) { e.appendChild(c); }); return e; }
  function icon(n) { return el("span", { class: "tb-i", "aria-hidden": "true", html: '<svg viewBox="0 0 24 24">' + I[n] + "</svg>" }); }
  function link(r) { var on = r[0] === here, a = { href: r[0], class: on ? "on" : "" }; if (on) a["aria-current"] = "page"; return el("a", a, [icon(r[3]), el("span", { text: EN ? r[2] : r[1] })]); }
  var css = ".tabbar,.tb-more{display:none}@media(max-width:860px){body{padding-bottom:calc(64px + env(safe-area-inset-bottom))!important}" +
    ".tabbar{position:fixed;left:0;right:0;bottom:0;z-index:54;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));background:#0A1422;border-top:1px solid #2A4362;padding:0 4px env(safe-area-inset-bottom);box-sizing:border-box;transition:transform .18s}" +
    "html.typing .tabbar{transform:translateY(110%)}" +
    ".tabbar>*{position:relative;display:grid;justify-items:center;align-content:center;gap:4px;min-height:60px;padding:0;border:0;border-radius:0;background:none!important;color:#93A8C4;font:500 12px/1 'Saira','Noto Sans SC',sans-serif;text-decoration:none;cursor:pointer;-webkit-tap-highlight-color:transparent}" +
    ".tabbar>.on{color:#fff}.tabbar>.on::before{content:'';position:absolute;top:-1px;left:22%;right:22%;height:3px;background:#F0B93A}.tabbar>.on .tb-i{color:#FFD06A}.tb-i{display:block;height:22px}.tb-i svg{display:block;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}" +
    ".tabbar>*:focus-visible,.tb-more a:focus-visible{outline:2px solid #7CC9FF;outline-offset:-3px}" +
    ".tb-more[open]{display:block}.tb-more{position:fixed;inset:auto 0 0 0;width:100%;max-width:none;margin:0;padding:18px 14px calc(18px + env(safe-area-inset-bottom));border:0;border-top:1px solid #2A4362;background:#0F1C2F;color:#B7C6D8;box-sizing:border-box}.tb-more::backdrop{background:rgba(4,9,17,.66)}" +
    ".tb-more .g{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.tb-more a{display:flex;align-items:center;gap:11px;min-height:54px;padding:0 14px;border:1px solid #1D3048;border-radius:4px;background:#122136;color:#EEF4FB;font:600 14px/1.25 'Saira','Noto Sans SC',sans-serif;text-decoration:none}.tb-more a .tb-i{color:#93A8C4}.tb-more a.on{border-color:#F0B93A}" +
    ".tb-more button{width:100%;min-height:46px;margin-top:10px;border:1px solid #2A4362;border-radius:4px;background:none;color:#B7C6D8;font:600 14px 'Saira','Noto Sans SC',sans-serif;cursor:pointer}" +
    ".to-top{bottom:calc(76px + env(safe-area-inset-bottom))!important}.fab{bottom:calc(78px + env(safe-area-inset-bottom))!important}.snd-chip{bottom:calc(74px + env(safe-area-inset-bottom))!important}.toast{bottom:calc(84px + env(safe-area-inset-bottom))!important}}";
  document.head.appendChild(el("style", { text: css }));
  var sheet = el("dialog", { class: "tb-more", "aria-label": EN ? "More pages" : "更多页面", onclick: function (ev) { if (ev.target === sheet || ev.target.closest("a")) sheet.close(); } }, [el("div", { class: "g" }, REST.map(link)), el("button", { type: "button", text: EN ? "Close" : "关闭", onclick: function () { sheet.close(); } })]);
  var inRest = REST.some(function (r) { return r[0] === here; });
  var more = el("button", { type: "button", class: inRest ? "on" : "", "aria-haspopup": "dialog", onclick: function () { if (sheet.showModal) sheet.showModal(); else location.href = "index.html"; } }, [icon("more"), el("span", { text: EN ? "More" : "更多" })]);
  document.body.appendChild(el("nav", { class: "tabbar", "aria-label": EN ? "Main pages" : "主要页面" }, MAIN.map(link).concat(more)));
  document.body.appendChild(sheet);
  var types = function (t) { return t && t.matches && t.matches("textarea,select,input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=range]):not([type=file])"); };
  document.addEventListener("focusin", function (ev) { document.documentElement.classList.toggle("typing", !!types(ev.target)); });
  document.addEventListener("focusout", function () { document.documentElement.classList.remove("typing"); });
})();

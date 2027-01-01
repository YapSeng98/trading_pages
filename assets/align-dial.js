/* The alignment dial (2027-01-01, owner: "entire design make it more high tech"). The site trades one rule: weekly, daily,
   4-hour, 1-hour and 15-minute must all point the same way. So the rule is drawn as what it is, a lock with five rings:
   each ring's bar stands at the top when that timeframe is up and at the bottom when it is down, and only when all five
   stand in one line is there a signal. The three outer rings are the big trend, the two inner ones the entry timing.
   The 60 marks round the edge are the 15-minute candle now forming, 15 seconds each: the answer is worked out again when
   they are full. It shows the answer the page already has; it works nothing out itself. Gold home page, gold, Bitcoin.
   AlignDial.mount(el) -> { set({ dirs: { W, D, "4H", "1H", "15M" } of 1 / -1 / 0, open: bool }) } */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg", EN = window.LANG === "en", TFS = ["W", "D", "4H", "1H", "15M"], R = { W: 133, D: 115, "4H": 97, "1H": 72, "15M": 48 };
  var NAME = EN ? { W: "Weekly", D: "Daily", "4H": "4-hour", "1H": "1-hour", "15M": "15-minute" } : { W: "周线", D: "日线", "4H": "4 小时", "1H": "1 小时", "15M": "15 分钟" };
  function s(tag, at, up) { var e = document.createElementNS(NS, tag), k; for (k in at) e.setAttribute(k, at[k]); if (up) up.appendChild(e); return e; }
  function arc(r, half) { var a = half * Math.PI / 180, x = r * Math.sin(a), y = -r * Math.cos(a); return "M" + (-x).toFixed(2) + " " + y.toFixed(2) + "A" + r + " " + r + " 0 0 1 " + x.toFixed(2) + " " + y.toFixed(2); }
  function mount(el) {
    var svg = s("svg", { viewBox: "-160 -160 320 320", class: "ad", role: "img" }), ticks = [], rings = {}, st = { dirs: {}, open: true }, i;
    for (i = 0; i < 60; i++) { var g = s("line", { x1: 0, y1: -149, x2: 0, y2: i % 15 ? -155 : -158, transform: "rotate(" + i * 6 + ")", class: "ad-t" }, svg); ticks.push(g); }
    var beam = s("g", { class: "ad-beam" }, svg); s("path", { d: "M" + arc(141, 30).slice(1) + "L" + (38 * 0.5).toFixed(1) + " " + (-38 * 0.866).toFixed(1) + "A38 38 0 0 0 " + (-38 * 0.5).toFixed(1) + " " + (-38 * 0.866).toFixed(1) + "Z" }, beam);
    TFS.forEach(function (tf) {
      s("circle", { r: R[tf], class: "ad-r" }, svg);
      var a = s("g", { class: "ad-a" }, svg); s("path", { d: arc(R[tf], 30) }, a); rings[tf] = a;
      var w = tf.length * 7 + 5; s("rect", { x: R[tf] - w / 2, y: -8, width: w, height: 16, class: "ad-k" }, svg);
      s("text", { x: R[tf], y: 4, class: "ad-l" }, svg).textContent = tf;
      s("title", {}, a).textContent = NAME[tf];
    });
    var n = s("text", { x: 0, y: 5, class: "ad-n" }, svg), m = s("text", { x: 0, y: 21, class: "ad-m" }, svg);
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(svg);
    function tick() {
      var on = st.open ? Math.floor((Date.now() % 900000) / 15000) + 1 : 0;
      ticks.forEach(function (t, j) { t.setAttribute("class", "ad-t" + (j < on ? " on" : "") + (j === on - 1 ? " hd" : "")); });
    }
    function set(o) {
      st = o; var d = TFS.map(function (tf) { return o.dirs[tf] || 0; }), up = d.filter(function (x) { return x > 0; }).length, dn = d.filter(function (x) { return x < 0; }).length, most = Math.max(up, dn), dir = up >= dn ? 1 : -1;
      TFS.forEach(function (tf) { var x = o.dirs[tf] || 0, g = rings[tf]; g.setAttribute("class", "ad-a " + (x > 0 ? "up" : x < 0 ? "dn" : "un")); g.style.transform = "rotate(" + (x > 0 ? 0 : x < 0 ? 180 : -90) + "deg)"; });
      var lock = most === 5; svg.setAttribute("class", "ad" + (lock ? " lock " + (dir > 0 ? "up" : "dn") : "") + (o.open ? "" : " shut"));
      beam.style.transform = "rotate(" + (dir > 0 ? 0 : 180) + "deg)";
      n.textContent = most ? most + "/5" : "–"; m.textContent = !most ? "" : dir > 0 ? (EN ? "up" : "向上") : (EN ? "down" : "向下");
      svg.setAttribute("aria-label", (EN ? "Alignment: " : "同向程度：") + TFS.map(function (tf, j) { return NAME[tf] + " " + (d[j] > 0 ? (EN ? "up" : "向上") : d[j] < 0 ? (EN ? "down" : "向下") : (EN ? "unclear" : "不明")); }).join(EN ? ", " : "，") + (EN ? ". " + most + " of 5 agree." : "。5 个里 " + most + " 个同向。"));
      tick();
    }
    setInterval(function () { if (!document.hidden) tick(); }, 5000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });
    return { set: set };
  }
  window.AlignDial = { mount: mount };
})();

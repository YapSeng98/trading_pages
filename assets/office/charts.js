/* Investment Office v2 · chart drawers on a 2D canvas. One set of functions feeds the 3D walls AND the panel on a phone.
   Rules followed (dataviz skill): one axis per chart (two series are indexed to 100, never two scales); text in text colours,
   colour only on the marks; up/down always with a second cue (arrow, sign, hollow/filled candles): #34d399 / #f87171 are
   the AI Office's tokens and sit at dE 6.5 for red-green colour blindness, so colour is never the only signal.
   Allocation is ONE hue stepped light to dark with a label on each part. Sample series are seeded, so they never change. */
(function () {
  'use strict';
  var INK = '#F1FAFF', DIM = '#9CC3DC', HOL = '#7DD3FC', UP = '#34D399', DN = '#F87171', GRID = 'rgba(125,211,252,.16)', FONT = '"Inter",-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"PingFang SC","Noto Sans SC",sans-serif';
  function F(c, px, w) { c.font = (w || 600) + ' ' + px + 'px ' + FONT; }
  function rnd(seed) { var s = seed % 2147483647 || 7; return function () { s = s * 16807 % 2147483647; return s / 2147483647; }; }
  function hash(str) { var h = 7; for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 2147483647; return h; }
  // n daily candles that end exactly at `last`, with the day before closing at `prev` (so the chart agrees with the table).
  function series(key, last, prev, n) {
    var r = rnd(hash(key)), c = [last, prev], i, out = [];
    for (i = 2; i < n; i++) c.push(c[i - 1] / (1 + (r() - 0.47) * 0.024));
    c.reverse();
    for (i = 0; i < n; i++) { var o = i ? c[i - 1] : c[0] * (1 + (r() - 0.5) * 0.01), cl = c[i], hi = Math.max(o, cl) * (1 + r() * 0.008), lo = Math.min(o, cl) * (1 - r() * 0.008); out.push({ o: o, h: hi, l: lo, c: cl }); }
    return out;
  }
  function indexed(arr) { return arr.map(function (v) { return v / arr[0] * 100; }); }
  function frame(c, x, y, w, h, lo, hi, px, fmt, skipY, left) {      // faint grid + 3 value labels; returns y(v). No label is drawn near skipY, and the top label sits under its line, so labels never collide with a title or with the last-price tag
    var Y = function (v) { return y + h - (v - lo) / (hi - lo || 1) * h; };
    c.strokeStyle = GRID; c.lineWidth = 1; c.fillStyle = DIM; F(c, px, 500); c.textAlign = left === true ? 'left' : 'right'; c.textBaseline = 'middle';
    [0, 0.5, 1].forEach(function (k) { var v = lo + (hi - lo) * k, yy = Math.round(Y(v)) + 0.5, ty = k === 1 ? yy + px * 0.75 : yy - px * 0.7; c.beginPath(); c.moveTo(x, yy); c.lineTo(x + w, yy); c.stroke(); if (k === 0.5 && h < px * 5) return; if (skipY == null || Math.abs(ty - skipY) > px * 1.3) c.fillText(fmt(v), left === 'out' ? x - 6 : left ? x + 4 : x + w - 4, left === 'out' ? yy : ty); });
    return Y;
  }
  function nice(v) { return Math.abs(v) >= 1000 ? v.toLocaleString('en-US', { maximumFractionDigits: 0 }) : v.toFixed(v < 10 ? 3 : 2); }
  var C = {
    INK: INK, DIM: DIM, HOL: HOL, UP: UP, DN: DN, F: F, series: series, indexed: indexed,
    // Candlesticks: up = hollow green, down = filled red (shape as well as colour). opt: {px, title}
    candles: function (c, x, y, w, h, s, opt) {
      var px = opt.px, top = y + px * 1.6, ph = h - px * 1.6, lo = Infinity, hi = -Infinity; s.forEach(function (k) { lo = Math.min(lo, k.l); hi = Math.max(hi, k.h); });
      var pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
      c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = HOL; F(c, px, 750); c.fillText(opt.title, x, y + px * 0.6);
      var Y = frame(c, x, top, w, ph, lo, hi, px * 0.8, nice, top + ph - (s[s.length - 1].c - lo) / (hi - lo || 1) * ph), bw = (w - px * 3.2) / s.length, i;
      for (i = 0; i < s.length; i++) {
        var k = s[i], cx = x + bw * (i + 0.5), up = k.c >= k.o, col = up ? UP : DN, b = Math.max(2, bw * 0.62), y0 = Y(Math.max(k.o, k.c)), y1 = Y(Math.min(k.o, k.c));
        if (opt.glow) { c.shadowColor = col; c.shadowBlur = px * 0.3; } c.strokeStyle = col; c.fillStyle = col; c.lineWidth = Math.max(1.5, bw * 0.12); c.beginPath(); c.moveTo(cx, Y(k.h)); c.lineTo(cx, y0); c.moveTo(cx, y1); c.lineTo(cx, Y(k.l)); c.stroke();
        if (up) c.strokeRect(cx - b / 2, y0, b, Math.max(1.5, y1 - y0)); else c.fillRect(cx - b / 2, y0, b, Math.max(1.5, y1 - y0));
      }
      c.shadowBlur = 0; var last = s[s.length - 1].c, ly = Y(last); c.setLineDash([6, 6]); c.strokeStyle = INK; c.lineWidth = 1; c.beginPath(); c.moveTo(x, ly); c.lineTo(x + w - px * 3.2, ly); c.stroke(); c.setLineDash([]);
      c.fillStyle = INK; F(c, px * 0.85, 750); c.textAlign = 'right'; c.fillText(nice(last), x + w - 4, ly);
      return { x: x, w: w - px * 3.2, bw: bw };
    },
    // Two lines on ONE axis, both indexed to 100. a = ours (solid, the zone colour), b = the index (dashed, muted). Direct labels.
    lineVs: function (c, x, y, w, h, a, b, opt) {
      var px = opt.px, top = y + px * 1.6, ph = h - px * 1.6, all = a.concat(b), lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.1 || 1; lo -= pad; hi += pad;
      c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = HOL; F(c, px, 750); c.fillText(opt.title, x, y + px * 0.6);
      var gx = px * 1.9, Y = frame(c, x + gx, top, w - gx, ph, lo, hi, px * 0.8, function (v) { return v.toFixed(0); }, null, 'out'), pw = w - gx - px * 5.5;
      function line(arr, col, dash, lw) { c.beginPath(); arr.forEach(function (v, i) { var px_ = x + gx + pw * i / (arr.length - 1); if (i) c.lineTo(px_, Y(v)); else c.moveTo(px_, Y(v)); }); c.setLineDash(dash); c.strokeStyle = col; c.lineWidth = lw; c.lineJoin = 'round'; if (opt.glow && !dash.length) { c.shadowColor = col; c.shadowBlur = px * 0.6; } c.stroke(); c.shadowBlur = 0; c.setLineDash([]); if (opt.glow && !dash.length) { c.lineTo(x + gx + pw, y + h); c.lineTo(x + gx, y + h); c.closePath(); var gr = c.createLinearGradient(0, top, 0, y + h); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); c.globalAlpha = 0.22; c.fillStyle = gr; c.fill(); c.globalAlpha = 1; } }
      line(b, '#A09CC9', [8, 6], Math.max(2, px * 0.09)); line(a, opt.col, [], Math.max(2.5, px * 0.11));
      var ya = Y(a[a.length - 1]), yb = Y(b[b.length - 1]); if (Math.abs(ya - yb) < px) { var m = (ya + yb) / 2; ya = m + (ya <= yb ? -1 : 1) * px * 0.55; yb = m - (ya <= yb ? -1 : 1) * px * 0.55; }
      c.textAlign = 'left'; F(c, px * 0.85, 700); c.fillStyle = INK; c.fillText(opt.la, x + gx + pw + 8, ya); c.fillStyle = DIM; c.fillText(opt.lb, x + gx + pw + 8, yb);
    },
    spark: function (c, x, y, w, h, arr, col, lw, glow) {
      var lo = Math.min.apply(null, arr), hi = Math.max.apply(null, arr); c.beginPath();
      arr.forEach(function (v, i) { var X = x + w * i / (arr.length - 1), Y = y + h - (v - lo) / (hi - lo || 1) * h; if (i) c.lineTo(X, Y); else c.moveTo(X, Y); });
      c.strokeStyle = col; c.lineWidth = lw || 3; c.lineJoin = 'round'; if (glow) { c.shadowColor = col; c.shadowBlur = (lw || 3) * 3; } c.stroke(); c.shadowBlur = 0; if (glow) { c.lineTo(x + w, y + h); c.lineTo(x, y + h); c.closePath(); var g2 = c.createLinearGradient(0, y, 0, y + h); g2.addColorStop(0, col); g2.addColorStop(1, 'rgba(0,0,0,0)'); c.globalAlpha = 0.25; c.fillStyle = g2; c.fill(); c.globalAlpha = 1; }
    },
    // Allocation: one hue, light to dark, a gap between parts, a label on each (name and %). parts: [{k, v}] largest first.
    donut: function (c, cx, cy, r, parts, opt) {
      var px = opt.px, tot = parts.reduce(function (s, p) { return s + p.v; }, 0) || 1, a0 = -Math.PI / 2, n = parts.length;
      parts.forEach(function (p, i) {
        var a1 = a0 + p.v / tot * Math.PI * 2, gap = n > 1 ? 0.03 : 0; c.beginPath(); c.arc(cx, cy, r, a0 + gap, a1 - gap); c.arc(cx, cy, r * 0.62, a1 - gap, a0 + gap, true); c.closePath();
        c.globalAlpha = 1 - i * (0.62 / Math.max(1, n - 1)) * (n > 1 ? 1 : 0); c.fillStyle = opt.col; c.fill(); c.globalAlpha = 1; a0 = a1;
      });
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = INK; F(c, px * 1.05, 750); c.fillText(String(n), cx, cy - px * 0.35); c.fillStyle = DIM; F(c, px * 0.75, 600); c.fillText(opt.unit, cx, cy + px * 0.6);
      c.textAlign = 'left'; parts.slice(0, opt.max || 4).forEach(function (p, i) {
        var ly = cy - r + px * 0.6 + i * px * 1.45, lx = cx + r + px * 0.8; c.globalAlpha = 1 - i * (0.62 / Math.max(1, n - 1)) * (n > 1 ? 1 : 0); c.fillStyle = opt.col; c.fillRect(lx, ly - px * 0.35, px * 0.7, px * 0.7); c.globalAlpha = 1;
        c.fillStyle = INK; F(c, px, 700); c.fillText(p.k, lx + px * 1.1, ly); c.fillStyle = DIM; F(c, px, 600); c.textAlign = 'right'; c.fillText((p.v / tot * 100).toFixed(1) + '%', lx + opt.lw, ly); c.textAlign = 'left';
      });
    },
    // Heatmap of holdings by day %: red to neutral to green, the figure printed in every cell with its sign and arrow.
    heat: function (c, x, y, w, h, cells, opt) {
      var px = opt.px, n = cells.length, cols = Math.ceil(Math.sqrt(n * w / h)), rows = Math.ceil(n / cols), cw = w / cols, chh = h / rows, max = 1.5;
      cells.forEach(function (k, i) {
        var X = x + (i % cols) * cw, Y = y + Math.floor(i / cols) * chh, t = Math.max(-1, Math.min(1, k.v / max)), a = 0.18 + Math.abs(t) * 0.62;
        c.fillStyle = '#1B2140'; c.fillRect(X + 2, Y + 2, cw - 4, chh - 4); c.globalAlpha = a; c.fillStyle = t >= 0 ? UP : DN; c.fillRect(X + 2, Y + 2, cw - 4, chh - 4); c.globalAlpha = 1;
        c.fillStyle = INK; c.textAlign = 'center'; c.textBaseline = 'middle'; F(c, Math.min(px, cw / (k.k.length * 0.68)), 750); c.fillText(k.k, X + cw / 2, Y + chh / 2 - px * 0.55);
        F(c, px * 0.85, 600); c.fillText((k.v < 0 ? '▼ −' : '▲ +') + Math.abs(k.v).toFixed(2) + '%', X + cw / 2, Y + chh / 2 + px * 0.6);
      });
    },
    // Index comparison: ours against the index over the same days, as two labelled bars from one zero line.
    versus: function (c, x, y, w, h, rows, opt) {
      var px = opt.px, max = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.v); })) || 1, bh = Math.min(px * 1.1, (h - px * 1.6) / rows.length - 8), zero = x + w * 0.44;
      c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = HOL; F(c, px, 750); c.fillText(opt.title, x, y + px * 0.6);
      rows.forEach(function (r, i) {
        var yy = y + px * 2 + i * (bh + 10), len = Math.abs(r.v) / max * (w * 0.3); c.fillStyle = i ? '#A09CC9' : opt.col; c.fillRect(r.v >= 0 ? zero : zero - len, yy, Math.max(3, len), bh);
        c.fillStyle = INK; F(c, px * 0.9, 700); c.textAlign = 'left'; c.fillText(r.k, x, yy + bh / 2); c.textAlign = 'right'; c.fillText((r.v < 0 ? '−' : '+') + Math.abs(r.v).toFixed(1) + '%', x + w, yy + bh / 2);
      });
      c.fillStyle = DIM; c.fillRect(zero - 1, y + px * 1.6, 2, rows.length * (bh + 10));
    }
  };
  window.IO_CHARTS = C;
})();

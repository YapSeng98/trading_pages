#!/usr/bin/env node
/* Does adapting to recent data help? Plan and pass marks: PLAN.md, written first. Result: RESULT.md and result.json.
   node --max-old-space-size=6000 study.js <bars.bin from ../trend-life/bars.py> <bars15.csv.gz> [--write] */
const fs = require("fs"), path = require("path"), vm = require("vm"), zlib = require("zlib"), ROOT = path.resolve(__dirname, "../..");
const F = require(path.join(ROOT, "assets/xau-feed.js")), src = fs.readFileSync(path.join(ROOT, "assets/xau-engine.js"), "utf8"), box = { module: { exports: {} }, XauFeed: F, console };
vm.runInNewContext(src + "\n;module.exports.S = xStructure; module.exports.A = xAtr;", box); const xS = box.module.exports.S, xA = box.module.exports.A;
const raw = fs.readFileSync(process.argv[2]), f = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), rows = [], LAST = Date.UTC(2026, 11, 31, 22) / 1000;
for (let i = 0; i < f.length; i += 5) rows.push([f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]]);
const oldEnd = rows[rows.length - 1][0], NEW = Date.UTC(2026, 7, 19) / 1000, have = new Map(rows.slice(-20000).map(q => [q[0], q[4]])), gap = [];
for (const l of zlib.gunzipSync(fs.readFileSync(process.argv[3])).toString().trim().split("\n")) { const q = l.split(",").map(Number); if (have.has(q[0])) gap.push(Math.abs(have.get(q[0]) - q[4])); else if (q[0] > oldEnd && q[0] < LAST) rows.push(q); }
gap.sort((a, b) => a - b); if (gap[gap.length >> 1] > 1) throw new Error("the two files do not agree");
const END = (rows[rows.length - 1][0] + 900) * 1000, SW = { W: 3, D: 5, "4H": 5, "1H": 5, "15M": 5 }, T = {};
for (const tf of Object.keys(SW)) {
  const k = F.build(rows, tf, 900, END), B = { h: k.map(r => r[2]), l: k.map(r => r[3]), c: k.map(r => r[4]) }, s = xS(B, SW[tf]), dir = new Int8Array(k.length); let d = 0, e = 0;
  for (let i = 0; i < k.length; i++) { while (e < s.events.length && s.events[e].i === i) { d = s.events[e].dir === "bull" ? 1 : -1; e++; } dir[i] = d; }
  T[tf] = { end: k.map(r => (r[6] + 1) / 1000), o: k.map(r => r[1]), h: B.h, l: B.l, c: B.c, dir, atr: xA(B.h, B.l, B.c, 14) };
}
T.W.end = T.W.end.map(e => e - 2 * 86400);
const avg = a => a.reduce((x, y) => x + y, 0) / a.length, r = (v, d = 3) => v === null || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d, month = t => new Date(t * 1000).toISOString().slice(0, 7), year = t => new Date(t * 1000).getUTCFullYear();
const cursor = tf => { let i = -1; const e = T[tf].end; return t => { while (i + 1 < e.length && e[i + 1] <= t) i++; return i; }; };
const M = T["15M"], D = T.D, n = M.c.length, full = new Int8Array(n), big = new Int8Array(n), atr = new Float64Array(n);
{ const c = { W: cursor("W"), D: cursor("D"), "4H": cursor("4H"), "1H": cursor("1H") };
  for (let i = 0; i < n; i++) { const t = M.end[i], w = c.W(t), d = c.D(t), h = c["4H"](t), o = c["1H"](t), q = w >= 59 ? [T.W.dir[w], D.dir[d] || 0, T["4H"].dir[h] || 0] : [0, 0, 0];
    big[i] = q[0] && q[0] === q[1] && q[1] === q[2] ? q[0] : 0; full[i] = big[i] && T["1H"].dir[o] === big[i] && M.dir[i] === big[i] ? big[i] : 0; atr[i] = T["1H"].atr[o]; } }
// One walk over the bars, as in ../exits/study.js. pick(t, side) gives { x: target in R, "trail" or "half"; s: stop in ATR }, or null for no entry.
function walk(pick) {
  const tr = [], marks = []; let pos = null, bank = 0, mi = 0;
  for (let i = 1; i < n; i++) {
    const t = M.end[i];
    if (pos) {
      const S = pos.sp, d = pos.d, adv = d > 0 ? M.l[i] : M.h[i] + S, fav = d > 0 ? M.h[i] : M.l[i] + S, op = d > 0 ? M.o[i] : M.o[i] + S, cl = d > 0 ? M.c[i] : M.c[i] + S;
      const nights = Math.floor(t / 86400) - Math.floor(pos.t / 86400), out = (p, x) => { pos.R += p.size * (d * (x - pos.e) - pos.e * .075 / 365 * nights) / pos.risk; p.done = true; };
      for (const p of pos.parts) if (!p.done) {
        if (d * (op - p.sl) <= 0) out(p, op); else if (p.trail && big[i - 1] !== d) out(p, op);
        else if (d * (adv - p.sl) <= 0) out(p, p.sl); else if (p.tp !== null && d * (fav - p.tp) >= 0) { out(p, p.tp); if (p.link) { const q = p.link; q.sl = d > 0 ? Math.max(q.sl, pos.e) : Math.min(q.sl, pos.e); if (!q.done && d * (cl - q.sl) <= 0) out(q, q.sl); } }
      }
      pos.best = d > 0 ? Math.max(pos.best, fav) : Math.min(pos.best, fav);
      if (Math.floor(t / 86400) !== Math.floor(M.end[i - 1] / 86400)) for (const p of pos.parts) if (!p.done && p.trail && p.free()) { const s = pos.best - d * 2 * pos.risk; p.sl = d > 0 ? Math.max(p.sl, s) : Math.min(p.sl, s); }
      pos.open = pos.parts.reduce((a, p) => a + (p.done ? 0 : p.size * (d * (cl - pos.e) - pos.e * .075 / 365 * nights) / pos.risk), 0);
      if (pos.parts.every(p => p.done)) { bank += pos.R; tr.push({ t: pos.t, out: t, d, R: pos.R, k: pos.k }); pos = null; }
    }
    const a = full[i]; if (a && a !== full[i - 1] && !pos && !F.closed(t)) {
      const o = pick(t, a); if (o) {
        const sp = M.c[i] * 1.5e-4, e = a > 0 ? M.c[i] + sp : M.c[i], risk = o.s * atr[i], sl = e - a * risk, one = (size, k, trail) => ({ size, tp: k === null ? null : e + a * k * risk, sl, trail, done: false, free: () => true });
        pos = { t, d: a, e, sp, risk, best: e, R: 0, open: 0, k: o.x + "/" + o.s };
        if (o.x === "trail") pos.parts = [one(1, null, true)]; else if (o.x === "half") { const h = one(.5, .75, true), q = one(.5, null, true); h.link = q; q.free = () => h.done; pos.parts = [h, q]; } else pos.parts = [one(1, o.x, false)];
      }
    }
    if (mi < D.end.length && t >= D.end[mi]) { while (mi < D.end.length && D.end[mi] <= t) mi++; marks.push([t, bank + (pos ? pos.R + pos.open : 0)]); }
  }
  return { tr, marks, open: pos ? 1 : 0 };
}
const fixed = (x, s = 3) => walk(() => ({ x, s })), EX = [.5, .75, 1, 1.5, 2, 3, "trail", "half"], C = Object.fromEntries(EX.map(x => [x, fixed(x).tr])), ST = { 2: fixed(3, 2).tr, 3: C[3], 4: fixed(3, 4).tr };
const S0 = "2010-03", win = a => 100 * a.filter(z => z.R > 0).length / a.length, mean = a => avg(a.map(z => z.R));
const shift = (m, k) => { const d = new Date(m + "-01T00:00Z"); d.setUTCMonth(d.getUTCMonth() + k); return d.toISOString().slice(0, 7); };
const past = (tr, m, k) => { const a = Date.parse(shift(m, -k) + "-01T00:00Z") / 1000, b = Date.parse(m + "-01T00:00Z") / 1000; return tr.filter(z => z.out <= b && z.out > a); };
const memo = g => { const o = new Map(); return (t, a) => { const m = month(t); if (m < S0) return null; const k = m + a; if (!o.has(k)) o.set(k, g(m, a)); return o.get(k); }; };
const best = (keys, val) => keys.map(k => [k, val(k)]).filter(q => q[1] !== null).sort((a, b) => b[1] - a[1])[0][0];
const RULES = {
  rule: () => () => ({ x: 3, s: 3 }),
  T1: k => m => ({ x: best(EX, x => mean(past(C[x], m, k))), s: 3 }),
  T2: k => m => { const u = mean(past(C[3], m, k)); return { x: best(EX, x => { const p = past(C[x], m, k); return mean(p) >= u - 1e-12 ? win(p) : null; }), s: 3 }; },
  T3: k => m => { const p = past(C[3], m, k / 2); return p.length && mean(p) < 0 ? null : { x: 3, s: 3 }; },
  T4: k => (m, a) => { const p = past(C[3], m, k).filter(z => z.d === a); return p.length >= 5 && mean(p) < 0 ? null : { x: 3, s: 3 }; },
  T5: k => m => ({ x: 3, s: +best(["2", "3", "4"], s => mean(past(ST[s], m, k))) })
};
const fall = a => { let p = a.length ? a[0][1] : 0, w = 0; for (const [, v] of a) { p = Math.max(p, v); w = Math.max(w, p - v); } return w; };
function monthly(x) { const o = new Map(); let p = 0, last = null; for (const [t, v] of x.marks) { const m = month(t - 3600); if (m !== last) { o.set(m, 0); last = m; } o.set(m, o.get(m) + v - p); p = v; } return new Map([...o].filter(([m]) => m >= S0)); }
const sharpe = a => { const u = avg(a), s = Math.sqrt(a.reduce((q, v) => q + (v - u) ** 2, 0) / (a.length - 1)); return u / s * Math.sqrt(12); };
function rnd(seed) { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; }
const HALF = [["2010-2018", "2010-03", "2018-12"], ["2019-2026", "2019-01", "2026-12"]], W = {}, res = { tested: "2027-01-02", from: S0, to: "2026-12-31", newBars: rows.filter(q => q[0] > oldEnd).length, medianGap: r(gap[gap.length >> 1]) };
const short = a => ({ n: a.length, win: a.length ? r(win(a), 1) : null, avgR: a.length ? r(mean(a)) : null });
function score(x) { const ms = monthly(x), t = x.tr.filter(z => month(z.t) >= S0), v = [...ms.values()]; return { ...short(t), perYear: r(t.length / (ms.size / 12), 1), totalPerYear: r(t.reduce((s, z) => s + z.R, 0) / (ms.size / 12), 2), sharpe: r(sharpe(v), 2), worstFall: r(fall(x.marks.filter(q => month(q[0]) >= S0)), 1),
  halves: HALF.map(([l, a, b]) => ({ label: l, ...short(t.filter(z => month(z.t) >= a && month(z.t) <= b)), sharpe: r(sharpe([...ms].filter(([m]) => m >= a && m <= b).map(q => q[1])), 2) })) }; }
for (const k in RULES) W[k] = walk(memo(RULES[k](24))); for (const k in W) res[k] = score(W[k]);
for (const k of ["T1", "T2", "T3", "T4", "T5"]) {
  const a = monthly(W[k]), b = monthly(W.rule), ms = [...b.keys()], A = ms.map(m => a.get(m) || 0), B = ms.map(m => b.get(m)), R = rnd(17), N = ms.length, L = 6; let up = 0;
  for (let j = 0; j < 4000; j++) { const p = [], q = []; while (p.length < N) { const z = Math.floor(R() * N); for (let i = 0; i < L && p.length < N; i++) { p.push(A[(z + i) % N]); q.push(B[(z + i) % N]); } } if (sharpe(p) > sharpe(q)) up++; }
  const x = res[k], y = res.rule; x.higherIn = r(100 * up / 4000, 1); x.better = x.avgR >= y.avgR + .05 && x.halves.every((h, i) => h.sharpe > y.halves[i].sharpe) && x.higherIn >= 99.8;
  x.winsMoreFree = x.halves.every((h, i) => h.win >= y.halves[i].win + 5 && h.avgR >= y.halves[i].avgR) && x.worstFall <= y.worstFall;
  const c = {}; W[k].tr.forEach(z => c[z.k] = (c[z.k] || 0) + 1); x.used = c; const z = score(walk(memo(RULES[k](36)))); x.window36 = { n: z.n, win: z.win, avgR: z.avgR, sharpe: z.sharpe, worstFall: z.worstFall };
}
res.new = Object.fromEntries([["rule", 3], ["trail", "trail"], ["half", "half"]].map(([k, x]) => [k, { ...short(C[x].filter(z => z.t >= NEW)), sumR: r(C[x].filter(z => z.t >= NEW).reduce((s, z) => s + z.R, 0), 1) }]));
res.newTrades = C[3].filter(z => z.t >= NEW).map(z => [new Date(z.t * 1000).toISOString().slice(0, 16), z.d, r(z.R, 2)]);
res.byYear = Object.fromEntries([...new Set(C[3].map(z => year(z.t)))].map(y => [y, short(C[3].filter(z => year(z.t) === y))]));
const c24 = Date.UTC(2025, 0, 1) / 1000; res.last24 = Object.fromEntries(EX.map(x => [x, short(C[x].filter(z => z.out > c24))])); res.last24.stop2 = short(ST[2].filter(z => z.out > c24)); res.last24.stop4 = short(ST[4].filter(z => z.out > c24));
res.allYears = Object.fromEntries(EX.map(x => [x, short(C[x].filter(z => month(z.t) >= S0))]));
const old = C[3].filter(z => z.t < oldEnd && z.out < oldEnd); res.check = { tradesToOldEnd: short(old) };
console.log(JSON.stringify(res, null, 1)); if (process.argv.includes("--write")) fs.writeFileSync(path.join(__dirname, "result.json"), JSON.stringify(res, null, 1) + "\n");

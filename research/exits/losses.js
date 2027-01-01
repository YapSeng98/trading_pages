#!/usr/bin/env node
/* Why the losing trades lose. Plan: LOSSES-PLAN.md, written first. Result: RESULT.md and losses.json. The walk is study.js's.
   node --max-old-space-size=6000 losses.js <bars.bin from ../trend-life/bars.py> [--write] */
const fs = require("fs"), path = require("path"), vm = require("vm"), ROOT = path.resolve(__dirname, "../..");
const F = require(path.join(ROOT, "assets/xau-feed.js")), src = fs.readFileSync(path.join(ROOT, "assets/xau-engine.js"), "utf8"), box = { module: { exports: {} }, XauFeed: F, console };
vm.runInNewContext(src + "\n;module.exports.S = xStructure; module.exports.A = xAtr;", box); const xS = box.module.exports.S, xA = box.module.exports.A;
const raw = fs.readFileSync(process.argv[2]), f = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), rows = [];
for (let i = 0; i < f.length; i += 5) rows.push([f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]]);
const END = (rows[rows.length - 1][0] + 900) * 1000, SW = { W: 3, D: 5, "4H": 5, "1H": 5, "15M": 5 }, T = {};
for (const tf of Object.keys(SW)) {
  const k = F.build(rows, tf, 900, END), B = { h: k.map(r => r[2]), l: k.map(r => r[3]), c: k.map(r => r[4]) }, s = xS(B, SW[tf]), dir = new Int8Array(k.length); let d = 0, e = 0;
  for (let i = 0; i < k.length; i++) { while (e < s.events.length && s.events[e].i === i) { d = s.events[e].dir === "bull" ? 1 : -1; e++; } dir[i] = d; }
  T[tf] = { end: k.map(r => (r[6] + 1) / 1000), o: k.map(r => r[1]), h: B.h, l: B.l, c: B.c, dir, atr: xA(B.h, B.l, B.c, 14) };
}
T.W.end = T.W.end.map(e => e - 2 * 86400);      // a week counts as closed from Friday 17:00 New York on, as on the page
const avg = a => a.reduce((x, y) => x + y, 0) / a.length, med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const r = (v, d = 3) => v === null || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d, year = t => new Date(t * 1000).getUTCFullYear(), month = t => new Date(t * 1000).toISOString().slice(0, 7);
const cursor = tf => { let i = -1; const e = T[tf].end; return t => { while (i + 1 < e.length && e[i + 1] <= t) i++; return i; }; };
const M = T["15M"], D = T.D, n = M.c.length, full = new Int8Array(n), big = new Int8Array(n), atr = new Float64Array(n), dix = new Int32Array(n);
{ const c = { W: cursor("W"), D: cursor("D"), "4H": cursor("4H"), "1H": cursor("1H") };
  for (let i = 0; i < n; i++) { const t = M.end[i], w = c.W(t), d = c.D(t), h = c["4H"](t), o = c["1H"](t), q = w >= 59 ? [T.W.dir[w], D.dir[d] || 0, T["4H"].dir[h] || 0] : [0, 0, 0];
    big[i] = q[0] && q[0] === q[1] && q[1] === q[2] ? q[0] : 0; full[i] = big[i] && T["1H"].dir[o] === big[i] && M.dir[i] === big[i] ? big[i] : 0; atr[i] = T["1H"].atr[o]; dix[i] = d; } }

// One walk over the bars. An exit is a list of parts: { size, tp (in R) or null, trail, thenTrail } . cost: multiple of spread and interest.
function walk(kind, cost = 1) {
  const tr = [], marks = []; let pos = null, bank = 0, mi = 0;
  for (let i = 1; i < n; i++) {
    const t = M.end[i];
    if (pos) {
      const S = pos.sp, d = pos.d, adv = d > 0 ? M.l[i] : M.h[i] + S, fav = d > 0 ? M.h[i] : M.l[i] + S, op = d > 0 ? M.o[i] : M.o[i] + S, cl = d > 0 ? M.c[i] : M.c[i] + S;
      const nights = Math.floor(t / 86400) - Math.floor(pos.t / 86400), out = (p, x) => { pos.R += p.size * (d * (x - pos.e) - pos.e * .075 * cost / 365 * nights) / pos.risk; p.done = true; };
      for (const p of pos.parts) if (!p.done) {
        if (d * (op - p.sl) <= 0) out(p, op); else if (p.trail && big[i - 1] !== d) out(p, op);          // the regime exit: at the open after the close that ended it
        else if (d * (adv - p.sl) <= 0) out(p, p.sl); else if (p.tp !== null && d * (fav - p.tp) >= 0) { out(p, p.tp); if (p.link) { const q = p.link; q.sl = d > 0 ? Math.max(q.sl, pos.e) : Math.min(q.sl, pos.e); if (!q.done && d * (cl - q.sl) <= 0) out(q, q.sl); } }
      }
      pos.best = d > 0 ? Math.max(pos.best, fav) : Math.min(pos.best, fav);
      if (Math.floor(t / 86400) !== Math.floor(M.end[i - 1] / 86400)) for (const p of pos.parts) if (!p.done && p.trail && p.free()) { const s = pos.best - d * 2 * pos.risk; p.sl = d > 0 ? Math.max(p.sl, s) : Math.min(p.sl, s); }
      pos.open = pos.parts.reduce((a, p) => a + (p.done ? 0 : p.size * (d * (cl - pos.e) - pos.e * .075 * cost / 365 * nights) / pos.risk), 0);
      if (pos.parts.every(p => p.done)) { bank += pos.R; tr.push({ t: pos.t, out: t, d, R: pos.R, y: year(pos.t), m: month(pos.t), q: pos.q, i0: pos.i0, i1: i, e: pos.e, risk: pos.risk, sp: pos.sp }); pos = null; }
    }
    const a = full[i]; if (a && a !== full[i - 1] && !pos && !F.closed(t)) {
      const sp = M.c[i] * 1.5e-4 * cost, e = a > 0 ? M.c[i] + sp : M.c[i], risk = 3 * atr[i], sl = e - a * risk, tp = k => e + a * k * risk, one = (size, k, trail) => ({ size, tp: k === null ? null : tp(k), sl, trail, done: false, free: () => true });
      pos = { t, d: a, e, sp, risk, best: e, R: 0, open: 0, q: dix[i], i0: i };
      if (kind === "rule") pos.parts = [one(1, 3, false)]; else if (kind === "trail") pos.parts = [one(1, null, true)]; else if (kind === "both") pos.parts = [one(.5, 3, false), one(.5, null, true)];
      else { const h = one(.5, .75, false), q = one(.5, null, true); h.link = q; q.free = () => h.done; pos.parts = [h, q]; if (kind === "half") { h.trail = true; } }
    }
    if (mi < D.end.length && t >= D.end[mi]) { while (mi < D.end.length && D.end[mi] <= t) mi++; marks.push([t, bank + (pos ? pos.R + pos.open : 0)]); }
  }
  return { tr, marks };
}

const { tr } = walk("rule"), swing = {};
// the level whose close turns a timeframe against its trend (the page's flipLevel), read by the page's own engine at the signal
const E = (global.XauFeed = F, require(path.join(ROOT, "assets/xau-engine.js"))), cfg = Object.fromEntries(E.XAU_TFS.map(c => [c.tf || c.id || c.key || c.name, c])), KB = {}; for (const tf of ["4H", "1H"]) KB[tf] = F.build(rows, tf, 900, END);
const level = (tf, t, d) => { const k = KB[tf]; let lo = 0, hi = k.length; while (lo < hi) { const m = (lo + hi) >> 1; if (k[m][6] + 1 <= t * 1000) lo = m + 1; else hi = m; } const a = E.xAnalyzeTf(cfg[tf], k.slice(Math.max(0, lo - 800), lo), t * 1000), v = d > 0 ? a.swingLow : a.swingHigh; return typeof v === "number" ? v : null; };
const st = a => ({ n: a.length, avgR: a.length ? r(avg(a.map(z => z.R))) : null, win: a.length ? r(100 * a.filter(z => z.R > 0).length / a.length, 1) : null });
// Part 1
for (const z of tr) {
  let fav = 0, adv = 0; const d = z.d, S = z.sp;
  for (let i = z.i0 + 1; i <= z.i1; i++) { const last = i === z.i1, f1 = d > 0 ? M.h[i] : M.l[i] + S, a1 = d > 0 ? M.l[i] : M.h[i] + S; if (!(last && z.R < 0)) fav = Math.max(fav, d * (f1 - z.e) / z.risk); if (!(last && z.R > 0)) adv = Math.max(adv, -d * (a1 - z.e) / z.risk); }
  z.best = Math.min(3, fav); z.worst = Math.min(1, adv); z.hours = (M.end[z.i1] - M.end[z.i0]) / 3600;
  if (z.R < 0) { const stop = z.e - d * z.risk, tp = z.e + d * 3 * z.risk, far = stop - d * z.risk; z.after = "neither"; for (let i = z.i1 + 1; i < n && M.end[i] < M.end[z.i1] + 14 * 86400; i++) { const a1 = d > 0 ? M.l[i] : M.h[i], f1 = d > 0 ? M.h[i] : M.l[i]; if (d * (a1 - far) <= 0) { z.after = "wrong"; break; } if (d * (f1 - tp) >= 0) { z.after = "right"; break; } } }
}
const L = tr.filter(z => z.R < 0), Wn = tr.filter(z => z.R > 0), share = (a, f) => r(100 * a.filter(f).length / a.length, 0), res = { tested: "2027-01-02", to: new Date(END).toISOString().slice(0, 10), trades: tr.length, losers: L.length, winners: Wn.length };
res.part1 = { neverHalfR: share(L, z => z.best < .5), half: share(L, z => z.best >= .5 && z.best < 1), one: share(L, z => z.best >= 1 && z.best < 2), two: share(L, z => z.best >= 2), medianBest: r(med(L.map(z => z.best)), 2), loserHours: r(med(L.map(z => z.hours)), 0), winnerHours: r(med(Wn.map(z => z.hours)), 0),
  afterRight: share(L, z => z.after === "right"), afterWrong: share(L, z => z.after === "wrong"), afterNeither: share(L, z => z.after === "neither"), winnersWorstMedian: r(med(Wn.map(z => z.worst)), 2), winnersOverHalfDown: share(Wn, z => z.worst >= .5) };
// Part 2
let line = null; const byStart = new Map(); { let s = 0; for (let i = 1; i < n; i++) { if (big[i] !== big[i - 1]) s = i; byStart.set(i, s); } }
tr.forEach((z, j) => { const s = byStart.get(z.i0), same = tr.slice(Math.max(0, j - 40), j).filter(x => byStart.get(x.i0) === s), t = z.t, q = z.q, a = D.atr[q], h1 = level("1H", t, z.d), h4 = level("4H", t, z.d), stop = z.e - z.d * z.risk;
  z.x = { later: +(same.length > 0), afterLoss: same.length ? +(same[same.length - 1].R < 0) : 0, behind: h1 === null ? null : +(z.d * (h1 - stop) > 0), far: h4 === null ? null : z.d * (z.e - h4) / a, run: z.d * (D.c[q] - D.c[q - 5]) / a, dayWith: +(z.d * (D.c[q] - D.c[q - 1]) > 0) }; });
const A = tr.filter(z => z.y <= 2016), B = tr.filter(z => z.y >= 2017), cut = {}; for (const k of ["far", "run"]) cut[k] = med(A.filter(z => z.x[k] !== null).map(z => z.x[k]));
const on = (z, k) => z.x[k] === null ? null : k in cut ? z.x[k] >= cut[k] : !!z.x[k], gap = (S, k) => { const a = S.filter(z => on(z, k) === true), b = S.filter(z => on(z, k) === false); return { yes: st(a), no: st(b), gap: a.length && b.length ? avg(a.map(z => z.R)) - avg(b.map(z => z.R)) : NaN }; };
res.cuts = { far: r(cut.far), run: r(cut.run) }; res.found = Object.fromEntries(["later", "afterLoss", "behind", "far", "run", "dayWith"].map(k => { const g = gap(A, k); return [k, { ...g, gap: r(g.gap) }]; }));
const okk = Object.entries(res.found).filter(([, g]) => g.yes.n >= 40 && g.no.n >= 40).sort((a, b) => Math.abs(b[1].gap) - Math.abs(a[1].gap)), pick = okk[0][0], sgn = Math.sign(res.found[pick].gap), c = gap(B, pick), g = {}; B.forEach(z => (g[z.m] = g[z.m] || []).push(z));
let sd = 7, up = 0, tot = 0; const rn = () => (sd = sd * 16807 % 2147483647) / 2147483647, ks = Object.values(g); for (let j = 0; j < 4000; j++) { const s = []; for (let i = 0; i < ks.length; i++) s.push(...ks[Math.floor(rn() * ks.length)]); const v = gap(s, pick).gap; if (isFinite(v)) { tot++; if (v * sgn > 0) up++; } }
res.check = { pick, yes: c.yes, no: c.no, gap: r(c.gap), sameSign: Math.sign(c.gap) === sgn, sure: r(100 * up / tot, 1) }; res.check.book = res.check.sameSign && Math.abs(c.gap) >= .2 && res.check.sure >= 95; res.check.proposal = res.check.book && res.check.sure >= 99.6;
console.log(JSON.stringify(res, null, 1)); if (process.argv.includes("--write")) fs.writeFileSync(path.join(__dirname, "losses.json"), JSON.stringify(res, null, 1) + "\n");

#!/usr/bin/env node
/* Exits and two forecasts. Plan and pass marks: PLAN.md, written first. Result: RESULT.md and result.json.
   node --max-old-space-size=6000 study.js <bars.bin from ../trend-life/bars.py> [--write] */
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
      if (pos.parts.every(p => p.done)) { bank += pos.R; tr.push({ t: pos.t, out: t, d, R: pos.R, y: year(pos.t), m: month(pos.t), q: pos.q }); pos = null; }
    }
    const a = full[i]; if (a && a !== full[i - 1] && !pos && !F.closed(t)) {
      const sp = M.c[i] * 1.5e-4 * cost, e = a > 0 ? M.c[i] + sp : M.c[i], risk = 3 * atr[i], sl = e - a * risk, tp = k => e + a * k * risk, one = (size, k, trail) => ({ size, tp: k === null ? null : tp(k), sl, trail, done: false, free: () => true });
      pos = { t, d: a, e, sp, risk, best: e, R: 0, open: 0, q: dix[i] };
      if (kind === "rule") pos.parts = [one(1, 3, false)]; else if (kind === "trail") pos.parts = [one(1, null, true)]; else if (kind === "both") pos.parts = [one(.5, 3, false), one(.5, null, true)];
      else { const h = one(.5, .75, false), q = one(.5, null, true); h.link = q; q.free = () => h.done; pos.parts = [h, q]; if (kind === "half") { h.trail = true; } }
    }
    if (mi < D.end.length && t >= D.end[mi]) { while (mi < D.end.length && D.end[mi] <= t) mi++; marks.push([t, bank + (pos ? pos.R + pos.open : 0)]); }
  }
  return { tr, marks };
}
const PER = [["2008-2010", 2008, 2010], ["2011-2018", 2011, 2018], ["2019-2023", 2019, 2023], ["2024-2026", 2024, 2026]];
const fall = a => { let p = a.length ? a[0][1] : 0, w = 0; for (const [, v] of a) { p = Math.max(p, v); w = Math.max(w, p - v); } return w; };
function rnd(seed = 7) { let s = seed; return () => (s = s * 16807 % 2147483647) / 2147483647; }
function monthly(x) { const o = new Map(); let p = 0, last = null; for (const [t, v] of x.marks) { const m = month(t - 3600); if (m !== last) { o.set(m, 0); last = m; } o.set(m, o.get(m) + v - p); p = v; } return new Map([...o].filter(([m]) => m >= "2008-03")); }
const sharpe = a => { const u = avg(a), s = Math.sqrt(a.reduce((q, v) => q + (v - u) ** 2, 0) / (a.length - 1)); return u / s * Math.sqrt(12); };
function score(x) {
  const one = a => ({ n: a.length, avgR: a.length ? r(avg(a.map(z => z.R))) : null, win: a.length ? r(100 * a.filter(z => z.R > 0).length / a.length, 1) : null }), g = {}; x.tr.forEach(z => (g[z.m] = g[z.m] || []).push(z.R)); const ks = Object.values(g), R = rnd(), b = [];
  for (let k = 0; k < 4000; k++) { let s = 0, c = 0; for (let j = 0; j < ks.length; j++) { const q = ks[Math.floor(R() * ks.length)]; for (const v of q) { s += v; c++; } } b.push(s / c); } b.sort((p, q) => p - q);
  const ms = monthly(x), W = x.tr.filter(z => z.R > 0), Lo = x.tr.filter(z => z.R <= 0), yrs = ms.size / 12;
  return { ...one(x.tr), avgWin: r(avg(W.map(z => z.R))), avgLoss: r(avg(Lo.map(z => z.R))), range95: [r(b[100]), r(b[3899])], above0: r(100 * b.filter(v => v > 0).length / b.length, 1), perYear: r(x.tr.reduce((s, z) => s + z.R, 0) / yrs, 2), sharpe: r(sharpe([...ms.values()]), 2), worstFall: r(fall(x.marks), 1),
    periods: PER.map(([l, a, c]) => ({ label: l, ...one(x.tr.filter(z => z.y >= a && z.y <= c)), worstFall: r(fall(x.marks.filter(([t]) => year(t) >= a && year(t) <= c)), 1) })) };
}
const res = { tested: "2027-01-02", from: "2008-03", to: new Date(END).toISOString().slice(0, 10) }, W = { rule: walk("rule"), trail: walk("trail"), half: walk("half"), both: walk("both") };
for (const k in W) res[k] = score(W[k]);
function versus(k) {
  const a = monthly(W[k]), b = monthly(W.rule), ms = [...b.keys()], A = ms.map(m => a.get(m) || 0), B = ms.map(m => b.get(m)), cut = (V, lo) => V.filter((_, i) => (ms[i] < "2019") === lo), R = rnd(11); let up = 0;
  for (let j = 0; j < 4000; j++) { const p = [], q = []; for (let i = 0; i < ms.length; i++) { const z = Math.floor(R() * ms.length); p.push(A[z]); q.push(B[z]); } if (sharpe(p) > sharpe(q)) up++; }
  const o = { sharpe: [r(sharpe(A), 2), r(sharpe(B), 2)], early: [r(sharpe(cut(A, true)), 2), r(sharpe(cut(B, true)), 2)], late: [r(sharpe(cut(A, false)), 2), r(sharpe(cut(B, false)), 2)], higherIn: r(100 * up / 4000, 1) }, x = res[k], y = res.rule;
  o.better = o.early[0] > o.early[1] && o.late[0] > o.late[1] && o.higherIn >= 99.6;
  o.checks = { above0: x.periods.every(p => p.avgR > 0), win10: x.periods.every((p, i) => p.win >= y.periods[i].win + 10), fall25: x.worstFall <= .75 * y.worstFall, noDeeper: x.periods.every((p, i) => p.worstFall <= y.periods[i].worstFall) };
  o.honestOption = Object.values(o.checks).every(Boolean); return o;
}
res.half.verdict = versus("half"); res.both.verdict = versus("both");
res.costs = Object.fromEntries([1.5, 2].map(c => [c, Object.fromEntries(["rule", "trail", "half", "both"].map(k => [k, r(avg(walk(k, c).tr.map(z => z.R)))]))]));
// F, described only
{ const t = W.rule.tr, rg = D.h.map((h, i) => (h - D.l[i]) / D.c[i]), st = z => ({ n: z.length, avgR: r(avg(z.map(v => v.R))), win: r(100 * z.filter(v => v.R > 0).length / z.length, 1) }), after3 = t.filter((z, i) => i > 2 && t[i - 1].R < 0 && t[i - 2].R < 0 && t[i - 3].R < 0), rest = t.filter((z, i) => i > 2 && !after3.includes(z));
  const wide = z => avg(rg.slice(z.q - 19, z.q + 1)) / med(rg.slice(Math.max(0, z.q - 249), z.q + 1)), s = t.map(z => [wide(z), z]).sort((a, b) => a[0] - b[0]).map(x => x[1]), k = Math.floor(s.length / 3); let run = 0, mx = 0; t.forEach(z => { run = z.R < 0 ? run + 1 : 0; mx = Math.max(mx, run); });
  res.described = { after3: st(after3), rest: st(rest), longestLosing: mx, long: st(t.filter(z => z.d > 0)), short: st(t.filter(z => z.d < 0)), quiet: st(s.slice(0, k)), normal: st(s.slice(k, 2 * k)), wide: st(s.slice(2 * k)) }; }
// E, the two forecasts
const rg = D.h.map((h, i) => (h - D.l[i]) / D.c[i] * 100), lr = D.c.map((c, i) => i ? Math.log(c / D.c[i - 1]) : 0), sig = v => 1 / (1 + Math.exp(-v)), dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0), clip = p => Math.min(.95, Math.max(.05, p)), U = [];
for (let i = 270; i < D.c.length; i++) { const base = med(rg.slice(i - 249, i + 1)), w = lr.slice(i - 249, i + 1), u = avg(w), sd = Math.sqrt(avg(w.map(v => (v - u) ** 2))), L = k => Math.log(avg(rg.slice(i - k + 1, i + 1)) / base);
  U.push({ i, t: D.end[i], y: year(D.end[i]), m: month(D.end[i]), x1: [1, L(1), L(5), L(20)], x2: [1, Math.max(-3, Math.min(3, w.reduce((a, b) => a + b, 0) / (sd * Math.sqrt(250))))], e1: i + 1 < D.c.length ? +(rg[i + 1] > base) : null, k1: D.end[i + 1], e2: i + 20 < D.c.length ? +(D.c[i + 20] > D.c[i]) : null, k2: D.end[i + 20] }); }
function solve(A, g) { const m = g.length, Q = A.map((a, i) => [...a, g[i]]); for (let i = 0; i < m; i++) { let p = i; for (let j = i + 1; j < m; j++) if (Math.abs(Q[j][i]) > Math.abs(Q[p][i])) p = j; [Q[i], Q[p]] = [Q[p], Q[i]]; for (let j = 0; j < m; j++) if (j !== i) { const c = Q[j][i] / Q[i][i]; for (let k = i; k <= m; k++) Q[j][k] -= c * Q[i][k]; } } return Q.map((a, i) => a[m] / a[i]); }
function fit(X, y) { const m = X[0].length; let b = new Array(m).fill(0); for (let it = 0; it < 30; it++) { const g = new Array(m).fill(0), H = [...Array(m)].map((_, i) => Array.from({ length: m }, (_, j) => i === j ? 1e-6 : 0)); X.forEach((x, q) => { const p = sig(dot(x, b)), v = p * (1 - p); for (let i = 0; i < m; i++) { g[i] += (y[q] - p) * x[i]; for (let j = 0; j < m; j++) H[i][j] += v * x[i] * x[j]; } }); b = b.map((v, i) => v + solve(H, g)[i]); } return b; }
function forecast(xk, ek, kk, usual) { const o = []; for (let y = 2010; y <= 2026; y++) { const t0 = Date.UTC(y, 0, 1) / 1000, P = U.filter(z => z[ek] !== null && z[kk] < t0), b = fit(P.map(z => z[xk]), P.map(z => z[ek])), u = usual(P); for (const z of U) if (z.y === y && z[ek] !== null) { const p = clip(sig(dot(z[xk], b))), q = clip(u(z)); o.push({ y, m: z.m, e: (q - z[ek]) ** 2 - (p - z[ek]) ** 2, u: (q - z[ek]) ** 2 }); } }
  const pc = a => 100 * a.reduce((s, z) => s + z.e, 0) / a.reduce((s, z) => s + z.u, 0), g = {}; o.forEach(z => { const q = g[z.m] = g[z.m] || [0, 0]; q[0] += z.e; q[1] += z.u; }); const ks = Object.values(g), R = rnd(13); let up = 0; for (let j = 0; j < 4000; j++) { let s = 0; for (let i = 0; i < ks.length; i++) s += ks[Math.floor(R() * ks.length)][0]; if (s > 0) up++; }
  const v = { days: o.length, lowerPct: r(pc(o), 1), early: r(pc(o.filter(z => z.y < 2019)), 1), late: r(pc(o.filter(z => z.y >= 2019)), 1), above0: r(100 * up / 4000, 1) }; v.pass = v.lowerPct >= 5 && v.early > 0 && v.late > 0 && v.above0 >= 99.6; return v; }
res.tomorrow = forecast("x1", "e1", "k1", P => { const s = P.map(z => z.x1[3]).sort((a, b) => a - b), c = [s[Math.floor(s.length / 3)], s[Math.floor(2 * s.length / 3)]], g = z => z.x1[3] <= c[0] ? 0 : z.x1[3] <= c[1] ? 1 : 2, q = [0, 1, 2].map(k => avg(P.filter(z => g(z) === k).map(z => z.e1))); return z => q[g(z)]; });
res.year12 = forecast("x2", "e2", "k2", P => { const q = avg(P.map(z => z.e2)); return () => q; });
res.tomorrow.b = fit(U.filter(z => z.e1 !== null).map(z => z.x1), U.filter(z => z.e1 !== null).map(z => z.e1)).map(v => r(v, 4));
console.log(JSON.stringify(res, null, 1)); if (process.argv.includes("--write")) fs.writeFileSync(path.join(__dirname, "result.json"), JSON.stringify(res, null, 1) + "\n");

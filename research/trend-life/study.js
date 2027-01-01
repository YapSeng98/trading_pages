#!/usr/bin/env node
/* How gold trends live. Questions and pass marks: PLAN.md, written first. Result: RESULT.md and data/trend-life.json.
   node --max-old-space-size=6000 study.js <15-minute bars> [--write]
   The bars file is float64 records (t seconds UTC, o, h, l, c), oldest first; README.md says how it was made. */
const fs = require("fs"), path = require("path"), vm = require("vm"), ROOT = path.resolve(__dirname, "../..");
const F = require(path.join(ROOT, "assets/xau-feed.js")); global.XauFeed = F;
const src = fs.readFileSync(path.join(ROOT, "assets/xau-engine.js"), "utf8"), box = { module: { exports: {} }, XauFeed: F, console };
vm.runInNewContext(src + "\n;module.exports.S = xStructure; module.exports.A = xAtr;", box); const xS = box.module.exports.S, xA = box.module.exports.A;
const raw = fs.readFileSync(process.argv[2]), f = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), rows = [];
for (let i = 0; i < f.length; i += 5) rows.push([f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]]);
const END = (rows[rows.length - 1][0] + 900) * 1000, SW = { W: 3, D: 5, "4H": 5, "1H": 5, "15M": 5 };
const T = {};
for (const tf of Object.keys(SW)) {
  const k = F.build(rows, tf, 900, END), B = { h: k.map(r => r[2]), l: k.map(r => r[3]), c: k.map(r => r[4]) }, s = xS(B, SW[tf]), dir = new Int8Array(k.length); let d = 0, e = 0;
  for (let i = 0; i < k.length; i++) { while (e < s.events.length && s.events[e].i === i) { d = s.events[e].dir === "bull" ? 1 : -1; e++; } dir[i] = d; }
  T[tf] = { end: k.map(r => (r[6] + 1) / 1000), o: k.map(r => r[1]), h: B.h, l: B.l, c: B.c, dir, atr: xA(B.h, B.l, B.c, 14) };
}
// a week counts as closed from Friday 17:00 New York on, as on the page
T.W.end = T.W.end.map(e => e - 2 * 86400);
const med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null; }, avg = a => a.reduce((x, y) => x + y, 0) / a.length, q = (a, p) => [...a].sort((x, y) => x - y)[Math.floor(p * (a.length - 1))], r = (v, d = 2) => v === null || !isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d;
const year = t => new Date(t * 1000).getUTCFullYear(), cursor = tf => { let i = -1; const e = T[tf].end; return t => { while (i + 1 < e.length && e[i + 1] <= t) i++; return i; }; };
const out = { tested: new Date().toISOString().slice(0, 10), from: new Date(rows[0][0] * 1000).toISOString().slice(0, 10), to: new Date(END).toISOString().slice(0, 10) };

// D1: lives of trends
out.life = {};
for (const [tf, ages] of [["W", [4, 8, 13, 26, 39]], ["D", [5, 10, 20, 40, 60]], ["4H", [6, 12, 30, 60, 120]]]) {
  const d = T[tf].dir, L = []; let s = -1;
  for (let i = 0; i <= d.length; i++) if (i === d.length || (i && d[i] !== d[i - 1])) { if (s >= 0 && d[s] !== 0) L.push({ n: i - s, dir: d[s], open: i === d.length, mv: (T[tf].c[i - 1] / T[tf].c[s] - 1) * 100 * d[s] }); s = i; } else if (s < 0) s = i;
  const done = L.slice(1).filter(x => !x.open), side = k => { const a = done.filter(x => x.dir === k).map(x => x.n); return { n: a.length, median: med(a), p25: q(a, .25), p75: q(a, .75), max: Math.max(...a) }; };
  out.life[tf] = { up: side(1), down: side(-1), byAge: ages.map(g => { const a = done.filter(x => x.n >= g).map(x => x.n - g); return { age: g, reached: a.length, of: done.length, moreMedian: med(a), more25: q(a, .25), more75: q(a, .75), halfAgain: r(100 * a.filter(x => x >= g / 2).length / a.length, 0) }; }) };
}
// daily table
const D = T.D, cw = cursor("W"), c4 = cursor("4H"), day = [];
for (let i = 0; i < D.c.length; i++) { const w = cw(D.end[i]), h = c4(D.end[i]); if (w < 20 || h < 0) { day.push(null); continue; } const a = [T.W.dir[w], D.dir[i], T["4H"].dir[h]]; day.push({ i, t: D.end[i], s: a[0] && a[0] === a[1] && a[1] === a[2] ? a[0] : 0 }); }
const rng = D.h.map((h, i) => (h - D.l[i]) / D.c[i] * 100), ok = day.filter(x => x && x.i >= 60);
// D2: what came after each state; overlapping windows, so the error bar uses blocks of one month
function boot(items, stat, n = 4000) { const g = {}; items.forEach(x => (g[x.m] = g[x.m] || []).push(x)); const ks = Object.keys(g); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, o = []; for (let b = 0; b < n; b++) { const s = []; for (let k = 0; k < ks.length; k++) s.push(...g[ks[Math.floor(rnd() * ks.length)]]); const v = stat(s); if (isFinite(v)) o.push(v); } return o.sort((a, b) => a - b); }
out.after = {};
for (const H of [5, 20]) { const x = ok.filter(z => z.i + H < D.c.length).map(z => ({ s: z.s, v: (D.c[z.i + H] / D.c[z.i] - 1) * 100, y: year(z.t), m: new Date(z.t * 1000).toISOString().slice(0, 7) })), one = a => ({ n: a.length, up: r(100 * a.filter(z => z.v > 0).length / a.length, 1), mean: r(avg(a.map(z => z.v))) });
  const g = k => x.filter(z => z.s === k), diff = k => { const st = s => avg(s.filter(z => z.s === k).map(z => z.v)) - avg(s.map(z => z.v)), b = boot(x, st, 2000); return { extra: r(st(x)), lo: r(b[Math.floor(.025 * b.length)]), hi: r(b[Math.floor(.975 * b.length)]) }; };
  out.after[H] = { all: one(x), up: { ...one(g(1)), ...diff(1) }, down: { ...one(g(-1)), ...diff(-1) }, mixed: { ...one(g(0)), ...diff(0) }, early: { up: one(g(1).filter(z => z.y < 2019)), down: one(g(-1).filter(z => z.y < 2019)) }, late: { up: one(g(1).filter(z => z.y >= 2019)), down: one(g(-1).filter(z => z.y >= 2019)) } }; }
// D3: volatility persistence
{ const x = []; for (const z of ok) if (z.i + 5 < D.c.length) { const a = avg(rng.slice(z.i - 19, z.i + 1)), b = avg(rng.slice(z.i + 1, z.i + 6)), base = z.i >= 270 ? med(rng.slice(z.i - 249, z.i + 1)) : null; x.push({ a, b, base }); } const la = x.map(z => Math.log(z.a)), lb = x.map(z => Math.log(z.b)), ma = avg(la), mb = avg(lb), cov = avg(la.map((v, i) => (v - ma) * (lb[i] - mb))), c = cov / Math.sqrt(avg(la.map(v => (v - ma) ** 2)) * avg(lb.map(v => (v - mb) ** 2))); const y = x.filter(z => z.base), hi = y.filter(z => z.a > z.base), lo = y.filter(z => z.a <= z.base);
  out.vol = { corr: r(c), wideNextWhenWide: r(100 * hi.filter(z => z.b > z.base).length / hi.length, 0), wideNextWhenQuiet: r(100 * lo.filter(z => z.b > z.base).length / lo.length, 0), ratio: { p10: r(q(x.map(z => z.b / z.a), .1)), median: r(med(x.map(z => z.b / z.a))), p90: r(q(x.map(z => z.b / z.a), .9)) } }; }
// round 2: usual rates for the range forecast, by thirds of (last 20 days' range / the year's median)
{ const x = []; for (const z of ok) if (z.i >= 270 && z.i + 5 < D.c.length) { const base = med(rng.slice(z.i - 249, z.i + 1)); x.push({ q: avg(rng.slice(z.i - 19, z.i + 1)) / base, w: avg(rng.slice(z.i + 1, z.i + 6)) > base }); }
  const c1 = q(x.map(z => z.q), 1 / 3), c2 = q(x.map(z => z.q), 2 / 3), one = a => ({ n: a.length, wider: r(100 * a.filter(z => z.w).length / a.length, 0) });
  out.range5 = { cuts: [r(c1, 3), r(c2, 3)], all: one(x), thirds: [one(x.filter(z => z.q <= c1)), one(x.filter(z => z.q > c1 && z.q <= c2)), one(x.filter(z => z.q > c2))] }; }
// D4: state persistence over 5 days
{ const p = {}; for (const k of [1, -1, 0]) { const a = ok.filter(z => z.s === k && day[z.i + 5]); p[k === 1 ? "up" : k ? "down" : "mixed"] = { n: a.length, same: r(100 * a.filter(z => day[z.i + 5].s === k).length / a.length, 0), opposite: k ? r(100 * a.filter(z => day[z.i + 5].s === -k).length / a.length, 1) : null }; } out.state5 = p; }
// T1: the rule's trades, split by efficiency
const er = D.c.map((c, i) => { if (i < 60) return null; let s = 0; for (let k = i - 59; k <= i; k++) s += Math.abs(D.c[k] - D.c[k - 1]); return Math.abs(c - D.c[i - 60]) / s; }), erBase = er.map((v, i) => i >= 810 ? med(er.slice(i - 749, i + 1)) : null);
const cs = { W: cursor("W"), D: cursor("D"), "4H": cursor("4H"), "1H": cursor("1H") }, M = T["15M"], tr = []; let pos = null, prev = 0;
for (let i = 1; i < M.c.length; i++) { const t = M.end[i], ix = { W: cs.W(t), D: cs.D(t), "4H": cs["4H"](t), "1H": cs["1H"](t) };
  if (pos) { const S = pos.sp, bad = pos.d > 0 ? M.l[i] : M.h[i] + S, good = pos.d > 0 ? M.h[i] : M.l[i] + S; let x = null; if (pos.d * (bad - pos.sl) <= 0) { const o = pos.d > 0 ? M.o[i] : M.o[i] + S; x = pos.d * (o - pos.sl) < 0 ? o : pos.sl; } else if (pos.d * (good - pos.tp) >= 0) x = pos.tp;
    if (x !== null) { const nights = Math.floor(t / 86400) - Math.floor(pos.t / 86400); tr.push({ ...pos, out: t, R: (pos.d * (x - pos.e) - (pos.d > 0 ? pos.e * .075 / 365 * nights : 0)) / pos.risk, y: year(pos.t), m: new Date(pos.t * 1000).toISOString().slice(0, 7) }); pos = null; } }
  const dirs = [T.W.dir[ix.W] || 0, T.D.dir[ix.D] || 0, T["4H"].dir[ix["4H"]] || 0, T["1H"].dir[ix["1H"]] || 0, M.dir[i]], a = ix.W >= 59 && dirs.every(z => z && z === dirs[0]) ? dirs[0] : 0;
  if (a && a !== prev && !pos && !F.closed(t)) { const atr = T["1H"].atr[ix["1H"]], sp = M.c[i] * 1.5e-4, e = a > 0 ? M.c[i] + sp : M.c[i], risk = 3 * atr; pos = { t, d: a, e, sp, risk, sl: e - a * risk, tp: e + a * 3 * risk, er: er[ix.D], eb: erBase[ix.D], qt: avg(rng.slice(ix.D - 4, ix.D + 1)) / avg(rng.slice(ix.D - 19, ix.D + 1)) }; }
  prev = a; }
const one = a => a.length ? { n: a.length, avgR: r(avg(a.map(z => z.R)), 3), win: r(100 * a.filter(z => z.R > 0).length / a.length, 0) } : { n: 0 }, U = tr.filter(z => z.eb), tren = z => z.er >= z.eb, dif = s => avg(s.filter(tren).map(z => z.R)) - avg(s.filter(z => !tren(z)).map(z => z.R)), bs = boot(U, dif);
out.rule = { all: one(tr), from2011: one(tr.filter(z => z.y >= 2011)), trending: one(U.filter(tren)), not: one(U.filter(z => !tren(z))), diff: r(dif(U), 3), early: r(dif(U.filter(z => z.y < 2019)), 3), late: r(dif(U.filter(z => z.y >= 2019)), 3), pAbove0: r(100 * bs.filter(v => v > 0).length / bs.length, 1) };
out.rule.pass = out.rule.early > 0 && out.rule.late > 0 && out.rule.diff >= .15 && out.rule.pAbove0 >= 95;
// T2: the same trades, split by a market that has gone quiet
{ const isQ = z => z.qt < .8, d2 = s => avg(s.filter(isQ).map(z => z.R)) - avg(s.filter(z => !isQ(z)).map(z => z.R)), b2 = boot(U, d2);
  out.quiet = { quiet: one(U.filter(isQ)), not: one(U.filter(z => !isQ(z))), diff: r(d2(U), 3), early: r(d2(U.filter(z => z.y < 2019)), 3), late: r(d2(U.filter(z => z.y >= 2019)), 3), pBelow0: r(100 * b2.filter(v => v < 0).length / b2.length, 1) };
  out.quiet.pass = out.quiet.early < 0 && out.quiet.late < 0 && out.quiet.diff <= -.15 && out.quiet.pBelow0 >= 97.5; }
out.now = { er: r(er[er.length - 1]), base: r(erBase[erBase.length - 1]) };
console.log(JSON.stringify(out, null, 1));
if (process.argv.includes("--write")) fs.writeFileSync(path.join(ROOT, "data/trend-life.json"), JSON.stringify(out) + "\n");
if (process.env.TRADES) fs.writeFileSync(process.env.TRADES, JSON.stringify(tr.map(z => [z.t, z.d, z.R])));

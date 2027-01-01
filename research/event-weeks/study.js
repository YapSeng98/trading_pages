#!/usr/bin/env node
/* Event weeks against the range model M1. Plan and pass marks: PLAN.md, written first. Result: RESULT.md, result.json.
   node --max-old-space-size=6000 study.js <bars.bin from ../trend-life/bars.py> [--write] */
const fs = require("fs"), path = require("path"), ROOT = path.resolve(__dirname, "../.."), F = require(path.join(ROOT, "assets/xau-feed.js"));
const raw = fs.readFileSync(process.argv[2]), f = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), ROWS = [];
for (let i = 0; i < f.length; i += 5) ROWS.push([f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]]);
if (ROWS[ROWS.length - 1][0] * 1000 >= Date.UTC(2027, 0, 1)) throw new Error("prices from 2027 are the holdout");
const EV = JSON.parse(fs.readFileSync(path.join(__dirname, "events.json"))), DAY = 86400000, iso = t => new Date(t).toISOString().slice(0, 10);
const avg = a => a.reduce((x, y) => x + y, 0) / a.length, med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const weekday = t => { const d = new Date(t).getUTCDay(), s = iso(t).slice(5); return d > 0 && d < 6 && s !== "12-25" && s !== "01-01"; };
const step = (day, n) => { let t = Date.parse(day + "T00:00:00Z"); while (n) { t += DAY; if (weekday(t)) n--; } return iso(t); };
const next5 = day => [1, 2, 3, 4, 5].map(n => step(day, n));
const clip = p => Math.min(.95, Math.max(.05, p)), dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0), sig = v => 1 / (1 + Math.exp(-v));
// fit and solve are those of ../forecast-models/study.js
function solve(A, g) { const n = g.length, M = A.map((r, i) => [...r, g[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;[M[i], M[p]] = [M[p], M[i]]; for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; } } return M.map((r, i) => r[n] / r[i]); }
function fit(X, y) { const n = X[0].length; let b = new Array(n).fill(0); for (let it = 0; it < 30; it++) { const g = new Array(n).fill(0), H = [...Array(n)].map(() => new Array(n).fill(0)); X.forEach((x, r) => { const p = sig(dot(x, b)), v = p * (1 - p); for (let a = 0; a < n; a++) { if (!x[a]) continue; g[a] += x[a] * (y[r] - p); for (let c = 0; c < n; c++) H[a][c] += x[a] * x[c] * v; } }); for (let a = 0; a < n; a++) { H[a][a] += 1e-3; g[a] -= 1e-3 * b[a]; } const s = solve(H, g); b = b.map((v, j) => v + s[j]); if (Math.max(...s.map(Math.abs)) < 1e-9) break; } return b; }

function days(rows) {                                            // one record per close: M1's inputs, the outcome and when it was known
  const END = (rows[rows.length - 1][0] + 900) * 1000, D = F.build(rows, "D", 900, END), W = F.build(rows, "W", 900, END).map(k => k[6] + 1 - 2 * DAY);
  const rg = D.map(k => (k[2] - k[3]) / k[4] * 100), o = []; let w = -1;
  for (let i = 0; i < D.length; i++) {
    const t = D[i][6] + 1; while (w + 1 < W.length && W[w + 1] <= t) w++; if (i < 270 || w < 60 || i + 5 >= D.length) continue;
    const base = med(rg.slice(i - 249, i + 1)), fut = avg(rg.slice(i + 1, i + 6)), day = iso(D[i][6]);
    o.push({ day, t, y: new Date(t).getUTCFullYear(), m: day.slice(0, 7), known: D[i + 5][6] + 1, wide: +(fut > base), ratio: fut / base, x: [1, Math.log(rg[i] / base), Math.log(avg(rg.slice(i - 4, i + 1)) / base), Math.log(avg(rg.slice(i - 19, i + 1)) / base)] });
  }
  return o;
}
function unknowable(kind, z, win) { return kind === "fed" ? z.day >= "2020-03-01" && z.day <= "2020-03-17" : win.some(d => d >= "2013-10-01" && d <= "2013-11-30" || d >= "2025-10-01" && d <= "2026-02-28"); }
function sample(U, kind, shift) { const S = new Set(EV[kind].map(d => shift ? step(d, shift) : d)); return U.map(z => ({ ...z, win: next5(z.day) })).filter(z => !unknowable(kind, z, z.win)).map(z => ({ ...z, ev: +z.win.some(d => S.has(d)) })); }
function walk(S, from, plus) { const o = []; for (let y = from; y <= 2026; y++) { const P = S.filter(z => z.known < Date.UTC(y, 0, 1)), Y = P.map(z => z.wide), a = fit(P.map(z => z.x), Y), b = plus ? fit(P.map(z => [...z.x, z.ev]), Y) : a; for (const z of S) if (z.y === y) { const q = clip(sig(dot(z.x, a))), p = plus ? clip(sig(dot([...z.x, z.ev], b))) : q; o.push({ day: z.day, y, m: z.m, ev: z.ev, h: z.wide, ratio: z.ratio, q, p, u: (q - z.wide) ** 2, e: (q - z.wide) ** 2 - (p - z.wide) ** 2 }); } } return o; }
const r = (v, d = 2) => +v.toFixed(d), low = a => r(100 * avg(a.map(z => z.e)) / avg(a.map(z => z.u)));
function judge(o) {
  const g = {}; o.forEach(z => g[z.m] = (g[z.m] || 0) + z.e); const ks = Object.values(g); let s = 7, pos = 0; const R = () => (s = s * 16807 % 2147483647) / 2147483647, N = 20000;
  for (let b = 0; b < N; b++) { let e = 0; for (let k = 0; k < ks.length; k++) e += ks[Math.floor(R() * ks.length)]; if (e > 0) pos++; }
  const j = { n: o.length, eventDays: o.filter(z => z.ev).length, m1Brier: r(avg(o.map(z => z.u)), 4), withEventBrier: r(avg(o.map(z => (z.p - z.h) ** 2)), 4), lowerPct: low(o), early: low(o.filter(z => z.y < 2019)), late: low(o.filter(z => z.y >= 2019)), pAbove0: r(100 * pos / N) };
  j.pass = j.lowerPct >= 2 && j.early > 0 && j.late > 0 && j.pAbove0 >= 99.75;
  for (const [k, v] of [["withEvent", 1], ["without", 0]]) { const a = o.filter(z => z.ev === v); j[k] = { m1Said: r(100 * avg(a.map(z => z.q)), 1), happened: r(100 * avg(a.map(z => z.h)), 1), medianRangeOverNormal: r(med(a.map(z => z.ratio)), 3) }; }
  return j;
}
const U = days(ROWS), base = walk(U, 2010, false), res = { tested: "2027-01-02", to: iso(ROWS[ROWS.length - 1][0] * 1000), m1Check: { n: base.length, brier: r(avg(base.map(z => z.u)), 4), published: .1945 } };
const cut = ROWS[ROWS.length - 1][0] - 120 * 86400, U2 = days(ROWS.filter(x => x[0] < cut)); res.lookAhead = {};
for (const k of ["fed", "cpi", "jobs"]) {
  const S = sample(U, k), o = walk(S, 2012, true); res[k] = judge(o); res[k].weight = r(fit(S.map(z => [...z.x, z.ev]), S.map(z => z.wide))[4], 3);
  res[k].moved10Days = low(walk(sample(U, k, 10), 2012, true));
  const was = new Map(o.map(z => [z.day, z])), again = walk(sample(U2, k), 2012, true); res.lookAhead[k] = { compared: again.length, different: again.filter(z => { const a = was.get(z.day); return !a || a.p !== z.p || a.q !== z.q || a.ev !== z.ev; }).length };
}
console.log(JSON.stringify(res, null, 1)); if (process.argv.includes("--write")) fs.writeFileSync(path.join(__dirname, "result.json"), JSON.stringify(res, null, 1) + "\n");

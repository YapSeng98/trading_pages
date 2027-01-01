#!/usr/bin/env node
/* Two forecast models, walk-forward. Plan and pass marks: PLAN.md, written first. Result: RESULT.md, data/forecast-models.json.
   node --max-old-space-size=6000 study.js <bars.bin from ../trend-life/bars.py> [--write] */
const fs = require("fs"), path = require("path"), ROOT = path.resolve(__dirname, "../.."), F = require(path.join(ROOT, "assets/xau-feed.js")); global.XauFeed = F;
const E = require(path.join(ROOT, "assets/xau-engine.js")), raw = fs.readFileSync(process.argv[2]), f = new Float64Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)), rows = [];
for (let i = 0; i < f.length; i += 5) rows.push([f[i], f[i + 1], f[i + 2], f[i + 3], f[i + 4]]);
const END = (rows[rows.length - 1][0] + 900) * 1000, K = {}; for (const tf of ["W", "D", "4H"]) K[tf] = F.build(rows, tf, 900, END);
const cfg = Object.fromEntries(E.XAU_TFS.map(c => [c.tf || c.id || c.key || c.name, c])), avg = a => a.reduce((x, y) => x + y, 0) / a.length, med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const D = K.D, rg = D.map(k => (k[2] - k[3]) / k[4] * 100), endW = K.W.map(k => k[6] + 1 - 2 * 86400000), end4 = K["4H"].map(k => k[6] + 1);
const sgn = t => t.trend === "bullish" ? 1 : t.trend === "bearish" ? -1 : 0, out = []; let w = -1, h = -1;
function read(tf, k) { return E.xAnalyzeTf(cfg[tf], k, k[k.length - 1][6] + 1); }
const KEEP = { W: 300, D: 600, "4H": 800 };
for (let i = 0; i < D.length; i++) {
  const t = D[i][6] + 1; while (w + 1 < endW.length && endW[w + 1] <= t) w++; while (h + 1 < end4.length && end4[h + 1] <= t) h++;
  if (i < 270 || w < 60) continue;
  const T = [read("W", K.W.slice(Math.max(0, w + 1 - KEEP.W), w + 1)), read("D", D.slice(Math.max(0, i + 1 - KEEP.D), i + 1)), read("4H", K["4H"].slice(Math.max(0, h + 1 - KEEP["4H"]), h + 1))], s = T.map(sgn), c = D[i][4], atr = T[1].atr;
  const st = s[0] && s[0] === s[1] && s[1] === s[2] ? s[0] : 0, far = (x, to) => { const l = to > 0 ? x.swingHigh : x.swingLow; return typeof l === "number" ? Math.max(0, (l - c) * to) / atr : 5; };
  let d = 5; if (st) d = Math.min(...T.map(x => far(x, -st))); else for (const k of [1, -1]) { const odd = [0, 1, 2].filter(j => s[j] !== k); if (odd.length === 1) d = Math.min(d, far(T[odd[0]], k)); }
  const base = med(rg.slice(i - 249, i + 1)); out.push({ i, t, y: new Date(t).getUTCFullYear(), m: new Date(t).toISOString().slice(0, 7), st, d: Math.min(5, d), base, x1: [1, Math.log(rg[i] / base), Math.log(avg(rg.slice(i - 4, i + 1)) / base), Math.log(avg(rg.slice(i - 19, i + 1)) / base)] });
}
const at = new Map(out.map(z => [z.i, z])); for (const z of out) { const n = at.get(z.i + 5); if (!n) continue; z.wide = +(avg(rg.slice(z.i + 1, z.i + 6)) > z.base); z.same = +(n.st === z.st); z.known = n.t; z.x2 = z.st ? [+(z.st > 0), +(z.st < 0), 0, Math.log(1 + z.d), 0] : [0, 0, 1, 0, Math.log(1 + z.d)]; }
const U = out.filter(z => z.known), clip = p => Math.min(.95, Math.max(.05, p)), dot = (a, b) => a.reduce((s, v, j) => s + v * b[j], 0), sig = v => 1 / (1 + Math.exp(-v));
function fit(X, y) { const n = X[0].length; let b = new Array(n).fill(0); for (let it = 0; it < 30; it++) { const g = new Array(n).fill(0), H = [...Array(n)].map(() => new Array(n).fill(0)); X.forEach((x, r) => { const p = sig(dot(x, b)), v = p * (1 - p); for (let a = 0; a < n; a++) { if (!x[a]) continue; g[a] += x[a] * (y[r] - p); for (let c = 0; c < n; c++) H[a][c] += x[a] * x[c] * v; } }); for (let a = 0; a < n; a++) { H[a][a] += 1e-3; g[a] -= 1e-3 * b[a]; } const s = solve(H, g); b = b.map((v, j) => v + s[j]); if (Math.max(...s.map(Math.abs)) < 1e-9) break; } return b; }
function solve(A, g) { const n = g.length, M = A.map((r, i) => [...r, g[i]]); for (let i = 0; i < n; i++) { let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;[M[i], M[p]] = [M[p], M[i]]; for (let r = 0; r < n; r++) if (r !== i) { const k = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= k * M[i][c]; } } return M.map((r, i) => r[n] / r[i]); }
function thirds(P) { const v = P.map(z => z.x1[3]).sort((a, b) => a - b), c = [v[Math.floor(v.length / 3)], v[Math.floor(2 * v.length / 3)]], g = z => z.x1[3] <= c[0] ? 0 : z.x1[3] <= c[1] ? 1 : 2, r = [0, 1, 2].map(k => avg(P.filter(z => g(z) === k).map(z => z.wide))); return z => r[g(z)]; }
function states(P) { const r = {}; for (const k of [1, -1, 0]) r[k] = avg(P.filter(z => z.st === k).map(z => z.same)); return z => r[z.st]; }
function run(xk, yk, usual) { const o = []; for (let y = 2010; y <= 2026; y++) { const t0 = Date.UTC(y, 0, 1), P = U.filter(z => z.known < t0), b = fit(P.map(z => z[xk]), P.map(z => z[yk])), u = usual(P); for (const z of U) if (z.y === y) { const p = clip(sig(dot(z[xk], b))), q = clip(u(z)); o.push({ y, m: z.m, p, q, h: z[yk], e: (q - z[yk]) ** 2 - (p - z[yk]) ** 2, u: (q - z[yk]) ** 2 }); } } return o; }
function judge(o) { const part = a => 100 * avg(a.map(z => z.e)) / avg(a.map(z => z.u)), g = {}; o.forEach(z => { const q = g[z.m] = g[z.m] || [0, 0]; q[0] += z.e; q[1]++; }); const ks = Object.values(g); let s = 7; const R = () => (s = s * 16807 % 2147483647) / 2147483647; let pos = 0; for (let b = 0; b < 4000; b++) { let e = 0; for (let k = 0; k < ks.length; k++) e += ks[Math.floor(R() * ks.length)][0]; if (e > 0) pos++; }
  const r = v => Math.round(v * 100) / 100, j = { n: o.length, usualBrier: +avg(o.map(z => z.u)).toFixed(4), modelBrier: +avg(o.map(z => (z.p - z.h) ** 2)).toFixed(4), lowerPct: r(part(o)), early: r(part(o.filter(z => z.y < 2019))), late: r(part(o.filter(z => z.y >= 2019))), pAbove0: r(100 * pos / 4000), calibration: [0, .2, .4, .6, .8].map(a => { const c = o.filter(z => z.p >= a && z.p < a + .2); return c.length ? { said: r(100 * avg(c.map(z => z.p))), happened: r(100 * avg(c.map(z => z.h))), n: c.length } : null; }).filter(Boolean) }; j.pass = j.lowerPct >= 5 && j.early > 0 && j.late > 0 && j.pAbove0 >= 99; return j; }
const res = { tested: "2027-01-01", to: new Date(END).toISOString().slice(0, 10), m1: judge(run("x1", "wide", thirds)), m2: judge(run("x2", "same", states)) };
// the weights the page would use, fitted on every day known
res.m1.b = fit(U.map(z => z.x1), U.map(z => z.wide)).map(v => +v.toFixed(4)); res.m2.b = fit(U.map(z => z.x2), U.map(z => z.same)).map(v => +v.toFixed(4));
console.log(JSON.stringify(res, null, 1)); if (process.argv.includes("--write")) fs.writeFileSync(path.join(ROOT, "data/forecast-models.json"), JSON.stringify(res) + "\n");
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify(out.slice(-400).map(z => [z.t, z.st, +z.d.toFixed(4), ...z.x1.slice(1).map(v => +v.toFixed(4))])));

// Three confirmations for the rule's signals, fixed in SIGNAL-PLAN.md before this ran (2026-12-01, owner: "see what can
// add on for more strong and valid signal"):
//   C1 gold's own 365-day change points the signal's way (at the last finished daily close before the signal);
//   C2 the broad dollar (FRED DTWEXBGS) is on the other side of its 50-day average (last value dated before the signal's
//      New York date);
//   C3 no FOMC statement in the next 24 hours (scheduled meetings 2011-2026, the Fed's own calendar pages; 2:00 pm NY).
// Each is judged on both exits against the rule's own signals by the four marks in the plan.
// usage: node --max-old-space-size=8000 signal_check.js [--write]   (--write: the result into data/xau-backtest.json, `confirm`)
const L = require("./lib"), S = require("./sim"), fs = require("fs"), path = require("path");
const st = S.loadStates("full"), X = L.source("duk", 2010, 2026), a = st.a, C = S.C;
let ready = -1; for (let i = 0; i < st.n; i++) if (!Number.isNaN(a[i * C + 1])) { ready = a[i * C]; break; }
const from = Math.max(ready, X.t[0]), to = Math.min(a[(st.n - 1) * C], X.t[X.n - 1]), yrs = (to - from) / 86400 / 365.25;
// overnight interest 7.5% a year on both sides, as report.js and proof_check.js (Accountant, 2026-12-15)
const base = { delay: 1, cooldown: 0, maxHold: 60000, spreadBp: 1.5, swapRate: 0.075, swapRateShort: 0.075, stopAtr: 3 };
const EXITS = { "target 3R": { mgmt: "fix", fixR: 3 }, "trailing stop": { mgmt: "trail", trail: 2, trailEvery: 86400, regimeExit: true } };
const W3 = r => (r[1] === r[2] && r[2] === r[3] && r[2] !== 0 ? r[2] : 0), C5 = r => (W3(r) && r[4] === r[2] && r[5] === r[2] ? r[2] : 0);
const SIG = S.rowSignals(st, X, C5, { from, to, regime: W3, onset: true });
const SEG = [["2011-2018", 0, Date.UTC(2019, 0, 1) / 1000], ["2019-2023", Date.UTC(2019, 0, 1) / 1000, Date.UTC(2024, 0, 1) / 1000], ["2024-2026", Date.UTC(2024, 0, 1) / 1000, 1e12]];

// ---------- the three readings ----------
// the 1-minute close at or before a moment
function closeAt(tSec) { const i = L.lowerBound(X.t, tSec + 1) - 1; return i >= 0 ? X.c[i] : NaN; }
// the last broker-day close (17:00 New York) before a moment
function dayClose(tSec) { const off = L.serverOff(tSec), d = Math.floor((tSec + off) / 86400) * 86400 - off; return d; }
function c1(sg) {
  const end = dayClose(sg.t), now = closeAt(end - 60), then = closeAt(end - 365 * 86400 - 60);
  if (!(now > 0) || !(then > 0)) return null;
  return Math.sign(now - then) === sg.dir;
}
// the dollar: values by date, the 50-day average over the last 50 values up to a date
const dxy = fs.readFileSync(path.join(L.DATA, "macro", "DTWEXBGS.csv"), "utf8").trim().split("\n").slice(1).map(l => l.split(",")).filter(x => x[1] && x[1] !== ".").map(x => ({ d: x[0], v: +x[1] }));
function c2(sg) {
  const ny = new Date((sg.t - 5 * 3600) * 1000).toISOString().slice(0, 10);   // New York's date, read on standard time: never a day ahead
  let k = -1; for (let lo = 0, hi = dxy.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (dxy[m].d < ny) { k = m; lo = m + 1; } else hi = m - 1; }
  if (k < 49) return null;
  let s = 0; for (let j = k - 49; j <= k; j++) s += dxy[j].v;
  const above = dxy[k].v > s / 50;
  return sg.dir > 0 ? !above : above;
}
// FOMC statements, 2:00 pm New York on the statement day
const FOMC = ("2011-01-26 2011-03-15 2011-04-27 2011-06-22 2011-08-09 2011-09-21 2011-11-02 2011-12-13 2012-01-25 2012-03-13 2012-04-25 2012-06-20 2012-08-01 2012-09-13 2012-10-24 2012-12-12 " +
  "2013-01-30 2013-03-20 2013-05-01 2013-06-19 2013-07-31 2013-09-18 2013-10-30 2013-12-18 2014-01-29 2014-03-19 2014-04-30 2014-06-18 2014-07-30 2014-09-17 2014-10-29 2014-12-17 " +
  "2015-01-28 2015-03-18 2015-04-29 2015-06-17 2015-07-29 2015-09-17 2015-10-28 2015-12-16 2016-01-27 2016-03-16 2016-04-27 2016-06-15 2016-07-27 2016-09-21 2016-11-02 2016-12-14 " +
  "2017-02-01 2017-03-15 2017-05-03 2017-06-14 2017-07-26 2017-09-20 2017-11-01 2017-12-13 2018-01-31 2018-03-21 2018-05-02 2018-06-13 2018-08-01 2018-09-26 2018-11-08 2018-12-19 " +
  "2019-01-30 2019-03-20 2019-05-01 2019-06-19 2019-07-31 2019-09-18 2019-10-30 2019-12-11 2020-01-29 2020-04-29 2020-06-10 2020-07-29 2020-09-16 2020-11-05 2020-12-16 " +
  "2021-01-27 2021-03-17 2021-04-28 2021-06-16 2021-07-28 2021-09-22 2021-11-03 2021-12-15 2022-01-26 2022-03-16 2022-05-04 2022-06-15 2022-07-27 2022-09-21 2022-11-02 2022-12-14 " +
  "2023-02-01 2023-03-22 2023-05-03 2023-06-14 2023-07-26 2023-09-20 2023-11-01 2023-12-13 2024-01-31 2024-03-20 2024-05-01 2024-06-12 2024-07-31 2024-09-18 2024-11-07 2024-12-18 " +
  "2025-01-29 2025-03-19 2025-05-07 2025-06-18 2025-07-30 2025-09-17 2025-10-29 2025-12-10 2026-01-28 2026-03-18 2026-04-29 2026-06-17 2026-07-29 2026-09-16 2026-10-28 2026-12-09").split(" ")
  .map(d => { const [y, m, dd] = d.split("-").map(Number), t0 = Date.UTC(y, m - 1, dd, 14) / 1000; return t0 + (L.usDst(t0) ? 4 : 5) * 3600; });
function c3(sg) { return !FOMC.some(t => sg.t >= t - 86400 && sg.t < t); }
const CONF = [["C1 gold's 12-month trend", c1], ["C2 the dollar's trend", c2], ["C3 not in the 24 h before the Fed", c3]];

// ---------- scoring ----------
// stored unrounded; the page rounds when it shows them (r3 / r1 are kept as names so the rest reads the same)
const r3 = v => v, r1 = v => v, f = v => (v >= 0 ? "+" : "") + v.toFixed(3);
function score(tr) {
  const s = S.stats(tr, { boot: 200 });
  return { n: s.n, avgR: r3(s.avgR), rPerYear: r1(s.totalR / yrs), maxDD: r1(s.maxDD), win: r1(s.win), segments: SEG.map(([l, a0, b0]) => { const q = tr.filter(x => x.t >= a0 && x.t < b0); return { label: l, n: q.length, avgR: q.length ? r3(L.mean(q.map(x => x.R))) : null }; }) };
}
// do the kept signals' trades beat the dropped ones' (in the rule's own trades) by more than random splits do?
function permP(tr, keep) {
  const R = tr.map(x => x.R), lab = tr.map(x => keep(x.sg)), nk = lab.filter(Boolean).length, n = R.length;
  if (nk < 10 || n - nk < 10) return { kept: nk, dropped: n - nk, diff: null, p: null };
  const tot = R.reduce((s, v) => s + v, 0), diffOf = sk => sk / nk - (tot - sk) / (n - nk);
  const obs = diffOf(R.reduce((s, v, i) => s + (lab[i] ? v : 0), 0)), rnd = L.rng(7), idx = R.map((_, i) => i);
  let ge = 0; const B = 2000;
  for (let b = 0; b < B; b++) { for (let i = n - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0, t = idx[i]; idx[i] = idx[j]; idx[j] = t; } let sk = 0; for (let i = 0; i < nk; i++) sk += R[idx[i]]; if (diffOf(sk) >= obs) ge++; }
  return { kept: nk, dropped: n - nk, diff: r3(obs), p: ge / B };
}
const out = { tested: new Date().toISOString().slice(0, 10), plan: "research/xau-replay/SIGNAL-PLAN.md", from: new Date(from * 1000).toISOString().slice(0, 10), to: new Date(to * 1000).toISOString().slice(0, 10), signals: SIG.length, rule: {}, tests: [] };
console.log("signals", SIG.length, out.from, "->", out.to, yrs.toFixed(1) + " yrs");
const ruleTr = {};
for (const [ex, o] of Object.entries(EXITS)) { ruleTr[ex] = S.run(SIG, X, Object.assign({}, base, o)); out.rule[ex] = score(ruleTr[ex]); const r = out.rule[ex]; console.log("rule " + ex.padEnd(14) + " n=" + r.n + " avg " + f(r.avgR) + "R " + r.rPerYear.toFixed(1) + "R/yr DD " + r.maxDD.toFixed(1) + "R | " + r.segments.map(s => s.label + " " + f(s.avgR)).join(" · ")); }
for (const [name, fn] of CONF) {
  const keep = sg => fn(sg) !== false, t = { name, cover: SIG.filter(sg => fn(sg) !== null).length, keptSignals: SIG.filter(keep).length, exits: {}, passed: true };   // no reading (too early in the history): kept
  console.log("\n" + name + ": keeps " + t.keptSignals + " of " + SIG.length + " signals (" + t.cover + " with a reading)");
  for (const [ex, o] of Object.entries(EXITS)) {
    const tr = S.run(SIG, X, Object.assign({}, base, o, { filter: keep })), s = score(tr), r = out.rule[ex], pp = permP(ruleTr[ex], keep);
    const m1 = s.segments.every((g, i) => g.avgR !== null && r.segments[i].avgR !== null && g.avgR > r.segments[i].avgR), m2 = s.avgR - r.avgR >= 0.05, m3 = pp.p !== null && pp.p < 0.0167, m4 = s.rPerYear >= 0.9 * r.rPerYear && s.maxDD <= r.maxDD;
    const pass = m1 && m2 && m3 && m4; if (!pass) t.passed = false;
    t.exits[ex] = Object.assign(s, { vsRule: r3(s.avgR - r.avgR), split: pp, marks: { everyPeriod: m1, plus005: m2, notChance: m3, perYearAndDD: m4 }, pass });
    console.log("  " + ex.padEnd(14) + " n=" + s.n + " avg " + f(s.avgR) + "R (" + f(s.avgR - r.avgR) + ") " + s.rPerYear.toFixed(1) + "R/yr DD " + s.maxDD.toFixed(1) + "R | " + s.segments.map(g => g.label + " " + f(g.avgR)).join(" · ") +
      " | kept " + pp.kept + " vs dropped " + pp.dropped + " diff " + (pp.diff === null ? "—" : f(pp.diff)) + " p " + (pp.p === null ? "—" : pp.p.toFixed(4)) + " | marks " + [m1, m2, m3, m4].map(v => (v ? "✓" : "✗")).join("") + (pass ? " PASS" : ""));
  }
  console.log("  => " + (t.passed ? "PASSED" : "failed"));
  out.tests.push(t);
}
out.anyPassed = out.tests.some(t => t.passed);
if (process.argv.includes("--write")) {
  const file = path.join(L.REPO, "data", "xau-backtest.json"), d = JSON.parse(fs.readFileSync(file, "utf8"));
  d.confirm = out; fs.writeFileSync(file, JSON.stringify(d, null, 1) + "\n"); console.log("\nwrote confirm into data/xau-backtest.json");
}

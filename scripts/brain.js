#!/usr/bin/env node
/* The daily brain behind gold-signal.html: one short market note and three forecasts a day, locked when written and
   scored five broker days later against the usual rate for the same situation (data/trend-life.json).

     node scripts/brain.js facts            what a writer needs: last close, state, usual rates, allowed prices
     node scripts/brain.js add <file.json>  checks a note and its forecasts, locks them into data/brain.json
     node scripts/brain.js score            scores what is due (the market job also does this after every close)
     node scripts/brain.js check            verifies that no locked forecast was changed

   Forecasts never touch the trading rule. What `add` refuses, and why:
   - a second forecast for the same close, or one written after the market has traded 3 hours past that close, so
     nobody forecasts with part of the answer in hand;
   - sources dated in the future or older than 8 days, and fewer than two of them;
   - a gold price in the note that is not in data/xau-state.json (within $1), so no price comes from a web search;
   - probabilities outside 5% to 95%, and wording that tells people to buy or sell.
   The note also carries a news reading for gold (news.lean 1 helps, 0 mixed, -1 weighs, and why), locked with the forecast
   together with the headlines and the calendar as they stood. It only ever adds a caution to a signal; it is scored on its
   own (did gold move that way in 5 days), apart from the trades.
   Each forecast carries a hash of itself and the one before it, so a later edit breaks the chain. */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const ROOT = path.resolve(__dirname, ".."), at = f => path.join(ROOT, "data", f);
const read = f => { try { return JSON.parse(fs.readFileSync(at(f), "utf8")); } catch (e) { return null; } };
const write = (f, o) => fs.writeFileSync(at(f), JSON.stringify(o, null, 1) + "\n");
const SGT = ms => new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace("T", " ") + " SGT";
const ms = s => Date.parse(String(s).replace(" SGT", ":00+08:00").replace(" ", "T"));
const avg = a => a.reduce((x, y) => x + y, 0) / a.length, med = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2; };
const r = (v, d) => Math.round(v * 10 ** d) / 10 ** d, NAME = { "1": "up", "-1": "down", "0": "mixed" }, KEYS = ["up", "wider", "same"];

/* The last 300 finished broker days with the big three's reading at each close: [date, close ms, h, l, c, state, d]. d is the
   distance, in daily ATR and at most 5, to the nearest close that would change the reading, as research/forecast-models has it. */
function distance(K, t) {
  const F = require(path.join(ROOT, "assets/xau-feed.js")); global.XauFeed = F; const E = require(path.join(ROOT, "assets/xau-engine.js")), keep = { W: 300, D: 600, "4H": 800 };
  const T = ["W", "D", "4H"].map(tf => { const k = K[tf].filter(x => x[6] + 1 - (tf === "W" ? 2 * 86400000 : 0) <= t).slice(-keep[tf]); return E.xAnalyzeTf(E.XAU_TFS.find(c => c.tf === tf), k, k[k.length - 1][6] + 1); });
  const s = T.map(x => x.trend === "bullish" ? 1 : x.trend === "bearish" ? -1 : 0), day = K.D.filter(x => x[6] + 1 <= t).pop(), c = day[4], far = (x, to) => { const l = to > 0 ? x.swingHigh : x.swingLow; return typeof l === "number" ? Math.max(0, (l - c) * to) / T[1].atr : 5; };
  let d = 5; if (s[0] && s[0] === s[1] && s[1] === s[2]) d = Math.min(...T.map(x => far(x, -s[0]))); else for (const k of [1, -1]) { const odd = [0, 1, 2].filter(j => s[j] !== k); if (odd.length === 1) d = Math.min(d, far(T[odd[0]], k)); }
  return r(Math.min(5, d), 3);
}
function saveDays(K) {
  const F = require(path.join(ROOT, "assets/xau-feed.js")), box = { module: { exports: {} }, XauFeed: F };
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, "assets/xau-engine.js"), "utf8") + "\n;module.exports.S = xStructure;", box);
  const T = {};
  for (const [tf, sw] of [["W", 3], ["D", 5], ["4H", 5]]) {
    const k = K[tf], s = box.module.exports.S({ h: k.map(x => x[2]), l: k.map(x => x[3]), c: k.map(x => x[4]) }, sw); let d = 0, e = 0;
    T[tf] = k.map((x, i) => { while (e < s.events.length && s.events[e].i === i) d = s.events[e++].dir === "bull" ? 1 : -1; return [x[6] + 1 - (tf === "W" ? 2 * 86400000 : 0), d]; });
  }
  const last = (tf, t) => { let v = 0; for (const [e, d] of T[tf]) { if (e > t) break; v = d; } return v; };
  const days = K.D.slice(-300).map(x => { const t = x[6] + 1, a = [last("W", t), last("D", t), last("4H", t)]; return [new Date(x[6]).toISOString().slice(0, 10), t, r(x[2], 2), r(x[3], 2), r(x[4], 2), a[0] && a[0] === a[1] && a[1] === a[2] ? a[0] : 0]; });
  const had = new Map(((read("xau-days.json") || {}).days || []).filter(x => x.length > 6).map(x => [x[0] + x[4] + x[5], x[6]]));   // worked out once a day
  days.forEach((x, i) => { const k = x[0] + x[4] + x[5]; x[6] = had.has(k) ? had.get(k) : i >= days.length - 60 ? distance(K, x[1]) : null; });
  const old = read("xau-days.json"); if (old && JSON.stringify(old.days) === JSON.stringify(days)) return false;
  fs.writeFileSync(at("xau-days.json"), JSON.stringify({ updated: SGT(Date.now()), what: "broker days (17:00 New York): date, close time ms, high, low, close, big three (1 up, -1 down, 0 mixed), distance in daily ATR to the nearest close that changes it", days }) + "\n"); return true;
}
const load = () => read("brain.json") || { updated: null, note: null, notes: [], forecasts: [], results: {}, score: null };
const hash = (f, prev) => { const { hash: _, ...x } = f; return crypto.createHash("sha256").update(prev + JSON.stringify(x)).digest("hex").slice(0, 16); };
function check(B) { let p = ""; for (const f of B.forecasts) { if (hash(f, p) !== f.hash) throw new Error("forecast " + f.id + " was changed after it was locked"); p = f.hash; } return B.forecasts.length; }
/* the two models that passed in research/forecast-models: a starting point, not the yardstick. They were too low below 20%
   and 45%, and a correction failed its test, so the page writes "20% or less" and "45% or less" there; the raw number is what is stored and scored. */
function model(days, M) {
  if (!M) return null; const d = days[days.length - 1], rg = days.map(x => (x[2] - x[3]) / x[4] * 100), base = med(rg.slice(-250)), p = (x, { b }) => r(Math.min(.95, Math.max(.05, 1 / (1 + Math.exp(-x.reduce((s, v, j) => s + v * b[j], 0))))), 3), o = {};
  if (M.m1 && M.m1.pass) o.wider = p([1, Math.log(rg[rg.length - 1] / base), Math.log(avg(rg.slice(-5)) / base), Math.log(avg(rg.slice(-20)) / base)], M.m1);
  if (M.m2 && M.m2.pass && typeof d[6] === "number") { const l = Math.log(1 + d[6]); o.same = p(d[5] ? [+(d[5] > 0), +(d[5] < 0), 0, l, 0] : [0, 0, 1, 0, l], M.m2); } return o;
}
function now(days, L) {                                          // the situation at the last finished close and its usual rates
  const i = days.length - 1, rg = days.map(d => (d[2] - d[3]) / d[4] * 100), base = med(rg.slice(-250)), q = avg(rg.slice(-20)) / base, t = q <= L.range5.cuts[0] ? 0 : q <= L.range5.cuts[1] ? 1 : 2, state = NAME[days[i][5]];
  return { day: days[i][0], closeMs: days[i][1], close: days[i][4], state, width: r(q, 2), base: r(base, 4), usual: { up: r(L.after["5"].all.up / 100, 3), wider: L.range5.thirds[t].wider / 100, same: L.state5[state].same / 100 }, model: model(days, read("forecast-models.json")) };
}
function score(B, days) {
  let n = 0;
  for (const f of B.forecasts) {
    if (B.results[f.id]) continue; const i = days.findIndex(d => d[0] === f.day); if (i < 0 || i + 5 >= days.length) continue;
    const w = days.slice(i + 1, i + 6), e = w[4], rng = avg(w.map(d => (d[2] - d[3]) / d[4] * 100));
    B.results[f.id] = { day: e[0], close: e[4], range: r(rng, 3), state: NAME[e[5]], hit: { up: +(e[4] > f.close), wider: +(rng > f.base), same: +(NAME[e[5]] === f.state) } }; n++;
  }
  const done = B.forecasts.filter(f => B.results[f.id]), S = { scored: done.length, windows: Math.floor(done.length / 5), need: 200, by: {} }, sq = (p, h) => (p - h) ** 2;
  for (const k of KEYS) { if (!done.length) break; const h = f => B.results[f.id].hit[k], own = avg(done.map(f => sq(f.p[k], h(f)))), usual = avg(done.map(f => sq(f.usual[k], h(f)))); S.by[k] = { brier: r(own, 4), usual: r(usual, 4), said: r(avg(done.map(f => f.p[k])), 3), happened: r(avg(done.map(h)), 3) }; }
  // the models' own numbers, scored on the same days: does the writer add anything to them?
  for (const k of ["wider", "same"]) { const m = done.filter(f => f.model && typeof f.model[k] === "number"); if (m.length) S.by[k].model = { n: m.length, brier: r(avg(m.map(f => sq(f.model[k], B.results[f.id].hit[k]))), 4), usual: r(avg(m.map(f => sq(f.usual[k], B.results[f.id].hit[k]))), 4) }; }
  { const w = done.filter(f => f.news && f.news.lean), up = f => B.results[f.id].hit.up; if (w.length) S.news = { n: w.length, right: w.filter(f => up(f) === +(f.news.lean > 0)).length, usual: r(avg(w.map(f => f.news.lean > 0 ? f.usual.up : 1 - f.usual.up)), 3) }; }
  if (done.length) {
    const d = done.map(f => avg(KEYS.map(k => sq(f.usual[k], B.results[f.id].hit[k]) - sq(f.p[k], B.results[f.id].hit[k]))));
    S.better = r(avg(d), 4); S.skill = r(S.better / avg(KEYS.map(k => S.by[k].usual)) * 100, 1);
    if (d.length >= 30) { let s = 7; const R = () => (s = s * 16807 % 2147483647) / 2147483647, o = []; for (let b = 0; b < 4000; b++) { const x = []; while (x.length < d.length) { const a = Math.floor(R() * d.length); for (let j = 0; j < 10; j++) x.push(d[(a + j) % d.length]); } o.push(avg(x.slice(0, d.length))); } o.sort((a, b) => a - b); S.lo = r(o[100], 4); S.hi = r(o[3899], 4); }
  }
  S.verdict = S.windows < S.need ? "preliminary" : S.lo > 0 ? "better than the usual rate" : "not better than the usual rate"; B.score = S; return n;
}
function prices(x, out = []) { if (typeof x === "number") out.push(x); else if (typeof x === "string") for (const m of x.match(/\d{1,2},?\d{3}(\.\d+)?/g) || []) out.push(+m.replace(",", "")); else if (x && typeof x === "object") Object.values(x).forEach(v => prices(v, out)); return out; }
function add(B, N, days, L, ST, t) {
  const bad = []; check(B); const Z = now(days, L), last = ms(ST.priceTime), open = Date.parse(Z.day + "T00:00:00Z");
  if (B.forecasts.some(f => f.day === Z.day)) bad.push("there is already a forecast for the close of " + Z.day);
  if (last - Z.closeMs > 3 * 3600000) bad.push("the market has traded " + r((last - Z.closeMs) / 3600000, 1) + " hours past the close of " + Z.day + "; too late to forecast it");
  if (t - ms(ST.updated) > 6 * 3600000 || t - open > 5 * 86400000) bad.push("the price files are old: gold " + ST.updated + ", last close " + Z.day);
  for (const k of KEYS) { if (!(N.p && N.p[k] >= .05 && N.p[k] <= .95)) bad.push("p." + k + " must be between 0.05 and 0.95"); if (!(N.why && String(N.why[k] || "").length >= 15 && N.why[k].length <= 220)) bad.push("why." + k + " needs one sentence of up to 220 characters"); }
  for (const [k, hi] of [["headline", 110], ["trend", 420], ["drove", 520], ["change", 320]]) if (typeof N[k] !== "string" || N[k].length < 15 || N[k].length > hi) bad.push(k + " needs 15 to " + hi + " characters");
  const W = N.news || {}; if (![-1, 0, 1].includes(W.lean)) bad.push("news.lean must be -1, 0 or 1"); if (typeof W.why !== "string" || W.why.length < 15 || W.why.length > 240) bad.push("news.why needs 15 to 240 characters");
  const all = [W.why, N.headline, N.trend, N.drove, N.change, ...Object.values(N.why || {})].join(" "), ok = prices({ ...ST, updated: 0, priceTime: 0 }).concat(Z.close);
  for (const m of all.match(/\$\d{1,2},?\d{3}(\.\d+)?/g) || []) { const v = +m.replace(/[$,]/g, ""); if (!ok.some(p => Math.abs(p - v) <= 1)) bad.push(m + " is not in data/xau-state.json"); }
  if (/\b(buy|sell|go long|go short)\b[^.]{0,20}\b(now|today|here|gold)\b|guarantee|risk-free/i.test(all)) bad.push("the note must not tell people to buy or sell");
  const today = SGT(t).slice(0, 10), src = N.sources || []; if (src.length < 2 || src.length > 6) bad.push("2 to 6 sources");
  for (const s of src) { if (!/^https:\/\//.test(s.url || "") || !s.title) bad.push("a source needs a title and an https link"); if (!/^\d{4}-\d\d-\d\d$/.test(s.date || "") || s.date > today) bad.push("source date missing or in the future: " + s.title); else if (Date.parse(today) - Date.parse(s.date) > 8 * 86400000) bad.push("source older than 8 days: " + s.title); }
  if (bad.length) throw new Error("not added:\n- " + bad.join("\n- "));
  const f = { id: B.forecasts.length + 1, made: SGT(t), day: Z.day, close: Z.close, state: Z.state, width: Z.width, base: Z.base, p: { up: r(N.p.up, 2), wider: r(N.p.wider, 2), same: r(N.p.same, 2) }, usual: Z.usual, model: Z.model, why: { up: N.why.up, wider: N.why.wider, same: N.why.same } };
  const C = (read("calendar.json") || {}).events || [], big = C.filter(e => e.impact === "high" && !e.allDay && e.ms > t).sort((a, b) => a.ms - b.ms)[0];
  f.news = { lean: W.lean, why: W.why, headlines: ((read("news.json") || {}).items || []).filter(x => x.ms <= t).slice(0, 8).map(x => [x.t, x.src, x.ms, x.url.slice(0, 200)]), calendar: C.length ? big ? [big.title, big.ms] : "no big release left in the file" : "no calendar" };
  f.hash = hash(f, B.forecasts.length ? B.forecasts[B.forecasts.length - 1].hash : ""); B.forecasts.push(f);
  B.note = { id: f.id, made: f.made, day: f.day, headline: N.headline, trend: N.trend, drove: N.drove, change: N.change, news: { lean: W.lean, why: W.why }, sources: src.map(s => ({ title: String(s.title).slice(0, 140), url: s.url, date: s.date })) };
  B.notes = [{ id: f.id, day: f.day, headline: N.headline }, ...B.notes].slice(0, 60); B.updated = f.made; return f;
}
/* the market job's entry: never throws, so the gold files are written whatever happens here */
function daily(K) { try { saveDays(K); const B = load(); if (!B.forecasts.length) return; check(B); if (score(B, read("xau-days.json").days)) write("brain.json", B); } catch (e) { console.error("brain: " + e.message); } }
if (typeof module !== "undefined") module.exports = { saveDays, distance, daily, model, now, score, add, check, load, hash };
if (require.main === module) {
  const [cmd, file] = process.argv.slice(2), B = load(), L = read("trend-life.json"), D = read("xau-days.json"), ST = read("xau-state.json");
  try {
    if (cmd === "facts") { const Z = now(D.days, L), d = D.days; console.log(JSON.stringify({ situation: Z, already: B.forecasts.some(f => f.day === Z.day), tradedHoursPastClose: r((ms(ST.priceTime) - Z.closeMs) / 3600000, 1), last10: d.slice(-10).map(x => ({ day: x[0], close: x[4], rangePct: r((x[2] - x[3]) / x[4] * 100, 2), bigThree: NAME[x[5]] })), pending: B.forecasts.filter(f => !B.results[f.id]).map(f => f.day), lastResults: Object.entries(B.results).slice(-5), score: B.score }, null, 1)); }
    else if (cmd === "add") { const f = add(B, JSON.parse(fs.readFileSync(file, "utf8")), D.days, L, ST, Date.now()); score(B, D.days); write("brain.json", B); console.log("locked forecast " + f.id + " for the close of " + f.day, f.p, "usual", f.usual); }
    else if (cmd === "score") { check(B); console.log(score(B, D.days) + " scored", B.score); write("brain.json", B); }
    else if (cmd === "check") console.log(check(B) + " forecasts, none changed");
    else { console.error("facts | add <file> | score | check"); process.exit(2); }
  } catch (e) { console.error(e.message); process.exit(1); }
}

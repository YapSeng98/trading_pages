// What each finished paper trade did, worked out by itself after every run (owner, 2027-01-02: "investigate why lose ... remember
// the win strategy and improve the lose"). Written on the trade as `rv`:
//   best, worst: the furthest it went for and against the trade before it closed, in R (15-minute candles, 1-hour for older trades)
//   after (losers): in the 14 days after the stop, `wrong` = another 1R against it, `right` = the old 3R target after all,
//   `neither` = 14 days passed without either, `open` = too early to say. Looked at again until it is settled.
// A description, never a filter: six warning signs at the signal were tested and failed (research/exits/LOSSES-PLAN.md).
const WAIT = 14 * 86400000, r2 = v => Math.round(v * 100) / 100;
function review(log, K) {
  for (const s of log.signals) {
    if ((s.status !== "stop" && s.status !== "target") || !s.exitMs || (s.rv && s.rv.after !== "open")) continue;
    const M = K["15M"], H = K["1H"], rows = M.length && M[0][0] <= s.ms ? M : H; if (!rows || !rows.length || rows[0][0] > s.ms) continue;
    const d = s.side === "做多" ? 1 : -1, sp = s.spread || 0, hi = k => k[2] + (d > 0 ? 0 : sp), lo = k => k[3] + (d > 0 ? 0 : sp);
    let best = 0, worst = 0;
    for (const k of rows) { if (k[0] < s.ms) continue; if (k[6] >= s.exitMs) break; best = Math.max(best, d > 0 ? hi(k) - s.entry : s.entry - lo(k)); worst = Math.max(worst, d > 0 ? s.entry - lo(k) : hi(k) - s.entry); }
    const rv = s.rv || { best: r2(Math.min(3, best / s.risk)), worst: r2(Math.min(1, worst / s.risk)) };
    if (s.status === "stop") {
      rv.after = "open"; const far = s.stop - d * s.risk, after = M.length && M[0][0] <= s.exitMs ? M : H;
      for (const k of after) { if (k[0] < s.exitMs) continue; if (k[0] > s.exitMs + WAIT) { rv.after = "neither"; break; } if (d > 0 ? k[3] <= far : k[2] >= far) { rv.after = "wrong"; break; } if (d > 0 ? k[2] >= s.target : k[3] <= s.target) { rv.after = "right"; break; } }
    }
    s.rv = rv;
  }
  return log;
}
module.exports = { review };

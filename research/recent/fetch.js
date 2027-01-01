#!/usr/bin/env node
/* Keeps the newest 15-minute gold candles for the studies (bid, Dukascopy's chart feed, as on the gold page).
   Each run pages back to the newest bar held (the first one to April 2026) and adds what it finds to what is already in bars15.csv.gz, so the history
   only grows. Lines: unix seconds,open,high,low,close. Run by .github/workflows/recent-bars.yml. */
const fs = require("fs"), path = require("path"), zlib = require("zlib"), ROOT = path.resolve(__dirname, "../.."), OUT = path.join(__dirname, "bars15.csv.gz");
const F = require(path.join(ROOT, "assets/xau-feed.js"));
const UA = { "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36", Referer: "https://yapseng98.github.io/trading_pages/report.html" };
async function page(ts) {
  for (let a = 0; ; a++) try {
    const r = await fetch(F.DUK + "&interval=15MIN&limit=10000&timestamp=" + ts + "&jsonp=cb", { headers: UA, signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error("HTTP " + r.status);
    const t = await r.text(); return F.clean(JSON.parse(t.slice(t.indexOf("(") + 1, t.lastIndexOf(")"))));
  } catch (e) { if (a > 3) throw e; await new Promise(z => setTimeout(z, 5000 * (a + 1))); }
}
(async () => {
  const all = new Map(); if (fs.existsSync(OUT)) for (const l of zlib.gunzipSync(fs.readFileSync(OUT)).toString().trim().split("\n")) all.set(+l.split(",")[0], l);
  const now = Math.floor(Date.now() / 1000); let ts = Date.now() + 60000;
  const have = all.size ? Math.max(...all.keys()) - 5 * 86400 : Date.UTC(2026, 3, 1) / 1000;      // the feed gives about 2,000 bars a page: back to five days before the newest one held
  for (let k = 0; k < 40 && ts / 1000 > have; k++) { const rows = await page(ts); if (!rows.length) break; for (const r of rows) if (r[0] + 900 <= now) all.set(r[0], r.slice(0, 5).join(",")); ts = Math.min(...rows.map(r => r[0])) * 1000 - 1; await new Promise(z => setTimeout(z, 1500)); }
  const ks = [...all.keys()].sort((a, b) => a - b); if (ks.length < 5000) throw new Error("too little data: " + ks.length);
  fs.writeFileSync(OUT, zlib.gzipSync(ks.map(k => all.get(k)).join("\n") + "\n", { level: 9 })); console.log(ks.length, "bars", new Date(ks[0] * 1000).toISOString(), "to", new Date(ks[ks.length - 1] * 1000).toISOString());
})().catch(e => { console.error(e); process.exit(1); });

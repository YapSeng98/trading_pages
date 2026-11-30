#!/usr/bin/env python3
"""Fetch daily market data for every stock on stocks.html and write it where the page can read it.

Outputs (same data in both):
    data/quotes.json   for people, agents and tests
    data/quotes.js     `window.STOCK_QUOTES = {...}`, loaded by stocks.html before it renders
    data/stock-history.json   each stock's year of daily bars (and its home index's), read by the stocks page's
                              chart and statistics panel only when one is opened (2026-11-30)

The stock list is read from the `.tk` tickers in stocks.html, so adding a card there is enough.
    NVDA        -> NVDA       (US)
    SGX:D05     -> D05.SI     (Singapore)
    KLSE:1155   -> 1155.KL    (Malaysia)

Data source: Yahoo Finance chart API, one year of daily bars plus dividends (free, no key).
Price and % change come from the last two non-null daily closes, never from the `meta` fields,
which can carry a stale baseline. A day still trading is left out until 10 minutes after its session ends
(Yahoo's currentTradingPeriod), so a run during market hours never records a mid-session price as a close:
on 2026-10-27 a late 23:32 SGT run had saved MSFT at +0.01% for a day that closed -0.24%.
If a ticker fails, its previous entry is kept and marked stale; if Yahoo blanks a day it had before, the
newer close already in the file is kept (a close never goes back in time).

Runs in GitHub Actions on a schedule (.github/workflows/quotes.yml); also fine to run by hand:
    python3 scripts/update_quotes.py
"""
import json
import os
import re
import sys
import time
import urllib.request
from datetime import datetime, timedelta, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PAGE = os.path.join(ROOT, "stocks.html")
OUT_JSON = os.path.join(ROOT, "data", "quotes.json")
OUT_JS = os.path.join(ROOT, "data", "quotes.js")
OUT_HIST = os.path.join(ROOT, "data", "stock-history.json")
# each market's index, for beta and correlation and for the panel's comparison line
INDEX = {"US": "^GSPC", "SG": "^STI", "MY": "^KLSE"}
HOSTS = ["query1.finance.yahoo.com", "query2.finance.yahoo.com"]
SGT = timezone(timedelta(hours=8))
MARKETS = {"SGX": ("SG", "S$", ".SI"), "KLSE": ("MY", "RM", ".KL")}


def tickers():
    """Tickers exactly as the page shows them, in page order, without duplicates."""
    with open(PAGE, encoding="utf-8") as f:
        html = f.read()
    seen = []
    for tk in re.findall(r'<span class="tk">([^<]+)</span>', html):
        tk = tk.strip()
        if tk and tk not in seen:
            seen.append(tk)
    return seen


def yahoo_symbol(tk):
    if ":" in tk:
        exch, code = tk.split(":", 1)
        market, cur, suffix = MARKETS[exch]
        return code + suffix, market, cur
    return tk, "US", "$"


def fetch(symbol):
    last = None
    for attempt in range(2):  # both hosts, twice: shared runners are sometimes rate-limited
        for host in HOSTS:
            url = "https://%s/v8/finance/chart/%s?interval=1d&range=1y&events=div" % (host, symbol)
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            try:
                with urllib.request.urlopen(req, timeout=25) as r:
                    return json.load(r)["chart"]["result"][0]
            except Exception as e:  # noqa: BLE001 - try the next host, then report
                last = e
                time.sleep(2 + 4 * attempt)
    raise last


def bars_of(res):
    """Finished daily bars, oldest first: (t, open, high, low, close, volume); a day still trading is left out."""
    ts = res["timestamp"]
    q = res["indicators"]["quote"][0]
    vol = q.get("volume") or [None] * len(ts)
    bars = [(t, o, h, l, c, v) for t, o, h, l, c, v in zip(ts, q.get("open") or [None] * len(ts), q["high"], q["low"], q["close"], vol) if c is not None]
    reg = (res["meta"].get("currentTradingPeriod") or {}).get("regular") or {}
    if bars and reg.get("start") and reg.get("end") and bars[-1][0] >= reg["start"] and time.time() < reg["end"] + 600:
        bars = bars[:-1]  # today's bar while the exchange is still trading: not a close yet
    return bars


def day_of(t, res):
    return datetime.fromtimestamp(t, timezone(timedelta(seconds=res["meta"].get("gmtoffset", 0)))).strftime("%Y-%m-%d")


def history(res, bars):
    """The panel's series: trading dates as YYYYMMDD, rounded high, low and close (4 decimals under 10, else 2), volume."""
    r = lambda v: None if v is None else round(v, 4 if abs(v) < 10 else 2)
    return {"d": [int(day_of(b[0], res).replace("-", "")) for b in bars], "h": [r(b[2]) for b in bars],
            "l": [r(b[3]) for b in bars], "c": [r(b[4]) for b in bars], "v": [int(b[5]) if b[5] is not None else None for b in bars]}


def sd(xs):
    if len(xs) < 2:
        return None
    m = sum(xs) / len(xs)
    return (sum((x - m) ** 2 for x in xs) / (len(xs) - 1)) ** 0.5


def analyse(res, index_closes=None):
    bars = bars_of(res)
    if len(bars) < 30:
        raise ValueError("only %d daily bars" % len(bars))
    closes = [b[4] for b in bars]
    price, prev = closes[-1], closes[-2]
    hi = max(b[2] for b in bars if b[2] is not None)
    lo = min(b[3] for b in bars if b[3] is not None)
    tz = timezone(timedelta(seconds=res["meta"].get("gmtoffset", 0)))
    day = datetime.fromtimestamp(bars[-1][0], tz)

    def ret(days):  # % change since the last close on or before the same day `days` calendar days ago (2026-11-30: it
        # counted trading days, which a holiday shifts; the stocks page's chart panel counts calendar days, and both agree now)
        target = bars[-1][0] - days * 86400 + 43200
        base = [b[4] for b in bars if b[0] <= target]
        if not base and bars[0][0] - target < 5 * 86400:
            base = [bars[0][4]]
        return round((price / base[-1] - 1) * 100, 2) if base else None

    # year to date runs from the last close of the year before (2026-11-30: it used to start from the year's first
    # close, which left out the first day's move); the year's first close only when last year is not in the data
    before = [b[4] for b in bars if datetime.fromtimestamp(b[0], tz).year < day.year]
    this_year = [b[4] for b in bars if datetime.fromtimestamp(b[0], tz).year == day.year]
    ytd_base = before[-1] if before else (this_year[0] if this_year else None)
    cutoff = bars[-1][0] - 365 * 86400
    divs = (res.get("events") or {}).get("dividends") or {}
    div_ttm = sum(d["amount"] for d in divs.values() if d.get("date", 0) >= cutoff)
    # the year's daily moves: volatility (annualised on 252 days), the worst fall from a running peak
    rets = [closes[i] / closes[i - 1] - 1 for i in range(1, len(closes))]
    s = sd(rets)
    peak, mdd = 0, 0
    for c in closes:
        peak = max(peak, c)
        mdd = min(mdd, c / peak - 1)
    ma = lambda k: round(sum(closes[-k:]) / k, 4) if len(closes) >= k else None
    # RSI (Wilder, 14)
    g = l = 0.0
    for i in range(1, len(closes)):
        ch = closes[i] - closes[i - 1]
        up, dn = max(ch, 0), max(-ch, 0)
        if i <= 14:
            g += up / 14
            l += dn / 14
        else:
            g = (g * 13 + up) / 14
            l = (l * 13 + dn) / 14
    rsi = round(100 if l == 0 else 100 - 100 / (1 + g / l), 1) if len(closes) > 15 else None
    vols = [b[5] for b in bars[-51:-1] if b[5]]
    rel_vol = round(bars[-1][5] / (sum(vols) / len(vols)), 2) if bars[-1][5] and len(vols) >= 20 else None
    # beta and correlation against the home index, on the days both traded
    beta = corr = None
    if index_closes:
        mine = {day_of(b[0], res): b[4] for b in bars}
        days = [d for d in sorted(mine) if d in index_closes]
        a = [mine[days[i]] / mine[days[i - 1]] - 1 for i in range(1, len(days))]
        b = [index_closes[days[i]] / index_closes[days[i - 1]] - 1 for i in range(1, len(days))]
        if len(a) >= 60:
            ma_, mb = sum(a) / len(a), sum(b) / len(b)
            cov = sum((x - ma_) * (y - mb) for x, y in zip(a, b)) / (len(a) - 1)
            va, vb = sd(a), sd(b)
            if vb:
                beta = round(cov / (vb * vb), 2)
                corr = round(cov / (va * vb), 2) if va else None
    row = {
        "price": round(price, 4),
        "prev": round(prev, 4),
        "chg": round((price / prev - 1) * 100, 2),
        "date": day.strftime("%Y-%m-%d"),
        "hi52": round(hi, 4),
        "lo52": round(lo, 4),
        "pos52": round((price - lo) / (hi - lo) * 100) if hi > lo else None,
        "r1w": ret(7),
        "r1m": ret(30.4),
        "r3m": ret(91.3),
        "r6m": ret(182.6),
        "r1y": ret(365),
        "ytd": round((price / ytd_base - 1) * 100, 2) if ytd_base else None,
        "divTtm": round(div_ttm, 4),
        "yield": round(div_ttm / price * 100, 2) if price else None,
        "vol1y": round(s * 252 ** 0.5 * 100, 1) if s else None,
        "mdd1y": round(mdd * 100, 1),
        "ma50": ma(50),
        "ma200": ma(200),
        "rsi14": rsi,
        "relVol": rel_vol,
        "beta": beta,
        "corr": corr,
    }
    return row, history(res, bars)


def main():
    try:
        with open(OUT_JSON, encoding="utf-8") as f:
            old_doc = json.load(f)
    except (OSError, ValueError):
        old_doc = {}
    old = old_doc.get("quotes", {})

    try:
        with open(OUT_HIST, encoding="utf-8") as f:
            old_hist = json.load(f).get("series", {})
    except (OSError, ValueError):
        old_hist = {}
    # the three indices first: their closes give each stock's beta, their series go in the history file
    hist, idx = {}, {}
    for market, symbol in INDEX.items():
        try:
            res = fetch(symbol)
            bars = bars_of(res)
            idx[market] = {day_of(b[0], res): b[4] for b in bars}
            hist["IDX:" + market] = history(res, bars)
            print("%-12s %-9s %10.2f  %d bars" % ("IDX:" + market, symbol, bars[-1][4], len(bars)))
        except Exception as e:  # noqa: BLE001 - without it a stock just has no beta this run
            if "IDX:" + market in old_hist:
                hist["IDX:" + market] = old_hist["IDX:" + market]
            print("%-12s %-9s FAILED: %s" % ("IDX:" + market, symbol, e), file=sys.stderr)
        time.sleep(1)

    quotes, failed = {}, []
    for tk in tickers():
        symbol, market, cur = yahoo_symbol(tk)
        try:
            res = fetch(symbol)
            row, hist[tk] = analyse(res, idx.get(market))
            row.update(symbol=symbol, market=market, cur=cur)
            if tk in old and row["date"] < old[tk].get("date", ""):
                print("%-12s %-9s Yahoo now ends at %s; keeping the newer close of %s" % (tk, symbol, row["date"], old[tk]["date"]))
                row = dict(old[tk])  # a close never goes back in time (Yahoo sometimes blanks a day it had)
                if tk in old_hist:
                    hist[tk] = old_hist[tk]
            quotes[tk] = row
            print("%-12s %-9s %10.3f %+6.2f%%  %s  52w %s%%  yield %s%%" % (tk, symbol, row["price"], row["chg"], row["date"], row["pos52"], row["yield"]))
        except Exception as e:  # noqa: BLE001 - keep the old value for this one ticker
            failed.append(tk)
            if tk in old:
                quotes[tk] = dict(old[tk], stale=True)
            if tk in old_hist:
                hist[tk] = old_hist[tk]
            print("%-12s %-9s FAILED: %s" % (tk, symbol, e), file=sys.stderr)
        time.sleep(1)

    fresh = len(quotes) - len([t for t in failed if t in quotes])
    if fresh == 0:
        print("No ticker could be fetched; leaving the data files untouched.", file=sys.stderr)
        return 1

    # `checked` is the time of this run, `updated` the time a price last changed. A run that finds nothing new (a weekend,
    # a holiday) still writes `checked`, so the home page's status card can tell a quiet market from a job that stopped
    # (2026-11-29: the card said 停了 on a Saturday while the job had run twice on time and found Friday's closes in place).
    now = datetime.now(SGT).strftime("%Y-%m-%d %H:%M SGT")
    same = not failed and quotes == old
    if same:
        print("No price has changed since the last run; only the check time is written.")

    data = {
        "updated": old_doc.get("updated", now) if same else now,
        "checked": now,
        "source": "Yahoo Finance chart API, daily bars",
        "failed": failed,
        "quotes": quotes,
    }
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write("\n")
    with open(OUT_JS, "w", encoding="utf-8") as f:
        f.write("// Written by scripts/update_quotes.py. Do not edit by hand.\n")
        f.write("window.STOCK_QUOTES = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
    if hist != old_hist:
        with open(OUT_HIST, "w", encoding="utf-8") as f:
            json.dump({"updated": data["updated"], "source": "Yahoo Finance chart API, daily bars", "index": INDEX, "series": hist}, f, separators=(",", ":"))
            f.write("\n")
    print("Wrote %d quotes (%d fresh, %d failed); checked %s, prices last changed %s" % (len(quotes), fresh, len(failed), data["checked"], data["updated"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())

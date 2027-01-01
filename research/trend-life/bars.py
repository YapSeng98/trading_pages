"""Builds the 15-minute gold file study.js reads: float64 records (t seconds UTC, open, high, low, close), oldest first.
     git clone --depth 1 https://github.com/BaseMax/XAUUSD-LSTM a; git clone --depth 1 https://github.com/sherwynjoel/xauusd-historical-data b
     python3 bars.py a/XAU_15m_data.csv b/xauusd_m1_full.parquet bars.bin        (needs pandas, pyarrow)"""
import sys, numpy as np, pandas as pd
C = ["open", "high", "low", "close"]
# 2007-2018: 15-minute bars in broker time (New York + 7 hours)
k = pd.read_csv(sys.argv[1], sep=None, engine="python"); k.columns = [c.lower() for c in k.columns]
k.index = pd.to_datetime(k["date"], format="%Y.%m.%d %H:%M"); k = k[~k.index.duplicated()].sort_index()[C]
ny = (k.index - pd.Timedelta("7h")).tz_localize("America/New_York", ambiguous="NaT", nonexistent="NaT"); k = k[~ny.isna()]
k.index = ny[~ny.isna()].tz_convert("UTC").tz_localize(None); k = k[~k.index.duplicated()].sort_index()
# from 2019: 1-minute bars in UTC
m = pd.read_parquet(sys.argv[2]).sort_index(); m.index = m.index.tz_localize(None); m = m[~m.index.duplicated()]
m = m.resample("15min").agg({"open": "first", "high": "max", "low": "min", "close": "last"}).dropna()
d = (k["close"] - m["close"]).dropna().abs(); print("price gap where both exist: median", round(d.median(), 3), "95%", round(d.quantile(.95), 3))
x = pd.concat([k["2007-01-01":"2018-12-31 21:59"], m["2019-01-01":]])
a = np.c_[x.index.values.astype("datetime64[s]").astype("int64").astype(float), x[C].values]; a.tofile(sys.argv[3]); print(len(x), "bars", x.index[0], "to", x.index[-1])

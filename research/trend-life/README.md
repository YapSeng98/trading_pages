# How gold trends live

`PLAN.md` was written before the numbers, `RESULT.md` after. `study.js` uses the site's own candle cutting and trend
reading (`assets/xau-feed.js`, `assets/xau-engine.js`) and writes `data/trend-life.json`, which `gold-signal.html` and
`scripts/brain.js` read.

    python3 bars.py <15-minute csv> <1-minute parquet> bars.bin      # sources in the file's first lines
    node --max-old-space-size=6000 study.js bars.bin --write

Two public datasets on GitHub: BaseMax/XAUUSD-LSTM (15-minute, used for 2007 to 2018) and
sherwynjoel/xauusd-historical-data (1-minute, from 2019). Where both exist their closes differ by a median of $0.05.
They are not copied here. They are not the site's own feed (Dukascopy), so this is also an independent check of the rule.

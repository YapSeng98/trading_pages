# Better forecasts: plan

Written on 2027-01-01, before any number below was computed. The first two ideas in `data/brain-ideas.json`, in the order
agreed with ChatGPT. They are about the daily forecasts of `gold-signal.html`. Nothing here touches the trading rule.

Data: the 15-minute file of `research/trend-life/bars.py`, 2007-01 to 2026-08, broker days, trends and turning levels read
by the page's own engine from the candles closed at that time (`study.js`).

**Walk-forward.** Every test year from 2010 to 2026 is forecast by a model fitted only on days whose 5-day outcome was
known before that year began. The usual rates it is compared with are worked out on exactly the same past days, so neither
side sees the future. Forecasts are kept inside 5% to 95%, like the page's.

**M1, size of the next week's moves.** Outcome: the next 5 days' average daily range is wider than the median of the last
250 days. Model: logistic regression on three numbers, the log of the last day's, the last 5 days' and the last 20 days'
average range over that median. Usual rate: thirds of the 20-day figure.

**M2, does the big-three reading last.** Outcome: weekly, daily and 4-hour read the same (all up, all down, or mixed) 5
days later. Model: logistic regression with one constant per reading and one slope per kind on log(1 + d), where d is the
distance from the close, in daily ATR (14), to the nearest close that would change the reading: when they agree, the nearest
of the three turning levels; when mixed, the turning level of the single odd chart, or 5 when no single turn would do. d is
capped at 5. Usual rate: the share for the same reading.

Each passes only if all hold:
1. Brier score at least 5% lower than the usual rate's over all test years;
2. lower in both 2010-2018 and 2019-2026;
3. a bootstrap over calendar months (4,000 draws) puts the improvement above zero in at least 99% of draws (Holm: these are
   the sixth and seventh ideas tested, 0.05 / 6 = 0.8%, one-sided, rounded to 1%).

What follows from a pass: `scripts/brain.js` shows the model's number as the starting point for that forecast. The usual
rate it is scored against stays as it is, so the live score from 2027 on is the untouched check of this result.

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

# Does the second model make the signal better? Plan

Written on 2027-01-01 after M1 and M2 passed, before the numbers below were computed (owner: "better signal").

S1. "The rule earns more when the big three are likely to keep agreeing." The rule's own trades (`trend-life/study.js`, same
costs, one at a time), each given M2's walk-forward probability at the last daily close before the signal, model fitted only
on years before. Likely: at or above the median probability of all earlier agreeing days.

Passes only if all hold: likely minus unlikely is above zero in 2010-2018 and in 2019-2026; at least +0.20R a trade over all
years; the bootstrap over calendar months puts it above zero in at least 99.3% of draws (Holm, eighth idea).
A pass would be shown to the owner as a proposal and kept as a shadow book first; it would not change the rule.
Expected to fail: no filter on this rule has passed yet.

# Calibration: plan

Written on 2027-01-01 after M1, M2 and S1, before the numbers below were computed (ChatGPT's point in the cross-check: both
models are overconfident at the low end; correct that before showing them as odds).

C1. For each test year from 2012 on, the model's probability p becomes sigmoid(a + b x logit(p)), with a and b fitted only
on the model's own walk-forward forecasts of earlier years whose outcome was known by then. Compared on the same days, 2012
to 2026, in 10 equal-sized groups by forecast: calibration error = average absolute gap between said and happened.

Used for a model only if: its calibration error is lower over all years and in both 2012-2018 and 2019-2026, and its Brier
score is not more than 0.5% worse. Otherwise the page keeps the raw number and never shows one below the level where it was
found to be too low (20% for M1, 45% for M2).
Check at the same time: with outcomes shuffled by month the models must show no improvement over the usual rate.

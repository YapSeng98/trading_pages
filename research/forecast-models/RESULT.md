# Result, 2027-01-01

Walk-forward 2010 to August 2026, 4,278 days each. Numbers: `data/forecast-models.json`.

| | Usual rate (Brier) | Model (Brier) | Lower by | 2010-2018 | 2019-2026 | Bootstrap above zero | |
|---|---|---|---|---|---|---|---|
| M1, size of next week's moves | 0.2120 | 0.1945 | 8.2% | 8.8% | 7.5% | 100% | passed |
| M2, big-three reading unchanged in 5 days | 0.2280 | 0.2135 | 6.4% | 6.7% | 6.0% | 100% | passed |

**C1, calibration: the correction failed.** Raw calibration error over 2012-2026 is 3.7 points (M1) and 3.0 points (M2). The
walk-forward correction lowered M1's to 3.3 overall but raised it in both halves, and raised M2's. So the raw numbers stay,
and by the plan none is shown below 20% (M1; at about 13% it had happened 23% of the time) or 45% (M2; at about 34%, 50%). The page
writes "20% or less" and "45% or less"; the raw number is stored and scored.

Shuffling the months' outcomes leaves nothing: -1.2% and -0.8% against the usual rate.

Look-ahead: with the last 120 days of prices removed, all 313 earlier days compared read exactly the same.

**S1, does M2 make the signal better: failed.** Likely to last: 211 trades, +0.35R. Unlikely: 277 trades, +0.04R. The
difference, +0.31R, comes entirely from 2019 on (+0.41R; 2010-2018: 0.00R), and the bootstrap reached 97.9% against the
99.3% needed. It is the closest any filter on this rule has come, and it is still a no. New trades cannot settle it either:
a gap of 0.31R with a spread of 1.8R needs about 530 trades in each group (80% power, 5% two-sided,
independent trades, equal groups, a true gap of that size): an estimate for planning, some 35 years at the rule's pace. Do not show it as a stronger signal and do not wait for it.

Used since: `scripts/brain.js` gives both numbers as the starting point of the two forecasts, and scores them next to the
written forecasts. The usual rates they are compared with are unchanged. Neither says anything about direction.

Reviewed with ChatGPT on 2027-01-01 (two rounds and a final check): it asked for the calibration test, for raw numbers to be
kept for scoring, and for the assumptions above; Claude corrected its sample size from 530 trades in all to 530 a group.

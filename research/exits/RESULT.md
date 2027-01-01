# Result, 2027-01-02

Data: 2008-03 to 2026-08-18, 575 trades with the rule's 3R target. Numbers: `result.json`, `losses.json`. Checked with ChatGPT
before the run (two rounds) and after it (twice).

| way out | trades | won | a trade (95% range) | worst fall | Sharpe | costs x1.5 / x2 |
|---|---|---|---|---|---|---|
| target 3R (the rule) | 575 | 31% | +0.138R (-0.005 to +0.291) | 44.7R | 0.41 | +0.074 / +0.022 |
| trailing stop | 528 | 33% | +0.160R (-0.010 to +0.340) | 44.9R | 0.40 | +0.111 / +0.053 |
| B, half off at 0.75R, rest trailing | 663 | 59% | +0.064R (-0.023 to +0.157) | 26.5R | 0.32 | +0.034 / -0.002 |
| C, both exits at once | 483 | 30% | +0.132R (-0.024 to +0.300) | 47.0R | 0.37 | +0.084 / +0.027 |

- **A.** 2008-2010: 95 trades, +0.105R. In line with the rest. 2011-2018 was -0.016R here. Over all years the range still touches zero.
- **B.** Not better (Sharpe lower; higher in 29% of bootstraps). Honest option: all four checks passed (above zero in all four
  periods: +0.016, +0.021, +0.069, +0.233; won 56 to 64% in each). It fails D at twice the costs. Shown on the strategy page with
  all of that beside it, recorded live as the paper book `steady`, not a signal and not in the alerts.
- **C.** Failed both.
- **E1** tomorrow's range: Brier 4.8% lower (4.5 early, 5.3 late). The mark was 5%: failed. **E2** 12-month direction: 2.8% worse: failed.
- **F**, described: after three losses in a row +0.016R (199 trades) against +0.191R (373); longs +0.235R, shorts -0.029R; quiet,
  normal and wide markets +0.337, +0.003, +0.075R; longest losing run 20 (2016-12 to 2017-12; the site's own replay has 15). Seen after
  the fact: questions for prices from 2027 on, not filters.

**Why losing trades lose** (LOSSES-PLAN.md): 399 losers. 47% never got 0.5R ahead, 22% got 0.5-1R, 22% 1-2R, 9% 2R or more. In the 14 days
after the stop 75% went another 1R against the trade, 16% reached the 3R target after all, 9% neither. Losers last a median 28 hours,
winners 108, and 47% of winners were down more than 0.5R first. So: the stop mostly does its job, and cutting a trade
because it starts badly would cut many winners. Of six warning signs the largest gap in 2008-2016 was "price already ran far in
5 days" (-0.21R); in 2017-2026 it reversed (+0.27R, the same sign in 11% of bootstraps). Failed, like every filter before it.

The rule does not change.

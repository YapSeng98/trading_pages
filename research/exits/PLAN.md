# Win rate, exits and two forecasts: plan

Written on 2027-01-02, before any number below was computed. Owner: "keep improve the win rate and deep study the trading
knowledge and the market analysis", "check with chatGPT". Agreed with ChatGPT in two rounds (91% agreement); its four
corrections are in.

Data: the 15-minute file of `research/trend-life/bars.py`, 2007-01 to 2026-08. Signals: the rule's, as
`research/trend-life/study.js` finds them (all five timeframes newly agree, one position at a time). Costs: 1.5 basis points
spread, 7.5% a year overnight interest on both sides. Inside one 15-minute bar the stop is taken to come first. Each
position starts with the same risk, 1R = 3 x the 1-hour ATR.

What is not clean: the rule was scored from 2011 on, but an all-years total of its 3R trades, 2008-2010 included, was seen on
2027-01-01. The early years are therefore extra years for the rule, not an untouched test. The exits B and C were never run
on them. B was seen once on 2011-2026 among other exits (58% won, +0.10R, before interest was charged on both sides).

**Measures, the same for every exit.** R is marked to market at each day's close, open positions included, and added up by
calendar month. Yearly Sharpe = mean / spread of the monthly R x square root of 12. Worst fall = the largest drop from a peak of
that daily running total, in R. Periods: 2008-2010, 2011-2018, 2019-2023, 2024-2026.

**A. The rule in 2008-2010.** Reported: average R above zero or not, and the 95% range over all years (bootstrap over calendar
months of entry). Too few trades to prove anything alone.

**B. Half off at 0.75R**, then the stop of the rest to entry, the rest by the daily trailing stop (2R behind the best price,
moved at 00:00 UTC) and out when weekly, daily and 4-hour stop agreeing.

**C. Two exits at once.** Half the size leaves at 3R, half by the trailing stop. Both exits are already on the site, so no
number is chosen here. The next signal is taken when both halves are out.

For B and C each, two verdicts:
- *Better*: yearly Sharpe above the rule's in 2008-2018 and in 2019-2026, and the difference above zero in at least 99.6% of
  4,000 bootstraps over calendar months, both exits on the same months, one-sided (0.05 / 13: nine ideas judged before, four now).
- *Honest option* (steadier, not better): average R above zero in all four periods, win rate at least 10 points higher than the
  rule's in each, worst fall at least 25% smaller over all years and no deeper in any period. The 10 points and the 25% are
  a choice, made here before the run.

**D. Costs.** The rule, B and C at 1.5 and 2 times the spread and interest. Each must stay above zero on average.

**E. Forecasts**, walk-forward as in `research/forecast-models` (each year from 2010 forecast only from days whose outcome was
known before it), the same days for model and usual rate.
- E1, tomorrow's range is wider than the median of the last 250 days. Model: M1's three numbers. Usual rate: thirds of the 20-day figure.
- E2, the close 20 trading days from now is above today's. Model: logistic on one number, the last 250 days' log return over
  the spread of those daily returns x square root of 250, held within -3 to 3. Usual rate: the share of past days with a higher close 20 days on.
Each passes only if its Brier score is at least 5% lower, lower in both 2010-2018 and 2019-2026, and the improvement is above
zero in at least 99.6% of 4,000 bootstraps over calendar months.

**F. Described only, no verdict:** the rule's trades after three losses in a row against the rest; by side; by thirds of the
20-day range figure at entry.

What follows: nothing here changes the trading rule. "Better" goes to the owner as a proposal and runs as a paper book first.
"Honest option" may be shown on the site as a second way out, with what it costs written beside it. A failed idea is listed as failed.
Prices from 2027-01-01 on stay untouched.

# Does adapting to recent data help, and can it raise the win rate? Plan

Written on 2027-01-02, before any number below was computed. Owner: "can get the recent data for strategy and improve the win
rate". Asked ChatGPT on its own first; its four tests (new data on the unchanged rule, walk-forward adaptation, a small fixed set
of alternatives, comparison with the 0.75R exit) are in; second round 94% agreement.

Data: the 15-minute file of `research/trend-life/bars.py` to 2026-08-18, then Dukascopy's 15-minute bid candles
(`fetch.js`) to the close of 2026-12-31. Where both exist the two are compared; if their closes differ by more than $1 in the median
the study stops. Signals, costs, and the order inside a bar are those of `research/exits/study.js`. Prices from 2027-01-01 stay untouched.

**N. New data, unchanged rule.** The rule, the trailing stop and the 0.75R half-off exit on entries from 2026-08-19 to 2026-12-31. Reported,
no verdict: about a dozen trades. Not clean either: 13 live paper trades since 2026-10-12 had been seen.

**Adapting.** On the first day of each month from 2010-03 a choice is made from trades that had closed in the 24 months before it, and holds for
entries of that month. Candidates are walked on their own over all years, so a choice never depends on itself.
Exits on offer: a target of 0.5, 0.75, 1, 1.5, 2 or 3R; the trailing stop; half off at 0.75R.
- T1. The exit with the highest average R.
- T2. Of the exits whose average R was at least that of the 3R target, the one with the highest win rate.
- T3. No entries in a month when the rule's trades of the 12 months before averaged below zero.
- T4. No buys (or sells) in a month when the rule's own buys (or sells) of the 24 months before averaged below zero, from 5 trades on.
- T5. Stop 2, 3 or 4 x the 1-hour ATR, target 3 x that stop, whichever had the highest average R.

Compared with the unchanged rule over the same months, 2010-03 to 2026-12, in 2010-2018 and 2019-2026.
- *Better*: average R at least 0.05 higher, yearly Sharpe higher in both halves, and higher in at least 99.8% of 4,000 bootstraps (0.05 / 21:
  sixteen ideas judged before, five now). The bootstrap draws blocks of 6 months in a row, the same months for both (ChatGPT: single months
  lose the dependence between them).
- *Wins more at no cost*: win rate at least 5 points higher in both halves, average R not lower in either, worst fall not deeper over all.
  That earns a paper book, not a place in the signal.

Trades a year are reported beside every version, since T3 and T4 can lose less simply by trading less. The same five with a 36-month window
(T3: 18) are reported as a check and get no verdict.

**Described only:** win rate and average R of the rule by calendar year, and for each exit on offer over the last 24 months.

What follows: the trading rule does not change. A failed idea is listed as failed. Four new months cannot prove or disprove anything.

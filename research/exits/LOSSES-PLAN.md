# Why the losing trades lose: plan

Written on 2027-01-02 before any number below was computed. Owner: "investigate why lose and the strategy failed, deep
checking and remember the win strategy and improve the lose".

Same data, signals and costs as PLAN.md (2008-03 to 2026-08, 575 trades with the 3R target).

**Part 1, described only.** For every losing trade: the best point it reached before the stop (in R); how long it lasted; and
what price did in the 10 trading days after the stop: did it reach the trade's 3R target anyway (right direction, stopped
too soon), or go another 1R against it (wrong direction). For every winner: the worst point before the target.

**Part 2, one chance to find something.** Six things known at the signal, none of them scored before:
1. which signal this is since weekly, daily and 4-hour came into line: the first, or a later one;
2. whether the trade before it in the same line-up lost;
3. whether the stop lies beyond the last 1-hour turning level (behind structure) or in front of it;
4. how far the entry already is from the 4-hour turning level, in daily ATR: near or far, split at the median;
5. how far price has run in the last 5 days in the signal's direction, in daily ATR: split at the median;
6. whether the last day closed in the signal's direction.

Found in 2008-2016 only: the one with the largest gap in average R between its two sides, with at least 40 trades on each, medians
taken from those years. Then that one alone is checked on 2017-2026, whose numbers for the six are not looked at before
the choice is fixed by the program.
- Same sign, a gap of at least 0.20R, and above zero in at least 95% of 4,000 bootstraps over calendar months: it becomes a live
  paper book.
- The same with 99.6% (0.05 / 14): it also goes to the owner as a proposal.
- Anything else: failed, and listed as failed.

The rule does not change from this. 2017-2026 has been used to check the rule itself before, so a pass is support, not proof.

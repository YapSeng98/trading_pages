# Result, 2027-01-02

Prices to 2026-12-31: 8,840 new 15-minute candles after the old file's end; where both files exist (9,159 candles) the closes differ by
$0.21 in the median (bid against mid). The walk gives the same 575 trades to August 2026 as `../exits`, and its 13 trades from 2026-10-12 on
are the 13 of the live paper record (6 won in both). Numbers: `result.json`. Checked with ChatGPT before (two messages, 94%) and after.

**New data, unchanged rule (19 Aug to 31 Dec 2026).** 3R target 18 trades, 38.9% won, +0.51R a trade; trailing stop 14, 35.7%, +0.23R;
half off at 0.75R 16, 62.5%, +0.20R. All 18 were sells. Described, no verdict.

**Adapting, 2010-03 to 2026-12, chosen monthly from the 24 months before.**

| | trades a year | won | a trade | Sharpe (2010-18 / 2019-26) | worst fall | higher Sharpe in | 36-month window |
|---|---|---|---|---|---|---|---|
| unchanged rule | 31.6 | 31.4% | +0.168R | 0.51 (0.09 / 0.90) | 44.7R | | |
| T1 best recent average | 35.9 | 41.5% | +0.138R | 0.46 (0.13 / 0.74) | 42.7R | 33% | +0.092R |
| T2 best recent win rate | 41.8 | 52.1% | +0.110R | 0.48 (0.20 / 0.74) | 42.5R | 38% | +0.077R |
| T3 pause after a losing year | 20.9 | 33.2% | +0.245R | 0.60 (0.21 / 0.89) | 19.8R | 70% | +0.235R |
| T4 drop the losing side | 20.4 | 32.8% | +0.233R | 0.58 (0.20 / 0.86) | 14.8R | 67% | +0.193R |
| T5 recent best stop | 32.8 | 28.8% | +0.067R | 0.23 (-0.19 / 0.65) | 58.3R | 0.2% | +0.069R |

None passes either verdict. Choosing the exit by recent win rate does raise the win rate, and pays for it in the average, as every quicker exit has.
T3 and T4 did improve both a little (win rate +1.8 and +1.4 points, average +0.08R and +0.07R, a third fewer trades), without showing it is more than chance. They earn about the same a year (5.1 and 4.8R against 5.3R) with a much smaller worst fall. That was not one of the two verdicts, it was
noticed after the run, and the gain in Sharpe is within chance: on the watch list for prices from 2027 on, with these definitions, not a filter.

The last 24 months were far above the long run (rule 39% won, +0.51R; half off 65%, +0.33R; since 2010 31%, +0.17R and 59%, +0.07R), so recent
results are the wrong thing to expect. The rule does not change.

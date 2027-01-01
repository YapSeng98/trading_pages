# Result, 2027-01-02: all three failed

Walk-forward 2012 to August 2026. Numbers: `result.json`. "Lower by" is the Brier score of M1 plus the event against M1 alone.

| | Closes (with event) | M1 | With the event | Lower by | 2012-2018 | 2019-2026 | Bootstrap above zero | |
|---|---|---|---|---|---|---|---|---|
| E1, rate decision | 3,754 (580) | 0.1950 | 0.1909 | 2.12% | 1.71% | 2.49% | 99.22% | failed, 99.75% needed |
| E2, CPI | 3,608 (841) | 0.1963 | 0.1968 | -0.22% | -0.47% | 0.01% | 1.89% | failed |
| E3, jobs report | 3,608 (837) | 0.1963 | 0.1952 | 0.56% | -0.03% | 1.12% | 94.74% | failed |

How often the next 5 days were wide:

| | M1 said, event weeks | Happened | M1 said, other weeks | Happened |
|---|---|---|---|---|
| Rate decision | 53.3% | 69.0% | 56.0% | 54.7% |
| CPI | 56.0% | 58.1% | 54.6% | 55.4% |
| Jobs report | 55.2% | 62.6% | 54.8% | 54.1% |

**Rate decisions** came closest: they met the 2% mark and both periods, and missed the bootstrap mark. That mark was the
strictest step of Holm's correction. Holm's next steps do not rescue it either: with the three forecast ideas that held up
before taken out first, the level is 0.05 / 17, or 99.71%. It stays a no. The gap is large enough to watch on new prices, and
with 8 meetings a year that will take years.

**CPI** adds nothing beyond what the range model already says. **Jobs reports** show a small gap, only since 2019.

Checks: M1 alone gives 0.1945 over 4,278 closes, as published. With the last 120 days removed, none of the earlier forecasts
compared changed (3,668 for the Fed, 3,522 each for CPI and jobs). The same dates moved 10 weekdays later gave -0.06%, 0.04%
and -0.10%: nothing.

Limits: 5-day windows overlap, which the bootstrap over months covers only in part. Dates around the 2013 and 2025 shutdowns
and the cancelled March 2020 meeting were left out, as planned. The model knows that a meeting is due, not what is expected
of it.

What follows: `brain.js`, the page and the two models stay as they are. A CPI or jobs report on the calendar is no tested
reason to put `wider` above the model's number. A rate decision is an unproven one.

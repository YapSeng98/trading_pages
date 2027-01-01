# How gold trends live: plan

Written on 2027-01-01, before any number below was computed.

Why: the owner asked for a deeper reading of how the market trends. The page says which way each timeframe points; it
does not say how old trends usually get, whether an old trend is a tired one, or whether the market is trending at all.

Data: 15-minute spot gold, January 2007 to August 2026, from two public datasets (see README.md), cut into broker days
(17:00 New York) with the page's own `assets/xau-feed.js`, trends read by the page's own `assets/xau-engine.js`.

## Described (no pass mark; facts for the page)

- D1. How long weekly, daily and 4-hour trends last, and how much longer one goes on once it has reached a given age.
- D2. What the big three agreeing (up, down, mixed) has meant for the close 5 and 20 trading days later, against the
  plain average of all days.
- D3. Whether volatility persists: the average daily range of the next 5 days against that of the last 20.
- D4. How often the big-three state is still the same 5 trading days later.

## Tested (one idea, fixed here)

T1. "The rule earns more when gold has been trending." Trending: the daily efficiency ratio over the last 60 broker
days (net move divided by the sum of daily moves), known at the signal, is at or above its own median over the
previous 750 days. The rule is the page's: five timeframes agree, stop 3 x 1-hour ATR, target 3R, one trade at a time.

Passes only if all hold:
1. trending minus not trending is above zero in 2010-2018 and in 2019-2026;
2. over all years the difference is at least +0.15R a trade;
3. a bootstrap over calendar months (4,000 draws) puts the difference above zero at least 95% of the time.

Otherwise it is listed as an idea without an edge. Either way the rule on the page does not change today.

# Round 2: plan

Written on 2027-01-01, after round 1 (T1 failed) and after a review with ChatGPT, before the numbers below were computed.

Described: the usual rates the daily forecasts are measured against (`scripts/brain.js`). A forecast shows skill only
if it beats the rate for the same situation, not the plain average: volatility persists, so the plain average is easy to
beat.
- Direction: how often gold closed higher 5 broker days later, all days.
- Range: how often the next 5 days' average daily range was wider than the median of the last 250 days, by thirds of
  (last 20 days' average range / that median).
- State: how often the big three (agree up, agree down, mixed) read the same 5 broker days later, by state now.

T2. "The rule earns less when it enters a market that has gone quiet", because a 3R target needs movement. Quiet: at the
signal, the average daily range of the last 5 closed broker days is under 0.8 of that of the last 20. Same rule, same
costs as T1. ChatGPT had proposed stops that follow volatility; dropped, because the rule's stop is already 3 x ATR.

Passes only if all hold:
1. quiet minus not quiet is below zero in 2010-2018 and in 2019-2026;
2. over all years the difference is at most -0.15R a trade;
3. the bootstrap over calendar months (4,000 draws) puts it below zero at least 97.5% of the time (two ideas tested on
   the same trades, so the bar is higher than T1's).

Expected to fail: every filter tried on this rule so far has.

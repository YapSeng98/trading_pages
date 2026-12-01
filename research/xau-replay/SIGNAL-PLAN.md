# Stronger signals? Three confirmations, written down before the run (2026-12-01)

Owner, 2026-12-01: "see what can add on for more strong and valid signal".

About fifty variants of the rule have already been tested on this history (README, `data/xau-backtest.json`): the
indicators, the patterns, the win-rate readings, faster entries, short-term rules and, in `research/world` T4, real
yields (trades that agreed with falling real yields did worse in 2011-18 and 2019-23). Every one failed. Testing more
ideas on the same years mostly finds noise, so this round is small, fixed here before any result is seen, and judged
strictly. Three ideas that have not been tried, each with a reason outside this data to expect it to work:

**C1 Gold's 12-month trend.** Time-series momentum (Moskowitz, Ooi and Pedersen 2012, and many out-of-sample studies
since) is the most replicated trend effect. Keep a signal only when it points the same way as gold's own change over
the last 365 days, measured at the last finished daily close before the signal.

**C2 The dollar's trend.** Gold is priced in dollars and usually moves against them. Keep a signal only when the broad
dollar index (FRED `DTWEXBGS`, the Fed's nominal broad dollar, daily) is on the other side of its own 50-day average:
below it for a gold long, above it for a gold short. The value used is the last one dated before the signal's New
York date, so nothing from the signal's own day is used.

**C3 Fed days.** A signal in the 24 hours before an FOMC statement is more likely to be whipsawed by the statement.
Skip signals from 24 hours before each statement until the statement (scheduled meetings, 2:00 pm New York; dates from
the Federal Reserve's own calendar pages).

## How each is judged

The rule's signals exactly as `report.js` takes them (all five timeframes agree, entry a minute after the close, stop
3 x 1-hour ATR, spread and financing charged, one position at a time), 2011-02-20 to the end of the history. For each
confirmation the signals it would drop are removed before the trades are walked, so a later signal can take the place
of a dropped one, as it would live. Both exits, each on its own: target 3R, and the trailing stop.

A confirmation passes only if, for the 3R target AND the trailing stop:

1. its average R a trade is higher than the rule's in each period: 2011-2018, 2019-2023 and 2024-2026;
2. overall it is at least +0.05R a trade better than the rule;
3. the kept signals beat the dropped ones by a margin a random split of the same signals reaches less than 1.7% of
   the time (0.05 / 3 tests; 2,000 random splits of the same size);
4. its R a year is at least 90% of the rule's and its worst drawdown is no deeper.

Anything looked at after the first run is labelled information only.

## What a pass would change

A pass does not change the rule. It goes on the gold page as a labelled confirmation line on the answer, with its
replay record next to it, and into `scripts/xau_track.js` as a fourth shadow book judged after 100 closed trades
against the rule's own record (see FORWARD-PLAN.md). Only then, and only with the owner's yes, would the rule change.
A fail is written into `data/xau-backtest.json` and `strategy.html`'s list of approaches without an edge.

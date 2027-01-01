# Do event weeks move gold more than the range model already expects? Plan

Written on 2027-01-02, before any number below was computed. The first idea in the queue of `data/brain-ideas.json`. It is
about the forecast "the next 5 days are wider than usual" on `gold-signal.html`. Nothing here touches the trading rule.

**Idea.** Weeks with a US rate decision, inflation report or jobs report have bigger moves than the tested range model (M1
in `research/forecast-models`) already expects. Three ideas, each judged on its own: E1 rate decisions, E2 CPI, E3 jobs.

**Dates.** `events.json`, from the Fed's meeting pages and the BLS's release archives only. Scheduled Fed meetings, last
day. Unscheduled and cancelled meetings are left out.

**Prices.** The 15-minute file of `research/trend-life/bars.py`, 2007-01 to 2026-08, broker days closing 17:00 New York.
Nothing from 2027 on.

**Event window, fixed.** At each daily close, the next 5 weekdays by the calendar, 25 December and 1 January skipped. The
event number is 1 if an event date falls on one of them, otherwise 0. It uses the calendar, not the price file, so it can be
worked out on the day. An event on the day that just closed does not count.

**Dates nobody could know beforehand.** The archives give the day a report came out, not the day first planned. Government
shutdowns moved BLS dates and one Fed meeting was cancelled in March 2020. So these closes are left out of fitting and
testing, for both models alike:
- CPI and jobs: windows touching 2013-10-01 to 2013-11-30 or 2025-10-01 to 2026-02-28;
- Fed: closes from 2020-03-01 to 2020-03-17.

**Models.** M1 exactly as tested (logistic, log of the last day's, 5 days' and 20 days' range over the year's median)
against M1 plus the event number. Outcome, clipping at 5% to 95% and fitting as in `forecast-models/study.js`. Walk-forward:
each test year from 2012 to 2026 is forecast by models fitted only on days whose outcome was known before that year began.
Both models are fitted and scored on exactly the same days.

**Pass marks, each event type alone. All must hold:**
1. Brier score at least 2% lower than M1's over all test years;
2. lower in both 2012-2018 and 2019-2026;
3. a bootstrap over calendar months (20,000 draws) puts the improvement above zero in at least 99.75% of draws. 17 ideas
   were already judged and these are three more, so the level is 0.05 / 20 = 0.25%, one-sided, for all three. That is the
   strictest step of Holm's correction, used for each.

**Checks at the same time, no effect on the marks.** M1 alone over 2010-2026 must give the published 0.1945. With the last
120 days of prices removed, every earlier forecast must stay the same. The same dates moved 10 weekdays later should show no
improvement. Also shown: how often event windows were wide against what M1 said, and the event's fitted weight.

**If one passes**, RESULT.md says how `brain.js` and the page could use it; putting it in waits for the owner's next
conversation. If none passes, the forecasts stay as they are and the writer should not raise `wider` only because a report
is due.

#!/usr/bin/env bash
# Last step of the Investment Office price job (.github/workflows/invest-prices.yml): starts the next run, as
# scripts/keep_going.sh does for the market job (GitHub delivers this repository's timers hours late).
#
# The next run waits in an environment's wait timer first (no machine is used while it waits):
#   inv-fast  (5 min)  while the US market is open
#   inv-slow (15 min)  otherwise
# Both are set up once by the owner at go-live (design §5, step 3). Without them, or with a timer under 5 minutes,
# nothing is started (a run started without a wait would begin at once and the chain would spin); the */30 timer in
# the workflow carries on. Only one chain: nothing is started while another started run is waiting or running (started
# in the last hour; an older unfinished one is stuck: it is cancelled and ignored).
# Logs say what was decided, never a holding. Needs GH_TOKEN (actions: write), GITHUB_REPOSITORY, GITHUB_RUN_ID.
# Never fails the job.
set +e
repo="${GITHUB_REPOSITORY:?}"; me="${GITHUB_RUN_ID:-0}"
say() { echo "$1"; echo "::notice title=Next run::$1"; }

here="$(cd "$(dirname "$0")" && pwd)"

# The Strategist brief: within 90 minutes of an open, start invest-strategist.yml once (it writes nothing twice anyway).
due=$(node -e 'const C = require(process.argv[1] + "/strategist-core.js"), cal = JSON.parse(require("fs").readFileSync(process.argv[1] + "/../../data/invest-markets.json", "utf8")); const d = C.runFor(cal, Date.now()); console.log(d ? d.run : "")' "$here" 2>/dev/null)
if [ -n "$due" ]; then
  since=$(date -u -d '-95 minutes' +%Y-%m-%dT%H:%M:%SZ 2>/dev/null)
  # only dispatched runs count (data fix 9b): the workflow's own timer runs find nothing due and must not hold the brief back
  started=$(gh run list --repo "$repo" --workflow invest-strategist.yml --event workflow_dispatch --limit 10 --json createdAt --jq "[.[] | select(.createdAt >= \"$since\")] | length" 2>/dev/null)
  case "$started" in ''|*[!0-9]*) started=1 ;; esac
  if [ "$started" -eq 0 ]; then gh workflow run invest-strategist.yml --repo "$repo" --ref main -f run="$due" && say "Brief: started the $due run."; fi
fi
mode=$(node -e '
  const F = require(process.argv[1] + "/../../assets/invest-figures.js");
  const cal = JSON.parse(require("fs").readFileSync(process.argv[1] + "/../../data/invest-markets.json", "utf8"));
  console.log(F.marketState(cal, "US", Date.now()).state === "OPEN" ? "fast" : "slow");
' "$here" 2>/dev/null)
case "$mode" in fast|slow) ;; *) mode=slow ;; esac
env="inv-$mode"

timer=$(gh api "repos/$repo/environments/$env" --jq '[.protection_rules[]? | select(.type == "wait_timer") | .wait_timer] | first // 0' 2>/dev/null)
case "$timer" in ''|*[!0-9]*) timer=0 ;; esac
if [ "$timer" -lt 5 ]; then
  say "Not started: there is no '$env' environment with a wait timer of 5 minutes or more; the 30-minute timer still runs the job."
  exit 0
fi
# A stuck run: cancel it. GitHub answers 202 Accepted to a cancel even when the run stays stuck (#2719), so the status is
# read again: "cancelled" only once it is completed; still listed, the cancel was only requested and force-cancel is asked
# for too. A run listed again on a later run goes through the same steps. Both are requests GitHub may still refuse.
stuck() {
  local id=$1 at=$2 st
  if gh run cancel "$id" --repo "$repo" >/dev/null 2>&1; then
    sleep 8   # GitHub cancels asynchronously (202 Accepted): give it a few seconds before reading the status again (CR 2026-12-29)
    st=$(gh run view "$id" --repo "$repo" --json status --jq .status 2>/dev/null)
    if [ "$st" = completed ]; then say "Stuck run $id (started $at) was over an hour old: cancelled."; return; fi
    if gh api -X POST "repos/$repo/actions/runs/$id/force-cancel" >/dev/null 2>&1; then
      say "Stuck run $id (started $at) was over an hour old: cancel requested, but it is still ${st:-of unknown status}; force-cancel requested."
    else
      say "Stuck run $id (started $at) was over an hour old: cancel requested, but it is still ${st:-of unknown status} and force-cancel was refused; it is ignored. Cancel it by hand: Actions → the run → Cancel workflow."
    fi
  elif gh api -X POST "repos/$repo/actions/runs/$id/force-cancel" >/dev/null 2>&1; then say "Stuck run $id (started $at) was over an hour old: force-cancel requested."
  else say "Stuck run $id (started $at) could not be cancelled; it is ignored. Cancel it by hand: Actions → the run → Cancel workflow."
  fi
}
# Runs of this workflow other than this one, not completed. One counts as "already waiting or running" only when it
# started (startedAt, or createdAt when that is missing or zero) in the last hour: a chain run takes about 15 minutes, and
# a run GitHub never starts (#2719, queued with no jobs since 7 Dec) blocked the chain for weeks. Older ones are stuck:
# they are cancelled (gh run cancel, then force-cancel) and ignored. jq's own clock, so no GNU date is needed.
# The answer: the number of recent runs on the first line, then one line per stuck run, "<id> <start time>".
case "$me" in ''|*[!0-9]*) me=0 ;; esac
jqf='def t: (if ((.startedAt // "") | (. == "" or startswith("0001"))) then .createdAt else .startedAt end);
  [.[] | select(.status != "completed" and .databaseId != __ME__)] as $o
  | ($o | map(select(t >= (now - 3600 | todate))) | length), ($o[] | select(t < (now - 3600 | todate)) | "\(.databaseId) \(t)")'
runs=$(gh run list --repo "$repo" --workflow invest-prices.yml --event workflow_dispatch --limit 30 --json databaseId,status,createdAt,startedAt --jq "${jqf//__ME__/$me}" 2>/dev/null)
others=$(printf '%s\n' "$runs" | head -n 1)
case "$others" in ''|*[!0-9]*) say "Not started: the run list could not be read; left to the next run."; exit 0 ;; esac
printf '%s\n' "$runs" | tail -n +2 | while read -r id at; do
  case "$id" in ''|*[!0-9]*) continue ;; esac
  stuck "$id" "$at"
done
if [ "$others" -gt 0 ]; then
  say "Not started: one is already waiting or running ($others)."
  exit 0
fi
gh workflow run invest-prices.yml --repo "$repo" --ref main -f chain="$mode" && say "Started; it waits $timer minutes in '$env' first."
exit 0

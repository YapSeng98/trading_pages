#!/usr/bin/env bash
# Last step of the Investment Office price job (.github/workflows/invest-prices.yml): starts the next run, as
# scripts/keep_going.sh does for the market job (GitHub delivers this repository's timers hours late).
#
# The next run waits in an environment's wait timer first (no machine is used while it waits):
#   inv-fast  (5 min)  while the US market is open
#   inv-slow (15 min)  otherwise
# Both are set up once by the owner at go-live (design §5, step 3). Without them, or with a timer under 5 minutes,
# nothing is started (a run started without a wait would begin at once and the chain would spin); the */30 timer in
# the workflow carries on. Only one chain: nothing is started while another started run is waiting or running.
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
  started=$(gh run list --repo "$repo" --workflow invest-strategist.yml --limit 10 --json createdAt --jq "[.[] | select(.createdAt >= \"$since\")] | length" 2>/dev/null)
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
others=$(gh run list --repo "$repo" --workflow invest-prices.yml --event workflow_dispatch --limit 30 --json databaseId,status --jq "[.[] | select(.status != \"completed\" and .databaseId != $me)] | length" 2>/dev/null)
case "$others" in ''|*[!0-9]*) say "Not started: the run list could not be read; left to the next run."; exit 0 ;; esac
if [ "$others" -gt 0 ]; then
  say "Not started: one is already waiting or running ($others)."
  exit 0
fi
gh workflow run invest-prices.yml --repo "$repo" --ref main -f chain="$mode" && say "Started; it waits $timer minutes in '$env' first."
exit 0

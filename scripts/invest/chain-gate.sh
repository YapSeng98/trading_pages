#!/usr/bin/env bash
# The price chain's gate (fix 9a; .github/workflows/invest-prices.yml job "gate"): writes wait=yes or wait=no to $GITHUB_OUTPUT
# (or stdout when there is none) and one notice with counts and times only (the repository is public). Never fails the job:
# anything unreadable means wait=yes. Needs GH_TOKEN (actions: read), GITHUB_REPOSITORY, GITHUB_RUN_ID.
set +e
repo="${GITHUB_REPOSITORY:-}"; me="${GITHUB_RUN_ID:-0}"
here="$(cd "$(dirname "$0")" && pwd)"
case "$me" in ''|*[!0-9]*) me=0 ;; esac
# each read has 30 s (CR S2) and must succeed; a failed or empty read leaves its time empty, and the run then waits (CR MUST-1)
created=$(timeout 30 gh api "repos/$repo/actions/runs/$me" --jq .created_at 2>/dev/null) || created=""
# the latest finish among the completed runs, not the newest-created one: a run that sat in the queue finishes late (CR S1)
last=$(timeout 30 gh run list --repo "$repo" --workflow invest-prices.yml --status completed --limit 10 --json databaseId,conclusion,updatedAt \
  --jq "[.[] | select((.conclusion == \"success\" or .conclusion == \"failure\") and .databaseId != $me)] | map(.updatedAt) | max // empty" 2>/dev/null) || last=""
out=$(node "$here/chain-gate.js" "$created" "$last" 2>/dev/null)
case "$out" in wait=no\|*|wait=yes\|*) ;; *) out="wait=yes|?|" ;; esac
wait="${out%%|*}"; rest="${out#*|}"; age="${rest%%|*}"; open="${rest#*|}"
if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "$wait" >> "$GITHUB_OUTPUT"; else echo "$wait"; fi
if [ "$wait" = "wait=no" ]; then echo "::notice title=Chain gate::skipped the wait: newest sync $age min old (${open} open)"
else echo "::notice title=Chain gate::waits: newest sync ${age} min old${open:+ (${open} open)}"; fi
exit 0

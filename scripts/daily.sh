#!/usr/bin/env bash
# Daily job (hl-daily.service): leaderboard snapshot -> yesterday's 1 m candles -> fills for all
# candidates (new wallets first, then least recently checked) -> own ranking.
# The first run is the full backfill (~2 days at the default budget); later runs are incremental.
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${NODE:-node}"
"$NODE" scripts/leaderboard.mjs
"$NODE" scripts/candles.mjs || echo "candles failed (continuing)"
"$NODE" scripts/fills.mjs --budget "${FILLS_BUDGET:-700}"
"$NODE" scripts/rank.mjs

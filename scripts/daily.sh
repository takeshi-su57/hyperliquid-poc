#!/usr/bin/env bash
# Daily job (hl-daily.service): leaderboard snapshot + research universe -> yesterday's 1 m
# candles -> funding rates -> own ranking (today's candidates) -> out-of-sample backtest on the
# fetched sample. Fills are downloaded separately and continuously by hl-fills.service.
set -euo pipefail
cd "$(dirname "$0")/.."
NODE="${NODE:-node}"
"$NODE" scripts/leaderboard.mjs
"$NODE" scripts/candles.mjs || echo "candles failed (continuing)"
"$NODE" scripts/funding.mjs --budget 200 || echo "funding failed (continuing)"
"$NODE" scripts/rank.mjs
"$NODE" scripts/backtest.mjs

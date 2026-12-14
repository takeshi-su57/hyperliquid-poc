# hyperliquid-poc

Proof of concept: can LuckyPlans build its own trader leaderboard, and later copy trading, on [Hyperliquid](https://hyperliquid.xyz), including the HIP-3 stock, commodity and index markets (trade.xyz and others), using only free public data?

Standalone: Node 20+ (no dependencies). Nothing here touches `be` or `fe`. Feasibility study: `be/knowledges/artifacts/2026-12-14-hyperliquid-feasibility.html`.

## Principle

We copy human-level traders: positions held minutes to days, at follower sizes of about $1k–$50k. We do not compete on speed. A position whose expected move is small next to the copy cost is not copied at all.

## What is verified (2026-12-14)

| Fact | Value | How |
| --- | --- | --- |
| Leaderboard | `https://stats-data.hyperliquid.xyz/Mainnet/leaderboard`: ~47,930 wallets, account value + PnL / ROI / volume for day, week, month and all time. ~39 MB, refreshed about hourly | live download |
| Human-level candidates | account ≥ $5k, monthly turnover (volume / account) < 200×, month volume ≥ $50k, month and all-time PnL > 0 → ~3,000 wallets. The top 100 wallets (mostly market makers) do 69% of volume | `scripts/leaderboard.mjs` |
| Wallet history | `userFillsByTime` from time 0, 2,000 per page. Returns far more than the documented 10k (up to 63k). Complete (≥ 95% of all-time volume) for 23 of 34 sampled busy candidates; the busiest lose their oldest fills | `scripts/fills.mjs`, sample of 40 |
| Fill fields | time, coin, px, sz, side, dir, startPosition, closedPnl, fee, crossed, tid, oid, hash, liquidation | live |
| Position math | **Fills of one order share a millisecond and their tids are not in sequence.** Chain them by position (each starts where the previous ended): `orderFills` in `lib/hl.mjs`. With that, the rebuilt positions equal the live ones on 192 of 192 coins of 5 complete wallets | `scripts/check-positions.mjs` |
| Trades feed | websocket `trades` per coin carries `users: [buyer, seller]`; one connection holds all ~371 perp markets (main + 10 HIP-3 dexes) | `scripts/record.mjs` |
| Activity | ~2.8k trades/min (Mon 06:00 UTC) to ~10k+/min (midday) | recorder |
| Copy cost | ~6–7 bps per side at $10k and a 5 s delay: taker fee 4.5 + book ~1 + drift ~1 (one 15-minute sample) | feasibility study |
| Rate limit | 1,200 weight/min per IP; HTTP 429 when exceeded (waits a minute) | live |

## Scripts

| Script | Does |
| --- | --- |
| `scripts/leaderboard.mjs` | Saves `data/leaderboard/<day>.json.gz`, writes `data/candidates.json` |
| `scripts/fills.mjs` | Fills of every candidate into `data/fills/<address>.ndjson.gz`; resumable and incremental (`data/fills-state.json`) |
| `scripts/record.mjs` | Always on: every trade (`data/trades/<day>.ndjson`) + 20-level books of the top 40 markets every 30 s (`data/books/<day>.ndjson`); disconnects in `data/gaps.ndjson`; finished days are gzipped |
| `scripts/candles.mjs` | Yesterday's 1-minute candles of the top 120 markets (the API keeps only ~3.5 days) |
| `scripts/rank.mjs` | Own ranking: positions rebuilt from fills, leader PnL, follower estimate after copy cost → `data/ranking.json`, `reports/ranking.md` |
| `scripts/check-positions.mjs <addr>…` | Rebuilt positions vs live positions |
| `scripts/status.mjs` | Recorder freshness, gaps, disk use, backfill progress |

## Weight budget (one IP)

The processes share Hyperliquid's 1,200 weight/min per IP:

| Process | Budget |
| --- | --- |
| Recorder | 300 (books: 40 × 2 per 30 s = 160/min; market list refresh ~240 every 6 h) |
| Daily job: fills | 700 |
| Daily job: candles | 200 (runs before fills, not at the same time) |

## Running

```bash
cp systemd/hl-recorder.service systemd/hl-daily.service systemd/hl-daily.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now hl-recorder hl-daily.timer
systemctl --user start hl-daily          # first run = full backfill, ~2 days
journalctl --user -u hl-recorder -f -o cat
node scripts/status.mjs
```

## Disk

- Trades: about 1–2 GB a day raw, gzipped at day end (~150–300 MB a day).
- Books: ~170 MB a day raw.
- Candidate fills: ~1–3 GB in total.

This server had 84 GB free on 2026-12-14. Retention is not automatic yet.

## Not done yet

- Funding payments in the follower estimate (`userFunding` per wallet, or `fundingHistory` per coin).
- Wallets whose API history is cut off need Hyperliquid's S3 archive (`s3://hl-mainnet-node-data`, requester pays, needs an AWS account; owner decision).
- Simulation (copy each candidate's positions with the cost floor, out of sample) and the `be` adapter.
- Execution (agent key per follower), which waits until live mode is back.

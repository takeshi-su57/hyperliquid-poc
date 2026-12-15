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
| `scripts/leaderboard.mjs` | Saves `data/leaderboard/<day>.json.gz`; writes `data/candidates.json` (today's profitable human-level wallets) and `data/universe.json` (research universe, see below) |
| `scripts/fills.mjs` | Fills since 2025-12-01 (merged per order) of the universe, in its random order, into `data/fills/<address>.ndjson.gz`; resumable and incremental (`data/fills-state.json`) |
| `scripts/funding.mjs` | Hourly funding rates of the coins carrying 98% of the sample's traded notional (max 80) |
| `scripts/backtest.mjs` | Out-of-sample copy backtest on the fetched sample → `data/backtest.json`, `reports/backtest.md` |
| `scripts/record.mjs` | Always on: every trade (`data/trades/<day>.ndjson`) + 20-level books of the top 40 markets every 30 s (`data/books/<day>.ndjson`); disconnects in `data/gaps.ndjson`; finished days are gzipped |
| `scripts/candles.mjs` | Yesterday's 1-minute candles of the top 120 markets (the API keeps only ~3.5 days) |
| `scripts/rank.mjs` | Own ranking: positions rebuilt from fills, leader PnL, follower estimate after copy cost → `data/ranking.json`, `reports/ranking.md` |
| `scripts/check-positions.mjs <addr>…` | Rebuilt positions vs live positions |
| `scripts/status.mjs` | Recorder freshness, gaps, disk use, backfill progress |

## Research design: no look-ahead

`candidates.json` keeps only wallets that are profitable today. A backtest on that list would pick yesterday's winners with today's knowledge and look good for the wrong reason. The backtest therefore runs on the **research universe**: every leaderboard wallet except high-turnover ones (account ≥ $1k and monthly turnover ≥ 200×). It has 44,984 wallets on 2026-12-14, of which 24,813 lost money all time. Wallets are fetched in a fixed random order (by address hash), so the fetched part is always a random sample. Wallets that later drop off the leaderboard stay in.

### How the backtest counts

- The follower is simulated along the leader's fills at market prices, with 7 bps per side and hourly funding. Copies still open at the end are valued at the market price.
- Copy size uses only what was known in advance: the wallet's median position in the lookback maps to $10k, capped at $20k, with at most 3 open copies per wallet.
- About 0.5 % of positions have fills that Hyperliquid's API does not return (ten examples re-requested with and without `aggregateByTime`, same hole). They are left out. On the other 1.07 M closed positions, PnL rebuilt from prices matches Hyperliquid's `closedPnl` within 0.1 % in total.

### Result on 2026-12-15: no copyable edge shown

Top 20 wallets per month, 9 months:

| Sample | Wallets | Net | Without best 5 wallets | Months positive |
|---|---|---|---|---|
| First half (`reports/backtest-seen.md`) | 3,691 | +$20.7k | -$158.6k | 6/9 |
| Wallets fetched later (`reports/backtest-fresh.md`) | 2,311 | -$36.3k | -$150.8k | 4/9 |
| All (`reports/backtest.md`) | 6,010 | +$146.3k | -$15.4k | 6/9 |

At 15 instead of 7 bps per side, the full sample loses $39.1k. The ranking does order wallets (per copy: top +$16, everyone -$17, bottom -$28), but not by enough to pay for copying.

An earlier version reported +$541k. It ignored positions still open at the end, which held $619k of losses, and it sized copies on each position's final peak, which is not known in advance.

Each month D from 2026-03-01:
1. Rank wallets on positions closed in [D − 90 d, D), using only data before D.
2. Take the top 20 with a positive score.
3. Copy every position they open in [D, D + 30 d) at $10k peak notional, with 7 bps per side cost and funding charged.

Compared against copying every eligible wallet (a random pick), the bottom 20, and the top 20 by plain leader PnL.

Excluded: spot (`@N`, `X/USDC`), outcome markets (`#N`, binary payoffs), and positions under $100 peak notional.

Remaining bias: membership in the universe is decided by today's leaderboard (account ≥ $100k or all-time volume ≥ $10M today). Small wallets that stopped trading are missing.

## Weight budget (one IP)

The processes share Hyperliquid's 1,200 weight/min per IP:

| Process | Budget |
| --- | --- |
| Recorder (`hl-recorder`) | 300 (books: 40 × 2 per 30 s = 160/min; market list refresh ~240 every 6 h) |
| Fills (`hl-fills`, continuous) | 650 (~7 wallets/min; the whole universe takes several days) |
| Daily job (`hl-daily`): candles, funding | 200 |

## Running

```bash
cp systemd/*.service systemd/*.timer ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now hl-recorder hl-fills hl-daily.timer
journalctl --user -u hl-recorder -f -o cat
node scripts/status.mjs
```

## Disk

- Trades: about 1–2 GB a day raw, gzipped at day end (~150–300 MB a day).
- Books: ~170 MB a day raw.
- Candidate fills: ~1–3 GB in total.

This server had 84 GB free on 2026-12-14. Retention is not automatic yet.

## Not done yet

- Wallets whose API history is cut off need Hyperliquid's S3 archive (`s3://hl-mainnet-node-data`, requester pays, needs an AWS account; owner decision).
- Simulation (copy each candidate's positions with the cost floor, out of sample) and the `be` adapter.
- Execution (agent key per follower), which waits until live mode is back.

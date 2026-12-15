# Hyperliquid copy backtest (out of sample)

Generated 2026-12-15T03:55:23.122Z on 3686 wallets (random sample of the research universe; fills since 2025-12-01). Data complete to 2026-12-14T13:07Z.

Each month: rank on positions closed in the previous 90 days (≥ 10 positions), take the top 20 with a positive score, copy every position they open in the next 30 days at $10k peak notional, 7 bps per side cost, funding charged. "All eligible" = copying everyone (random pick). Cell: follower net $ · net bps per position · positions · share of active wallets positive.

| Month | Eligible | All eligible | Top by follower score | Bottom by follower score | Top by leader PnL |
|---|---|---|---|---|---|
| 2026-03-01 | 1130 | -$483.1k · -11.7 bps · 41439 pos · 36% wallets+ | $27.2k · 32.9 bps · 827 pos · 68% wallets+ | -$26.5k · -38.6 bps · 686 pos · 18% wallets+ | $17.4k · 69.1 bps · 252 pos · 67% wallets+ |
| 2026-04-01 | 1199 | -$491.6k · -13.1 bps · 37436 pos · 38% wallets+ | $4.9k · 6.2 bps · 791 pos · 50% wallets+ | -$51.8k · -40.1 bps · 1292 pos · 9% wallets+ | $8.1k · 69.7 bps · 116 pos · 71% wallets+ |
| 2026-05-01 | 1219 | -$433.1k · -9.7 bps · 44616 pos · 38% wallets+ | $123.4k · 99.0 bps · 1246 pos · 79% wallets+ | -$59.0k · -23.9 bps · 2463 pos · 18% wallets+ | $2.4k · 14.4 bps · 167 pos · 36% wallets+ |
| 2026-06-01 | 1256 | -$818.4k · -16.6 bps · 49420 pos · 34% wallets+ | $125.0k · 84.0 bps · 1488 pos · 89% wallets+ | -$59.6k · -13.7 bps · 4364 pos · 29% wallets+ | -$772 · -1.7 bps · 444 pos · 56% wallets+ |
| 2026-07-01 | 1345 | -$336.6k · -8.5 bps · 39415 pos · 38% wallets+ | $72.2k · 65.0 bps · 1110 pos · 82% wallets+ | -$103.9k · -21.8 bps · 4771 pos · 11% wallets+ | $4.1k · 7.1 bps · 581 pos · 47% wallets+ |
| 2026-08-01 | 1365 | $125.9k · 2.8 bps · 45332 pos · 42% wallets+ | $63.4k · 51.4 bps · 1233 pos · 65% wallets+ | -$3.7k · -1.2 bps · 3059 pos · 37% wallets+ | $22.4k · 63.1 bps · 354 pos · 65% wallets+ |
| 2026-09-01 | 1333 | -$538.5k · -11.0 bps · 48800 pos · 40% wallets+ | $112.3k · 65.5 bps · 1715 pos · 94% wallets+ | -$137.1k · -48.7 bps · 2817 pos · 0% wallets+ | -$25.9k · -76.3 bps · 339 pos · 56% wallets+ |
| 2026-10-01 | 1270 | -$1607.4k · -35.5 bps · 45254 pos · 29% wallets+ | -$593 · -0.3 bps · 1785 pos · 50% wallets+ | -$81.0k · -36.4 bps · 2225 pos · 13% wallets+ | -$23.2k · -166.7 bps · 139 pos · 36% wallets+ |
| 2026-11-01 | 1275 | -$1018.2k · -23.4 bps · 43437 pos · 32% wallets+ | $13.1k · 4.9 bps · 2690 pos · 53% wallets+ | -$132.2k · -43.7 bps · 3026 pos · 11% wallets+ | -$21.3k · -118.4 bps · 180 pos · 40% wallets+ |

## Totals

- **all**: -$5601.0k over 395149 copied positions (-14.2 bps each); gross $356.1k, cost $5726.8k, funding $230.3k; months positive 1/9
- **follower.top**: $540.8k over 12885 copied positions (42.0 bps each); gross $740.4k, cost $189.8k, funding $9.8k; months positive 8/9
- **follower.bottom**: -$654.7k over 24703 copied positions (-26.5 bps each); gross -$279.8k, cost $356.8k, funding $18.0k; months positive 0/9
- **leaderPnl.top**: -$16.8k over 2572 copied positions (-6.5 bps each); gross $27.7k, cost $37.1k, funding $7.4k; months positive 5/9

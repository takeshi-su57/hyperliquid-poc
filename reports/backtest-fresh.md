# Hyperliquid copy backtest (out of sample)

Generated 2026-12-15T12:36:18.763Z on 2311 wallets; data to 2026-12-14T13:07Z. Top 20 per month on the previous 90 days, copied for 30 days, typical copy $10k, 7 bps per side plus funding. Rules are described at the top of `scripts/backtest.mjs`.

## Effect of each correction (top picks)

| Version | Net | Copies | Net per copy | Months positive | Without best 5 wallets |
|---|---|---|---|---|---|
| old | $857.9k | 13931 | $61.6 | 9/9 | $317.8k |
| open | $794.1k | 13788 | $57.6 | 9/9 | $229.0k |
| sizing | -$325.9k | 13724 | $-23.7 | 5/9 | -$520.0k |
| limited | -$36.3k | 7227 | $-5.0 | 4/9 | -$150.8k |

## Main result (limited), by group

| Group | Net | Copies | Net per copy | Months positive | Wallets positive | 90% range |
|---|---|---|---|---|---|---|
| all | -$3798.1k | 217864 | $-17.4 | 2/9 | 318/1516 | -$4146.2k to -$3096.6k |
| top | -$36.3k | 7227 | $-5.0 | 4/9 | 36/98 | -$160.7k to $120.0k |
| bottom | -$313.1k | 17148 | $-18.3 | 0/9 | 26/95 | -$471.5k to -$145.6k |
| leaderPnl | -$89.3k | 2862 | $-31.2 | 1/9 | 24/87 | -$181.3k to $11.8k |

## Net by month

| Month | Eligible | Top | All | Bottom | Top by leader PnL |
|---|---|---|---|---|---|
| 2026-03 | 761 | $21.1k | -$270.7k | -$15.1k | -$11.0k |
| 2026-04 | 791 | -$9.2k | -$430.3k | -$18.6k | -$9.3k |
| 2026-05 | 765 | $12.4k | $8.1k | -$9.0k | -$3.7k |
| 2026-06 | 780 | -$728 | -$592.7k | -$13.7k | -$22.4k |
| 2026-07 | 844 | -$3.6k | -$368.7k | -$35.8k | -$10.2k |
| 2026-08 | 858 | $26.2k | $36.3k | -$41.0k | -$1.3k |
| 2026-09 | 826 | $1.2k | -$348.6k | -$34.1k | $6.7k |
| 2026-10 | 809 | -$69.5k | -$1035.4k | -$51.0k | -$9.6k |
| 2026-11 | 823 | -$14.1k | -$796.0k | -$94.7k | -$28.5k |

## Stress on the top picks

- Best wallet: n/a (net is not positive); without it -$68.9k, without the best five -$150.8k.
- Each wallet's monthly profit capped at $5k, losses kept: -$154.0k.
- Cost 15 instead of 7 bps per side (same picks): -$180.9k.
- Still open at the data end: 12 copies, worth -$60.8k.
- Gross $99.9k, funding paid $9.6k, traded $180780.4k.

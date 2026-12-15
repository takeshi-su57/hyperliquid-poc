# Hyperliquid copy backtest (out of sample)

Generated 2026-12-15T12:38:29.665Z on 6010 wallets; data to 2026-12-14T13:07Z. Top 20 per month on the previous 90 days, copied for 30 days, typical copy $10k, 7 bps per side plus funding. Rules are described at the top of `scripts/backtest.mjs`.

## Effect of each correction (top picks)

| Version | Net | Copies | Net per copy | Months positive | Without best 5 wallets |
|---|---|---|---|---|---|
| old | $876.5k | 16414 | $53.4 | 9/9 | $298.7k |
| open | $675.1k | 16157 | $41.8 | 8/9 | $161.8k |
| sizing | -$545.8k | 13093 | $-41.7 | 2/9 | -$759.7k |
| limited | $146.3k | 9216 | $15.9 | 6/9 | -$15.4k |

## Main result (limited), by group

| Group | Net | Copies | Net per copy | Months positive | Wallets positive | 90% range |
|---|---|---|---|---|---|---|
| all | -$9893.9k | 569385 | $-17.4 | 1/9 | 807/3854 | -$10111.3k to -$8641.1k |
| top | $146.3k | 9216 | $15.9 | 6/9 | 47/101 | $4.6k to $333.9k |
| bottom | -$527.8k | 19078 | $-27.7 | 0/9 | 9/93 | -$710.5k to -$337.3k |
| leaderPnl | -$163.2k | 2299 | $-71.0 | 3/9 | 23/93 | -$230.4k to -$81.3k |

## Net by month

| Month | Eligible | Top | All | Bottom | Top by leader PnL |
|---|---|---|---|---|---|
| 2026-03 | 1887 | -$245 | -$943.5k | -$33.3k | $4.8k |
| 2026-04 | 1985 | $21.9k | -$910.3k | -$31.9k | $6.2k |
| 2026-05 | 1980 | $10.3k | -$359.5k | -$1.1k | -$25.3k |
| 2026-06 | 2029 | -$25.3k | -$1339.5k | -$36.4k | -$15.3k |
| 2026-07 | 2175 | $44.8k | -$798.7k | -$140.6k | -$11.2k |
| 2026-08 | 2216 | $36.7k | $133.1k | -$65.4k | $5.2k |
| 2026-09 | 2151 | $34.0k | -$737.9k | -$28.0k | -$24.8k |
| 2026-10 | 2073 | -$39.8k | -$2822.8k | -$73.2k | -$50.0k |
| 2026-11 | 2095 | $64.0k | -$2114.8k | -$117.9k | -$52.8k |

## Stress on the top picks

- Best wallet: 41% of net; without it $86.6k, without the best five -$15.4k.
- Each wallet's monthly profit capped at $5k, losses kept: -$71.8k.
- Cost 15 instead of 7 bps per side (same picks): -$39.1k.
- Still open at the data end: 14 copies, worth -$20.9k.
- Gross $313.5k, funding paid $5.0k, traded $231760.4k.

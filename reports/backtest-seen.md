# Hyperliquid copy backtest (out of sample)

Generated 2026-12-15T12:35:31.217Z on 3691 wallets; data to 2026-12-14T13:07Z. Top 20 per month on the previous 90 days, copied for 30 days, typical copy $10k, 7 bps per side plus funding. Rules are described at the top of `scripts/backtest.mjs`.

## Effect of each correction (top picks)

| Version | Net | Copies | Net per copy | Months positive | Without best 5 wallets |
|---|---|---|---|---|---|
| old | $586.8k | 12653 | $46.4 | 8/9 | $142.4k |
| open | $53.5k | 12292 | $4.3 | 7/9 | -$167.8k |
| sizing | -$381.0k | 11711 | $-32.5 | 3/9 | -$636.5k |
| limited | $20.7k | 7336 | $2.8 | 6/9 | -$158.6k |

## Main result (limited), by group

| Group | Net | Copies | Net per copy | Months positive | Wallets positive | 90% range |
|---|---|---|---|---|---|---|
| all | -$6083.7k | 351283 | $-17.3 | 1/9 | 489/2334 | -$6263.0k to -$5139.3k |
| top | $20.7k | 7336 | $2.8 | 6/9 | 40/103 | -$132.0k to $241.5k |
| bottom | -$431.6k | 20063 | $-21.5 | 0/9 | 16/92 | -$613.1k to -$250.6k |
| leaderPnl | -$148.5k | 2673 | $-55.5 | 2/9 | 30/90 | -$218.9k to -$62.2k |

## Net by month

| Month | Eligible | Top | All | Bottom | Top by leader PnL |
|---|---|---|---|---|---|
| 2026-03 | 1125 | $523 | -$671.3k | -$52.3k | -$4.9k |
| 2026-04 | 1193 | $20.3k | -$479.7k | -$22.2k | $7.7k |
| 2026-05 | 1213 | -$44.3k | -$366.3k | -$32.4k | -$32.1k |
| 2026-06 | 1246 | -$31.3k | -$742.1k | -$62.2k | -$2.6k |
| 2026-07 | 1328 | $21.3k | -$429.9k | -$103.9k | -$6.4k |
| 2026-08 | 1355 | $79.3k | $97.0k | -$54.2k | $21.5k |
| 2026-09 | 1323 | $30.6k | -$388.2k | -$27.2k | -$14.1k |
| 2026-10 | 1263 | -$80.4k | -$1787.1k | -$21.0k | -$62.5k |
| 2026-11 | 1271 | $24.6k | -$1316.0k | -$56.4k | -$55.1k |

## Stress on the top picks

- Best wallet: 359% of net; without it -$53.7k, without the best five -$158.6k.
- Each wallet's monthly profit capped at $5k, losses kept: -$166.9k.
- Cost 15 instead of 7 bps per side (same picks): -$128.3k.
- Still open at the data end: 16 copies, worth -$43.6k.
- Gross $158.1k, funding paid $7.0k, traded $186277.1k.

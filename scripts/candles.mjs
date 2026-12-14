// Saves 1-minute candles of the top markets for one finished UTC day (default: yesterday).
// The API serves only the latest 5,000 candles (~3.5 days at 1 m), so this runs daily.
// Output: data/candles/<day>.ndjson.gz, one line per coin: {coin, bars:[[t,o,h,l,c,v,n]...]}
// Usage: node scripts/candles.mjs [--day 2026-12-13] [--markets 120] [--budget 200]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA, WeightBudget, makeInfo, perpMarkets, ensureDir, utcDay, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const day = arg('day', utcDay(Date.now() - 86400_000));
const info = makeInfo(new WeightBudget(Number(arg('budget', 200))));
const out = path.join(ensureDir(path.join(DATA, 'candles')), `${day}.ndjson.gz`);
if (fs.existsSync(out)) { log(`candles ${day}: already saved`); process.exit(0); }

const start = Date.parse(`${day}T00:00:00Z`), end = start + 86400_000 - 1;
const markets = (await perpMarkets(info)).sort((a, b) => b.dayNtlVlm - a.dayNtlVlm).slice(0, Number(arg('markets', 120)));
const lines = [];
let bars = 0;
for (const m of markets) {
  const c = await info({ type: 'candleSnapshot', req: { coin: m.coin, interval: '1m', startTime: start, endTime: end } });
  const rows = c.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v, b.n]);
  bars += rows.length;
  lines.push(JSON.stringify({ coin: m.coin, bars: rows }));
}
fs.writeFileSync(out, zlib.gzipSync(lines.join('\n') + '\n', { level: 9 }));
log(`candles ${day}: ${markets.length} markets, ${bars} bars, ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);

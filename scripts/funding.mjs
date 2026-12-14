// Hourly funding rates per coin (fundingHistory, 500 rows a page) since --since, incremental.
// Coins: every perp coin that appears in stored fills (so the backtest can charge funding).
// Output: data/funding/<coin>.json = [[hourMs, rate], ...] (coin ':' replaced by '__').
// A long pays rate x notional each hour (a short receives it); negative rates reverse that.
// Usage: node scripts/funding.mjs [--since 2025-12-01] [--budget 800] [--cover 0.98] [--max-coins 80]
import fs from 'node:fs';
import path from 'node:path';
import { DATA, WeightBudget, makeInfo, ensureDir, readJson, writeJsonAtomic, readGzipLines, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const SINCE = Date.parse(`${arg('since', '2025-12-01')}T00:00:00Z`);
const info = makeInfo(new WeightBudget(Number(arg('budget', 800))));
const dir = ensureDir(path.join(DATA, 'funding'));
export const fundingFile = (coin) => path.join(DATA, 'funding', `${coin.replace(':', '__')}.json`);

// coins seen in fills (cached list of coins per wallet file to avoid re-reading everything)
const coinsFile = path.join(DATA, 'fill-coins.json');
const cache = readJson(coinsFile, {});
const fdir = path.join(DATA, 'fills');
for (const f of fs.existsSync(fdir) ? fs.readdirSync(fdir) : []) {
  const st = fs.statSync(path.join(fdir, f));
  if (cache[f]?.size === st.size) continue;
  const coins = {};
  for (const l of readGzipLines(path.join(fdir, f))) { const r = JSON.parse(l); coins[r[1]] = (coins[r[1]] || 0) + Number(r[2]) * Number(r[3]); }
  cache[f] = { size: st.size, coins };
}
writeJsonAtomic(coinsFile, cache);
// Fetch the coins that carry COVER of the sample's traded notional (at most MAX_COINS); the
// backtest treats the rest as unknown funding (counted as 0, reported).
const COVER = Number(arg('cover', 0.98)), MAX_COINS = Number(arg('max-coins', 80));
const ntl = {};
for (const c of Object.values(cache)) for (const [coin, v] of Object.entries(c.coins)) if (!coin.startsWith('@') && !coin.startsWith('#') && !coin.includes('/')) ntl[coin] = (ntl[coin] || 0) + v;
const ranked = Object.entries(ntl).sort((x, y) => y[1] - x[1]);
const total = ranked.reduce((s, [, v]) => s + v, 0);
const coins = [];
let acc = 0;
for (const [coin, v] of ranked) { if (acc / total >= COVER || coins.length >= MAX_COINS) break; coins.push(coin); acc += v; }
log(`funding: ${coins.length} of ${ranked.length} coins = ${(acc / total * 100).toFixed(1)}% of traded notional`);

let rows = 0;
for (const coin of coins) {
  const file = fundingFile(coin);
  const have = readJson(file, []);
  let start = have.length ? have[have.length - 1][0] + 1 : SINCE;
  for (;;) {
    const page = await info({ type: 'fundingHistory', coin, startTime: start });
    for (const r of page) have.push([r.time, Number(r.fundingRate)]);
    rows += page.length;
    if (page.length < 500) break;
    start = page[page.length - 1].time + 1;
  }
  writeJsonAtomic(file, have);
}
log(`funding done: +${rows} rows for ${coins.length} coins`);

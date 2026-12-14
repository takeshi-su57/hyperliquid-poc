// Downloads Hyperliquid's public leaderboard, keeps a dated gzip snapshot, and writes the
// human-level candidate list (data/candidates.json).
// Usage: node scripts/leaderboard.mjs [--min-account 5000] [--max-turnover 200] [--min-month-vlm 50000]
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { DATA, ensureDir, utcDay, readJson, writeJsonAtomic, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const RULE = { minAccount: arg('min-account', 5000), maxTurnover: arg('max-turnover', 200), minMonthVlm: arg('min-month-vlm', 50000) };

const res = await fetch('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', { signal: AbortSignal.timeout(120_000) });
if (!res.ok) throw new Error(`leaderboard HTTP ${res.status}`);
const text = await res.text();
const rows = JSON.parse(text).leaderboardRows;
const day = utcDay();
const dir = ensureDir(path.join(DATA, 'leaderboard'));
fs.writeFileSync(path.join(dir, `${day}.json.gz`), zlib.gzipSync(text, { level: 9 }));

const win = (r, k) => Object.fromEntries(r.windowPerformances)[k];
const num = (x) => Number(x || 0);
const candidates = [];
let traded = 0;
for (const r of rows) {
  const acct = num(r.accountValue), m = win(r, 'month'), all = win(r, 'allTime');
  const mv = num(m.vlm);
  if (mv > 0) traded++;
  const turnover = mv / Math.max(acct, 1);
  // Human-level rule: real account, not a market maker / scalper by turnover, active this
  // month, profitable this month and all time. Ranking from our own fills comes later.
  if (acct >= RULE.minAccount && mv >= RULE.minMonthVlm && turnover < RULE.maxTurnover && num(m.pnl) > 0 && num(all.pnl) > 0) {
    candidates.push({ address: r.ethAddress.toLowerCase(), accountValue: acct, turnover: +turnover.toFixed(2), monthPnl: num(m.pnl), monthVlm: mv, allTimePnl: num(all.pnl), allTimeVlm: num(all.vlm), displayName: r.displayName || null });
  }
}
candidates.sort((a, b) => b.allTimePnl - a.allTimePnl);
writeJsonAtomic(path.join(DATA, 'candidates.json'), { day, rule: RULE, wallets: rows.length, tradedThisMonth: traded, candidates });

// Research universe: every leaderboard wallet except high-turnover ones (account >= $1k and
// month turnover >= maxTurnover). Losers and emptied accounts stay in: picking only today's
// winners would make any backtest look good. Ordered by a hash of the address, so any prefix
// is a random sample and new wallets slot in without reshuffling the ones already fetched.
const hash = (a) => crypto.createHash('sha256').update(a).digest('hex');
const universe = [];
for (const r of rows) {
  const acct = num(r.accountValue), m = win(r, 'month'), all = win(r, 'allTime');
  if (acct >= 1000 && num(m.vlm) / acct >= RULE.maxTurnover) continue;
  universe.push({ address: r.ethAddress.toLowerCase(), accountValue: acct, monthVlm: num(m.vlm), allTimePnl: num(all.pnl), allTimeVlm: num(all.vlm), order: hash(r.ethAddress.toLowerCase()) });
}
universe.sort((a, b) => (a.order < b.order ? -1 : 1));
// keep wallets seen on earlier days (a wallet may drop off the leaderboard; it stays in the study)
const prev = readJson(path.join(DATA, 'universe.json'), { wallets: [] }).wallets;
const have = new Set(universe.map((u) => u.address));
for (const p of prev) if (!have.has(p.address)) universe.push({ ...p, droppedOff: p.droppedOff || day });
universe.sort((a, b) => (a.order < b.order ? -1 : 1));
writeJsonAtomic(path.join(DATA, 'universe.json'), { day, rule: { maxTurnover: RULE.maxTurnover, minAccountForTurnover: 1000 }, wallets: universe });
log(`leaderboard ${day}: ${rows.length} wallets, ${traded} traded this month, ${candidates.length} candidates, universe ${universe.length} (rule ${JSON.stringify(RULE)})`);

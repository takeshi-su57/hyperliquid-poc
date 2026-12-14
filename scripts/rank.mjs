// Our own leaderboard from stored fills (data/fills/*.ndjson.gz).
// Per wallet and coin, positions are rebuilt from fills (startPosition + signed size); a
// position runs from flat to flat (a flip closes one and opens the next). For each closed
// position: hold time, traded notional, leader PnL (closedPnl - fee), and a FOLLOWER estimate:
//   follower = closedPnl - COPY_BPS x traded notional
// COPY_BPS = 7 per side (measured 2026-12-14: 4.5 taker fee + ~1 book at $10k + ~1 drift at a
// 5 s delay). Funding is not included yet. A position is "copyable" when it was held at least
// MIN_HOLD_MIN minutes; the follower total counts copyable positions only (we would not copy
// the rest).
// Output: data/ranking.json and reports/ranking.md.
// Usage: node scripts/rank.mjs [--days 90] [--copy-bps 7] [--min-hold-min 10] [--min-positions 10]
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readGzipLines, orderFills, readJson, writeJsonAtomic, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const DAYS = arg('days', 90), COPY_BPS = arg('copy-bps', 7), MIN_HOLD = arg('min-hold-min', 10), MIN_POS = arg('min-positions', 10);
const since = Date.now() - DAYS * 86400_000;
const cand = Object.fromEntries((readJson(path.join(DATA, 'candidates.json'), { candidates: [] }).candidates).map((c) => [c.address, c]));
const state = readJson(path.join(DATA, 'fills-state.json'), {});
const dir = path.join(DATA, 'fills');

// spot fills have coins like '@107' or 'PURR/USDC'; we rank perps only
export const isPerp = (coin) => !coin.startsWith('@') && !coin.includes('/');
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

export function positionsFromFills(fills) {
  // fills: slim rows sorted by time; returns closed positions
  const open = {}, closed = [];
  for (const f of fills) {
    const [time, coin, px, sz, side, , startPosition, closedPnl, fee] = f;
    const p = Number(px), q = Number(sz), signed = side === 'B' ? q : -q;
    const before = Number(startPosition), after = before + signed;
    let o = open[coin];
    if (!o && before === 0) o = open[coin] = { coin, side: signed > 0 ? 'long' : 'short', open: time, ntl: 0, maxNtl: 0, pnl: 0, fee: 0, fills: 0 };
    if (!o) continue; // position opened before our history starts: skip until flat
    o.ntl += p * q; o.pnl += Number(closedPnl); o.fee += Number(fee); o.fills++;
    o.maxNtl = Math.max(o.maxNtl, Math.abs(after) * p);
    if (after === 0 || Math.sign(after) !== Math.sign(before) && before !== 0) {
      closed.push({ ...o, close: time });
      delete open[coin];
      if (after !== 0) open[coin] = { coin, side: after > 0 ? 'long' : 'short', open: time, ntl: Math.abs(after) * p, maxNtl: Math.abs(after) * p, pnl: 0, fee: 0, fills: 1 };
    }
  }
  return closed;
}

const rows = [];
for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
  const addr = f.replace('.ndjson.gz', '');
  const fills = orderFills(readGzipLines(path.join(dir, f)).map((l) => JSON.parse(l)).filter((f) => isPerp(f[1])));
  const pos = positionsFromFills(fills).filter((p) => p.close >= since);
  if (pos.length < MIN_POS) continue;
  const holds = pos.map((p) => (p.close - p.open) / 60_000);
  const copyable = pos.filter((p) => (p.close - p.open) / 60_000 >= MIN_HOLD);
  const leader = pos.reduce((s, p) => s + p.pnl - p.fee, 0);
  const follower = copyable.reduce((s, p) => s + p.pnl - p.ntl * COPY_BPS / 1e4, 0);
  const followerNtl = copyable.reduce((s, p) => s + p.ntl, 0);
  const grossBps = copyable.map((p) => p.pnl / Math.max(p.maxNtl, 1) * 1e4);
  rows.push({
    address: addr, accountValue: cand[addr]?.accountValue ?? null, completeHistory: !!state[addr]?.complete,
    positions: pos.length, copyable: copyable.length, winRate: +(pos.filter((p) => p.pnl - p.fee > 0).length / pos.length).toFixed(3),
    medianHoldMin: +median(holds).toFixed(1), medianCopyableMoveBps: grossBps.length ? +median(grossBps).toFixed(1) : null,
    leaderPnl: Math.round(leader), followerPnl: Math.round(follower), followerReturnBps: followerNtl ? +(follower / followerNtl * 1e4).toFixed(1) : null,
    tradedNtl: Math.round(pos.reduce((s, p) => s + p.ntl, 0)),
  });
}
rows.sort((a, b) => b.followerPnl - a.followerPnl);
writeJsonAtomic(path.join(DATA, 'ranking.json'), { generatedAt: new Date().toISOString(), params: { DAYS, COPY_BPS, MIN_HOLD, MIN_POS }, rows });

const fmt = (n) => n == null ? '—' : Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : `$${(n / 1e3).toFixed(1)}k`;
const md = [`# Hyperliquid own ranking (last ${DAYS} days)`, '', `Generated ${new Date().toISOString()} from ${rows.length} wallets with at least ${MIN_POS} closed positions. Follower estimate = leader closed PnL on positions held ≥ ${MIN_HOLD} min, minus ${COPY_BPS} bps per side of traded notional (fee + book + 5 s drift). Funding not included. "History" = whether the API returned the wallet's full history.`, '',
  `Positive follower estimate: ${rows.filter((r) => r.followerPnl > 0).length} of ${rows.length}.`, '',
  '| # | Wallet | Account | Positions (copyable) | Win rate | Median hold | Median move (bps) | Leader PnL | Follower est. | Follower bps | History |', '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.slice(0, 50).map((r, i) => `| ${i + 1} | \`${r.address}\` | ${fmt(r.accountValue)} | ${r.positions} (${r.copyable}) | ${(r.winRate * 100).toFixed(0)}% | ${r.medianHoldMin} min | ${r.medianCopyableMoveBps ?? '—'} | ${fmt(r.leaderPnl)} | ${fmt(r.followerPnl)} | ${r.followerReturnBps ?? '—'} | ${r.completeHistory ? 'full' : 'partial'} |`)];
fs.mkdirSync(path.resolve(DATA, '..', 'reports'), { recursive: true });
fs.writeFileSync(path.resolve(DATA, '..', 'reports', 'ranking.md'), md.join('\n') + '\n');
log(`rank: ${rows.length} wallets ranked, ${rows.filter((r) => r.followerPnl > 0).length} with positive follower estimate`);

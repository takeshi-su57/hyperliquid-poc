// Out-of-sample copy backtest on the fetched part of the universe (a random sample).
// For each decision date D (1st of each month): rank wallets using ONLY positions closed in
// [D - lookback, D); pick the top K; copy every position they OPEN in [D, D + hold) at a fixed
// $10k peak notional, paying copy cost per side and funding. Compare with every eligible wallet
// (what picking at random would give) and with the bottom K.
// Selection rules compared:
//   follower : sum of follower net results in the lookback (after cost and funding)
//   leaderPnl: the leader's dollar PnL in the lookback (what a plain PnL leaderboard shows)
// Usage: node scripts/backtest.mjs [--from 2026-03-01] [--to 2026-11-01] [--lookback 90]
//        [--hold 30] [--k 20] [--min-positions 10] [--copy-bps 7] [--notional 10000]
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJson, writeJsonAtomic, log } from '../lib/hl.mjs';
import { loadFills, positionsFromFills, followerResult, listFillWallets } from '../lib/positions.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const DAY = 86400_000;
const FROM = arg('from', '2026-03-01'), TO = arg('to', '2026-11-01');
const LOOKBACK = Number(arg('lookback', 90)) * DAY, HOLD = Number(arg('hold', 30)) * DAY;
const K = Number(arg('k', 20)), MIN_POS = Number(arg('min-positions', 10));
const OPTS = { notional: Number(arg('notional', 10_000)), copyBps: Number(arg('copy-bps', 7)) };

const state = readJson(path.join(DATA, 'fills-state.json'), {});
const dataEnd = Math.min(...Object.values(state).map((s) => s.checkedAt).filter(Boolean)); // every wallet is known up to here
const wallets = listFillWallets().filter((a) => state[a]);
log(`backtest: ${wallets.length} wallets, data complete to ${new Date(dataEnd).toISOString()}`);

// positions per wallet, with follower results
const W = {};
let unknownFunding = 0, totalPos = 0;
for (const a of wallets) {
  const pos = positionsFromFills(loadFills(a));
  for (const p of pos) { p.f = followerResult(p, OPTS); totalPos++; if (!p.f.fundingKnown) unknownFunding++; }
  W[a] = pos;
}
log(`positions: ${totalPos}, funding unknown for ${unknownFunding}`);

const dates = [];
for (let d = new Date(`${FROM}T00:00:00Z`); d <= new Date(`${TO}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1)) dates.push(d.getTime());

const sum = (xs) => xs.reduce((s, x) => s + x, 0);
function evalGroup(addrs, D) {
  // positions opened in [D, D+HOLD) and closed before the data end
  const ps = addrs.flatMap((a) => W[a].filter((p) => p.open >= D && p.open < D + HOLD && p.close <= dataEnd));
  const perWallet = addrs.map((a) => sum(W[a].filter((p) => p.open >= D && p.open < D + HOLD && p.close <= dataEnd).map((p) => p.f.net)));
  const active = perWallet.filter((_, i) => W[addrs[i]].some((p) => p.open >= D && p.open < D + HOLD));
  return {
    wallets: addrs.length, activeWallets: active.length, positions: ps.length,
    net: sum(ps.map((p) => p.f.net)), gross: sum(ps.map((p) => p.f.gross)), cost: sum(ps.map((p) => p.f.cost)), funding: sum(ps.map((p) => p.f.funding)),
    netBpsPerPosition: ps.length ? sum(ps.map((p) => p.f.net)) / (ps.length * OPTS.notional) * 1e4 : null,
    walletsPositive: active.length ? active.filter((x) => x > 0).length / active.length : null,
  };
}

const results = [];
for (const D of dates) {
  if (D + HOLD > dataEnd) { log(`skip ${new Date(D).toISOString().slice(0, 10)}: hold window passes the data end`); continue; }
  const elig = [];
  for (const a of wallets) {
    const lb = W[a].filter((p) => p.close >= D - LOOKBACK && p.close < D);
    if (lb.length < MIN_POS) continue;
    elig.push({ a, follower: sum(lb.map((p) => p.f.net)), leaderPnl: sum(lb.map((p) => p.pnl - p.fee)), n: lb.length });
  }
  const row = { date: new Date(D).toISOString().slice(0, 10), eligible: elig.length, all: evalGroup(elig.map((e) => e.a), D) };
  for (const rule of ['follower', 'leaderPnl']) {
    const s = [...elig].sort((x, y) => y[rule] - x[rule]);
    row[rule] = { top: evalGroup(s.slice(0, K).filter((e) => e[rule] > 0).map((e) => e.a), D), bottom: evalGroup(s.slice(-K).map((e) => e.a), D) };
  }
  results.push(row);
}
writeJsonAtomic(path.join(DATA, 'backtest.json'), { generatedAt: new Date().toISOString(), params: { FROM, TO, LOOKBACK: LOOKBACK / DAY, HOLD: HOLD / DAY, K, MIN_POS, ...OPTS }, wallets: wallets.length, results });

const f$ = (x) => `${x < 0 ? '-' : ''}$${Math.abs(x) >= 1000 ? (Math.abs(x) / 1000).toFixed(1) + 'k' : Math.abs(x).toFixed(0)}`;
const bps = (x) => (x == null ? '—' : x.toFixed(1));
const pct = (x) => (x == null ? '—' : `${(x * 100).toFixed(0)}%`);
const cell = (g) => `${f$(g.net)} · ${bps(g.netBpsPerPosition)} bps · ${g.positions} pos · ${pct(g.walletsPositive)} wallets+`;
const md = [
  '# Hyperliquid copy backtest (out of sample)', '',
  `Generated ${new Date().toISOString()} on ${wallets.length} wallets (random sample of the research universe; fills since ${new Date(Math.min(...Object.values(state).map((s) => s.since))).toISOString().slice(0, 10)}). Data complete to ${new Date(dataEnd).toISOString().slice(0, 16)}Z.`, '',
  `Each month: rank on positions closed in the previous ${LOOKBACK / DAY} days (≥ ${MIN_POS} positions), take the top ${K} with a positive score, copy every position they open in the next ${HOLD / DAY} days at $${OPTS.notional / 1000}k peak notional, ${OPTS.copyBps} bps per side cost, funding charged. "All eligible" = copying everyone (random pick). Cell: follower net $ · net bps per position · positions · share of active wallets positive.`, '',
  '| Month | Eligible | All eligible | Top by follower score | Bottom by follower score | Top by leader PnL |', '|---|---|---|---|---|---|',
  ...results.map((r) => `| ${r.date} | ${r.eligible} | ${cell(r.all)} | ${cell(r.follower.top)} | ${cell(r.follower.bottom)} | ${cell(r.leaderPnl.top)} |`),
  '', '## Totals', '',
  ...['all', 'follower.top', 'follower.bottom', 'leaderPnl.top'].map((k) => {
    const gs = results.map((r) => k.split('.').reduce((o, x) => o[x], r));
    const pos = sum(gs.map((g) => g.positions)), net = sum(gs.map((g) => g.net));
    return `- **${k}**: ${f$(net)} over ${pos} copied positions (${pos ? (net / (pos * OPTS.notional) * 1e4).toFixed(1) : '—'} bps each); gross ${f$(sum(gs.map((g) => g.gross)))}, cost ${f$(sum(gs.map((g) => g.cost)))}, funding ${f$(sum(gs.map((g) => g.funding)))}; months positive ${gs.filter((g) => g.net > 0).length}/${gs.length}`;
  }),
];
fs.mkdirSync(path.resolve(DATA, '..', 'reports'), { recursive: true });
fs.writeFileSync(path.resolve(DATA, '..', 'reports', 'backtest.md'), md.join('\n') + '\n');
log('backtest written to reports/backtest.md');

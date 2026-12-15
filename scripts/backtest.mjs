// Out-of-sample copy backtest on the fetched part of the universe (a random sample).
// Each decision date D (1st of a month): rank wallets on [D - lookback, D) only, pick the top K
// with a positive score, copy the positions they OPEN in [D, D + hold) until they close; a
// position still open at the data end is closed there at the market price.
//
// The follower is simulated along the leader's fills (mark to market, no use of closedPnl):
//   pnl = sum f_i x (px_{i+1} - px_i), cost = copyBps x |change in f| x px, funding hourly on f.
// Variants are cumulative corrections, each with its own selection:
//   old     : closed positions only, sized so the position's FINAL peak is $10k (look-ahead)
//   open    : + open positions valued at market, in the score (at D) and in the result
//   sizing  : + size known in advance: the wallet's median peak in the lookback -> $10k; a copy
//             never exceeds CAP ($20k); targets under $10 are not traded
//   limited : + at most SLOTS (3) copies open at once per wallet            <- main result
// Positions with a hole in their history (a fill that does not start at the size the previous one
// left, ~0.5 %) are left out everywhere: their PnL cannot be known.
// Groups: everyone eligible, top K / bottom K by follower score, top K by leader dollar PnL.
// Usage: node scripts/backtest.mjs [--from 2026-03-01] [--to 2026-11-01] [--lookback 90] [--hold 30]
//   [--k 20] [--min-positions 10] [--copy-bps 7] [--fetched-after ISO] [--fetched-before ISO] [--out backtest]
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJson, writeJsonAtomic, log } from '../lib/hl.mjs';
import { loadFills, fundingRates, listFillWallets, MIN_POSITION_NTL } from '../lib/positions.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const DAY = 86400_000, NOTIONAL = 10_000, CAP = 20_000, SLOTS = 3, MIN_ORDER = 10;
const FROM = arg('from', '2026-03-01'), TO = arg('to', '2026-11-01');
const LOOKBACK = Number(arg('lookback', 90)) * DAY, HOLD = Number(arg('hold', 30)) * DAY;
const K = Number(arg('k', 20)), MIN_POS = Number(arg('min-positions', 10)), BPS = Number(arg('copy-bps', 7));
const AFTER = Date.parse(arg('fetched-after', '2000-01-01')), BEFORE = Date.parse(arg('fetched-before', '2100-01-01'));
const OUT = arg('out', 'backtest');
const VARIANTS = {
  old: { open: false, known: false, slots: Infinity },
  open: { open: true, known: false, slots: Infinity },
  sizing: { open: true, known: true, slots: Infinity },
  limited: { open: true, known: true, slots: SLOTS },
};

const state = readJson(path.join(DATA, 'fills-state.json'), {});
const END = Math.min(...Object.values(state).map((s) => s.checkedAt).filter(Boolean)); // every wallet is known up to here
const wallets = listFillWallets().filter((a) => state[a] && state[a].checkedAt >= AFTER && state[a].checkedAt < BEFORE);
const dates = [];
for (let d = new Date(`${FROM}T00:00:00Z`); d <= new Date(`${TO}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1)) if (d.getTime() + HOLD <= END) dates.push(d.getTime());
log(`${OUT}: ${wallets.length} wallets, data to ${new Date(END).toISOString()}, ${dates.length} months`);

// Pass 1: market price of every coin at each cut = the sample's last fill at or before it.
const cuts = [...dates, END], marks = cuts.map(() => new Map());
for (const a of wallets) for (const f of loadFills(a)) {
  if (f[0] > END) continue;
  // the first cut at or after the fill; carried forward below
  const i = cuts.findIndex((c) => f[0] <= c);
  const m = marks[i].get(f[1]);
  if (!m || f[0] > m[0]) marks[i].set(f[1], [f[0], Number(f[2])]);
}
for (let i = 1; i < marks.length; i++) for (const [c, v] of marks[i - 1]) if (!marks[i].has(c)) marks[i].set(c, v);
log('market prices ready');

// Position paths: {coin, t[], px[], size[] (after each fill), close|null}
let holes = 0, positions = 0;
function paths(fills) {
  const open = {}, out = [];
  for (const f of fills) {
    const t = f[0], coin = f[1], px = Number(f[2]), q = Number(f[3]), before = Number(f[6]);
    if (t > END) break;
    let after = before + (f[4] === 'B' ? q : -q);
    if (Math.abs(after) < 1e-9 * Math.max(q, Math.abs(before))) after = 0;
    let o = open[coin];
    if (o && Math.abs(before - o.size[o.size.length - 1]) > 1e-6 * Math.max(1, Math.abs(before))) {
      holes++; o.hole = true;
      // closed (or turned round) unseen: what follows is another position
      if (before === 0 || Math.sign(before) !== Math.sign(o.size[o.size.length - 1])) { delete open[coin]; o = undefined; }
    }
    if (!o) { if (before !== 0 || after === 0) continue; o = open[coin] = { coin, t: [], px: [], size: [], close: null }; out.push(o); }
    const flip = before !== 0 && after !== 0 && Math.sign(before) !== Math.sign(after);
    o.t.push(t); o.px.push(px); o.size.push(flip ? 0 : after);
    if (flip || after === 0) { o.close = t; delete open[coin]; }
    if (flip) { const n = open[coin] = { coin, t: [t], px: [px], size: [after], close: null }; out.push(n); }
  }
  positions += out.length;
  return out.filter((p) => !p.hole);
}
const peakTo = (p, cut) => { let m = 0; for (let i = 0; i < p.t.length && p.t[i] <= cut; i++) m = Math.max(m, Math.abs(p.size[i]) * p.px[i]); return m; };
const cum = new Map();
function fundingBetween(coin, from, to) { // sum of hourly rates in [from, to)
  let c = cum.get(coin);
  if (!c) { const r = fundingRates(coin); let s = 0; c = { t: r.t, s: [0, ...r.r.map((x) => (s += x))] }; cum.set(coin, c); }
  const at = (x) => { let lo = 0, hi = c.t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (c.t[m] < x) lo = m + 1; else hi = m; } return lo; };
  return c.s[at(to)] - c.s[at(from)];
}
// Copy of one position up to `cut` (valued at the market price there if still open).
function copy(p, ratio, cap, cut, mark) {
  let f = 0, gross = 0, funding = 0, traded = 0, lastPx = 0, lastT = 0;
  const move = (t, px, target) => {
    gross += f * (px - lastPx);
    if (f !== 0) funding += f * lastPx * fundingBetween(p.coin, lastT, t);
    traded += Math.abs(target - f) * px; f = target; lastPx = px; lastT = t;
  };
  for (let i = 0; i < p.t.length && p.t[i] <= cut; i++) {
    const px = p.px[i];
    let target = p.size[i] * ratio;
    if (Math.abs(target) * px < MIN_ORDER) target = 0;
    // the cap limits buying more; price moves alone never force a trade
    const max = Math.max(cap / px, Math.abs(f));
    if (Math.abs(target) > max) target = Math.sign(target) * max;
    move(p.t[i], px, target);
  }
  if (f !== 0) move(cut, mark ?? lastPx, 0);
  return { gross, funding, traded, net: gross - funding - traded * BPS / 1e4 };
}
// Positions a follower with n slots would have taken, in opening order.
function withSlots(ps, n) {
  if (n === Infinity) return ps;
  const busy = [], out = [];
  for (const p of ps) {
    for (let i = busy.length - 1; i >= 0; i--) if (busy[i] <= p.t[0]) busy.splice(i, 1);
    if (busy.length < n) { busy.push(p.close ?? Infinity); out.push(p); }
  }
  return out;
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };

// Pass 2: per wallet, month and variant: score from the past, result of the following window.
const rows = Object.fromEntries(Object.keys(VARIANTS).map((v) => [v, dates.map(() => [])]));
let seen = 0;
for (const a of wallets) {
  const ps = paths(loadFills(a));
  dates.forEach((D, di) => {
    const closed = ps.filter((p) => p.close !== null && p.close >= D - LOOKBACK && p.close < D && peakTo(p, D) >= MIN_POSITION_NTL);
    if (closed.length < MIN_POS) return;
    const openAtD = ps.filter((p) => p.t[0] < D && (p.close === null || p.close >= D) && peakTo(p, D - 1) >= MIN_POSITION_NTL);
    const next = ps.filter((p) => p.t[0] >= D && p.t[0] < D + HOLD);
    const known = NOTIONAL / median(closed.map((p) => peakTo(p, D)));
    const run = (p, v, cut, mk) => copy(p, v.known ? known : NOTIONAL / Math.max(peakTo(p, cut), 1e-9), v.known ? CAP : Infinity, cut, mk.get(p.coin)?.[1]);
    const leaderPnl = closed.reduce((s, p) => s + copy(p, 1, Infinity, D - 1, marks[di]).gross, 0);
    for (const [name, v] of Object.entries(VARIANTS)) {
      const past = withSlots([...closed, ...(v.open ? openAtD : [])].sort((x, y) => x.t[0] - y.t[0]), v.slots);
      const score = past.reduce((s, p) => s + run(p, v, D - 1, marks[di]).net, 0);
      const fwd = withSlots(next.filter((p) => (v.open || p.close !== null) && (v.known || peakTo(p, END) >= MIN_POSITION_NTL)), v.slots)
        .map((p) => ({ ...run(p, v, END, marks[dates.length]), open: p.close === null, p })).filter((r) => r.traded > 0);
      const sum = (k) => fwd.reduce((s, r) => s + r[k], 0);
      rows[name][di].push({ a, score, leaderPnl, n: fwd.length, stillOpen: fwd.filter((r) => r.open).length, openList: fwd.filter((r) => r.open).map((r) => ({ a, coin: r.p.coin, size: r.p.size.at(-1), net: r.net })), openNet: fwd.filter((r) => r.open).reduce((s, r) => s + r.net, 0), net: sum('net'), gross: sum('gross'), funding: sum('funding'), traded: sum('traded') });
    }
  });
  if (++seen % 1000 === 0) log(`${seen}/${wallets.length} wallets`);
}

const total = (xs, k) => xs.reduce((s, x) => s + x[k], 0);
const GROUPS = {
  all: (e) => e,
  top: (e) => [...e].sort((x, y) => y.score - x.score).slice(0, K).filter((x) => x.score > 0),
  bottom: (e) => [...e].sort((x, y) => x.score - y.score).slice(0, K),
  leaderPnl: (e) => [...e].sort((x, y) => y.leaderPnl - x.leaderPnl).slice(0, K).filter((x) => x.leaderPnl > 0),
};
function summary(variant, group) {
  const picks = rows[variant].map(GROUPS[group]);
  const flat = picks.flat(), byWallet = {};
  for (const x of flat) byWallet[x.a] = (byWallet[x.a] || 0) + x.net;
  const w = Object.values(byWallet).sort((x, y) => y - x), net = total(flat, 'net'), n = total(flat, 'n'), traded = total(flat, 'traded');
  // 90 % range when the picked wallets are redrawn at random (fixed seed)
  let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const boot = w.length ? Array.from({ length: 2000 }, () => { let s = 0; for (let i = 0; i < w.length; i++) s += w[Math.floor(rnd() * w.length)]; return s; }).sort((x, y) => x - y) : [0];
  return {
    net, n, perPos: n ? net / n : 0, traded, gross: total(flat, 'gross'), funding: total(flat, 'funding'), stillOpen: total(flat, 'stillOpen'), openNet: total(flat, 'openNet'),
    months: picks.map((p) => total(p, 'net')), monthsPos: picks.filter((p) => total(p, 'net') > 0).length,
    wallets: w.length, walletsPos: w.filter((x) => x > 0).length, bestShare: net > 0 ? w[0] / net : null, without1: net - (w[0] || 0), without5: net - w.slice(0, 5).reduce((s, x) => s + x, 0),
    capped: flat.reduce((s, x) => s + Math.min(x.net, NOTIONAL / 2), 0), at15: net - traded * (15 - BPS) / 1e4, lo: boot[Math.floor(boot.length * 0.05)], hi: boot[Math.floor(boot.length * 0.95)],
  };
}
const results = {};
for (const v of Object.keys(VARIANTS)) { results[v] = {}; for (const g of Object.keys(GROUPS)) results[v][g] = summary(v, g); }
const openTop = rows.limited.map(GROUPS.top).flat().flatMap((x) => x.openList);
log(`${positions} positions, ${holes} holes in the history`);
const months = dates.map((d) => new Date(d).toISOString().slice(0, 7)), eligible = rows.limited.map((e) => e.length);
writeJsonAtomic(path.join(DATA, `${OUT}.json`), { generatedAt: new Date().toISOString(), wallets: wallets.length, dataEnd: END, months, eligible, results, openTop });

const $ = (x) => `${x < 0 ? '-' : ''}$${Math.abs(x) >= 1000 ? `${(Math.abs(x) / 1000).toFixed(1)}k` : Math.abs(x).toFixed(0)}`;
const M = results.limited, T = M.top;
const md = ['# Hyperliquid copy backtest (out of sample)', '',
  `Generated ${new Date().toISOString()} on ${wallets.length} wallets; data to ${new Date(END).toISOString().slice(0, 16)}Z. Top ${K} per month on the previous ${LOOKBACK / DAY} days, copied for ${HOLD / DAY} days, typical copy $10k, ${BPS} bps per side plus funding. Rules are described at the top of \`scripts/backtest.mjs\`.`, '',
  '## Effect of each correction (top picks)', '', '| Version | Net | Copies | Net per copy | Months positive | Without best 5 wallets |', '|---|---|---|---|---|---|',
  ...Object.entries(results).map(([v, r]) => `| ${v} | ${$(r.top.net)} | ${r.top.n} | $${r.top.perPos.toFixed(1)} | ${r.top.monthsPos}/${months.length} | ${$(r.top.without5)} |`), '',
  '## Main result (limited), by group', '', '| Group | Net | Copies | Net per copy | Months positive | Wallets positive | 90% range |', '|---|---|---|---|---|---|---|',
  ...Object.entries(M).map(([g, r]) => `| ${g} | ${$(r.net)} | ${r.n} | $${r.perPos.toFixed(1)} | ${r.monthsPos}/${months.length} | ${r.walletsPos}/${r.wallets} | ${$(r.lo)} to ${$(r.hi)} |`), '',
  '## Net by month', '', '| Month | Eligible | Top | All | Bottom | Top by leader PnL |', '|---|---|---|---|---|---|',
  ...months.map((m, i) => `| ${m} | ${eligible[i]} | ${$(T.months[i])} | ${$(M.all.months[i])} | ${$(M.bottom.months[i])} | ${$(M.leaderPnl.months[i])} |`), '',
  '## Stress on the top picks', '', `- Best wallet: ${T.bestShare === null ? 'n/a (net is not positive)' : `${(T.bestShare * 100).toFixed(0)}% of net`}; without it ${$(T.without1)}, without the best five ${$(T.without5)}.`,
  `- Each wallet's monthly profit capped at $5k, losses kept: ${$(T.capped)}.`, `- Cost 15 instead of ${BPS} bps per side (same picks): ${$(T.at15)}.`,
  `- Still open at the data end: ${T.stillOpen} copies, worth ${$(T.openNet)}.`, `- Gross ${$(T.gross)}, funding paid ${$(T.funding)}, traded ${$(T.traded)}.`];
fs.mkdirSync(path.resolve(DATA, '..', 'reports'), { recursive: true });
fs.writeFileSync(path.resolve(DATA, '..', 'reports', `${OUT}.md`), md.join('\n') + '\n');
log(`written to reports/${OUT}.md`);

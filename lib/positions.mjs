// Positions rebuilt from a wallet's fills, and the follower cost model.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readGzipLines, readJson, orderFills } from './hl.mjs';

// spot fills have coins like '@107' or 'PURR/USDC'; outcome (prediction) markets like '#85651'
// pay out like binary bets; we model perps only
export const isPerp = (coin) => !coin.startsWith('@') && !coin.startsWith('#') && !coin.includes('/');
// positions smaller than this peak notional are dust: scaling them to a follower size magnifies noise
export const MIN_POSITION_NTL = 100;

export function loadFills(address) {
  return orderFills(readGzipLines(path.join(DATA, 'fills', `${address}.ndjson.gz`)).map((l) => JSON.parse(l)).filter((f) => isPerp(f[1])));
}

// A position runs from flat to flat per coin; a flip closes one and opens the next. Positions
// already open at the first stored fill are skipped (we never saw their start).
// Each closed position: {coin, side, open, close, ntl (traded notional, all fills), maxNtl
// (peak notional), pnl (sum closedPnl), fee, fills, segs: [[from, to, signedSize, px]...]}
// segs hold the size between fills, for funding.
export function positionsFromFills(fills) {
  const open = {}, closed = [];
  const start = (coin, time, after, p) => ({ coin, side: after > 0 ? 'long' : 'short', open: time, ntl: 0, maxNtl: 0, pnl: 0, fee: 0, fills: 0, segs: [], size: 0, lastT: time, lastPx: p });
  for (const f of fills) {
    const [time, coin, px, sz, side, , startPosition, closedPnl, fee] = f;
    const p = Number(px), q = Number(sz), signed = side === 'B' ? q : -q;
    const before = Number(startPosition), after = before + signed;
    let o = open[coin];
    if (!o && before === 0 && after !== 0) o = open[coin] = start(coin, time, after, p);
    if (!o) continue;
    if (o.size !== 0 && time > o.lastT) o.segs.push([o.lastT, time, o.size, o.lastPx]);
    const flip = before !== 0 && after !== 0 && Math.sign(after) !== Math.sign(before);
    const closingQty = flip ? Math.abs(before) : q;
    o.ntl += p * closingQty; o.pnl += Number(closedPnl); o.fee += Number(fee) * (flip ? closingQty / q : 1); o.fills++;
    o.size = flip ? 0 : after; o.lastT = time; o.lastPx = p;
    o.maxNtl = Math.max(o.maxNtl, Math.abs(flip ? before : after) * p, Math.abs(before) * p);
    if (after === 0 || flip) {
      const { size, lastT, lastPx, ...rest } = o;
      if (rest.maxNtl >= MIN_POSITION_NTL) closed.push({ ...rest, close: time });
      delete open[coin];
      if (flip) {
        const n = open[coin] = start(coin, time, after, p);
        n.ntl = Math.abs(after) * p; n.maxNtl = Math.abs(after) * p; n.fee = Number(fee) * (1 - closingQty / q); n.fills = 1; n.size = after;
      }
    }
  }
  return closed;
}

// Funding paid by a position (positive = paid). Hourly rate r: a long pays r x notional.
const fundingCache = new Map();
export function fundingRates(coin) {
  if (!fundingCache.has(coin)) {
    const rows = readJson(path.join(DATA, 'funding', `${coin.replace(':', '__')}.json`), []);
    fundingCache.set(coin, { t: rows.map((r) => r[0]), r: rows.map((r) => r[1]) });
  }
  return fundingCache.get(coin);
}
export function fundingPaid(pos) {
  const fr = fundingRates(pos.coin);
  if (!fr.t.length) return null; // unknown
  let paid = 0;
  for (const [from, to, size, px] of pos.segs) {
    // binary search first funding time >= from
    let lo = 0, hi = fr.t.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (fr.t[m] < from) lo = m + 1; else hi = m; }
    for (let i = lo; i < fr.t.length && fr.t[i] < to; i++) paid += fr.r[i] * size * px;
  }
  return paid;
}

// Follower result for one leader position, copied at a fixed peak notional (default $10k):
// the leader's return on its peak notional, minus copy cost per side on traded notional, minus
// funding (scaled the same way).
export function followerResult(pos, { notional = 10_000, copyBps = 7 } = {}) {
  const scale = notional / Math.max(pos.maxNtl, 1e-9);
  const gross = pos.pnl * scale;
  const cost = pos.ntl * scale * copyBps / 1e4;
  const fund = fundingPaid(pos);
  const funding = fund === null ? 0 : fund * scale;
  return { gross, cost, funding, net: gross - cost - funding, fundingKnown: fund !== null };
}

export function listFillWallets() {
  const d = path.join(DATA, 'fills');
  return fs.existsSync(d) ? fs.readdirSync(d).map((f) => f.replace('.ndjson.gz', '')) : [];
}

// Fetches wallets' fills from the public info API (userFillsByTime), resumable and incremental:
// the first fetch of a wallet pages from --since, later fetches only after its last fill.
// Wallet set: --set universe (default; data/universe.json, random order, so any prefix is an
// unbiased sample) or --set candidates (data/candidates.json, today's profitable wallets).
// Fills are fetched with aggregateByTime (an order's partial fills at one time merged into one
// row): fewer rows, same positions; weight is charged per 20 rows.
// Files: data/fills/<address>.ndjson.gz (gzip members appended per batch), one fill per line:
//   [time, coin, px, sz, side, dir, startPosition, closedPnl, fee, crossed(0|1), tid, oid, hash, feeToken, builderFee|null, liquidation|null]
// State: data/fills-state.json, per wallet {since, lastTime, lastTids, fills, vol, first, checkedAt}.
// Usage: node scripts/fills.mjs [--set universe] [--since 2025-12-01] [--budget 800] [--limit N] [--only 0xabc...]
import path from 'node:path';
import { DATA, WeightBudget, makeInfo, ensureDir, readJson, writeJsonAtomic, appendGzip, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const budget = new WeightBudget(Number(arg('budget', 800)));
const info = makeInfo(budget);
const SET = arg('set', 'universe');
const SINCE = Date.parse(`${arg('since', '2025-12-01')}T00:00:00Z`);
const limit = Number(arg('limit', Infinity));
const only = arg('only', null);

const src = SET === 'candidates' ? readJson(path.join(DATA, 'candidates.json'), null)?.candidates : readJson(path.join(DATA, 'universe.json'), null)?.wallets;
if (!src) throw new Error('run scripts/leaderboard.mjs first');
const dir = ensureDir(path.join(DATA, 'fills'));
const stateFile = path.join(DATA, 'fills-state.json');
const state = readJson(stateFile, {});

const slim = (f) => [f.time, f.coin, f.px, f.sz, f.side, f.dir, f.startPosition, f.closedPnl, f.fee, f.crossed ? 1 : 0, f.tid, f.oid, f.hash, f.feeToken, f.builderFee ?? null, f.liquidation ?? null];

// Never-fetched wallets first, in the set's order (random for the universe); then the least
// recently checked.
let todo = src.filter((c) => !only || c.address === only.toLowerCase());
const firstPass = todo.filter((c) => !state[c.address]);
const refresh = todo.filter((c) => state[c.address]).sort((a, b) => state[a.address].checkedAt - state[b.address].checkedAt);
todo = firstPass.concat(refresh).slice(0, limit);
log(`fills: set ${SET}, ${firstPass.length} never fetched, ${refresh.length} to refresh, since ${new Date(SINCE).toISOString().slice(0, 10)}, budget ${budget.perMinute}/min`);

let done = 0, newFills = 0, stop = false;
process.on('SIGTERM', () => { stop = true; });
process.on('SIGINT', () => { stop = true; });
for (const c of todo) {
  if (stop) break;
  const st = state[c.address] || { since: SINCE, lastTime: SINCE - 1, lastTids: [], fills: 0, vol: 0, first: null };
  const seen = new Set(st.lastTids);
  let start = Math.max(st.lastTime, st.since), added = 0;
  for (;;) {
    const page = await info({ type: 'userFillsByTime', user: c.address, startTime: start, aggregateByTime: true });
    const fresh = page.filter((f) => f.time > st.lastTime || (f.time === st.lastTime && !seen.has(f.tid)));
    if (fresh.length) {
      appendGzip(path.join(dir, `${c.address}.ndjson.gz`), fresh.map((f) => JSON.stringify(slim(f))).join('\n') + '\n');
      for (const f of fresh) {
        st.vol += Number(f.px) * Number(f.sz);
        if (st.first === null || f.time < st.first) st.first = f.time;
        if (f.time > st.lastTime) { st.lastTime = f.time; seen.clear(); }
        if (f.time === st.lastTime) seen.add(f.tid);
      }
      st.fills += fresh.length; added += fresh.length;
    }
    if (page.length < 2000) break;
    const nextStart = page[page.length - 1].time;
    if (nextStart <= start) { log(`warn ${c.address}: full page inside one millisecond at ${start}; skipping ahead`); start = nextStart + 1; } else start = nextStart;
  }
  st.lastTids = [...seen];
  st.checkedAt = Date.now();
  state[c.address] = st;
  done++; newFills += added;
  if (done % 25 === 0 || added > 5000) writeJsonAtomic(stateFile, state);
  if (done % 200 === 0) log(`fills: ${done}/${todo.length} wallets, +${newFills} fills, budget used ${budget.used()}/min`);
}
writeJsonAtomic(stateFile, state);
const all = Object.values(state);
log(`fills done: checked ${done}, +${newFills} fills; store has ${all.length} wallets, ${all.reduce((s, x) => s + x.fills, 0)} fills`);

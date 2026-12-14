// Fetches every candidate's fill history from the public info API (userFillsByTime), resumable
// and incremental: first run pages from time 0, later runs fetch only fills after the last one.
// Files: data/fills/<address>.ndjson.gz (gzip members appended per batch), one fill per line:
//   [time, coin, px, sz, side, dir, startPosition, closedPnl, fee, crossed(0|1), tid, oid, hash, feeToken, builderFee|null, liquidation|null]
// State: data/fills-state.json, per wallet {lastTime, lastTids, fills, vol, first, checkedAt, complete}.
// "complete" = our fetched volume covers >= 95 % of the leaderboard's all-time volume; the
// API does not return the oldest fills of very busy wallets (those need the S3 archive).
// Usage: node scripts/fills.mjs [--budget 700] [--limit N] [--only 0xabc...]
import fs from 'node:fs';
import path from 'node:path';
import { DATA, WeightBudget, makeInfo, ensureDir, readJson, writeJsonAtomic, appendGzip, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : d; };
const budget = new WeightBudget(Number(arg('budget', 700)));
const info = makeInfo(budget);
const limit = Number(arg('limit', Infinity));
const only = arg('only', null);

const cand = readJson(path.join(DATA, 'candidates.json'), null);
if (!cand) throw new Error('run scripts/leaderboard.mjs first');
const dir = ensureDir(path.join(DATA, 'fills'));
const stateFile = path.join(DATA, 'fills-state.json');
const state = readJson(stateFile, {});

const slim = (f) => [f.time, f.coin, f.px, f.sz, f.side, f.dir, f.startPosition, f.closedPnl, f.fee, f.crossed ? 1 : 0, f.tid, f.oid, f.hash, f.feeToken, f.builderFee ?? null, f.liquidation ?? null];

// Wallets never fetched first (in leaderboard order), then the least recently checked.
let todo = cand.candidates.filter((c) => !only || c.address === only.toLowerCase());
todo.sort((a, b) => (state[a.address]?.checkedAt || 0) - (state[b.address]?.checkedAt || 0));
todo = todo.slice(0, limit);
log(`fills: ${todo.length} wallets to check, budget ${budget.perMinute} weight/min`);

let done = 0, newFills = 0, stop = false;
process.on('SIGTERM', () => { stop = true; });
process.on('SIGINT', () => { stop = true; });
for (const c of todo) {
  if (stop) break;
  const st = state[c.address] || { lastTime: 0, lastTids: [], fills: 0, vol: 0, first: null };
  const seen = new Set(st.lastTids);
  let start = st.lastTime, added = 0;
  for (;;) {
    const page = await info({ type: 'userFillsByTime', user: c.address, startTime: start, aggregateByTime: false });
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
  st.complete = c.allTimeVlm > 0 ? st.vol / c.allTimeVlm >= 0.95 : true;
  state[c.address] = st;
  done++; newFills += added;
  if (done % 10 === 0 || added > 5000) writeJsonAtomic(stateFile, state);
  if (done % 50 === 0) log(`fills: ${done}/${todo.length} wallets, +${newFills} fills, budget used ${budget.used()}/min`);
}
writeJsonAtomic(stateFile, state);
const all = Object.values(state);
log(`fills done: checked ${done}, +${newFills} fills; store has ${all.length} wallets, ${all.reduce((s, x) => s + x.fills, 0)} fills, ${all.filter((x) => x.complete).length} complete`);

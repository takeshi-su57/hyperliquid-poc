// Checks the position math: net position per coin rebuilt from stored fills must equal the
// wallet's live position (clearinghouseState, main dex + HIP-3 dexes).
// Usage: node scripts/check-positions.mjs <address> [...]
import path from 'node:path';
import { DATA, WeightBudget, makeInfo, readGzipLines, orderFills } from '../lib/hl.mjs';
const info = makeInfo(new WeightBudget(100));
const dexs = [''].concat((await info({ type: 'perpDexs' })).filter(Boolean).map((d) => d.name));
for (const addr of process.argv.slice(2)) {
  const fills = orderFills(readGzipLines(path.join(DATA, 'fills', `${addr}.ndjson.gz`)).map((l) => JSON.parse(l)).filter((f) => !f[1].startsWith('@') && !f[1].startsWith('#') && !f[1].includes('/')));
  const last = {};
  for (const f of fills) last[f[1]] = Number(f[6]) + (f[4] === 'B' ? 1 : -1) * Number(f[3]);
  const live = {};
  for (const dex of dexs) {
    const s = await info(dex ? { type: 'clearinghouseState', user: addr, dex } : { type: 'clearinghouseState', user: addr });
    for (const p of s.assetPositions) live[p.position.coin] = Number(p.position.szi);
  }
  let ok = 0, bad = [];
  for (const c of new Set([...Object.keys(last), ...Object.keys(live)])) {
    const a = +(last[c] || 0).toFixed(8), b = +(live[c] || 0).toFixed(8);
    if (Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(b))) ok++; else bad.push(`${c}: fills ${a} live ${b}`);
  }
  console.log(`${addr}: ${fills.length} fills, ${ok} coins match` + (bad.length ? `, MISMATCH ${bad.join('; ')}` : ''));
}

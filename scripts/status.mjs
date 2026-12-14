// One-screen health check: recorder freshness, gaps, disk use, fills backfill progress.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJson, utcDay } from '../lib/hl.mjs';

const size = (p) => { if (!fs.existsSync(p)) return 0; const s = fs.statSync(p); return s.isDirectory() ? fs.readdirSync(p).reduce((t, f) => t + size(path.join(p, f)), 0) : s.size; };
const mb = (b) => `${(b / 1e6).toFixed(1)} MB`;
const today = path.join(DATA, 'trades', `${utcDay()}.ndjson`);
if (fs.existsSync(today)) {
  const st = fs.statSync(today);
  console.log(`trades today: ${mb(st.size)}, last write ${((Date.now() - st.mtimeMs) / 1000).toFixed(0)} s ago`);
} else console.log('trades today: no file yet');
const gaps = fs.existsSync(path.join(DATA, 'gaps.ndjson')) ? fs.readFileSync(path.join(DATA, 'gaps.ndjson'), 'utf8').split('\n').filter(Boolean).map(JSON.parse) : [];
console.log(`gaps: ${gaps.length}, total ${(gaps.reduce((s, g) => s + g.to - g.from, 0) / 1000).toFixed(0)} s` + (gaps.length ? `, last ${new Date(gaps.at(-1).from).toISOString()}` : ''));
for (const d of ['trades', 'books', 'candles', 'fills', 'leaderboard']) console.log(`${d.padEnd(12)} ${mb(size(path.join(DATA, d)))}`);
const cand = readJson(path.join(DATA, 'candidates.json'), { candidates: [] });
const st = Object.values(readJson(path.join(DATA, 'fills-state.json'), {}));
console.log(`fills: ${st.length}/${cand.candidates.length} candidates fetched, ${st.reduce((s, x) => s + x.fills, 0)} fills, ${st.filter((x) => x.complete).length} complete history`);

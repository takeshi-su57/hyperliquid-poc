// Shared helpers: Hyperliquid info API with a per-process weight budget, file helpers.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const INFO_URL = 'https://api.hyperliquid.xyz/info';
export const WS_URL = 'wss://api.hyperliquid.xyz/ws';
export const DATA = path.resolve(import.meta.dirname, '..', 'data');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export { sleep };

// Hyperliquid limits info requests to 1200 weight per minute per IP. Every process on this
// host shares that, so each one takes its own slice (see README "Weight budget").
// Base weights (docs, rate-limits-and-user-limits): l2Book, allMids, clearinghouseState,
// orderStatus, spotClearinghouseState, exchangeStatus = 2; userRole = 60; everything else 20.
// Responses of userFills*, fundingHistory, userFunding... add 1 per 20 items; candleSnapshot 1 per 60.
const LIGHT = new Set(['l2Book', 'allMids', 'clearinghouseState', 'orderStatus', 'spotClearinghouseState', 'exchangeStatus']);
export function baseWeight(type) { return LIGHT.has(type) ? 2 : type === 'userRole' ? 60 : 20; }
export function extraWeight(type, items) {
  if (!Number.isFinite(items) || items <= 0) return 0;
  if (type === 'candleSnapshot') return Math.floor(items / 60);
  if (['userFills', 'userFillsByTime', 'fundingHistory', 'userFunding', 'userNonFundingLedgerUpdates', 'historicalOrders', 'twapHistory', 'userTwapSliceFills'].includes(type)) return Math.floor(items / 20);
  return 0;
}

export class WeightBudget {
  constructor(perMinute) { this.perMinute = perMinute; this.spent = []; }
  used(now = Date.now()) { this.spent = this.spent.filter(([t]) => now - t < 60_000); return this.spent.reduce((s, [, w]) => s + w, 0); }
  async take(w) {
    for (;;) {
      const now = Date.now();
      if (this.used(now) + w <= this.perMinute || this.spent.length === 0) { this.spent.push([now, w]); return; }
      await sleep(Math.max(200, 60_000 - (now - this.spent[0][0]) + 50));
    }
  }
  charge(w) { if (w > 0) this.spent.push([Date.now(), w]); }
}

export function makeInfo(budget) {
  return async function info(body) {
    await budget.take(baseWeight(body.type));
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetch(INFO_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        if (attempt >= 6) throw e;
        await sleep(2000 * 2 ** attempt); continue;
      }
      if (res.status === 429 || res.status >= 500) {
        if (attempt >= 8) throw new Error(`info ${body.type}: HTTP ${res.status} after retries`);
        // a 429 means the IP-wide minute is used up (often by another process): wait it out
        await sleep(res.status === 429 ? 61_000 : 3000 * 2 ** attempt); continue;
      }
      if (!res.ok) throw new Error(`info ${body.type}: HTTP ${res.status} ${await res.text()}`);
      const json = await res.json();
      budget.charge(extraWeight(body.type, Array.isArray(json) ? json.length : NaN));
      return json;
    }
  };
}

// All perp markets: main dex plus every HIP-3 dex. Returns [{coin, dex, dayNtlVlm, oiUsd, markPx}]
export async function perpMarkets(info) {
  const out = [];
  const dexs = [''].concat((await info({ type: 'perpDexs' })).filter(Boolean).map((d) => d.name));
  for (const dex of dexs) {
    const [meta, ctxs] = await info(dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' });
    meta.universe.forEach((a, i) => {
      if (a.isDelisted) return;
      const c = ctxs[i] || {};
      const mark = Number(c.markPx || 0);
      out.push({ coin: a.name, dex, dayNtlVlm: Number(c.dayNtlVlm || 0), oiUsd: Number(c.openInterest || 0) * mark, markPx: mark });
    });
  }
  return out;
}

export const utcDay = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
export function ensureDir(d) { fs.mkdirSync(d, { recursive: true }); return d; }
export function readJson(f, fallback) { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return fallback; } }
export function writeJsonAtomic(f, v) { const t = `${f}.tmp`; fs.writeFileSync(t, JSON.stringify(v)); fs.renameSync(t, f); }
export function appendGzip(f, text) { if (text) fs.appendFileSync(f, zlib.gzipSync(text)); }
export function readGzipLines(f) {
  if (!fs.existsSync(f)) return [];
  const s = zlib.gunzipSync(fs.readFileSync(f)).toString('utf8');
  return s.split('\n').filter(Boolean);
}
// Gzip a finished plain file into f.gz, verify, then delete the plain file. If f.gz already exists
// (late rows arrived after the day was packed) the rows are added as another gzip member: an
// existing archive is never replaced.
export function gzipFinished(f) {
  const raw = fs.readFileSync(f);
  const gz = zlib.gzipSync(raw, { level: 9 });
  if (!zlib.gunzipSync(gz).equals(raw)) throw new Error(`gzip verify failed: ${f}`);
  const out = `${f}.gz`, tmp = `${out}.tmp`;
  fs.writeFileSync(tmp, fs.existsSync(out) ? Buffer.concat([fs.readFileSync(out), gz]) : gz);
  fs.renameSync(tmp, out); fs.unlinkSync(f);
  return gz.length;
}
export function log(...a) { console.log(new Date().toISOString(), ...a); }

// Orders slim fill rows ([time, coin, px, sz, side, dir, startPosition, ...]) into execution
// sequence. One order filling against several makers gives fills with the same millisecond whose
// tids are NOT in sequence; within such a group each fill starts where the previous one ended
// (startPosition + signed size), so we chain them by position.
export function orderFills(rows) {
  const key = (x) => Number(x).toFixed(10);
  rows.sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const out = [];
  for (let i = 0; i < rows.length;) {
    let j = i;
    while (j < rows.length && rows[j][0] === rows[i][0] && rows[j][1] === rows[i][1]) j++;
    const group = rows.slice(i, j);
    if (group.length === 1) out.push(group[0]);
    else {
      const after = (f) => Number(f[6]) + (f[4] === 'B' ? 1 : -1) * Number(f[3]);
      const afters = new Set(group.map((f) => key(after(f))));
      let cur = group.find((f) => !afters.has(key(f[6]))) || group[0];
      const left = new Set(group);
      while (cur) {
        out.push(cur); left.delete(cur);
        const next = [...left].find((f) => key(f[6]) === key(after(cur)));
        cur = next || [...left][0];
      }
    }
    i = j;
  }
  return out;
}

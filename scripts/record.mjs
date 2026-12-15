// Always-on recorder (systemd user service hl-recorder):
//  1. Every public trade of every perp market (main + HIP-3 dexes) from the websocket `trades`
//     feed -> data/trades/<UTC day>.ndjson, one line per trade:
//       [time, coin, side(B|A = aggressor), px, sz, buyer, seller, tid, hash]
//  2. Order-book snapshots (20 levels a side) of the top markets by 24 h volume every
//     --book-s seconds -> data/books/<UTC day>.ndjson: [time, coin, [[px,sz,n]...bids], [[px,sz,n]...asks]]
//  Disconnects are written to data/gaps.ndjson ({from, to, reason}); trades in a gap are lost
//  from the global record (the per-wallet history in fills.mjs still has them).
//  Finished days are gzipped (verified) an hour after the UTC day ends.
// Usage: node scripts/record.mjs [--book-markets 40] [--book-s 30] [--budget 200]
import fs from 'node:fs';
import path from 'node:path';
import { DATA, WS_URL, WeightBudget, makeInfo, perpMarkets, ensureDir, utcDay, gzipFinished, sleep, log } from '../lib/hl.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const BOOK_MARKETS = arg('book-markets', 40), BOOK_S = arg('book-s', 30);
const info = makeInfo(new WeightBudget(arg('budget', 300)));
const tradesDir = ensureDir(path.join(DATA, 'trades')), booksDir = ensureDir(path.join(DATA, 'books'));
const gapsFile = path.join(DATA, 'gaps.ndjson');

const STARTED_AT = Date.now();
let markets = [], coins = [], bookCoins = [];
async function refreshMarkets() {
  markets = await perpMarkets(info);
  coins = markets.map((m) => m.coin);
  bookCoins = [...markets].sort((a, b) => b.dayNtlVlm - a.dayNtlVlm).slice(0, BOOK_MARKETS).map((m) => m.coin);
  log(`markets: ${coins.length} perps; books for ${bookCoins.length}`);
}

// --- line writers with day rollover ---
const writers = {};
function write(kind, dirPath, ms, line) {
  const day = utcDay(ms);
  let w = writers[kind];
  if (!w || w.day !== day) { if (w) w.stream.end(); w = writers[kind] = { day, stream: fs.createWriteStream(path.join(dirPath, `${day}.ndjson`), { flags: 'a' }) }; }
  w.stream.write(line + '\n');
}
function compressOldDays() {
  const cutoff = utcDay(Date.now() - 3600_000); // a day is final an hour after it ends
  for (const d of [tradesDir, booksDir]) for (const f of fs.readdirSync(d)) {
    const m = f.match(/^(\d{4}-\d{2}-\d{2})\.ndjson$/);
    if (m && m[1] < cutoff && m[1] < utcDay()) { const n = gzipFinished(path.join(d, f)); log(`gzipped ${d.split('/').pop()}/${f} -> ${(n / 1e6).toFixed(1)} MB`); }
  }
}

// --- websocket trades ---
let replayFloor = STARTED_AT - 60_000; // replayed trades older than this are already recorded (or never wanted)
let ws = null, subscribed = new Set(), lastMsg = 0, downSince = null, downReason = '';
let minute = { trades: 0, ntl: 0, msgs: 0 };
function connect() {
  const sock = ws = new WebSocket(WS_URL);
  const opening = setTimeout(() => { if (sock === ws && sock.readyState !== 1) drop(sock, 'connect timeout'); }, 20_000);
  subscribed = new Set();
  ws.onopen = () => {
    if (sock !== ws) return sock.close();
    clearTimeout(opening);
    if (downSince) replayFloor = downSince - 60_000;
    for (const c of coins) subscribe(c);
    if (downSince) { fs.appendFileSync(gapsFile, JSON.stringify({ from: downSince, to: Date.now(), reason: downReason }) + '\n'); log(`reconnected after ${((Date.now() - downSince) / 1000).toFixed(0)} s`); }
    downSince = null; lastMsg = Date.now();
  };
  ws.onmessage = (e) => {
    if (sock !== ws) return;
    lastMsg = Date.now();
    const m = JSON.parse(e.data);
    if (m.channel !== 'trades') return;
    minute.msgs++;
    for (const t of m.data) {
      // the first message after subscribing replays recent trades (for quiet markets, days
      // old): keep only those from a minute before this process started or the connection
      // dropped (they fill short gaps); tids dedupe them
      if (t.time < replayFloor || seenTid(t.tid)) continue;
      write('trades', tradesDir, t.time, JSON.stringify([t.time, t.coin, t.side, t.px, t.sz, t.users[0], t.users[1], t.tid, t.hash]));
      minute.trades++; minute.ntl += Number(t.px) * Number(t.sz);
    }
  };
  ws.onclose = (e) => { clearTimeout(opening); drop(sock, `close ${e.code}`); };
  ws.onerror = () => {};
}
// Leave a socket and reconnect at once. Waiting for onclose of a dead connection took 15 minutes
// (the close handshake never completes), so the old socket is simply abandoned.
function drop(sock, reason) {
  if (sock !== ws) return;
  if (!downSince) { downSince = lastMsg || Date.now(); downReason = reason; }
  ws = null;
  try { sock.close(); } catch { /* already closed */ }
  setTimeout(connect, 3000);
}
function subscribe(c) { if (ws?.readyState === 1 && !subscribed.has(c)) { ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: c } })); subscribed.add(c); } }
// tid memory for snapshot dedupe (bounded)
const tidSet = new Set(), tidQueue = [];
function seenTid(tid) { if (tidSet.has(tid)) return true; tidSet.add(tid); tidQueue.push(tid); if (tidQueue.length > 400_000) tidSet.delete(tidQueue.shift()); return false; }

// --- order book snapshots ---
async function bookLoop() {
  for (;;) {
    const t0 = Date.now();
    for (const c of bookCoins) {
      try {
        const b = await info({ type: 'l2Book', coin: c });
        const lv = (side) => side.map((l) => [l.px, l.sz, l.n]);
        write('books', booksDir, b.time, JSON.stringify([b.time, c, lv(b.levels[0]), lv(b.levels[1])]));
      } catch (e) { log(`book ${c}: ${e.message}`); }
    }
    await sleep(Math.max(1000, BOOK_S * 1000 - (Date.now() - t0)));
  }
}

await refreshMarkets();
connect();
bookLoop();
setInterval(() => ws?.readyState === 1 && ws.send(JSON.stringify({ method: 'ping' })), 30_000);
// watchdog: no message for 60 s -> reconnect
setInterval(() => { if (ws?.readyState === 1 && Date.now() - lastMsg > 60_000) drop(ws, 'stale 60 s'); }, 15_000);
setInterval(async () => { try { await refreshMarkets(); for (const c of coins) subscribe(c); } catch (e) { log(`refresh: ${e.message}`); } }, 6 * 3600_000);
setInterval(() => { log(`minute: ${minute.trades} trades, $${(minute.ntl / 1e6).toFixed(1)}M, ${minute.msgs} msgs, ${subscribed.size} subscribed`); minute = { trades: 0, ntl: 0, msgs: 0 }; }, 60_000);
setInterval(() => { try { compressOldDays(); } catch (e) { log(`compress: ${e.message}`); } }, 15 * 60_000);
compressOldDays();
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { for (const w of Object.values(writers)) w.stream.end(); setTimeout(() => process.exit(0), 500); });

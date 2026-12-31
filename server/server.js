'use strict';
/* Стена Леннона, этап 0. Сервер рисует эталон одной плитки.
 * У каждого подключения своя плитка в памяти: общей стены и базы пока нет (это этап 2).
 *
 * Сообщения двоичные, little-endian.
 * К серверу:
 *   1 hello         u8 версия протокола
 *   2 stroke_begin  u16 мазок, u8 инструмент, u8 краска, u8 r, g, b, u16 радиус (1/8 px), u32 seed
 *   3 chunk         u16 мазок, u16 порция, u8 n, i32 x, i32 y (1/8 px), (n-1) * (i16 dx, i16 dy)
 *   4 stroke_end    u16 мазок, u16 порция
 *   5 report        JSON: замеры клиента, только в журнал
 *   6 clear
 * К клиенту:
 *   101 welcome     строка: номер плитки для адресов
 *   102 ack         u16 мазок, u16 порция, u32 seq
 *   103 tile_update u32 версия; сама плитка по HTTP: /wall/tiles/{id}/0/0_0_{версия}_{c|m}.webp
 *   104 reject      строка: причина
 */
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { WebSocketServer } = require('ws');

const PORT = +process.env.PORT || 8097, HOST = process.env.HOST || '127.0.0.1';
const PUBLISH_MS = +process.env.PUBLISH_MS || 3000;
const LIMIT = { sessions: 200, perIp: 8, chunksPerSec: 40, points: 64, radiusMin: 16, radiusMax: 512, // порции, точки, стояние на месте и путь в px: сколько процессора может занять один человек
  pointsPerSec: 400, holdsPerSec: 60, pathPerSec: 12000,
  margin: 400 * 8, step: 1200 * 8, pointsPerStroke: 20000, idleMs: 15 * 60e3 };
const log = (o) => console.log(JSON.stringify(o));

const workers = Array.from({ length: 2 }, () => {
  const w = new Worker(path.join(__dirname, 'worker.js'));
  w.on('message', onTile);
  w.on('error', (e) => { log({ ev: 'worker_error', e: String(e) }); process.exit(1); }); // systemd поднимет заново
  return w;
});
const sessions = new Map();
const perIp = new Map();
let next = 0;

function onTile(m) {
  const s = sessions.get(m.id);
  if (!s) return;
  s.tiles.push({ v: m.v, c: Buffer.from(m.c), m: Buffer.from(m.m) });
  while (s.tiles.length > 3) s.tiles.shift();
  s.renderMs = m.ms;
  const b = Buffer.alloc(5); b[0] = 103; b.writeUInt32LE(m.v, 1);
  if (s.ws.readyState === 1) s.ws.send(b);
}

function reject(s, why) {
  if (s.dead) return;
  s.dead = true;
  log({ ev: 'reject', id: s.id.slice(0, 6), why });
  if (s.ws.readyState === 1) s.ws.send(Buffer.concat([Buffer.from([104]), Buffer.from(why)]));
  s.ws.close(1008, why);
}

/** Ведро с жетонами: запас на 2 секунды */
function take(s, key, rate, n) {
  const now = Date.now(), q = s.bucket[key] || (s.bucket[key] = { v: rate * 2, t: now });
  q.v = Math.min(rate * 2, q.v + (now - q.t) / 1000 * rate); q.t = now;
  return (q.v -= n) >= 0;
}

function changed(s, chunk, stroke) {
  s.seq++;
  const b = Buffer.alloc(9);
  b[0] = 102; b.writeUInt16LE(stroke, 1); b.writeUInt16LE(chunk, 3); b.writeUInt32LE(s.seq, 5);
  s.ws.send(b);
  if (!s.timer) {
    // не чаще раза в PUBLISH_MS
    s.timer = setTimeout(() => {
      s.timer = null; s.published = Date.now();
      s.worker.postMessage({ op: 'publish', id: s.id, v: s.seq });
    }, Math.max(PUBLISH_MS - (Date.now() - s.published), 300));
  }
}

function onMessage(s, b) {
  if (s.dead) return;
  s.seen = Date.now();
  if (!b.length) return;
  const post = (m) => s.worker.postMessage({ id: s.id, ...m });
  switch (b[0]) {
    case 1:
      if (b[1] !== 1) return reject(s, 'Обновите страницу / Please reload');
      if (s.ready) return;
      s.ready = true;
      post({ op: 'open' });
      s.ws.send(Buffer.concat([Buffer.from([101]), Buffer.from(s.id)]));
      return;
    case 2: {
      if (!s.ready || b.length !== 14) return reject(s, 'bad begin');
      if (s.stroke) return reject(s, 'stroke is open');
      const tool = b[3], paint = b[4], radius = b.readUInt16LE(8);
      if (!((tool === 0 && paint === 0) || (tool === 1 && (paint === 1 || paint === 2)))) return reject(s, 'bad tool');
      if (radius < LIMIT.radiusMin || radius > LIMIT.radiusMax) return reject(s, 'bad size');
      s.stroke = { id: b.readUInt16LE(1), last: null, n: 0 };
      post({ op: 'begin', s: { tool, paint, rgb: (b[5] << 16) | (b[6] << 8) | b[7], radius, seed: b.readUInt32LE(10) } });
      return;
    }
    case 3: {
      const st = s.stroke;
      if (!st || b.length < 14 || b.readUInt16LE(1) !== st.id) return reject(s, 'bad chunk');
      const n = b[5];
      if (n < 1 || n > LIMIT.points || b.length !== 14 + (n - 1) * 4) return reject(s, 'bad chunk');
      if (!take(s, 'chunk', LIMIT.chunksPerSec, 1) || !take(s, 'point', LIMIT.pointsPerSec, n)) return reject(s, 'too fast');
      let path = 0, holds = 0;
      const pts = new Array(n * 2);
      let x = b.readInt32LE(6), y = b.readInt32LE(10);
      for (let i = 0; i < n; i++) {
        if (i) { x += b.readInt16LE(10 + i * 4); y += b.readInt16LE(12 + i * 4); }
        // за край плитки рисовать можно, но рядом и без прыжков
        x = Math.max(-LIMIT.margin, Math.min(2048 + LIMIT.margin, x)); y = Math.max(-LIMIT.margin, Math.min(2048 + LIMIT.margin, y));
        const d = st.last ? Math.hypot(x - st.last[0], y - st.last[1]) : 0;
        if (d > LIMIT.step) return reject(s, 'jump');
        path += d / 8; holds += d === 0;
        st.last = [x, y]; pts[i * 2] = x; pts[i * 2 + 1] = y;
      }
      if (!take(s, 'path', LIMIT.pathPerSec, path) || !take(s, 'hold', LIMIT.holdsPerSec, holds)) return reject(s, 'too fast');
      if ((st.n += n) > LIMIT.pointsPerStroke) return reject(s, 'stroke too long');
      post({ op: 'points', pts });
      return changed(s, b.readUInt16LE(3), st.id);
    }
    case 4: {
      if (!s.stroke || b.length !== 5 || b.readUInt16LE(1) !== s.stroke.id) return reject(s, 'bad end');
      post({ op: 'end' });
      changed(s, b.readUInt16LE(3), s.stroke.id);
      s.stroke = null;
      return;
    }
    case 5:
      if (b.length < 1500 && s.reports++ < 300) {
        try { log({ ev: 'client', id: s.id.slice(0, 6), cc: s.cc, renderMs: s.renderMs, d: JSON.parse(b.subarray(1).toString()) }); } catch { /* мусор не пишем */ }
      }
      return;
    case 6:
      if (!s.ready || s.stroke || !take(s, 'clear', 2, 1)) return;
      post({ op: 'clear' });
      s.seq++;
      clearTimeout(s.timer); s.timer = null;
      return;
    default: return reject(s, 'bad message');
  }
}

const server = http.createServer((req, res) => {
  const m = /^\/wall\/tiles\/([0-9a-f]{32})\/0\/0_0_(\d+)_([cm])\.webp$/.exec(req.url);
  const t = m && sessions.get(m[1])?.tiles.find((q) => q.v === +m[2]);
  if (t) {
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': t[m[3]].length });
    return res.end(t[m[3]]);
  }
  res.writeHead(req.url === '/wall/health' ? 200 : 404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
  res.end(req.url === '/wall/health' ? `ok ${sessions.size}` : 'not found');
});

const wss = new WebSocketServer({ server, path: '/wall/ws', maxPayload: 2048 });
wss.on('connection', (ws, req) => {
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress;
  const mine = perIp.get(ip) || 0;
  if (sessions.size >= LIMIT.sessions || mine >= LIMIT.perIp) return ws.close(1013, 'busy');
  perIp.set(ip, mine + 1);
  const now = Date.now();
  const s = { id: crypto.randomBytes(16).toString('hex'), ws, worker: workers[next++ % workers.length], ready: false, stroke: null, seq: 0,
    tiles: [], timer: null, published: 0, bucket: {}, seen: now, reports: 0, renderMs: 0, cc: req.headers['x-country-code'] || '' };
  sessions.set(s.id, s);
  ws.on('message', (d, bin) => { if (bin) onMessage(s, d); });
  ws.on('error', () => {});
  ws.on('close', () => {
    clearTimeout(s.timer);
    sessions.delete(s.id);
    s.worker.postMessage({ op: 'close', id: s.id });
    const n = perIp.get(ip) - 1;
    if (n > 0) perIp.set(ip, n); else perIp.delete(ip);
  });
});
setInterval(() => { for (const s of sessions.values()) if (Date.now() - s.seen > LIMIT.idleMs) s.ws.close(1000, 'idle'); }, 30e3).unref();
server.listen(PORT, HOST, () => log({ ev: 'start', port: PORT }));

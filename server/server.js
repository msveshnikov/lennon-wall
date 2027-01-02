'use strict';
/* Стена Леннона, одна на всех. Этот поток держит связь, проверяет мазки, ведёт журнал и раздаёт порции;
 * рисует и публикует плитки painter.js. Журнал: store.js. Страница модератора: admin.js, поиск для неё: desk.js.
 *
 * Сообщения двоичные, little-endian. Координаты: 1/8 px стены. seq: общий порядок краски.
 * К серверу:
 *   1 hello   u8 версия, 16 байт секретного ключа (нули: новый человек)
 *   2 begin   u16 мазок (номер у клиента), МАЗОК
 *   3 chunk   u16 мазок, u16 порция, u8 n, i32 x, i32 y, (n-1) * (i16 dx, i16 dy)
 *   4 end     u16 мазок, u16 порция
 *   5 report  JSON: замеры клиента, только в журнал службы
 *   6 view    u16 x0, y0, x1, y1 (px), u8 уровень
 *   7 undo    u8 n, n * u32 мазок (номер на сервере)
 *   8 flag    u8 причина, i32 x, i32 y: жалоба на верхний мазок в этой точке
 * К клиенту:
 *   101 welcome  16 байт ключа, u32 seq, u16 плиток, по уровням, строкам и столбцам: u32 v, u32 a
 *   102 ack      u16 мазок, u16 порция, u32 seq
 *   103 tiles    u16 n, n * (u8 уровень, u8 x, u8 y, u32 v, u32 a). v: версия файла, a: учтены все порции до этого seq
 *   104 reject   строка: причина, дальше связь закрывается
 *   105 begin    u32 мазок, МАЗОК
 *   106 chunk    u32 мазок, u32 seq, u8 n, точки как в 3
 *   107 end      u32 мазок, u32 seq
 *   108 begun    u16 мазок у клиента, u32 мазок на сервере
 *   109 undone   u32 мазок, u32 seq
 *   110 presence u8 n, n * (u16 x, u16 y) px: где сейчас рисуют другие
 *   111 kept     u32 мазок: отменить нельзя, поздно или не ваш
 *   112 flagged  u8: 0 принята, 1 здесь только начальный рисунок, 2 слишком много жалоб
 *   114 placed   всё, что уже нарисовано в первом виде, отправлено: можно показывать стену
 *   113 mute     u8: 0 рисовать можно, 1 бан, 2 с этого адреса новым людям пока нельзя
 * МАЗОК, 28 байт: u8 инструмент, u8 вариант, u8 краска, u8 r, g, b, u16 радиус, u32 seed, u16 угол, u8 зеркало,
 *   u8 трафарет (0 нет), i32 x, i32 y (центр), u16 угол, u16 сторона (px)
 * Плитки по HTTP: /wall/tiles/{стена}/{уровень}/{x}_{y}_{v}_{c|m}.webp; v = 0: начальный рисунок, /wall/base/...
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Worker } = require('worker_threads');
const { monitorEventLoopDelay } = require('perf_hooks');
const { WebSocketServer } = require('ws');
const { Store, tileId, tileXY } = require('./store.js');
const { Visits } = require('./visits.js');
const createAdmin = require('./admin.js');
const { NX, NY, LODS, T, W, H, reach, tilesOf } = require('./geometry.js');

const env = (k, d) => (process.env[k] === undefined ? d : +process.env[k]);
const PORT = env('PORT', 8097), HOST = process.env.HOST || '127.0.0.1';
const DATA = process.env.DATA || path.join(__dirname, '../build/data');
const PROTO = 2, WALL = 1, KEEP_MS = env('KEEP_MS', 3600e3), FLUSH_MS = 200;
const LIMIT = {
  sessions: env('SESSIONS', 800), perIp: 20, newPerHour: 60,       // подключения; новых людей с одного адреса в час
  open: 12, points: 64, pointsPerStroke: 20000, margin: 400 * 8, step: 4000 * 8,
  flags: 10, flagsPerIp: 30, reasons: 5,          // жалоб за подключение; с адреса в час
  holdMs: 3600e3,                                 // после бана новые люди с того же адреса смотрят, но не рисуют
  undoMs: 65e3,                                   // клиент даёт 60 секунд
  // Вёдра с жетонами: в секунду. Превышение не ошибка, а очередь: после обрыва связи порции приходят разом
  chunk: 70, point: 600, hold: 80, area: 1.6e6, splat: 0.6, undo: 2,
};
// инструмент -> краска -> радиус от и до, px. Акрил у маркера: потёки
const ALLOWED = [{ 0: [3, 110] }, { 1: [5, 70], 2: [5, 70] }, { 3: [2.5, 16], 1: [1, 8] }, { 4: [5, 26] }, { 1: [30, 160] }, { 1: [70, 256] }, { 1: [30, 46] }];
const log = (o) => console.log(JSON.stringify(o));

for (const l of NX.keys()) fs.mkdirSync(`${DATA}/tiles/${WALL}/${l}`, { recursive: true });
fs.mkdirSync(DATA + '/snap', { recursive: true });
const store = new Store(DATA + '/wall.db', WALL);
const visits = new Visits(store, env('COUNT_LOCAL', 0));
const painter = new Worker(path.join(__dirname, 'painter.js'), { workerData: { data: DATA, publishMs: env('PUBLISH_MS', 3000), snapChunks: env('SNAP_CHUNKS', 50) } });
const fatal = (e) => { log({ ev: 'fatal', e: String(e && e.stack || e) }); process.exit(1); }; // systemd поднимет заново, журнал на диске
const desk = new Worker(path.join(__dirname, 'desk.js'), { workerData: { data: DATA, wall: WALL } });
desk.on('error', fatal);
painter.on('error', fatal);
painter.on('exit', () => { if (!closing) fatal('поток отрисовки остановился'); });

// ---------- состояние ----------
const stat = { files: 0, kb: 0, encodeMs: 0, busyMs: 0, outKb: 0, seq: 0 };
let closing = false, ready = false, seq = 0, strokeId = 0;
const cur = NX.map((nx, l) => Array.from({ length: nx * NY[l] }, () => ({ v: 0, a: 0 })));
const sessions = new Set();
const live = new Map();       // мазки, которые ещё не во всех опубликованных плитках: их получает каждый новый зритель места
const undos = [];               // недавние отмены и откаты: снимок, снятый до того, как поток отрисовки о них узнал, негоден
const holds = new Map(), lastIp = new Map(); // адрес -> { until, user }; человек -> адрес. Адреса живут только в памяти
const perIp = new Map(), newTokens = new Map(), flagsBy = new Map(), stale = new Map();

{
  const s = store.load();
  // Запас: если последние порции пропали при сбое, их номера не должны достаться другим, адреса плиток вечные
  seq = stat.seq = s.seq + (s.seq ? 1000 : 0); strokeId = s.stroke;
  for (const t of s.tiles) { const q = tileXY(t.tile); cur[q.lod][q.y * NX[q.lod] + q.x] = { v: t.v, a: t.a }; }
  const last = s.last.map((t) => ({ ...tileXY(t.tile), tile: t.tile, seq: t.seq }));
  painter.postMessage({ op: 'load', seq, tiles: s.tiles.map((t) => {
    const q = tileXY(t.tile), there = !t.v || ['c', 'm'].every((c) => fs.existsSync(`${DATA}/tiles/${WALL}/${q.lod}/${q.x}_${q.y}_${t.v}_${c}.webp`));
    return { ...q, v: t.v, a: there ? t.a : 0 }; // файла нет: собрать заново
  }), last });
}

// ---------- сообщения клиенту ----------
/* Одно и то же идёт сотням людей, поэтому кадр WebSocket собираем один раз на сообщение, а человеку пишем всё накопленное за BATCH_MS разом:
 * по отдельности сотня рисующих и сотни смотрящих занимали бы этот поток целиком. */
const BATCH_MS = 15, mail = new Set();
function frame(b) {
  if (b.frame) return b.frame;
  const n = b.length, o = n < 126 ? 2 : n < 65536 ? 4 : 10, f = Buffer.allocUnsafe(o + n);
  f[0] = 0x82; f[1] = o === 2 ? n : o === 4 ? 126 : 127;
  if (o === 4) f.writeUInt16BE(n, 2); else if (o === 10) { f.writeUInt32BE(0, 2); f.writeUInt32BE(n, 6); }
  b.copy(f, o);
  return (b.frame = f);
}
const send = (s, b) => {
  if (s.ws.readyState !== 1) return;
  s.out.push(frame(b));
  if (!mail.size) setTimeout(() => { for (const c of mail) flush(c); mail.clear(); }, BATCH_MS);
  mail.add(s);
};
function flush(s) {
  const list = s.out;
  s.out = [];
  if (!list.length || s.ws.readyState !== 1) return;
  if (s.ws.bufferedAmount > 6e6) return s.ws.terminate(); // не успевает читать: подключится заново и всё получит
  const b = list.length === 1 ? list[0] : Buffer.concat(list);
  stat.outKb += b.length / 1e3;
  s.ws._socket.write(b);
}
const say = (type, size, f) => { const b = Buffer.alloc(1 + size); b[0] = type; f(b); return b; };
const tilesMsg = (list) => say(103, 2 + list.length * 11, (b) => {
  b.writeUInt16LE(list.length, 1);
  list.forEach((t, i) => { const o = 3 + i * 11; b[o] = t.l; b[o + 1] = t.x; b[o + 2] = t.y; b.writeUInt32LE(t.v, o + 3); b.writeUInt32LE(t.a, o + 7); });
});
function welcome(s) {
  const all = cur.flat();
  send(s, say(101, 16 + 4 + 2 + all.length * 8, (b) => {
    s.token.copy(b, 1); b.writeUInt32LE(seq, 17); b.writeUInt16LE(all.length, 21);
    all.forEach((t, i) => { b.writeUInt32LE(t.v, 23 + i * 8); b.writeUInt32LE(t.a, 27 + i * 8); });
  }));
}
function reject(s, why) {
  if (s.dead) return;
  s.dead = true;
  log({ ev: 'reject', id: s.id, why });
  send(s, Buffer.concat([Buffer.from([104]), Buffer.from(why)]));
  flush(s);
  s.ws.close(1008);
}

// ---------- раздача мазков ----------
const hits = (b, r) => b[0] <= r[2] && b[2] >= r[0] && b[1] <= r[3] && b[3] >= r[1];
const sees = (s, box) => s.view && !s.far && hits(box, s.view);
function whole(s, st) { s.known.add(st.id); send(s, st.begin); for (const c of st.log) send(s, c); }
function spread(st, msg, box) {
  st.log.push(msg);
  for (const s of sessions) {
    if (s === st.by) continue;
    if (s.known.has(st.id)) send(s, msg); // путь мазка непрерывен: начали слать, шлём до конца
    else if (sees(s, box)) whole(s, st);
  }
}
/** Мазок целиком виден в опубликованных плитках: в памяти он больше не нужен */
const oldest = (st, from = 0, to = LODS - 1) => { // самая отставшая опубликованная плитка над мазком на этих уровнях
  let a = Infinity;
  for (const k of st.tiles) for (let l = from; l <= to; l++) a = Math.min(a, cur[l][((k >> 8) >> l) * NX[l] + ((k & 255) >> l)].a);
  return a;
};
function retire() {
  for (const st of live.values()) {
    if (st.open) continue;
    if (oldest(st) >= st.last) { live.delete(st.id); for (const s of sessions) s.known.delete(st.id); }
  }
}

painter.on('message', (m) => {
  if (m.op === 'ready') { ready = true; server.listen(PORT, HOST, () => log({ ev: 'start', port: PORT, seq, loadMs: m.ms, later: m.later || undefined })); return; }
  if (m.op === 'more') { store.flush(); return painter.postMessage({ op: 'redo', seq: ++seq }); } // большой откат идёт частями
  if (m.op !== 'published') return;
  const fresh = m.list.filter((t) => t.a >= cur[t.l][t.y * NX[t.l] + t.x].a);
  for (const t of fresh) {
    const i = t.y * NX[t.l] + t.x, old = cur[t.l][i];
    if (old.v && old.v !== t.v) stale.set(`${t.l}/${t.x}_${t.y}_${old.v}`, Date.now());
    cur[t.l][i] = { v: t.v, a: t.a };
    t.id = tileId(WALL, t.l, t.x, t.y);
  }
  store.published(fresh);
  for (const q of m.snaps) {
    const id = tileId(WALL, 0, q.x, q.y);
    if (undos.some((u) => u.tiles.get(id) <= q.seq && q.seq < u.seq)) fs.rm(`${DATA}/snap/${q.x}_${q.y}_${q.seq}.z`, () => {});
    else store.checkpoint(id, q.seq, 200);
  }
  if (fresh.length) { const b = tilesMsg(fresh); for (const s of sessions) if (s.ready) send(s, b); }
  retire();
  if (m.files) { stat.files += m.files; stat.kb += m.bytes / 1e3; stat.encodeMs = Math.max(stat.encodeMs, m.slowMs); }
  stat.busyMs += m.busyMs;
});

// ---------- мазки ----------
function stroke(b, o) {
  const s = { tool: b[o], variant: b[o + 1], paint: b[o + 2], rgb: b.readUIntBE(o + 3, 3), radius: b.readUInt16LE(o + 6), seed: b.readUInt32LE(o + 8), angle: b.readUInt16LE(o + 12), mirror: b[o + 14], sten: null };
  const r = ALLOWED[s.tool]?.[s.paint];
  if (!r || s.radius < r[0] * 8 || s.radius > r[1] * 8 || s.variant > 3 || s.angle > 1023 || s.mirror > 1 || s.seed > 0x7fffffff) return null;
  if (b[o + 15]) {
    const q = { id: b[o + 15], x: b.readInt32LE(o + 16), y: b.readInt32LE(o + 20), angle: b.readUInt16LE(o + 24), size: b.readUInt16LE(o + 26) };
    if (q.id > 7 || q.angle > 1023 || q.size < 80 || q.size > 1024 || q.x < 0 || q.y < 0 || q.x > W * 8 || q.y > H * 8 || s.tool === 6) return null;
    s.sten = q;
  }
  return s;
}
const SIZE = 28;

function addChunk(st, pts) { // pts null: конец мазка
  seq++;
  const tail = st.tail.concat(pts || []), far = reach(st.s.tool, st.s.radius / 8);
  const tiles = tilesOf(tail, far), xs = tail.filter((_, i) => !(i & 1)), ys = tail.filter((_, i) => i & 1);
  const box = [Math.min(...xs) / 8 - far, Math.min(...ys) / 8 - far, Math.max(...xs) / 8 + far, Math.max(...ys) / 8 + far];
  st.box = [Math.min(st.box[0], box[0]), Math.min(st.box[1], box[1]), Math.max(st.box[2], box[2]), Math.max(st.box[3], box[3])];
  st.tail = tail.slice(-4);
  st.last = seq;
  for (const k of tiles) st.tiles.add(k);
  store.chunk(seq, st.id, pts, [...tiles].map((k) => tileId(WALL, 0, k & 255, k >> 8)));
  painter.postMessage({ op: 'chunk', sid: st.id, seq, pts, tiles: [...tiles] });
  return box;
}
function finish(st) {
  if (!st.open) return;
  const box = addChunk(st, null);
  st.open = false;
  store.bounds(st.id, st.box.map(Math.round));
  spread(st, say(107, 8, (b) => { b.writeUInt32LE(st.id, 1); b.writeUInt32LE(seq, 5); }), box);
}
const ack = (s, local, n) => send(s, say(102, 8, (b) => { b.writeUInt16LE(local, 1); b.writeUInt16LE(n, 3); b.writeUInt32LE(seq, 5); }));

function undo(s, id) {
  store.flush();
  const q = store.q.own.get(id), st = live.get(id);
  if (!q || q.user !== s.user || q.hidden || q.first === null || Date.now() - q.last > LIMIT.undoMs) return send(s, say(111, 4, (b) => b.writeUInt32LE(id, 1)));
  roll([id], true);
}
/** Спрятать мазки или вернуть спрятанные. more: что записать в журнал вместе с этим. Возвращает seq */
function roll(ids, hide, more) {
  const told = [];
  for (const id of ids) {
    const st = live.get(id);
    if (st) { if (st.n) finish(st); else st.open = false; live.delete(id); }
    if (hide && (st || ids.length === 1)) told.push(id); // остальных у клиентов уже нет отдельно от плиток
  }
  seq++;
  const { tiles, bad } = store.change(ids, hide ? seq : 0, seq, more);
  undos.push({ seq, tiles });
  if (undos.length > 200) undos.shift();
  for (const [t, a] of bad) { const k = tileXY(t); fs.rm(`${DATA}/snap/${k.x}_${k.y}_${a}.z`, () => {}); }
  painter.postMessage({ op: 'undo', seq, tiles: [...tiles.keys()] });
  for (const id of told) {
    const b = say(109, 8, (d) => { d.writeUInt32LE(id, 1); d.writeUInt32LE(seq, 5); });
    for (const c of sessions) { c.known.delete(id); if (c.ready) send(c, b); }
  }
  return seq;
}

// ---------- бан и жалобы ----------
/** 0 можно рисовать, 1 бан, 2 новый человек с адреса, где недавно забанили */
const muted = (s) => (s.ban ? 1 : !s.user && holds.get(s.ip)?.until > Date.now() ? 2 : 0);
function tell(s) { const m = muted(s); if (s.ready && m !== s.told) { s.told = m; send(s, Buffer.from([113, m])); } }
function setBan(user, on) {
  if (on) {
    const ips = [...sessions].filter((s) => s.user === user).map((s) => s.ip).concat(lastIp.get(user) || []);
    for (const ip of ips) holds.set(ip, { until: Date.now() + LIMIT.holdMs, user });
  } else for (const [ip, h] of holds) if (h.user === user) holds.delete(ip);
  for (const s of sessions) { if (s.user === user) s.ban = on; tell(s); }
}
async function flag(s, reason, x, y) {
  const n = flagsBy.get(s.ip) || 0, say_ = (c) => send(s, Buffer.from([112, c]));
  if (s.flags >= LIMIT.flags || n >= LIMIT.flagsPerIp) return say_(2);
  s.flags++; flagsBy.set(s.ip, n + 1);
  store.flush();
  const id = await admin.ask('top', { x, y });
  if (!id || !store.q.visible.get(id)) return say_(1);
  if (!s.flagged.has(id) && !(s.user && store.q.reported.get(id, s.user))) {
    s.flagged.add(id);
    store.later((q) => q.report.run(id, s.user, reason, x >> 3, y >> 3, Date.now()));
    log({ ev: 'flag', stroke: id, reason });
  }
  say_(0);
}
const admin = createAdmin({ store, data: DATA, desk, roll, setBan, log, state: () => ({ seq, people: sessions.size, tiles: cur.map((r) => r.map((t) => t.v)) }) });

// ---------- приём ----------
/** Ведро с жетонами, запас на 3 секунды. Можно уйти в долг, тогда следующее сообщение ждёт */
function spend(s, key, n) {
  const now = Date.now(), rate = LIMIT[key], q = s.bucket[key] || (s.bucket[key] = { v: rate * 3, t: now });
  q.v = Math.min(rate * 3, q.v + (now - q.t) / 1000 * rate) - n; q.t = now;
  if (q.v < 0) s.wait = Math.max(s.wait, now - q.v / rate * 1000);
}
function drain(s) {
  while (s.queue.length && !s.dead) {
    const left = s.wait - Date.now();
    if (left > 0) {
      if (!s.timer) s.timer = setTimeout(() => { s.timer = null; drain(s); }, left + 5);
      if (s.queue.length > 100 && !s.ws.isPaused) s.ws.pause();
      return;
    }
    onMessage(s, s.queue.shift());
  }
  if (s.ws.isPaused) s.ws.resume();
}

function onMessage(s, b) {
  s.seen = Date.now();
  if (!b.length) return;
  if (b[0] !== 1 && b[0] !== 5 && !s.ready) return reject(s, 'no hello');
  switch (b[0]) {
    case 1: {
      if (b[1] !== PROTO) return reject(s, 'reload');
      if (s.ready || b.length !== 18) return reject(s, 'bad hello');
      let token = Buffer.from(b.subarray(2, 18)), hash = crypto.createHash('sha256').update(token).digest(), u = store.user(hash);
      if (token.every((v) => v === 0)) {
        const n = (newTokens.get(s.ip) || 0) + 1;
        if (n > LIMIT.newPerHour) return reject(s, 'busy');
        newTokens.set(s.ip, n);
        token = crypto.randomBytes(16); hash = crypto.createHash('sha256').update(token).digest();
      }
      s.token = token; s.hash = hash; s.user = u ? u.id : 0; s.ban = !!(u && u.ban); // человек попадает в базу с первым мазком
      if (u) store.seen(u.id);
      s.ready = true;
      welcome(s);
      return tell(s);
    }
    case 2: {
      const p = b.length === 2 + 1 + SIZE ? stroke(b, 3) : null, local = b.length > 2 ? b.readUInt16LE(1) : 0;
      if (!p) return reject(s, 'bad stroke');
      if (muted(s)) return reject(s, 'ban');
      if (s.strokes.size >= LIMIT.open || s.strokes.has(local)) return reject(s, 'too many strokes');
      if (p.tool === 5) spend(s, 'splat', 1);
      if (!s.user) s.user = store.addUser(s.hash);
      lastIp.set(s.user, s.ip);
      s.drawn++;
      const id = ++strokeId, begin = Buffer.alloc(5 + SIZE);
      begin[0] = 105; begin.writeUInt32LE(id, 1); b.copy(begin, 5, 3);
      const st = { id, s: p, by: s, open: true, begin, log: [], tail: [], tiles: new Set(), box: [Infinity, Infinity, -Infinity, -Infinity], n: 0, last: 0 };
      s.strokes.set(local, st); live.set(id, st);
      store.begin(id, s.user, p);
      painter.postMessage({ op: 'begin', sid: id, s: p });
      return send(s, say(108, 6, (d) => { d.writeUInt16LE(local, 1); d.writeUInt32LE(id, 3); }));
    }
    case 3: {
      const n = b[5];
      if (b.length < 14 || n < 1 || n > LIMIT.points || b.length !== 14 + (n - 1) * 4) return reject(s, 'bad chunk');
      const local = b.readUInt16LE(1), st = s.strokes.get(local);
      if (!st) return reject(s, 'no stroke');
      if ((st.n += n) > LIMIT.pointsPerStroke || (st.s.tool >= 5 && st.n > 1)) return reject(s, 'stroke too long');
      const pts = new Array(n * 2), r = st.s.radius / 8;
      let x = b.readInt32LE(6), y = b.readInt32LE(10), way = 0, holds = 0, prev = st.tail.slice(-2);
      for (let i = 0; i < n; i++) {
        if (i) { x += b.readInt16LE(10 + i * 4); y += b.readInt16LE(12 + i * 4); }
        if (x < -LIMIT.margin || y < -LIMIT.margin || x > W * 8 + LIMIT.margin || y > H * 8 + LIMIT.margin) return reject(s, 'off the wall');
        const d = prev.length ? Math.hypot(x - prev[0], y - prev[1]) : 0;
        if (d > LIMIT.step) return reject(s, 'jump');
        way += d / 8; holds += d === 0; prev = [x, y]; pts[i * 2] = x; pts[i * 2 + 1] = y;
      }
      spend(s, 'chunk', 1); spend(s, 'point', n); spend(s, 'hold', holds); spend(s, 'area', way * (r + 16));
      s.pos = [Math.max(0, Math.min(W, x / 8)), Math.max(0, Math.min(H, y / 8))]; visits.paint(s, st.n === n ? 1 : 0);
      if (st.open === false) return ack(s, local, b.readUInt16LE(3)); // уже отменён
      const box = addChunk(st, pts), msg = Buffer.alloc(b.length + 4);
      msg[0] = 106; msg.writeUInt32LE(st.id, 1); msg.writeUInt32LE(seq, 5); b.copy(msg, 9, 5);
      spread(st, msg, box);
      return ack(s, local, b.readUInt16LE(3));
    }
    case 4: {
      const local = b.length === 5 ? b.readUInt16LE(1) : -1, st = s.strokes.get(local);
      if (!st || !st.n) return reject(s, 'bad end');
      s.strokes.delete(local);
      finish(st);
      return ack(s, local, b.readUInt16LE(3));
    }
    case 5:
      if (b.length < 1500 && s.reports++ < 300) {
        try { log({ ev: 'client', id: s.id, cc: s.cc, d: JSON.parse(b.subarray(1).toString()) }); } catch { /* мусор не пишем */ }
      }
      return;
    case 6: {
      if (b.length !== 10 || b[9] >= LODS) return reject(s, 'bad view');
      s.view = [b.readUInt16LE(1) - T, b.readUInt16LE(3) - T, b.readUInt16LE(5) + T, b.readUInt16LE(7) + T]; // запас в одну плитку
      s.far = b[9] > 2; // издалека хватает обновлений мелких плиток
      // Первый вид и издалека получает недорисованное: никто не должен увидеть стену без уже сделанных мазков
      const first = !s.placed;
      // Всю стену разом незачем: издалека то, что уже есть в мелких плитках, не шлём, а из остального самое свежее
      let list = [...live.values()].filter((st) => st.by !== s && !s.known.has(st.id) && st.log.length && (first ? hits(st.box, s.view) : sees(s, st.box)));
      if (first && s.far) list = list.filter((st) => oldest(st, b[9], b[9]) < st.last).slice(-120);
      for (const st of list) whole(s, st);
      if (first) { s.placed = Date.now(); visits.came(s, sessions.size); send(s, Buffer.from([114])); log({ ev: 'in', id: s.id, cc: s.cc, u: s.user || undefined, own: visits.counts(s) ? undefined : 1 }); }
      return;
    }
    case 7: {
      const n = b[1];
      if (n < 1 || n > LIMIT.open || b.length !== 2 + n * 4) return reject(s, 'bad undo');
      spend(s, 'undo', 1);
      for (let i = 0; i < n; i++) undo(s, b.readUInt32LE(2 + i * 4));
      return;
    }
    case 8: {
      if (b.length !== 10 || b[1] >= LIMIT.reasons) return reject(s, 'bad flag');
      const x = b.readInt32LE(2), y = b.readInt32LE(6);
      if (x < 0 || y < 0 || x >= W * 8 || y >= H * 8) return reject(s, 'bad flag');
      flag(s, b[1], x, y).catch(fatal);
      return;
    }
    default: return reject(s, 'bad message');
  }
}

// ---------- сеть ----------
const TILE = new RegExp(`^/wall/tiles/${WALL}/([0-${LODS - 1}])/(\\d+_\\d+_\\d+)_([cm])\\.webp$`);
const server = http.createServer((req, res) => {
  const m = TILE.exec(req.url);
  if (req.url === `/wall/tiles/${WALL}/table`) { // версии всех плиток, как в welcome: страница качает стену, пока грузится игра
    const all = cur.flat(), b = Buffer.alloc(all.length * 8);
    all.forEach((t, i) => { b.writeUInt32LE(t.v, i * 8); b.writeUInt32LE(t.a, i * 8 + 4); });
    res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
    return res.end(b);
  }
  if (m) {
    return fs.readFile(`${DATA}/tiles/${WALL}/${m[1]}/${m[2]}_${m[3]}.webp`, (e, d) => {
      if (e) { res.writeHead(404, { 'Cache-Control': 'no-store' }); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Length': d.length });
      res.end(d);
    });
  }
  if (/^\/wall\/admin(\/|\?|$)/.test(req.url)) return admin.handle(req, res);
  res.writeHead(req.url === '/wall/health' ? 200 : 404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
  res.end(req.url === '/wall/health' ? `ok ${sessions.size}` : 'not found');
});

const wss = new WebSocketServer({ server, path: '/wall/ws', maxPayload: 2048 });
wss.on('connection', (ws, req) => {
  const ip = req.headers['x-real-ip'] || req.socket.remoteAddress, mine = perIp.get(ip) || 0;
  if (closing || sessions.size >= LIMIT.sessions || mine >= LIMIT.perIp) return ws.close(1013, 'busy');
  perIp.set(ip, mine + 1);
  const s = { id: crypto.randomBytes(3).toString('hex'), ws, ip, cc: req.headers['x-country-code'] || '', token: null, hash: null, user: 0, ban: false, ready: false, dead: false,
    view: null, far: true, known: new Set(), strokes: new Map(), queue: [], wait: 0, timer: null, bucket: {}, seen: Date.now(), alive: true, reports: 0, flags: 0, flagged: new Set(), told: 0, placed: 0, drawn: 0, pos: null, painted: 0, work: 0, fresh: 0, around: 0, out: [] };
  sessions.add(s);
  ws.on('message', (d, bin) => { if (bin && !s.dead) { s.queue.push(d); drain(s); } });
  ws.on('pong', () => { s.alive = true; });
  ws.on('error', () => {});
  ws.on('close', () => {
    clearTimeout(s.timer);
    s.dead = true;
    sessions.delete(s);
    visits.save(s);
    if (s.placed) log({ ev: 'out', id: s.id, cc: s.cc, u: s.user || undefined, sec: Math.round((Date.now() - s.placed) / 1e3), strokes: s.drawn, own: visits.counts(s) ? undefined : 1 });
    for (const st of s.strokes.values()) { if (st.n) finish(st); else { live.delete(st.id); st.open = false; } st.by = null; }
    for (const st of live.values()) if (st.by === s) st.by = null;
    const n = perIp.get(ip) - 1;
    if (n > 0) perIp.set(ip, n); else perIp.delete(ip);
  });
});

// ---------- по часам ----------
const lag = monitorEventLoopDelay({ resolution: 10 });
lag.enable();
setInterval(() => { try { store.flush(); } catch (e) { fatal(e); } }, FLUSH_MS);
setInterval(() => { // где рисуют другие
  const now = Date.now(), on = [...sessions].filter((s) => s.pos && now - s.painted < 1500);
  for (const s of sessions) {
    if (!s.ready) continue;
    const list = on.filter((o) => o !== s).slice(0, 60);
    if (list.length || s.around) send(s, say(110, 1 + list.length * 4, (b) => { b[1] = list.length; list.forEach((o, i) => { b.writeUInt16LE(Math.round(o.pos[0]), 2 + i * 4); b.writeUInt16LE(Math.round(o.pos[1]), 4 + i * 4); }); }));
    s.around = list.length;
  }
}, 400);
setInterval(() => painter.postMessage({ op: 'people', n: sessions.size }), 5e3);
setInterval(() => { // мёртвые подключения
  for (const s of sessions) { if (!s.alive) { s.ws.terminate(); continue; } s.alive = false; s.ws.ping(); tell(s); }
}, 30e3);
setInterval(() => {
  newTokens.clear(); flagsBy.clear(); if (lastIp.size > 20000) lastIp.clear();
  for (const [ip, h] of holds) if (h.until < Date.now()) holds.delete(ip);
}, 3600e3);
setInterval(() => {
  if (stat.files) log({ ev: 'tiles', files: stat.files, mb: +(stat.kb / 1e3).toFixed(1), paintMs: Math.round(stat.busyMs), slowestMs: stat.encodeMs, people: sessions.size, live: live.size, seq,
    chunks: seq - stat.seq, sentMb: +(stat.outKb / 1e3).toFixed(1), lagMs: Math.round(lag.percentile(99) / 1e6) }); // lagMs: насколько поток связи опаздывал
  Object.assign(stat, { files: 0, kb: 0, encodeMs: 0, busyMs: 0, outKb: 0, seq }); lag.reset();
}, 60e3);
/** Убрать старые версии плиток и лишние снимки, на которые уже никто не смотрит */
function sweep(first) {
  const now = Date.now(), used = new Set(cur.flatMap((row, l) => row.map((t, i) => `${l}/${i % NX[l]}_${Math.floor(i / NX[l])}_${t.v}`)));
  if (first) for (const l of NX.keys()) for (const f of fs.readdirSync(`${DATA}/tiles/${WALL}/${l}`)) { const k = `${l}/${f.replace(/_[cm]\.webp(\.tmp)?$/, '')}`; if (!used.has(k)) stale.set(k, now); }
  for (const [k, t] of stale) {
    if (now - t < KEEP_MS) continue;
    stale.delete(k);
    if (!used.has(k)) for (const c of 'cm') fs.rm(`${DATA}/tiles/${WALL}/${k}_${c}.webp`, { force: true }, () => {});
  }
  for (const c of store.oldCheckpoints(now - KEEP_MS)) { const q = tileXY(c.tile); fs.rm(`${DATA}/snap/${q.x}_${q.y}_${c.seq}.z`, { force: true }, () => {}); }
}
sweep(true);
setInterval(sweep, Math.min(KEEP_MS, 600e3));

function stop() { // мазки, начатые в этот миг, заканчиваем: журнал остаётся целым
  if (closing) return;
  closing = true;
  for (const st of [...live.values()]) if (st.open && st.n) finish(st);
  for (const s of sessions) visits.save(s);
  store.close();
  log({ ev: 'stop', seq });
  process.exit(0);
}
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
process.on('uncaughtException', fatal);

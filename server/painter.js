'use strict';
/* Поток отрисовки. Держит всю стену в памяти на всех уровнях (около 300 МБ), кладёт порции строго по seq,
 * публикует готовые плитки (когда, решает due) и сохраняет снимки для перезапуска и отмены.
 * У плитки два номера: v последняя порция, которая её задела (имя файла), a все порции до этого seq учтены.
 */
const { parentPort, workerData } = require('worker_threads');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { createRenderer } = require('./renderer.js');
const { NX, NY, LODS, T } = require('./geometry.js');
const { Plans, tileXY } = require('./store.js');

const at = (...c) => c.map((p) => path.join(__dirname, p)).find((p) => fs.existsSync(p));
const { data, publishMs, snapChunks } = workerData;
const R = createRenderer(at('shared', '../client/shared'), at('wall_renderer.wasm', '../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
const PLANE = T * T * 4, FINE = 2; // уровни мельче FINE сжимаются с потерями

const wall = NX.map((nx, l) => R.newCanvas(0, 0, nx, NY[l]));
const info = NX.map((nx, l) => Array.from({ length: nx * NY[l] }, (_, i) => ({ l, x: i % nx, y: Math.floor(i / nx), v: 0, a: 0, hash: null, last: 0, dirty: false, since: 0, at: 0, seen: 0, rush: false, moved: false, chunks: 0, file: null })));
const tile = (l, x, y) => info[l][y * NX[l] + x];
let applied = 0, busyMs = 0, crowd = 1, rush = false, plans, asked = false;
const stale = new Set(), blocked = new Set(); // откат: номера плиток, которые ещё не собраны заново; плитки всех уровней, где они видны, их не публикуем

// ---- снимки ----
const snapFile = (x, y, seq) => (seq ? `${data}/snap/${x}_${y}_${seq}.z` : `${data}/zero/${x}_${y}.z`);
function loadSnap(canvas, i, x, y, seq) {
  const f = snapFile(x, y, seq), c = R.mem(canvas, 0, i), m = R.mem(canvas, 1, i);
  if (!seq && !fs.existsSync(f)) { c.fill(0); m.fill(0); return; } // пустой бетон
  const d = zlib.zstdDecompressSync(fs.readFileSync(f));
  if (d.length !== PLANE * 2) throw new Error('испорчен снимок ' + f);
  d.copy(c, 0, 0, PLANE); d.copy(m, 0, PLANE);
}
function saveSnap(t) {
  const i = t.y * NX[0] + t.x, f = snapFile(t.x, t.y, applied);
  const z = zlib.zstdCompressSync(Buffer.concat([R.mem(wall[0], 0, i), R.mem(wall[0], 1, i)]), { params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 } });
  fs.writeFileSync(f + '.tmp', z);
  fs.renameSync(f + '.tmp', f);
  t.chunks = 0;
  return { x: t.x, y: t.y, seq: applied };
}

/** Плитка с нуля: снимок и порции поверх него */
function rebuild(p) {
  const c = R.newCanvas(p.x, p.y, 1, 1);
  loadSnap(c, 0, p.x, p.y, p.from);
  for (const s of p.strokes) R.begin(c, s.s, s.sid);
  for (const e of p.events) {
    if (e.pts) R.points(c, e.pts, e.sid, e.seq > p.from); else R.end(c, e.sid, e.seq > p.from);
  }
  const i = p.y * NX[0] + p.x;
  for (const w of [0, 1]) { const from = R.raw(c, w, 0); from.copy(R.mem(wall[0], w, i)); }
  R.free(c);
}

/** Собрать заново плитки из stale, не дольше budget мс: потом пусть лягут чужие порции. Журнал записан до seq включительно */
function redo(seq, first, budget = 250) {
  const until = Date.now() + budget;
  for (const id of new Set([...first, ...stale])) {
    if (!stale.delete(id)) continue;
    const p = plans.plan(id, seq);
    rebuild(p);
    const t = tile(0, p.x, p.y);
    t.moved = true; t.chunks = p.events.reduce((n, e) => n + (e.seq > p.from), 0);
    touch(t, seq, true);
    if (Date.now() > until) break;
  }
  blocked.clear();
  for (const id of stale) {
    const k = tileXY(id);
    for (let l = 0; l < LODS; l++) for (let y = Math.max(k.y - 1, 0) >> l; y <= Math.min(k.y + 1, NY[0] - 1) >> l; y++) for (let x = Math.max(k.x - 1, 0) >> l; x <= Math.min(k.x + 1, NX[0] - 1) >> l; x++) blocked.add(tile(l, x, y));
  }
  if (stale.size && !asked) { asked = true; parentPort.postMessage({ op: 'more' }); }
  rush = true;
}

// ---- что изменилось ----
function touch(t, seq, urgent) {
  if (!t.dirty) { t.dirty = true; t.since = Date.now(); }
  t.seen = Date.now();
  if (seq > t.last) t.last = seq;
  if (urgent) t.rush = true; // отмена: не ждать сроков
}
/** Поднять изменения на мелкие уровни. Поля берутся у соседей, поэтому соседи тоже под вопросом: решит хэш */
function lift() {
  for (let l = 0; l < LODS - 1; l++) {
    for (const t of info[l]) {
      if (!t.moved) continue;
      t.moved = false;
      R.down(wall[l], t.x, t.y, wall[l + 1]);
      const px = t.x >> 1, py = t.y >> 1;
      tile(l + 1, px, py).moved = true;
      for (let y = Math.max(py - 1, 0); y <= Math.min(py + 1, NY[l + 1] - 1); y++) {
        for (let x = Math.max(px - 1, 0); x <= Math.min(px + 1, NX[l + 1] - 1); x++) touch(tile(l + 1, x, y), t.last, t.rush);
      }
    }
  }
  tile(LODS - 1, 0, 0).moved = false;
}

// ---- сжатие ----
const bin = at('wall-encoder', '../encoder/target/release/wall-encoder');
const encoders = Array.from({ length: 2 }, () => {
  const p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'inherit'] }), e = { p, wait: [] };
  let text = '';
  p.stdout.on('data', (d) => {
    text += d;
    for (let i; (i = text.indexOf('\n')) >= 0; text = text.slice(i + 1)) e.wait.shift()(text.slice(0, i));
  });
  p.on('exit', () => { throw new Error('кодировщик остановился'); });
  return e;
});
const backlog = () => encoders[0].wait.length + encoders[1].wait.length;
function encode(file, how, px) {
  const e = encoders[0].wait.length <= encoders[1].wait.length ? encoders[0] : encoders[1];
  const name = Buffer.from(file), head = Buffer.alloc(4);
  head.writeUInt32LE(name.length);
  e.p.stdin.write(Buffer.concat([head, name, Buffer.from([how]), px]));
  return new Promise((ok, no) => e.wait.push((s) => (s === '!' ? no(new Error('не записана плитка ' + file)) : ok(s.split(' ').map(Number)))));
}

// ---- публикация ----
const MAX_BACKLOG = 60, NEAR_BACKLOG = 16, CALM = 4; // плиток в очереди на сжатие: потолок; сколько можно занять ближними; до скольких жмём не спеша
/* Вблизи (уровни 0..2) чужие мазки идут людям живьём, плитка нужна только тем, кто придёт позже. Сжатие здесь самое дорогое, поэтому
 * ждём, пока на плитке перестанут рисовать, но не дольше пяти сроков. Издалека видны одни плитки, там обновляем ровно,
 * но при толпе до трёх раз реже: каждую такую плитку качает каждый. */
function due(t, now) {
  if (t.rush) return true;
  if (now - t.at < (t.l < 3 ? publishMs : publishMs * 1.6 * crowd)) return false;
  return t.l < 3 ? now - t.seen >= publishMs * 0.7 || now - t.since >= publishMs * 5 : now - t.since >= Math.min(300, publishMs);
}
let lifted = 0;
function publish() {
  const now = Date.now(), urgent = rush;
  if (backlog() > MAX_BACKLOG) return;
  const t0 = performance.now();
  if (urgent || now - lifted >= publishMs / 3) { lifted = now; lift(); } // уменьшать чаще незачем: издалека обновления редкие
  rush = false;
  // Мелкие уровни вперёд: их видно на экране целиком, и других вестей у смотрящих издалека нет. Ближние могут подождать, начиная с самых заждавшихся
  const ready = [];
  for (let l = LODS - 1; l >= 0; l--) {
    const row = info[l].filter((t) => t.dirty && !(blocked.size && blocked.has(t)) && due(t, now));
    ready.push(...(l < 3 ? row.sort((p, q) => p.since - q.since) : row));
  }
  for (const t of ready) {
    const { l } = t, n = backlog();
    if (n > MAX_BACKLOG) { rush = urgent; break; } // большой откат: остальное в следующий раз, иначе память займут сотни плиток
    if (l < 3 && n >= NEAR_BACKLOG && !t.rush) continue;
    t.dirty = t.rush = false; t.at = now;
    const h = R.pack(wall[l], t.x, t.y), was = t.hash;
    t.a = applied;
    if (h !== was) { t.hash = h; t.v = Math.max(t.last, t.v + 1); }
    const q = { l, x: t.x, y: t.y, v: t.v, a: t.a };
    // Картинка та же, но её файл ещё может сжиматься: объявить можно только то, что уже на диске
    if (h === was) { if (t.file) t.file.then(() => done.list.push(q)); else done.list.push(q); } else {
      const how = n > CALM ? (l < FINE ? 201 : 202) : l < FINE ? 100 : 190;
      const file = t.file = encode(`${data}/tiles/1/${l}/${t.x}_${t.y}_${t.v}`, how, R.packed()).then(([c, m]) => { done.list.push(q); done.files++; done.bytes += c + m; done.slowMs = Math.max(done.slowMs, Date.now() - now); if (t.file === file) t.file = null; });
    }
    if (l === 0 && t.chunks >= snapChunks) done.snaps.push(saveSnap(t));
  }
  busyMs += performance.now() - t0;
}
// Готовое отдаём сразу, не дожидаясь остальных: порядок между плитками не важен, при перезапуске отставшие найдутся по номерам
const empty = () => ({ list: [], snaps: [], files: 0, bytes: 0, slowMs: 0 });
let done = empty();
setInterval(() => {
  if (!done.list.length && !done.snaps.length) return;
  parentPort.postMessage({ op: 'published', ...done, busyMs });
  done = empty(); busyMs = 0;
}, 60);

/* Очередь своя, ломтями по 40 мс. Иначе Node разбирает всё накопленное за один присест, до тысячи порций и нескольких секунд,
 * и всё это время не работают ни таймер публикации, ни трубы к кодировщикам: под нагрузкой плитки не выходили совсем. */
let inbox = [], pumping = false;
parentPort.on('message', (m) => { inbox.push(m); if (!pumping) { pumping = true; setImmediate(pump); } });
function pump() {
  const until = performance.now() + 40; let i = 0;
  while (i < inbox.length && performance.now() < until) handle(inbox[i++]);
  inbox = inbox.slice(i);
  if (inbox.length) setImmediate(pump); else pumping = false;
}
function handle(m) {
  const t0 = performance.now();
  switch (m.op) {
    case 'load': { // m.tiles: опубликованное, m.last: последние порции плиток, у которых есть мазки
      applied = m.seq;
      plans = new Plans(`${data}/wall.db`);
      const planned = new Set(m.last.map((p) => `${p.x}_${p.y}`));
      for (const t of info[0]) if (!planned.has(`${t.x}_${t.y}`)) loadSnap(wall[0], t.y * NX[0] + t.x, t.x, t.y, 0);
      for (const q of m.last) { // долгое доделаем на ходу, как большой откат: стена не должна молчать
        if (performance.now() - t0 > 3000) { stale.add(q.tile); continue; }
        const p = plans.plan(q.tile, m.seq);
        rebuild(p);
        tile(0, p.x, p.y).chunks = p.events.reduce((n, e) => n + (e.seq > p.from), 0);
      }
      for (const q of m.tiles) { const t = tile(q.lod, q.x, q.y); t.v = q.v; t.a = q.a; }
      for (const q of m.last) tile(0, q.x, q.y).last = q.seq;
      for (const t of info[0]) t.moved = true;
      lift();
      // Опубликованное отстаёт от журнала: обновить. Остальное уже лежит в файлах
      for (const row of info) for (const t of row) {
        t.dirty = t.rush = t.last > t.a;
        if (!t.dirty) t.hash = R.pack(wall[t.l], t.x, t.y);
      }
      parentPort.postMessage({ op: 'ready', ms: Math.round(performance.now() - t0), later: stale.size });
      if (stale.size) redo(m.seq, [], 0);
      setInterval(() => publish(), Math.min(250, publishMs));
      return;
    }
    case 'people': crowd = Math.max(1, Math.min(3, m.n / 200)); return;
    case 'begin': R.begin(wall[0], m.s, m.sid); return;
    case 'chunk': // m.pts нет: конец мазка
      applied = m.seq;
      if (m.pts) R.points(wall[0], m.pts, m.sid); else R.end(wall[0], m.sid);
      for (const k of m.tiles) { const t = tile(0, k & 255, k >> 8); t.moved = true; t.chunks++; touch(t, m.seq); }
      break;
    case 'undo': // и отмена, и откат, и возврат: m.tiles собрать заново
      applied = m.seq;
      for (const id of m.tiles) stale.add(id);
      redo(m.seq, m.tiles);
      publish();
      break;
    case 'redo': // продолжить откат
      applied = m.seq; asked = false;
      redo(m.seq, []);
      publish();
      break;
  }
  busyMs += performance.now() - t0;
}

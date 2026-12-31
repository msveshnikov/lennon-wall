'use strict';
// Журнал стены в SQLite (WAL). Пишет один процесс, пачками раз в FLUSH_MS: порция живёт в памяти не дольше этого.
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, token BLOB UNIQUE NOT NULL, first INTEGER, last INTEGER, ban INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS strokes (id INTEGER PRIMARY KEY, wall INTEGER NOT NULL, user INTEGER NOT NULL,
  tool INTEGER, variant INTEGER, paint INTEGER, rgb INTEGER, radius INTEGER, seed INTEGER, angle INTEGER, mirror INTEGER,
  sten INTEGER, sx INTEGER, sy INTEGER, sangle INTEGER, ssize INTEGER,
  time INTEGER, x0 INTEGER, y0 INTEGER, x1 INTEGER, y1 INTEGER, hidden INTEGER NOT NULL DEFAULT 0);   -- hidden: seq отмены
CREATE INDEX IF NOT EXISTS strokes_user ON strokes (user, id);
CREATE TABLE IF NOT EXISTS chunks (seq INTEGER PRIMARY KEY, stroke INTEGER NOT NULL, time INTEGER, pts BLOB);  -- pts NULL: конец мазка
CREATE INDEX IF NOT EXISTS chunks_stroke ON chunks (stroke, seq);
CREATE TABLE IF NOT EXISTS tile_chunks (tile INTEGER, seq INTEGER, PRIMARY KEY (tile, seq)) WITHOUT ROWID;     -- и порции, и отмены
CREATE INDEX IF NOT EXISTS tile_chunks_seq ON tile_chunks (seq);
CREATE TABLE IF NOT EXISTS tiles (tile INTEGER PRIMARY KEY, v INTEGER, a INTEGER);  -- что опубликовано: v версия файла, a: учтены все порции до этого seq
CREATE TABLE IF NOT EXISTS checkpoints (tile INTEGER, seq INTEGER, time INTEGER, keep INTEGER, PRIMARY KEY (tile, seq)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v);
`;
const COLS = ['tool', 'variant', 'paint', 'rgb', 'radius', 'seed', 'angle', 'mirror', 'sten', 'sx', 'sy', 'sangle', 'ssize'];

/** Номер плитки в базе: стена, уровень, y, x */
const tileId = (wall, lod, x, y) => wall * 2 ** 24 + (lod << 16 | y << 8 | x);
const tileXY = (id) => { const k = id % 2 ** 24; return { lod: k >> 16, y: (k >> 8) & 255, x: k & 255 }; };

const packPts = (pts) => { const b = Buffer.alloc(pts.length * 4); pts.forEach((v, i) => b.writeInt32LE(v, i * 4)); return b; };
const unpackPts = (u) => { const b = Buffer.from(u.buffer, u.byteOffset, u.length), n = b.length >> 2, p = new Array(n); for (let i = 0; i < n; i++) p[i] = b.readInt32LE(i * 4); return p; };
const params = (r) => ({ tool: r.tool, variant: r.variant, paint: r.paint, rgb: r.rgb, radius: r.radius, seed: r.seed, angle: r.angle, mirror: r.mirror,
  sten: r.sten ? { id: r.sten, x: r.sx, y: r.sy, angle: r.sangle, size: r.ssize } : null });

class Store {
  constructor(file, wall) {
    this.wall = wall;
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    this.queue = [];
    const p = (q) => this.db.prepare(q);
    this.q = {
      user: p('SELECT id, ban FROM users WHERE token = ?'),
      newUser: p('INSERT INTO users (token, first, last) VALUES (?, ?, ?)'),
      seen: p('UPDATE users SET last = ? WHERE id = ?'),
      stroke: p(`INSERT INTO strokes (id, wall, user, ${COLS}, time) VALUES (?, ?, ?, ${COLS.map(() => '?')}, ?)`),
      bounds: p('UPDATE strokes SET x0 = ?, y0 = ?, x1 = ?, y1 = ? WHERE id = ?'),
      chunk: p('INSERT INTO chunks (seq, stroke, time, pts) VALUES (?, ?, ?, ?)'),
      tileChunk: p('INSERT OR IGNORE INTO tile_chunks (tile, seq) VALUES (?, ?)'),
      tile: p('INSERT INTO tiles (tile, v, a) VALUES (?, ?, ?) ON CONFLICT (tile) DO UPDATE SET v = excluded.v, a = excluded.a WHERE excluded.a >= a'),
      check: p('INSERT OR REPLACE INTO checkpoints (tile, seq, time, keep) VALUES (?, ?, ?, ?)'),
      lastKeep: p('SELECT max(seq) s FROM checkpoints WHERE tile = ? AND keep = 1'),
      countAfter: p('SELECT count(*) n FROM tile_chunks WHERE tile = ? AND seq > ?'),
      own: p('SELECT s.user, s.hidden, min(c.seq) first, max(c.time) last FROM strokes s JOIN chunks c ON c.stroke = s.id WHERE s.id = ?'),
      hide: p('UPDATE strokes SET hidden = ? WHERE id = ?'),
      strokeTiles: p('SELECT DISTINCT t.tile FROM chunks c JOIN tile_chunks t ON t.seq = c.seq WHERE c.stroke = ?'),
      badChecks: p('SELECT seq FROM checkpoints WHERE tile = ? AND seq >= ?'),
      dropCheck: p('DELETE FROM checkpoints WHERE tile = ? AND seq = ?'),
      bestCheck: p('SELECT max(seq) s FROM checkpoints WHERE tile = ?'),
      tileStrokes: p('SELECT * FROM strokes WHERE hidden = 0 AND id IN (SELECT DISTINCT c.stroke FROM tile_chunks t JOIN chunks c ON c.seq = t.seq WHERE t.tile = ? AND t.seq > ?)'),
      strokeChunks: p('SELECT seq, pts FROM chunks WHERE stroke = ? ORDER BY seq'),
    };
  }

  // ---- отложенная запись ----
  later(f) { this.queue.push(f); }
  flush() {
    if (!this.queue.length) return;
    const list = this.queue;
    this.queue = [];
    this.db.exec('BEGIN');
    try { for (const f of list) f(this.q); this.db.exec('COMMIT'); } catch (e) { this.db.exec('ROLLBACK'); throw e; }
  }

  // ---- люди ----
  user(hash) { return this.q.user.get(hash); }
  addUser(hash) { const t = Date.now(); return Number(this.q.newUser.run(hash, t, t).lastInsertRowid); }
  seen(id) { const t = Date.now(); this.later((q) => q.seen.run(t, id)); }

  // ---- журнал ----
  begin(id, user, s) {
    const t = Date.now(), st = s.sten || { id: 0, x: 0, y: 0, angle: 0, size: 0 };
    this.later((q) => q.stroke.run(id, this.wall, user, s.tool, s.variant, s.paint, s.rgb, s.radius, s.seed, s.angle, s.mirror, st.id, st.x, st.y, st.angle, st.size, t));
  }
  chunk(seq, stroke, pts, tiles) {
    const t = Date.now(), b = pts && packPts(pts);
    this.later((q) => { q.chunk.run(seq, stroke, t, b); for (const k of tiles) q.tileChunk.run(k, seq); });
  }
  bounds(id, b) { this.later((q) => q.bounds.run(b[0], b[1], b[2], b[3], id)); }
  published(list) { this.later((q) => { for (const t of list) q.tile.run(t.id, t.v, t.a); }); }

  /** Снимок плитки. Каждый примерно двухсотый остаётся навсегда, остальные нужны час */
  checkpoint(tile, seq, every) {
    this.later((q) => { const from = q.lastKeep.get(tile).s || 0; q.check.run(tile, seq, Date.now(), q.countAfter.get(tile, from).n >= every ? 1 : 0); });
  }
  /** Устаревшие снимки: самый свежий у плитки не трогаем */
  oldCheckpoints(before) {
    this.flush();
    const r = this.db.prepare('SELECT tile, seq FROM checkpoints c WHERE keep = 0 AND time < ? AND seq < (SELECT max(seq) FROM checkpoints d WHERE d.tile = c.tile)').all(before);
    for (const c of r) this.later((q) => q.dropCheck.run(c.tile, c.seq));
    return r;
  }

  /** Что нужно, чтобы собрать плитку заново: снимок и мазки поверх. Скрытые мазки не попадают */
  plan(tile) {
    const from = this.q.bestCheck.get(tile).s || 0;
    const rows = this.q.tileStrokes.all(tile, from), events = [];
    for (const r of rows) for (const c of this.q.strokeChunks.all(r.id)) events.push({ sid: r.id, seq: c.seq, pts: c.pts && unpackPts(c.pts) });
    events.sort((a, b) => a.seq - b.seq);
    return { ...tileXY(tile), from, strokes: rows.map((r) => ({ sid: r.id, s: params(r) })), events };
  }

  /** Спрятать мазок: seq отмены занимает место в общем порядке. Возвращает задетые плитки и испорченные снимки */
  hide(stroke, first, seq) {
    this.flush();
    const tiles = this.q.strokeTiles.all(stroke).map((r) => r.tile), bad = [];
    this.later((q) => {
      q.hide.run(seq, stroke);
      for (const t of tiles) {
        for (const c of q.badChecks.all(t, first)) { q.dropCheck.run(t, c.seq); bad.push([t, c.seq]); }
        q.tileChunk.run(t, seq);
      }
    });
    this.flush();
    return { tiles, bad };
  }

  /** Состояние при запуске */
  load() {
    const one = (q) => Object.values(this.db.prepare(q).get())[0] || 0;
    return {
      seq: Math.max(one('SELECT max(seq) FROM chunks'), one('SELECT max(seq) FROM tile_chunks'), one('SELECT max(v) FROM tiles'), one('SELECT max(a) FROM tiles')),
      stroke: one('SELECT max(id) FROM strokes'),
      tiles: this.db.prepare('SELECT tile, v, a FROM tiles').all(),
      last: this.db.prepare('SELECT tile, max(seq) seq FROM tile_chunks GROUP BY tile').all(),
    };
  }
  close() { this.flush(); this.db.close(); }
}
module.exports = { Store, tileId, tileXY };

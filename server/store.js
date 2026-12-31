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
  time INTEGER, x0 INTEGER, y0 INTEGER, x1 INTEGER, y1 INTEGER, hidden INTEGER NOT NULL DEFAULT 0);   -- hidden: seq отмены или отката
CREATE INDEX IF NOT EXISTS strokes_user ON strokes (user, id);
CREATE TABLE IF NOT EXISTS chunks (seq INTEGER PRIMARY KEY, stroke INTEGER NOT NULL, time INTEGER, pts BLOB);  -- pts NULL: конец мазка
CREATE INDEX IF NOT EXISTS chunks_stroke ON chunks (stroke, seq);
CREATE TABLE IF NOT EXISTS tile_chunks (tile INTEGER, seq INTEGER, PRIMARY KEY (tile, seq)) WITHOUT ROWID;     -- и порции, и отмены
CREATE INDEX IF NOT EXISTS tile_chunks_seq ON tile_chunks (seq);
CREATE TABLE IF NOT EXISTS tiles (tile INTEGER PRIMARY KEY, v INTEGER, a INTEGER);  -- что опубликовано: v версия файла, a: учтены все порции до этого seq
CREATE TABLE IF NOT EXISTS checkpoints (tile INTEGER, seq INTEGER, time INTEGER, keep INTEGER, PRIMARY KEY (tile, seq)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS strokes_hidden ON strokes (hidden) WHERE hidden > 0;
CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY, stroke INTEGER NOT NULL, who INTEGER, reason INTEGER, x INTEGER, y INTEGER, time INTEGER, status INTEGER NOT NULL DEFAULT 0, action INTEGER);  -- status: 0 ждёт, 1 разобрана; action: каким действием
CREATE INDEX IF NOT EXISTS reports_status ON reports (status, stroke);
CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY, time INTEGER, kind TEXT, user INTEGER, stroke INTEGER, t0 INTEGER, t1 INTEGER, seq INTEGER, strokes INTEGER, undone INTEGER);  -- seq = strokes.hidden у спрятанных этим действием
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

/** Что нужно, чтобы собрать плитку заново: снимок и мазки поверх. Скрытые мазки не попадают. Только чтение: этим пользуется поток отрисовки */
class Plans {
  constructor(file) {
    const db = this.db = new DatabaseSync(file, { readOnly: true }), p = (q) => db.prepare(q);
    this.q = {
      best: p('SELECT max(seq) s FROM checkpoints WHERE tile = ? AND seq <= ?'),
      strokes: p('SELECT * FROM strokes WHERE hidden = 0 AND id IN (SELECT DISTINCT c.stroke FROM tile_chunks t JOIN chunks c ON c.seq = t.seq WHERE t.tile = ? AND t.seq > ? AND t.seq <= ?)'),
      chunks: p('SELECT seq, pts FROM chunks WHERE stroke = ? AND seq <= ? ORDER BY seq'),
    };
  }
  /** upto: порции новее придут потоку отрисовки своим чередом */
  plan(tile, upto) {
    const from = this.q.best.get(tile, upto).s || 0;
    const rows = this.q.strokes.all(tile, from, upto), events = [];
    for (const r of rows) for (const c of this.q.chunks.all(r.id, upto)) events.push({ sid: r.id, seq: c.seq, pts: c.pts && unpackPts(c.pts) });
    events.sort((a, b) => a.seq - b.seq);
    return { ...tileXY(tile), from, strokes: rows.map((r) => ({ sid: r.id, s: params(r) })), events };
  }
}

class Store {
  constructor(file, wall) {
    this.wall = wall;
    this.db = new DatabaseSync(file);
    this.db.exec(SCHEMA);
    this.db.exec('CREATE TEMP TABLE pick (id INTEGER PRIMARY KEY)');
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
      pick: p('INSERT OR IGNORE INTO pick (id) VALUES (?)'),
      unpick: p('DELETE FROM pick'),
      pickTiles: p('SELECT t.tile, min(t.seq) first FROM pick p JOIN chunks c ON c.stroke = p.id JOIN tile_chunks t ON t.seq = c.seq GROUP BY t.tile'),
      hide: p('UPDATE strokes SET hidden = ? WHERE id IN (SELECT id FROM pick)'),
      badChecks: p('SELECT seq FROM checkpoints WHERE tile = ? AND seq >= ?'),
      dropCheck: p('DELETE FROM checkpoints WHERE tile = ? AND seq = ?'),
      ofUser: p('SELECT id FROM strokes WHERE user = ? AND hidden = 0 AND time >= ? AND time <= ?'),
      visible: p('SELECT id, user FROM strokes WHERE id = ? AND hidden = 0'),
      hiddenBy: p('SELECT id FROM strokes WHERE hidden = ?'),
      ban: p('UPDATE users SET ban = ? WHERE id = ?'),
      banNow: p("SELECT kind FROM actions WHERE user = ? AND kind IN ('ban', 'unban') AND undone IS NULL ORDER BY id DESC LIMIT 1"),
      report: p('INSERT INTO reports (stroke, who, reason, x, y, time) VALUES (?, ?, ?, ?, ?, ?)'),
      reported: p('SELECT 1 FROM reports WHERE stroke = ? AND who = ? AND who > 0 AND status = 0'),
      closeHidden: p('UPDATE reports SET status = 1, action = ? WHERE status = 0 AND stroke IN (SELECT id FROM pick)'),
      closeStroke: p('UPDATE reports SET status = 1, action = ? WHERE status = 0 AND stroke = ?'),
      reopen: p('UPDATE reports SET status = 0, action = NULL WHERE action = ?'),
      action: p('INSERT INTO actions (id, time, kind, user, stroke, t0, t1, seq, strokes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'),
      getAction: p('SELECT * FROM actions WHERE id = ?'),
      lastAction: p('SELECT max(id) n FROM actions'),
      undoAction: p('UPDATE actions SET undone = ? WHERE id = ?'),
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

  /** Спрятать мазки (hidden = seq) или вернуть (hidden = 0). seq занимает место в общем порядке, поэтому версия плиток вырастет.
   * more: что ещё записать той же транзакцией. Возвращает плитки с первой задетой порцией и снимки, которые стали неверны */
  change(ids, hidden, seq, more) {
    this.flush();
    const tiles = new Map(), bad = [];
    this.later((q) => {
      q.unpick.run();
      for (const id of ids) q.pick.run(id);
      for (const r of q.pickTiles.all()) tiles.set(r.tile, r.first);
      q.hide.run(hidden);
      for (const [t, first] of tiles) {
        for (const c of q.badChecks.all(t, first)) { q.dropCheck.run(t, c.seq); bad.push([t, c.seq]); }
        q.tileChunk.run(t, seq);
      }
      more?.(q, seq);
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
module.exports = { Store, Plans, tileId, tileXY, params, unpackPts };

'use strict';
/* Поток для модератора и жалоб: только читает журнал. Находит мазок под точкой, собирает списки.
 * Отдельно от сервера, чтобы поиск по большому журналу не задерживал рисующих. */
const { parentPort, workerData } = require('worker_threads');
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const { createRenderer } = require('./renderer.js');
const { tileId, params, unpackPts } = require('./store.js');
const { T, W, H } = require('./geometry.js');
const { byDay } = require('./visits.js');

const at = (...c) => c.map((p) => path.join(__dirname, p)).find((p) => fs.existsSync(p));
const R = createRenderer(at('shared', '../client/shared'), at('wall_renderer.wasm', '../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
const db = new DatabaseSync(workerData.data + '/wall.db', { readOnly: true }), p = (q) => db.prepare(q);
const q = {
  under: p(`SELECT s.*, max(t.seq) top FROM tile_chunks t JOIN chunks c ON c.seq = t.seq JOIN strokes s ON s.id = c.stroke
    WHERE t.tile = ? AND s.hidden = 0 AND (s.x0 IS NULL OR (s.x0 <= ? AND s.x1 >= ? AND s.y0 <= ? AND s.y1 >= ?)) GROUP BY s.id ORDER BY top DESC LIMIT 400`),
  chunks: p('SELECT pts FROM chunks WHERE stroke = ? ORDER BY seq'),
  user: p('SELECT id, first, last, ban FROM users WHERE id = ?'),
  count: p('SELECT count(*) n, sum(hidden = 0) visible, min(time) t0, max(time) t1 FROM strokes WHERE user = ?'),
  strokes: p('SELECT * FROM strokes WHERE user = ? ORDER BY id DESC LIMIT ?'),
  stroke: p('SELECT * FROM strokes WHERE id = ?'),
  reports: p(`SELECT r.stroke, r.reason, r.x, r.y, r.time, s.user FROM reports r JOIN strokes s ON s.id = r.stroke WHERE r.status = 0 AND s.hidden = 0 ORDER BY r.time DESC LIMIT 1000`),
  open: p('SELECT count(DISTINCT r.stroke) n FROM reports r JOIN strokes s ON s.id = r.stroke WHERE r.status = 0 AND s.hidden = 0'),
  userReports: p('SELECT count(*) n FROM reports r JOIN strokes s ON s.id = r.stroke WHERE s.user = ?'),
  authors: p('SELECT s.user, u.ban, count(*) n, sum(s.hidden = 0) visible, min(s.time) t0, max(s.time) t1, max(s.id) last FROM strokes s JOIN users u ON u.id = s.user GROUP BY s.user ORDER BY t1 DESC LIMIT 100'),
  lastSeen: p('SELECT x0, y0, x1, y1 FROM strokes WHERE user = ? AND hidden = 0 AND x0 IS NOT NULL ORDER BY id DESC LIMIT 1'),
  actions: p('SELECT * FROM actions ORDER BY id DESC LIMIT 100'),
};
const canvas = new Map(); // холст на одну плитку привязан к её месту

/** Мазки, чья краска лежит в точке (1/8 px), сверху вниз, с плотностью 0..255. b: сколько пикселей вокруг смотреть. Рисуем каждый отдельно: так учтены и брызги, и трафарет */
function under(x, y, limit, b = 2) {
  const px = Math.floor(x / 8), py = Math.floor(y / 8), tx = Math.floor(px / T), ty = Math.floor(py / T), out = [], until = Date.now() + 1500;
  const key = ty << 8 | tx;
  if (!canvas.has(key)) { for (const c of canvas.values()) R.free(c); canvas.clear(); canvas.set(key, R.newCanvas(tx, ty, 1, 1)); }
  const c = canvas.get(key);
  for (const s of q.under.all(tileId(workerData.wall, 0, tx, ty), px + b, px - b, py + b, py - b)) {
    R.clear(c);
    R.begin(c, params(s), 1);
    for (const h of q.chunks.all(s.id)) if (h.pts) R.points(c, unpackPts(h.pts), 1);
    R.end(c, 1);
    const m = R.mem(c, 0, 0);
    let a = 0;
    for (let v = Math.max(py - ty * T - b, 0); v <= Math.min(py - ty * T + b, T - 1); v++) for (let u = Math.max(px - tx * T - b, 0); u <= Math.min(px - tx * T + b, T - 1); u++) a = Math.max(a, m[(v * T + u) * 4 + 3]);
    if (a >= 12) out.push({ id: s.id, user: s.user, tool: s.tool, rgb: s.rgb, time: s.time, a });
    if (out.length >= limit || Date.now() > until || (limit === 1 && a >= 90)) break;
  }
  return out;
}

/** Путь мазка для подсветки, пиксели стены, без лишних точек */
function shape(s, budget) {
  const step = Math.max(s.radius / 8 * 0.6, 6) * (budget.left < 40000 ? 4 : 1), out = [];
  let x = 0, y = 0;
  for (const h of q.chunks.all(s.id)) {
    if (!h.pts) continue;
    const p = unpackPts(h.pts);
    for (let i = 0; i < p.length; i += 2) {
      const a = p[i] / 8, b = p[i + 1] / 8;
      if (!out.length || Math.hypot(a - x, b - y) >= step) { out.push(Math.round(a), Math.round(b)); x = a; y = b; }
    }
  }
  budget.left -= out.length;
  return { id: s.id, tool: s.tool, r: Math.round(s.radius / 8), rgb: s.rgb, time: s.time, hidden: s.hidden, p: out };
}
const author = (id) => { const u = q.user.get(id); return u ? { ...u, ...q.count.get(id), reports: q.userReports.get(id).n } : null; };

const DO = {
  // Палец неточен: нет краски ровно в точке, ищем рядом
  top: ({ x, y }) => { let l = []; for (const b of [2, 14, 45]) if (!l.length) l = under(x, y, 12, b); const s = l.find((v) => v.a >= 90) || l.sort((a, b) => b.a - a.a)[0]; return s ? s.id : 0; },
  under: ({ x, y }) => { const p = [Math.max(0, Math.min(W * 8 - 1, x)), Math.max(0, Math.min(H * 8 - 1, y))], l = under(...p, 12); return l.length ? l : under(...p, 12, 10); },
  author: ({ id }) => { const u = author(id), budget = { left: 200000 }; return u && { ...u, strokes: q.strokes.all(id, 3000).map((s) => shape(s, budget)) }; },
  open: () => q.open.get().n,
  reports() {
    const by = new Map();
    for (const r of q.reports.all()) {
      const g = by.get(r.stroke) || { stroke: r.stroke, user: r.user, x: r.x, y: r.y, time: r.time, reasons: {} };
      g.reasons[r.reason] = (g.reasons[r.reason] || 0) + 1;
      by.set(r.stroke, g);
    }
    return [...by.values()].slice(0, 60).map((g) => ({ ...g, author: author(g.user), shape: shape(q.stroke.get(g.stroke), { left: 1e6 }) }));
  },
  authors: () => q.authors.all().map((a) => { const b = q.lastSeen.get(a.user); return { ...a, x: b ? (b.x0 + b.x1) / 2 : null, y: b ? (b.y0 + b.y1) / 2 : null }; }),
  actions: () => q.actions.all(),
  days: () => byDay(db),
};
parentPort.on('message', (m) => {
  let r = null, e = null;
  try { r = DO[m.what](m.args); } catch (x) { e = String(x && x.stack || x); }
  parentPort.postMessage({ n: m.n, r, e });
});

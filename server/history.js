'use strict';
/* История стены для таймлапса. Запускается таймером (wall-history.timer), дочитывает журнал и дописывает файлы истории.
 * Журнал только читает, стену не трогает. Рисует и жмёт программа wall-history (history/), здесь решается, что ей дать.
 *
 * Мазок попадает в историю, когда его уже нельзя отменить. Режем там, где ни один мазок не начат, поэтому состояние простое.
 * Отменённых и спрятанных модератором мазков в истории нет. Спрятали то, что уже вошло (или вернули): откатываемся
 * к сохранённому состоянию до этого мазка и проигрываем дальше без него.
 *
 * {STATE}/<seq>.json и .bin: состояния; {OUT}/index.json и {OUT}/<номер>.bin: то, что качает страница.
 */
const { DatabaseSync } = require('node:sqlite');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { params, unpackPts } = require('./store.js');
const { NX, NY, T } = require('./geometry.js');

const DATA = process.env.DATA || path.join(process.env.HOME, 'wall-data');
const OUT = process.env.OUT || '/var/www/maxims/wall/history/data';
const STATE = process.env.STATE || path.join(process.env.HOME, 'wall-history');
const LAG = Number(process.env.LAG ?? 75e3); // отменить мазок можно 65 секунд
const FREE = Number(process.env.FREE ?? 20e9);
const STEP = 300;                            // мс живого рисования в одном шаге
const at = (...c) => c.map((p) => path.join(__dirname, p)).find((p) => fs.existsSync(p));
const HOUR = 3600e3, DAY = 24 * HOUR;

const readJson = (f, or) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return or; throw e; } };
function writeAtomic(f, s) { fs.writeFileSync(f + '.tmp', s); fs.renameSync(f + '.tmp', f); }

/** Какие состояния оставить: последнее и по одному на последние часы, дни и недели */
function keep(list, now) {
  const good = new Set([list[0]?.seq]);
  for (const [unit, n] of [[HOUR, 2], [DAY, 2], [7 * DAY, 2]]) {
    const first = new Map();
    for (const s of list) { const k = Math.floor(s.at / unit); if (k > Math.floor(now / unit) - n) first.set(k, s.seq); } // список от новых к старым: останется самое раннее
    for (const q of first.values()) good.add(q);
  }
  return good;
}

/** Чем звучит мазок: номер инструмента, 7 тонкая насадка, 8 потёк из ведра (его рисует игра, он молчит) */
const voice = (r) => (r.tool === 2 && r.paint === 1 ? 8 : r.tool === 0 && r.variant === 1 ? 7 : r.tool);

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(STATE, { recursive: true });
  const room = fs.statfsSync(OUT);
  if (room.bavail * room.bsize < FREE) throw new Error(`на диске меньше ${FREE / 1e9} ГБ, история стоит`); // стена важнее
  const t0 = Date.now(), db = new DatabaseSync(path.join(DATA, 'wall.db'), { readOnly: true });
  db.exec('BEGIN'); // один снимок базы на весь проход
  const strokes = new Map(), all = (q, ...a) => db.prepare(q).all(...a);
  for (const r of all('SELECT stroke id, min(seq) a, max(seq) b, max(time) t FROM chunks GROUP BY stroke')) strokes.set(r.id, r);
  for (const r of all('SELECT id, hidden FROM strokes')) if (strokes.has(r.id)) strokes.get(r.id).hidden = r.hidden;
  let to = 0, cut = Infinity;
  for (const s of strokes.values()) { to = Math.max(to, s.b); if (s.t > t0 - LAG) cut = Math.min(cut, s.a); }
  to = Math.min(to, cut - 1);

  // ---- откуда продолжать ----
  const list = fs.readdirSync(STATE).filter((f) => /^\d+\.json$/.test(f)).map((f) => ({ seq: parseInt(f, 10), ...readJson(`${STATE}/${f}`) })).sort((a, b) => b.seq - a.seq).filter((s) => s.tools); // без инструментов: прежний вид, собрать заново
  const good = (s) => { // в состоянии ровно те мазки, которые видны сейчас
    const was = new Set(s.strokes);
    for (const q of strokes.values()) if (q.a <= s.seq && was.has(q.id) !== (q.hidden === 0)) return false;
    return true;
  };
  const base = list.find(good), back = list.length > 0 && base !== list[0];
  if (base && !back && (to <= base.seq || ![...strokes.values()].some((s) => s.hidden === 0 && s.a > base.seq && s.a <= to))) { console.log('нового нет'); return; }
  if (back) console.log(base ? `откат к ${base.seq}` : 'всё заново');
  const names = `${STATE}/names`, state = base || { seq: 0, strokes: [], steps: [], heads: [], tools: [] };

  // ---- программа ----
  const bin = at('wall-history', '../history/target/release/wall-history'), tex = at('history', '../build/history_tex');
  const p = spawn(bin, [OUT, tex], { stdio: ['pipe', 'pipe', 'inherit'] });
  let said = '';
  p.stdout.on('data', (d) => { said += d; });
  const over = new Promise((ok, no) => { p.on('error', no); p.stdin.on('error', () => {}); p.on('exit', (c) => (c === 0 && said.trim() === 'ok' ? ok() : no(new Error('wall-history: выход ' + c)))); });
  let part = [], size = 0;
  const flush = async () => { const b = Buffer.concat(part); part = []; size = 0; if (!p.stdin.write(b)) await Promise.race([new Promise((ok) => p.stdin.once('drain', ok)), over]); };
  const u32 = (...v) => { const b = Buffer.alloc(v.length * 4); v.forEach((n, i) => b.writeInt32LE(n | 0, i * 4)); return b; };
  const put = (op, ...b) => { part.push(Buffer.from([op]), ...b); size += b.reduce((n, x) => n + x.length, 1); };
  const str = (s) => { const b = Buffer.from(s); return Buffer.concat([u32(b.length), b]); };

  if (base) put(1, str(`${STATE}/${base.seq}.bin`)); else {
    for (let i = 0; i < NX[0] * NY[0]; i++) {
      const f = `${DATA}/zero/${i % NX[0]}_${Math.floor(i / NX[0])}.z`;
      if (fs.existsSync(f)) { put(7, u32(i), require('zlib').zstdDecompressSync(fs.readFileSync(f))); await flush(); }
    }
    if (!state.steps.length) { state.steps.push(0); state.heads.push([]); state.tools.push([]); } // шаг 0: стена до первого гостя
    put(6, u32(0));
  }
  put(9, u32(Number(readJson(names, 0)) + 1));

  // ---- мазки ----
  const rows = new Map(all('SELECT * FROM strokes WHERE hidden = 0').map((r) => [r.id, r]));
  let started = 0, heads = new Map();
  const done = () => {
    if (!started) return;
    put(6, u32(state.steps.length));
    state.steps.push(started);
    state.heads.push([...heads.values()].flatMap((h) => h.slice(0, 4)));
    state.tools.push([...heads.values()].map((h) => h[4]));
    started = 0; heads = new Map();
  };
  const open = new Set();
  for (const c of db.prepare('SELECT seq, stroke, time, pts FROM chunks WHERE seq > ? AND seq <= ? ORDER BY seq').iterate(state.seq, to)) {
    const r = rows.get(c.stroke);
    if (!r) continue;
    if (started && c.time - started >= STEP) done();
    if (!started) started = c.time;
    if (!open.has(r.id)) {
      open.add(r.id); state.strokes.push(r.id);
      const s = params(r), q = s.sten || { id: 0, x: 0, y: 0, angle: 0, size: 0 };
      put(3, u32(r.id, s.tool, s.variant, s.paint, s.rgb, s.radius, s.seed, s.angle, s.mirror ? 1 : 0, q.id, q.x, q.y, q.angle, q.size));
    }
    if (c.pts) {
      const v = unpackPts(c.pts);
      put(4, u32(r.id, v.length / 2, ...v));
      heads.set(r.id, [v.at(-2) >> 3, v.at(-1) >> 3, r.rgb, Math.round(r.radius / 8), voice(r)]);
    } else put(5, u32(r.id));
    if (size > 1e6) await flush();
  }
  done();
  put(8); put(2, str(`${STATE}/${to}.bin.tmp`));
  await flush();
  p.stdin.end();
  await over;

  // ---- список для страницы ----
  const files = fs.readFileSync(`${OUT}/files.txt`, 'utf8').trim().split('\n').map((s) => s.split(' ').map(Number));
  fs.unlinkSync(`${OUT}/files.txt`);
  writeAtomic(names, String(files.reduce((n, f) => Math.max(n, f[3]), 0)));
  fs.renameSync(`${STATE}/${to}.bin.tmp`, `${STATE}/${to}.bin`);
  writeAtomic(`${STATE}/${to}.json`, JSON.stringify({ at: t0, strokes: state.strokes, steps: state.steps, heads: state.heads, tools: state.tools }));
  // время шагов в десятых секунды от предыдущего; первое целиком
  const start = state.steps[1] || t0, dt = state.steps.map((t, i) => (i < 2 ? 0 : Math.max(0, Math.round((t - start) / 100) - Math.round((state.steps[i - 1] - start) / 100))));
  writeAtomic(`${OUT}/index.json`, JSON.stringify({ v: 1, start, count: state.strokes.length, dt, heads: state.heads, tools: state.tools, files }));

  // ---- уборка ----
  const alive = new Set(files.map((f) => f[3] + '.bin'));
  for (const f of fs.readdirSync(OUT)) {
    if (f === 'index.json' || alive.has(f)) continue;
    const q = `${OUT}/${f}`;
    if (back || fs.statSync(q).mtimeMs < t0 - HOUR) fs.unlinkSync(q); // у кого-то может быть открыт прежний список; спрятанное убираем сразу
  }
  const left = [{ seq: to, at: t0 }, ...list.filter((s) => base && s.seq <= base.seq && s.seq < to)], stay = keep(left, t0);
  for (const f of fs.readdirSync(STATE)) if (f !== 'names' && !stay.has(parseInt(f, 10))) fs.unlinkSync(`${STATE}/${f}`);
  console.log(`до ${to}: мазков ${state.strokes.length}, шагов ${state.steps.length}, файлов ${files.length}, ${(files.reduce((n, f) => n + f[6], 0) / 1e6).toFixed(1)} МБ, ${((Date.now() - t0) / 1000).toFixed(0)} с`);
}
main().catch((e) => { console.error(e); process.exit(1); });

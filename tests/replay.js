'use strict';
/* Чистое проигрывание журнала с начального рисунка, без снимков, и сверка с опубликованными плитками байт в байт.
 * replay(папка данных, плитки из welcome) -> { compared, differ, forgotten, chunks, hidden } */
const fs = require('fs'), path = require('path'), { spawnSync } = require('child_process'), zlib = require('zlib');
const { Store, tileXY, params, unpackPts } = require('../server/store.js'), { NX, NY, LODS, T } = require('../server/geometry.js'), { createRenderer } = require('../server/renderer.js');
const zero = (dir, x, y) => { const f = `${dir}/zero/${x}_${y}.z`; return fs.existsSync(f) ? zlib.zstdDecompressSync(fs.readFileSync(f)) : null; };
exports.replay = function replay(dir, tiles) {
  const db = new Store(dir + '/wall.db', 1), R = createRenderer(path.join(__dirname, '../client/shared'), path.join(__dirname, '../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
  const wall = NX.map((nx, l) => R.newCanvas(0, 0, nx, NY[l]));
  for (let y = 0; y < NY[0]; y++) for (let x = 0; x < NX[0]; x++) { const d = zero(dir, x, y), i = y * NX[0] + x; if (d) { d.copy(R.mem(wall[0], 0, i), 0, 0, T * T * 4); d.copy(R.mem(wall[0], 1, i), 0, T * T * 4); } }
  const keep = db.db.prepare('SELECT * FROM strokes WHERE hidden = 0').all(), ids = new Set(keep.map((s) => s.id)), hidden = db.db.prepare('SELECT count(*) n FROM strokes WHERE hidden > 0').get().n;
  for (const s of keep) R.begin(wall[0], params(s), s.id);
  let chunks = 0; for (const c of db.db.prepare('SELECT * FROM chunks ORDER BY seq').all()) { if (!ids.has(c.stroke)) continue; chunks++; if (c.pts) R.points(wall[0], unpackPts(c.pts), c.stroke); else R.end(wall[0], c.stroke); }
  for (let l = 0; l < LODS - 1; l++) for (let y = 0; y < NY[l]; y++) for (let x = 0; x < NX[l]; x++) R.down(wall[l], x, y, wall[l + 1]);
  const enc = [], names = []; let differ = 0, compared = 0, forgotten = 0;
  for (const [k, t] of tiles) { if (!t.v) continue; const [l, x, y] = k.split(/[/_]/).map(Number); R.pack(wall[l], x, y); const f = `${dir}/check_${l}_${x}_${y}`, px = R.packed(); // под нагрузкой сервер жмёт быстрым способом, годится любой из двух
    for (const how of l < 2 ? [100, 201] : [190, 202]) { const nm = Buffer.from(`${f}_${how > 200}`), h = Buffer.alloc(4); h.writeUInt32LE(nm.length); enc.push(h, nm, Buffer.from([how]), px); } names.push([f, `${dir}/tiles/1/${l}/${x}_${y}_${t.v}`, k]); }
  spawnSync(path.join(__dirname, '../encoder/target/release/wall-encoder'), { input: Buffer.concat(enc), maxBuffer: 1e8 });
  for (const [a, b, k] of names) for (const c of ['_c.webp', '_m.webp']) { const two = ['_false', '_true'].map((v) => a + v + c), is = fs.readFileSync(b + c); compared++; if (!two.some((f) => fs.readFileSync(f).equals(is))) { differ++; console.log('    отличается', k, c); } two.forEach((f) => fs.unlinkSync(f)); }
  for (const r of db.db.prepare('SELECT DISTINCT tile FROM tile_chunks').all()) { // задетая плитка без новой версии обязана остаться начальным рисунком
    const { x, y } = tileXY(r.tile), i = y * NX[0] + x; if (tiles.get(`0/${x}_${y}`).v) continue;
    if (!Buffer.concat([R.raw(wall[0], 0, i), R.raw(wall[0], 1, i)]).equals(zero(dir, x, y) || Buffer.alloc(T * T * 8))) forgotten++;
  }
  db.close();
  return { compared, differ, forgotten, chunks, hidden };
};

// node tools/promo/paint.js <marks.json> <папка> [только...] : мазки движком игры -> слои <имя>.lay (цвет, материал, время каждого пикселя)
const fs = require('fs'), path = require('path'), D = __dirname, { createRenderer } = require('../../server/renderer.js');
const R = createRenderer(path.join(D, '../../client/shared'), path.join(D, '../../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
const [src, out, ...only] = process.argv.slice(2), T = 256;
for (const s of JSON.parse(fs.readFileSync(src))) {
  if (only.length && !only.includes(s.name)) continue;
  const k = s.tool === 5 ? 3.2 : s.tool === 6 ? 2 : 2.2, r = s.radius / 8 * k + 8, xs = s.pts.map((p) => p[0] / 8), ys = s.pts.map((p) => p[1] / 8);
  const tx = Math.max(0, Math.floor((Math.min(...xs) - r) / T)), ty = Math.max(0, Math.floor((Math.min(...ys) - r) / T)), nx = Math.floor((Math.max(...xs) + r) / T) + 1 - tx, ny = Math.floor((Math.max(...ys) + r) / T) + 1 - ty, w = nx * T, h = ny * T;
  const c = R.newCanvas(tx, ty, nx, ny), prev = Buffer.alloc(w * h), sum = new Float32Array(w * h), wt = new Float32Array(w * h);
  const scan = (t) => { for (let k = 0; k < nx * ny; k++) { const m = R.mem(c, 0, k), ox = (k % nx) * T, oy = (k / nx | 0) * T; for (let y = 0; y < T; y++) for (let x = 0, q = (oy + y) * w + ox, i = y * T * 4 + 3; x < T; x++, q++, i += 4) { const d = m[i] - prev[q]; if (d > 0) { sum[q] += d * t; wt[q] += d; prev[q] = m[i]; } } } };
  R.begin(c, s); const step = s.tool === 5 || s.tool === 6 ? 1 : 2;
  for (let i = 0; i < s.pts.length; i += step) { const q = s.pts.slice(i, i + step); R.points(c, q.flatMap((p) => [p[0], p[1]])); scan(q[q.length - 1][2]); }
  R.end(c); scan(s.pts[s.pts.length - 1][2]);
  const col = Buffer.alloc(w * h * 4), mat = Buffer.alloc(w * h * 4), tm = new Uint16Array(w * h);
  for (let k = 0; k < nx * ny; k++) { const ox = (k % nx) * T, oy = (k / nx | 0) * T, a = R.raw(c, 0, k), b = R.raw(c, 1, k); for (let y = 0; y < T; y++) { a.copy(col, ((oy + y) * w + ox) * 4, y * T * 4, (y + 1) * T * 4); b.copy(mat, ((oy + y) * w + ox) * 4, y * T * 4, (y + 1) * T * 4); } }
  for (let i = 0; i < w * h; i++) tm[i] = wt[i] ? Math.round(sum[i] / wt[i] * 600) : 0;
  const hd = Buffer.alloc(16); [tx * T, ty * T, w, h].forEach((v, i) => hd.writeUInt32LE(v, i * 4)); fs.writeFileSync(path.join(out, s.name + '.lay'), Buffer.concat([hd, col, mat, Buffer.from(tm.buffer)])); R.free(c); console.log(s.name, w, h);
}

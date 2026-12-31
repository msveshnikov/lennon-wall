// node tests/render_server.js <папка>: рисует образцовые мазки эталоном, пишет сырые RGBA
const fs = require('fs'), path = require('path');
const { createRenderer } = require('../server/renderer.js');
const R = createRenderer(path.join(__dirname, '../client/shared'), path.join(__dirname, '../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
const out = process.argv[2], { S, TX, TY, NX, NY } = require('./strokes.js');
const t = R.newCanvas(TX, TY, NX, NY); const t0 = process.hrtime.bigint(); let n = 0;
for (const s of S) { R.begin(t, s); for (let i = 0; i < s.pts.length; i += 6) n += R.points(t, s.pts.slice(i, i + 6)); n += R.end(t); }
console.log(`отпечатков ${n}, ${(Number(process.hrtime.bigint() - t0) / 1e6).toFixed(1)} мс`);
for (let k = 0; k < NX * NY; k++) for (const w of [0, 1]) fs.writeFileSync(`${out}/server_${k}_${'cm'[w]}.rgba`, R.raw(t, w, k));
fs.writeFileSync(out + '/strokes.json', JSON.stringify(S));

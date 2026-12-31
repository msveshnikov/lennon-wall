// node tests/render_server.js <папка>: рисует образцовые мазки эталоном, пишет сырые RGBA
const fs = require('fs'), path = require('path');
const { createRenderer } = require('../server/renderer.js');
const R = createRenderer(path.join(__dirname, '../client/shared'), path.join(__dirname, '../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
const out = process.argv[2], S = require('./strokes.js');
const t = R.newTile(); const t0 = process.hrtime.bigint(); let n = 0;
for (const s of S) { R.begin(t, s); for (let i = 0; i < s.pts.length; i += 6) n += R.points(t, s.pts.slice(i, i + 6)); n += R.end(t); }
const ms = Number(process.hrtime.bigint() - t0) / 1e6; const c = R.webp(t, 0), m = R.webp(t, 1);
console.log(`отпечатков ${n}, ${ms.toFixed(1)} мс; webp цвет ${c.length}, материал ${m.length}`);
fs.writeFileSync(out + '/server_c.rgba', R.raw(t, 0)); fs.writeFileSync(out + '/server_m.rgba', R.raw(t, 1));
fs.writeFileSync(out + '/server_c.webp', c); fs.writeFileSync(out + '/server_m.webp', m);
fs.writeFileSync(out + '/strokes.json', JSON.stringify(S));

'use strict';
// Поток отрисовки: сообщения приходят по порядку, поэтому порции одной плитки ложатся строго по seq
const { parentPort } = require('worker_threads');
const fs = require('fs');
const path = require('path');
const { createRenderer } = require('./renderer.js');
const at = (...c) => c.map((p) => path.join(__dirname, p)).find((p) => fs.existsSync(p));
const R = createRenderer(at('shared', '../client/shared'), at('wall_renderer.wasm', '../renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm'));
const tiles = new Map();
const spent = new Map();

parentPort.on('message', (m) => {
  if (m.op === 'open') { tiles.set(m.id, R.newCanvas(0, 0, 1, 1)); return; }
  const t = tiles.get(m.id);
  if (t === undefined) return;
  const t0 = performance.now();
  switch (m.op) {
    case 'begin': R.begin(t, m.s); break;
    case 'points': R.points(t, m.pts); break;
    case 'end': R.end(t); break;
    case 'clear': R.clear(t); break;
    case 'close': R.free(t); tiles.delete(m.id); spent.delete(m.id); return;
    case 'publish': {
      const c = R.webp(t, 0), mm = R.webp(t, 1);
      const ms = +((spent.get(m.id) || 0) + performance.now() - t0).toFixed(1);
      spent.set(m.id, 0);
      parentPort.postMessage({ id: m.id, v: m.v, c, m: mm, ms });
      return;
    }
  }
  spent.set(m.id, (spent.get(m.id) || 0) + performance.now() - t0);
});

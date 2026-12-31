'use strict';
// Обёртка над WASM-отрисовщиком. Один экземпляр на поток.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/** Минимальный разбор PNG L8 без чересстрочности (наш stamps.png) */
function readGrayPng(file) {
  const b = fs.readFileSync(file);
  let o = 8, w = 0, h = 0;
  const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), type = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0); h = d.readUInt32BE(4);
      if (d[8] !== 8 || d[9] !== 0 || d[12] !== 0) throw new Error('stamps.png: нужен L8');
    } else if (type === 'IDAT') idat.push(d);
    o += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)];
    for (let x = 0; x < w; x++) {
      const v = raw[y * (w + 1) + 1 + x];
      const a = x ? out[y * w + x - 1] : 0, up = y ? out[(y - 1) * w + x] : 0, c = x && y ? out[(y - 1) * w + x - 1] : 0;
      let p = 0;
      if (f === 1) p = a; else if (f === 2) p = up; else if (f === 3) p = (a + up) >> 1;
      else if (f === 4) { const q = a + up - c, da = Math.abs(q - a), db = Math.abs(q - up), dc = Math.abs(q - c); p = da <= db && da <= dc ? a : db <= dc ? up : c; }
      out[y * w + x] = (v + p) & 255;
    }
  }
  return { w, h, data: out };
}

function createRenderer(sharedDir, wasmFile) {
  const mod = new WebAssembly.Module(fs.readFileSync(wasmFile));
  const x = new WebAssembly.Instance(mod, {}).exports;
  const bytes = (p, n) => Buffer.from(x.memory.buffer, p, n);
  const stamps = readGrayPng(path.join(sharedDir, 'stamps.png'));
  const ap = x.atlas_ptr();
  bytes(ap, stamps.data.length).set(stamps.data);
  const cfg = JSON.parse(fs.readFileSync(path.join(sharedDir, 'brush_config.json'), 'utf8'));
  if (cfg.order.length !== x.cfg_len()) throw new Error('brush_config.json: не то число ключей');
  const bp = x.buf_ptr();
  cfg.order.forEach((k, i) => bytes(bp, 65536).writeDoubleLE(cfg[k], i * 8));
  x.set_config();
  return {
    /** участок nx x ny плиток, начиная с плитки (tx, ty) */
    newCanvas: (tx, ty, nx, ny) => x.canvas_new(tx, ty, nx, ny),
    free: (t) => x.canvas_free(t),
    clear: (t) => x.canvas_clear(t),
    begin(t, s) {
      const b = bytes(x.buf_ptr(), 64), q = s.sten || {};
      [s.tool, s.variant ?? s.seed & 3, s.paint, s.rgb, s.radius, s.seed, s.angle || 0, s.mirror ? 1 : 0, q.id || 0, q.x || 0, q.y || 0, q.angle || 0, q.size || 0]
        .forEach((v, i) => b.writeInt32LE(v | 0, i * 4));
      x.stroke_begin(t);
    },
    /** pts: плоский массив x, y в 1/8 px стены */
    points(t, pts) {
      const b = bytes(x.buf_ptr(), 65536);
      for (let i = 0; i < pts.length; i++) b.writeInt32LE(pts[i], i * 4);
      return x.stroke_points(t, pts.length >> 1);
    },
    end: (t) => x.stroke_end(t),
    webp(t, which, tile = 0) { const n = x.tile_webp(t, tile, which); return Buffer.from(bytes(x.out_ptr(), n)); },
    raw(t, which, tile = 0) { const p = x.tile_ptr(t, tile, which); return Buffer.from(bytes(p, 256 * 256 * 4)); },
  };
}
module.exports = { createRenderer };

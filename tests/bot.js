'use strict';
// Участник стены для проверок: говорит с сервером тем же протоколом, что и игра
const WebSocket = require('../server/node_modules/ws');
const { T, NX, NY } = require('../server/geometry.js');

class Bot {
  constructor(port, token = Buffer.alloc(16), headers = {}) {
    this.token = token; this.tiles = new Map(); this.strokes = new Map(); this.acks = 0; this.sent = 0; this.ids = new Map(); this.seq = 0; this.local = 0; this.closed = ''; this.undone = []; this.kept = []; this.around = 0; this.lag = []; this.flags = []; this.mute = 0;
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/wall/ws`, { headers });
    this.ready = new Promise((ok) => { this.ok = ok; });
    this.ws.on('open', () => this.ws.send(Buffer.concat([Buffer.from([1, 2]), this.token])));
    this.ws.on('message', (b) => this.on(b));
    this.ws.on('close', () => { this.closed ||= 'closed'; this.ok(); });
    this.ws.on('error', () => {});
  }
  on(b) {
    switch (b[0]) {
      case 101: {
        this.token = Buffer.from(b.subarray(1, 17)); this.seq = b.readUInt32LE(17);
        let o = 23;
        for (let l = 0; l < NX.length; l++) for (let y = 0; y < NY[l]; y++) for (let x = 0; x < NX[l]; x++, o += 8) this.tiles.set(`${l}/${x}_${y}`, { v: b.readUInt32LE(o), a: b.readUInt32LE(o + 4) });
        return this.ok();
      }
      case 102: this.acks++; this.seq = Math.max(this.seq, b.readUInt32LE(5)); return;
      case 103: for (let i = 0; i < b.readUInt16LE(1); i++) { const o = 3 + i * 11; this.tiles.set(`${b[o]}/${b[o + 1]}_${b[o + 2]}`, { v: b.readUInt32LE(o + 3), a: b.readUInt32LE(o + 7) }); } return;
      case 104: this.closed = b.subarray(1).toString(); return;
      case 105: { const id = b.readUInt32LE(1); if (this.strokes.has(id)) this.bad = 'мазок пришёл дважды'; this.strokes.set(id, []); return; }
      case 106: case 107: {
        const s = this.strokes.get(b.readUInt32LE(1)), seq = b.readUInt32LE(5);
        if (!s) { this.bad = 'порция без мазка'; return; }
        if (s.length && s[s.length - 1] >= seq) this.bad = 'порции не по порядку';
        s.push(seq); return;
      }
      case 108: this.ids.set(b.readUInt16LE(1), b.readUInt32LE(3)); return;
      case 109: this.undone.push(b.readUInt32LE(1)); return;
      case 110: this.around = b[1]; return;
      case 111: this.kept.push(b.readUInt32LE(1)); return;
      case 112: this.flags.push(b[1]); return;
      case 113: this.mute = b[1]; return;
      case 114: this.placed = true; return;
      default: this.bad = 'неизвестное сообщение ' + b[0];
    }
  }
  view(x0, y0, x1, y1, lod) { const b = Buffer.alloc(10); b[0] = 6; [x0, y0, x1, y1].forEach((v, i) => b.writeUInt16LE(v, 1 + i * 2)); b[9] = lod; this.ws.send(b); }
  begin(s) {
    const l = ++this.local & 65535, b = Buffer.alloc(31), q = s.sten || { id: 0, x: 0, y: 0, angle: 0, size: 0 };
    b[0] = 2; b.writeUInt16LE(l, 1); b[3] = s.tool; b[4] = s.variant || 0; b[5] = s.paint; b.writeUIntBE(s.rgb, 6, 3); b.writeUInt16LE(s.radius, 9); b.writeUInt32LE(s.seed, 11); b.writeUInt16LE(s.angle || 0, 15); b[17] = s.mirror || 0;
    b[18] = q.id; b.writeInt32LE(q.x, 19); b.writeInt32LE(q.y, 23); b.writeUInt16LE(q.angle, 27); b.writeUInt16LE(q.size, 29);
    this.ws.send(b); return l;
  }
  chunk(l, n, pts) {
    const k = pts.length / 2, b = Buffer.alloc(14 + (k - 1) * 4);
    b[0] = 3; b.writeUInt16LE(l, 1); b.writeUInt16LE(n, 3); b[5] = k; b.writeInt32LE(pts[0], 6); b.writeInt32LE(pts[1], 10);
    for (let i = 1; i < k; i++) { b.writeInt16LE(pts[i * 2] - pts[i * 2 - 2], 10 + i * 4); b.writeInt16LE(pts[i * 2 + 1] - pts[i * 2 - 1], 12 + i * 4); }
    this.sent++; this.ws.send(b);
  }
  end(l, n) { const b = Buffer.alloc(5); b[0] = 4; b.writeUInt16LE(l, 1); b.writeUInt16LE(n, 3); this.sent++; this.ws.send(b); }
  flag(reason, x, y) { const b = Buffer.alloc(10); b[0] = 8; b[1] = reason; b.writeInt32LE(x, 2); b.writeInt32LE(y, 6); this.ws.send(b); }
  undo(ids) { const b = Buffer.alloc(2 + ids.length * 4); b[0] = 7; b[1] = ids.length; ids.forEach((v, i) => b.writeUInt32LE(v, 2 + i * 4)); this.ws.send(b); }
}
module.exports = { Bot };

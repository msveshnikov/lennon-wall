'use strict';
/* Нагрузка: сколько людей выдержит стена. Свой временный сервер и своя база, настоящую стену не трогает.
 *   node tests/load.js <рисующих> <смотрящих> <секунд>
 * Перед сервером стоит свой nginx, как на настоящем сайте: он отдаёт плитки с диска и ведёт связь. Шифрования нет.
 * Люди ведут себя как настоящие (замеры с живой стены): мазок 0,5..2,5 с, 12 порций в секунду по 3..4 точки, потом пауза;
 * половина держится в нескольких людных местах. Смотрящие ходят по стене и качают обновлённые плитки, как игра. */
const { spawn, fork, execFileSync } = require('child_process');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const PORT = 8193, FRONT = 8192, wait = (ms) => new Promise((r) => setTimeout(r, ms)), R = (a, b) => a + Math.random() * (b - a);
const pct = (a, p) => { if (!a.length) return null; a.sort((x, y) => x - y); return Math.round(a[Math.min(a.length - 1, Math.floor(a.length * p))]); };
const W = 10240, H = 2560, SPOTS = [[1500, 1300], [3600, 900], [5200, 1500], [7300, 1200], [9000, 1700]];

// ---------- люди ----------
function crew() {
  const { Bot } = require('./bot.js'), { NX, NY } = require('../server/geometry.js');
  const [, , , port, from, painters, viewers] = process.argv.map(Number), web = new http.Agent({ keepAlive: true, maxSockets: 400 });
  const out = { sent: [], got: [], acks: [], tiles: [], files: 0, bytes: 0, bad: 0, slow: [], closed: {}, strokes: 0, chunks: 0, here: 0 };
  let on = true;
  const versions = new Map(); // общие на всех: что сейчас опубликовано
  class Man extends Bot {
    constructor(i, far) {
      super(port, Buffer.alloc(16), { 'x-real-ip': `10.${i >> 8}.${i & 255}.1` });
      this.far = far; this.have = new Map(); this.mine = new Map(); this.probe = i % 40 === 0; this.fresh = new Map(); this.box = null; this.want = new Map(); this.late = new Set(); this.got = new Map();
      this.ws.on('close', () => { if (on) out.closed[this.closed] = (out.closed[this.closed] || 0) + 1; });
    }
    on(b) {
      const t = Date.now();
      switch (b[0]) {
        case 101: this.token = b.subarray(1, 17); return this.ok();
        case 102: { const m = this.mine.get(b.readUInt16LE(1)), at = m && m.at.get(b.readUInt16LE(3)); if (at) { out.acks.push([m.tile, b.readUInt32LE(5), t, t - at]); out.sent.push([b.readUInt32LE(5), at]); } return; }
        case 103: for (let i = 0, n = b.readUInt16LE(1); i < n; i++) { const o = 3 + i * 11, l = b[o], x = b[o + 1], y = b[o + 2]; if (this.probe) out.tiles.push([l, x, y, b.readUInt32LE(o + 7), t]); this.tile(l, x, y, b.readUInt32LE(o + 3)); } return;
        case 104: this.closed = b.subarray(1).toString(); return;
        case 105: this.fresh.set(b.readUInt32LE(1), t); return;
        case 106: { // порции, которые пришли вместе с началом, нарисованы раньше: их задержку не считаем
          const id = b.readUInt32LE(1);
          if (id % 7 === 0 && t - this.fresh.get(id) > 40) out.got.push([id, b.readUInt32LE(5), t]);
          return;
        }
        case 108: { const m = this.mine.get(b.readUInt16LE(1)); if (m) m.id = b.readUInt32LE(3); }
      }
    }
    /** Какие плитки игра держит у себя: видимые и все мелкие, от уровня 3 */
    tile(l, x, y, v) {
      if (v) versions.set(`${l}/${x}_${y}`, v);
      if (l < 3) { if (!this.box || l !== this.lod) return; const q = 256 << l; if (x * q > this.box[2] || y * q > this.box[3] || (x + 1) * q < this.box[0] || (y + 1) * q < this.box[1]) return; }
      const k = `${l}/${x}_${y}`;
      if (!v || this.want.get(k) === v) return;
      this.want.set(k, v);
      const rest = Date.now() - (this.have.get(k) || 0), take = () => { if (this.want.get(k) === v) this.take(k, v); }; // те же сроки, что в wall_canvas.gd, _needs
      if (l < 3) setTimeout(take, rest >= 30000 ? 2500 : 8000);
      else if (l === this.lod || rest >= 10000) take();
      else if (!this.late.has(k)) { this.late.add(k); setTimeout(() => { this.late.delete(k); this.take(k, this.want.get(k)); }, 10000 - rest); }
    }
    take(k, v) {
      if (!on || this.got.get(k) === v) return;
      this.got.set(k, v);
      this.have.set(k, Date.now());
      for (const c of 'cm') get(`/wall/tiles/1/${k}_${v}_${c}.webp`);
    }
    look(x, y, w, h, lod) {
      x = Math.max(0, Math.min(W - w, x - w / 2)) | 0; y = Math.max(0, Math.min(H - h, y - h / 2)) | 0;
      this.lod = lod; this.box = [x, y, Math.min(W, x + w) | 0, Math.min(H, y + h) | 0]; this.view(...this.box, lod);
      const q = 256 << lod; // пришли на новое место: скачать его
      for (let v = this.box[1] / q | 0; v * q < this.box[3]; v++) for (let u = this.box[0] / q | 0; u * q < this.box[2]; u++) { const k = `${lod}/${u}_${v}`, n = versions.get(k); if (n) this.take(k, n); }
    }
  }
  function get(url) {
    out.files++;
    if (Math.random() > 0.25) return; // качаем по-настоящему каждый четвёртый, иначе процессор съедают сами боты; итог умножаем
    const t = Date.now();
    http.get({ port, path: url, agent: web }, (r) => { r.on('data', (d) => { out.bytes += d.length * 4; }); r.on('end', () => { if (r.statusCode !== 200) out.bad++; if (Math.random() < 0.1) out.slow.push(Date.now() - t); }); }).on('error', () => { out.bad++; });
  }
  const place = () => { if (Math.random() < 0.5) { const s = SPOTS[Math.random() * SPOTS.length | 0]; return [s[0] + R(-500, 500), s[1] + R(-400, 400)]; } return [R(200, W - 200), R(200, H - 200)]; };
  const TOOLS = [[0, 0, 15, 60, 40], [1, 1, 12, 40, 17], [2, 3, 3, 9, 22], [3, 4, 7, 16, 8], [4, 1, 50, 120, 8], [5, 1, 120, 220, 2], [6, 1, 40, 46, 3]];
  async function paint(b) {
    await wait(R(0, 3000));
    let [hx, hy] = place(), seed = 1;
    b.look(hx, hy, 1900, 1100, 0);
    while (on && !b.closed) {
      if (Math.random() < 0.06) { [hx, hy] = place(); b.look(hx, hy, 1900, 1100, 0); await wait(R(1000, 3000)); }
      let q = R(0, 100), t = TOOLS[0]; for (const k of TOOLS) { if (q < k[4]) { t = k; break; } q -= k[4]; }
      let x = Math.max(0, Math.min(W, hx + R(-700, 700))), y = Math.max(0, Math.min(H, hy + R(-400, 400))), a = R(0, 6.3), part = 0;
      const l = b.begin({ tool: t[0], paint: t[1], variant: seed & 3, rgb: Math.random() * 0xffffff | 0, radius: R(t[2], t[3]) * 8 | 0, seed: seed++ });
      const m = { id: 0, at: new Map(), tile: [Math.max(0, Math.min(39, x >> 8)), Math.max(0, Math.min(9, y >> 8))] };
      b.mine.set(l, m);
      const end = Date.now() + (t[0] >= 5 ? 0 : R(500, 2500)), v = R(3, 14);
      do {
        const p = []; for (let k = t[0] >= 5 ? 1 : 3 + (Math.random() * 2 | 0); k > 0; k--) { p.push(x * 8 | 0, y * 8 | 0); a += R(-0.35, 0.35); x += Math.cos(a) * v; y += Math.sin(a) * v; if (x < 0 || y < 0 || x > W || y > H) a += 3; }
        m.at.set(part, Date.now()); b.chunk(l, part++, p); out.chunks++;
        await wait(t[0] >= 5 ? 0 : 80);
      } while (Date.now() < end && on && !b.closed);
      m.at.set(part, Date.now()); b.end(l, part); out.strokes++;
      await wait(R(400, 2600));
      setTimeout(() => b.mine.delete(l), 20000);
    }
  }
  // Игра в фоне понемногу обновляет и то, что не на экране: до 1,5 МБ за 20 секунд (load.js, AGAIN)
  setInterval(() => { const all = [...versions].slice(-300); if (on) for (let i = 0; i < out.here * 8 && all.length; i++) { const [k, v] = all[Math.random() * all.length | 0]; for (const c of 'cm') get(`/wall/tiles/1/${k}_${v}_${c}.webp`); } }, 20000);
  async function watch(b) {
    await wait(R(0, 3000));
    while (on && !b.closed) {
      if (b.far) { const l = Math.random() < 0.5 ? 3 : 4; b.look(W / 2, H / 2, W, H, l); await wait(R(15000, 40000)); } else {
        const l = Math.random() * 3 | 0, [x, y] = place(); b.look(x, y, 1500 << l, 900 << l, l); await wait(R(5000, 15000));
      }
    }
  }
  (async () => {
    const list = [];
    for (let i = 0; i < painters + viewers; i++) { const b = new Man(from + i, i >= painters && Math.random() < 0.4); list.push(b); b.ready.then(() => { out.here++; return i < painters ? paint(b) : watch(b); }); await wait(10); }
    process.on('message', (m) => {
      if (m === 'reset') Object.assign(out, { sent: [], got: [], acks: [], tiles: [], files: 0, bytes: 0, bad: 0, slow: [], strokes: 0, chunks: 0 });
      if (m === 'stop') { on = false; const f = `${process.env.OUT}/crew${from}.json`; fs.writeFileSync(f, JSON.stringify(out)); process.exit(0); }
    });
    process.send('here');
  })();
}
if (process.argv[2] === 'crew') { crew(); return; }

// ---------- хозяин ----------
const [painters, viewers, secs] = process.argv.slice(2).map(Number);
const dir = fs.mkdtempSync(path.join(process.env.S || os.tmpdir(), 'load-')), root = path.join(__dirname, '..');
fs.symlinkSync(root + '/build/zero', dir + '/zero');
const children = (pid) => execFileSync('ps', ['-o', 'pid=', '--ppid', pid]).toString().trim().split(/\s+/).filter(Boolean).map(Number);
function cpu(pid) { // секунды процессора по потокам
  const r = {}, add = (k, f) => { try { const s = fs.readFileSync(f, 'latin1'), a = s.slice(s.lastIndexOf(')') + 2).split(' '); r[k] = (r[k] || 0) + (+a[11] + +a[12]) / 100; } catch { /* поток кончился */ } };
  for (const t of fs.readdirSync(`/proc/${pid}/task`)) add(+t === pid ? 'связь' : 'поток ' + t, `/proc/${pid}/task/${t}/stat`);
  for (const c of children(pid)) add('сжатие', `/proc/${c}/stat`);
  return r;
}
const mem = (pid) => [pid, ...children(pid)].reduce((n, p) => n + +/Rss:\s+(\d+)/.exec(fs.readFileSync(`/proc/${p}/smaps_rollup`, 'latin1'))[1] / 1024, 0);
(async () => {
  const srv = spawn('nice', ['-n', '5', 'node', '--no-warnings', root + '/server/server.js'], { env: { ...process.env, PORT, DATA: dir, SESSIONS: 2000 }, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = [];
  await new Promise((ok) => srv.stdout.on('data', (d) => { for (const l of String(d).split('\n')) { if (!l) continue; if (/"start"/.test(l)) ok(); if (/fatal|error/.test(l)) console.log(l); else lines.push(l); } }));
  srv.on('exit', (c) => { if (!srv.done) { console.log('СЕРВЕР УПАЛ', c); process.exit(1); } });
  fs.writeFileSync(dir + '/nginx.conf', `worker_processes 2; pid ${dir}/nginx.pid; daemon off; error_log ${dir}/nginx.log; worker_rlimit_nofile 16384; events { worker_connections 4096; }
http { access_log off; sendfile on; default_type image/webp; client_body_temp_path ${dir}/a; proxy_temp_path ${dir}/b; fastcgi_temp_path ${dir}/c; uwsgi_temp_path ${dir}/d; scgi_temp_path ${dir}/e;
  server { listen 127.0.0.1:${FRONT};
    location /wall/ws { proxy_pass http://127.0.0.1:${PORT}; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection upgrade; proxy_read_timeout 3600s; }
    location /wall/tiles/ { alias ${dir}/tiles/; } } }`);
  const front = spawn('/usr/sbin/nginx', ['-c', dir + '/nginx.conf', '-p', dir, '-e', dir + '/nginx.log'], { stdio: 'inherit' });
  await wait(500);
  const N = 3, crews = [];
  for (let i = 0; i < N; i++) {
    const part = (n) => Math.floor(n * (i + 1) / N) - Math.floor(n * i / N), c = fork(__filename, ['crew', FRONT, 1000 * (i + 1), part(painters), part(viewers)], { env: { ...process.env, OUT: dir } });
    crews.push(c);
  }
  await Promise.all(crews.map((c) => new Promise((ok) => c.once('message', ok))));
  await wait(8000);                       // разошлись по местам
  for (const c of crews) c.send('reset');
  const a = cpu(srv.pid), load0 = os.loadavg()[0], t0 = Date.now(); let top = 0;
  while (Date.now() - t0 < secs * 1000) { await wait(2000); top = Math.max(top, mem(srv.pid)); }
  const b = cpu(srv.pid), t = (Date.now() - t0) / 1000;
  const health = await new Promise((ok) => http.get({ port: PORT, path: '/wall/health' }, (r) => { let s = ''; r.on('data', (d) => { s += d; }); r.on('end', () => ok(s)); }).setTimeout(5000, () => ok('сервер молчит')));
  await Promise.all(crews.map((c) => new Promise((ok) => { c.once('exit', ok); c.send('stop'); })));
  const o = crews.map((_, i) => JSON.parse(fs.readFileSync(`${dir}/crew${1000 * (i + 1)}.json`)));
  // чужой мазок: от отправки порции художником до прихода к зрителю
  const sent = new Map(o.flatMap((c) => c.sent)), lag = o.flatMap((c) => c.got).filter((g) => sent.has(g[1])).map((g) => g[2] - sent.get(g[1]));
  // плитки: от подтверждения порции до объявления плитки, где она учтена
  const fresh = (l) => { const ev = new Map(), r = []; for (const [tl, x, y, a_, at] of o.flatMap((c) => c.tiles)) if (tl === l) { const k = `${x}_${y}`; if (!ev.has(k)) ev.set(k, []); ev.get(k).push([at, a_]); } for (const e of ev.values()) e.sort((x, y) => x[0] - y[0]); o.flatMap((c) => c.acks).forEach(([tile, seq, at], i) => { if (i % 5) return; const e = (ev.get(`${tile[0] >> l}_${tile[1] >> l}`) || []).find((q) => q[1] >= seq); if (e) r.push(e[0] - at); }); return r; };
  const sum = (k) => o.reduce((n, c) => n + c[k], 0), all = (f) => o.flatMap(f), part = (v) => `${Math.round(v / t * 100)}%`;
  const use = Object.entries(b).map(([k, v]) => [k, v - (a[k] || 0)]).sort((x, y) => y[1] - x[1]);
  const f0 = fresh(0), f3 = fresh(3), ack = all((c) => c.acks.map((q) => q[3])).filter((v) => v !== null);
  console.log(`\n${painters} рисуют, ${viewers} смотрят, ${Math.round(t)} с; на месте ${health}, отключены: ${JSON.stringify(o.map((c) => c.closed))}`);
  console.log(`мазков ${sum('strokes')}, порций в секунду ${Math.round(sum('chunks') / t)}`);
  console.log(`процессор сервера ${part(use.reduce((n, q) => n + q[1], 0))} из 400%: ${use.filter((q) => q[1] / t > 0.01).map(([k, v]) => `${k} ${part(v)}`).join(', ')}; память до ${Math.round(top)} МБ; загрузка машины ${load0.toFixed(1)} -> ${os.loadavg()[0].toFixed(1)}`);
  console.log(`чужой мазок, мс: половина ${pct(lag, 0.5)}, 95% ${pct(lag, 0.95)}, 99% ${pct(lag, 0.99)}, худшее ${pct(lag, 1)} (${lag.length} замеров)`);
  console.log(`ответ художнику, мс: половина ${pct(ack, 0.5)}, 95% ${pct(ack, 0.95)}, худшее ${pct(ack, 1)}`);
  console.log(`плитка готова через, с: вблизи половина ${pct(f0, 0.5) / 1000}, 95% ${pct(f0, 0.95) / 1000}; издалека ${pct(f3, 0.5) / 1000}, ${pct(f3, 0.95) / 1000}`);
  const slow = all((c) => c.slow);
  console.log(`плитки по сети: ${Math.round(sum('files') / t)} файлов/с, ${(sum('bytes') / t / 1e6).toFixed(1)} МБ/с, ошибок ${sum('bad')}, ответ мс: половина ${pct(slow, 0.5)}, 95% ${pct(slow, 0.95)}`);
  for (const l of lines.filter((q) => /"tiles"/.test(q)).slice(-2)) console.log(l);
  console.log('плиток сделано с начала по уровням:', [0, 1, 2, 3, 4, 5, 6].map((l) => fs.readdirSync(`${dir}/tiles/1/${l}`).length / 2).join(' '));
  front.kill(); srv.done = true; srv.kill(); await new Promise((ok) => srv.once('exit', ok));
  fs.rmSync(dir, { recursive: true, force: true });
  process.exit(0);
})();

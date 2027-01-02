'use strict';
/* Показатели стены для Grafana (дашборд «Стена Леннона», tools/grafana/dashboard.py). Отдельная служба wall-metrics: сервер стены не трогает,
 * журнал стены читает, строки службы wall-server слушает через journalctl.
 *  /metrics  числа для Prometheus (адрес виден только докеру на этой машине);
 *  stdout    {"feed":...} лента «кто что нарисовал», из journald её подбирает Loki;
 *  OUT/now.webp  вся стена одной картинкой, не чаще раза в минуту.
 * Людей по именам стена не знает: «№55» это номер художника в её журнале. */
const http = require('http'), fs = require('fs'), path = require('path');
const { spawn, execFile } = require('child_process');
const { DatabaseSync } = require('node:sqlite');
const { unpackPts } = require('./store.js');
const { byDay } = require('./visits.js');

const HOME = process.env.HOME, DATA = process.env.DATA || HOME + '/wall-data', OUT = process.env.OUT || '/var/www/maxims/wall';
const STATE = process.env.STATE || HOME + '/wall-history', WALL = process.env.WALL_URL || 'http://127.0.0.1:8097', UNIT = process.env.UNIT || 'wall-server';
const at = (...c) => c.map((p) => path.join(__dirname, p)).find((p) => fs.existsSync(p));
const MIN = 60e3, DAY = 864e5, W = 10240, H = 2560;
const db = new DatabaseSync(DATA + '/wall.db', { readOnly: true }), all = (q, ...a) => db.prepare(q).all(...a);
const log = (o) => console.log(JSON.stringify(o)), safe = (what, f) => { try { return f(); } catch (e) { log({ ev: 'metrics-error', what, e: String(e.stack || e).slice(0, 400) }); } };

// ---------- слова ----------
const TOOL = ['Баллончик', 'Кисть', 'Маркер', 'Мел', 'Валик', 'Ведро', 'Ладонь'], toolOf = (r) => (r.tool === 2 && r.paint === 1 ? 'Потёки' : TOOL[r.tool] || '?');
const OS = { android: 'Android', ios: 'iPhone', pc: 'Компьютер' }, names = new Intl.DisplayNames('ru', { type: 'region', style: 'short' });
const land = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((c) => c.charCodeAt(0) + 127397)) + ' ' + names.of(cc) : '?');
const BALL = [['⚫', 23, 20, 31], ['⚪', 255, 255, 255], ['⚪', 185, 188, 192], ['⚫', 91, 95, 102], ['🔴', 216, 35, 47], ['🔴', 143, 18, 32], ['🔴', 224, 55, 154], ['🟠', 240, 100, 30], ['🟠', 247, 154, 28], ['🟡', 242, 197, 29], ['🟡', 247, 236, 110],
  ['🟢', 47, 174, 74], ['🟢', 166, 209, 58], ['🟢', 15, 107, 79], ['🔵', 24, 166, 196], ['🔵', 27, 63, 158], ['🔵', 127, 211, 232], ['🟣', 106, 58, 168], ['🟣', 176, 95, 208], ['🟤', 122, 74, 42]];
const ball = (rgb) => { const c = [rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255]; return BALL.reduce((a, b) => { const d = Math.hypot(b[1] - c[0], b[2] - c[1], b[3] - c[2]); return d < a[1] ? [b[0], d] : a; }, ['', 1e9])[0]; };
const where = (x, y) => (x < W / 3 ? 'слева' : x < W * 2 / 3 ? 'в середине' : 'справа') + (y < H / 2 ? ' вверху' : ' внизу');

// ---------- что говорит сервер ----------
const people = new Map();      // подключение -> { cc, os, on, seen, t0, u, frames }
const tie = new Map();         // художник -> Map(подключение -> голоса): его мазок кончился тогда же, когда подключение прислало замер
const ends = [];               // недавние концы мазков, ждут своего замера
const fps = [], loads = [];
const sum = { tiles: 0, tileMb: 0, sentMb: 0, paintMs: 0 }, last = {};
let exact = false;             // сервер пишет, кто вошёл и вышел
const person = (o, t) => { let p = people.get(o.id); if (!p) people.set(o.id, p = { cc: o.cc, os: '', t0: t, seen: t, on: false, u: 0 }); p.seen = t; if (o.cc) p.cc = o.cc; return p; };
function vote(user, id, n) { let v = tie.get(user); if (!v) tie.set(user, v = new Map()); v.set(id, (v.get(id) || 0) + n); }
function heard(o, t, now) {
  if (o.ev === 'start') { for (const p of people.values()) p.on = false; exact = false; }
  else if (o.ev === 'in') { if (o.own) return; exact = true; const p = person(o, t); p.on = true; p.t0 = t; if (o.u) { p.u = o.u; vote(o.u, o.id, 1e6); } }
  else if (o.ev === 'out') {
    if (o.own) return;
    const p = person(o, t); p.on = false;
    if (o.u) vote(o.u, o.id, 1e6);
    if (now && o.sec >= 5) log({ feed: 'visit', t: Math.round(t), who: o.u ? '№' + o.u : 'гость', from: land(p.cc), os: OS[p.os] || (o.u ? known(o.u).os : '?'), min: +(o.sec / 60).toFixed(1), n: o.strokes });
  } else if (o.ev === 'tiles') {
    sum.tiles += o.files; sum.tileMb += o.mb; sum.sentMb += o.sentMb; sum.paintMs += o.paintMs;
    Object.assign(last, { t, lag: o.lagMs, slow: o.slowestMs });
  } else if (o.ev === 'client' && o.cc && o.d) {
    const p = person(o, t), d = o.d;
    if (d.t === 'device') p.os = d.os2;
    else if (d.t === 'load' && d.sec > 0 && d.sec < 300) loads.push({ t, os: p.os, v: d.sec });
    else if (d.t === 'frames' && !d.auto) {
      if (d.fps > 0) fps.push({ t, os: p.os, v: d.fps, live: d.live });
      for (const e of ends) if (Math.abs(e.t - t) < 1500 && Math.abs(e.r - d.r) < 1 && !e.near.includes(o.id)) e.near.push(o.id);
    }
  }
}
/** Замер приходит сразу за концом мазка. Подходит ровно одно подключение: голос за него */
function settle(now) {
  while (ends.length && ends[0].t < now - 5e3) { const e = ends.shift(); if (e.near.length === 1) vote(e.u, e.near[0], 1); }
}
function known(user) { // самое вероятное подключение художника
  let best = null, n = 0, os = '', m = 0;
  for (const [id, k] of tie.get(user) || []) {
    const p = people.get(id);
    if (p && k > n) { best = p; n = k; }
    if (p && p.os && k > m) { os = p.os; m = k; } // после обрыва связи клиент об устройстве не повторяет
  }
  return { from: land(best?.cc), os: OS[os] || '?' };
}
const ENDS = 'SELECT c.seq, c.time t, s.user u, s.radius / 8.0 r FROM chunks c JOIN strokes s ON s.id = c.stroke WHERE c.pts IS NULL AND c.time > ? ORDER BY c.seq';
let replay = true;
const old = [];
function listen() {
  const p = spawn('journalctl', ['-u', UNIT, '-o', 'json', '--output-fields=MESSAGE', '--since', replay ? '-24h' : 'now', '-n', 'all', '-f'], { stdio: ['ignore', 'pipe', 'inherit'] });
  let tail = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (s) => {
    const list = (tail + s).split('\n'); tail = list.pop();
    for (const l of list) safe('строка', () => { const j = JSON.parse(l); if (typeof j.MESSAGE !== 'string' || j.MESSAGE[0] !== '{') return; const o = JSON.parse(j.MESSAGE), t = j.__REALTIME_TIMESTAMP / 1e3; if (replay) old.push([o, t]); else heard(o, t, true); });
  });
  p.on('exit', () => setTimeout(listen, 3000));
}
listen();
setTimeout(() => { // прошлые сутки: сводим строки сервера с концами мазков по времени
  const e = all(ENDS, Date.now() - DAY).map((r) => ({ ...r, near: [] }));
  old.sort((a, b) => a[1] - b[1]);
  let k = 0;
  for (const [o, t] of old) { while (k < e.length && e[k].t < t + 1500) ends.push(e[k++]); settle(t); safe('прошлое', () => heard(o, t, false)); }
  ends.push(...e.slice(k));
  old.length = 0; replay = false;
}, Number(process.env.REPLAY_MS || 6000));

// ---------- лента: кто что рисует ----------
let seq = db.prepare('SELECT max(seq) s FROM chunks').get().s || 0;
const now_ = new Map();        // художник -> начатая строка ленты
const fresh = db.prepare('SELECT c.seq, c.stroke, c.time, c.pts, s.user, s.tool, s.paint, s.rgb, s.radius FROM chunks c JOIN strokes s ON s.id = c.stroke WHERE c.seq > ? ORDER BY c.seq LIMIT 5000');
const ends1 = new Map();       // мазок -> последняя точка
function follow() {
  for (const c of fresh.all(seq)) {
    seq = c.seq;
    if (!c.pts) { ends1.delete(c.stroke); if (!replay) ends.push({ t: c.time, u: c.user, r: c.radius / 8, near: [] }); continue; }
    let q = now_.get(c.user);
    if (!q) now_.set(c.user, q = { t0: c.time, t: c.time, ids: new Set(), tools: new Map(), colors: new Set(), m: 0, x: 0, y: 0, k: 0 });
    const v = unpackPts(c.pts);
    let p = ends1.get(c.stroke);
    for (let i = 0; i < v.length; i += 2) { if (p) q.m += Math.hypot(v[i] - p[0], v[i + 1] - p[1]) / 4096; p = [v[i], v[i + 1]]; q.x += v[i] / 8; q.y += v[i + 1] / 8; q.k++; }
    ends1.set(c.stroke, p);
    const n = toolOf(c);
    if (n !== 'Потёки' && !q.ids.has(c.stroke)) { q.ids.add(c.stroke); q.tools.set(n, (q.tools.get(n) || 0) + 1); q.colors.add(ball(c.rgb)); }
    q.t = c.time;
  }
  const now = Date.now();
  for (const [u, q] of now_) if (now - q.t > 45e3 || now - q.t0 > 3 * MIN) {
    now_.delete(u);
    if (!q.ids.size) continue;
    const x = Math.min(W, Math.max(0, q.x / q.k)), y = Math.min(H, Math.max(0, q.y / q.k)), k = known(u);
    log({ feed: 'paint', t: now, who: '№' + u, ...k, n: q.ids.size, tools: [...q.tools].sort((a, b) => b[1] - a[1]).map((a) => a[0]).join(', '), colors: [...q.colors].join(''), m: +q.m.toFixed(1), where: where(x, y),
      at: q.t, x: Math.round(x), y: Math.round(y) });
  }
  settle(now);
}
setInterval(() => safe('лента', follow), 2000);

// ---------- редкое: место на диске, сводка по дням ----------
const slow = { disk: {}, day: null, total: 0, tools: [], undone: 0, hid: 0, top: [] };
const size = (d) => { let n = 0; for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = d + '/' + e.name; try { n += e.isDirectory() ? size(f) : fs.statSync(f).size; } catch { /* файл только что убрали */ } } return n; };
function disk() {
  slow.disk = { 'Журнал мазков': fs.statSync(DATA + '/wall.db').size, 'Картинки стены': size(DATA + '/tiles'), 'Снимки': size(DATA + '/snap'), 'Таймлапс': size(OUT + '/history/data') + size(STATE) };
  const f = fs.statfsSync(OUT); slow.free = f.bavail * f.bsize;
}
function count() {
  slow.day = byDay(db, 1).list[0];
  slow.total = all('SELECT count(DISTINCT who) n FROM days')[0].n;
  slow.undone = all('SELECT count(*) n FROM strokes WHERE hidden > 0')[0].n;
  slow.hid = all("SELECT sum(strokes) n FROM actions WHERE undone IS NULL AND kind != 'reject'")[0].n || 0;
  slow.wait = all('SELECT count(DISTINCT stroke) n FROM reports WHERE status = 0')[0].n;
  const tools = new Map(), since = Date.now() - DAY, top = new Map();
  for (const r of all('SELECT tool, paint, count(*) n FROM strokes GROUP BY tool, paint')) tools.set(toolOf(r), (tools.get(toolOf(r)) || 0) + r.n);
  slow.tools = [...tools];
  for (const r of all('SELECT user u, tool, paint, count(*) n, max(time) t FROM strokes WHERE time > ? AND NOT (tool = 2 AND paint = 1) GROUP BY user, tool, paint', since)) {
    const q = top.get(r.u) || { u: r.u, n: 0, t: 0, best: 0, tool: '' };
    q.n += r.n; q.t = Math.max(q.t, r.t); if (r.n > q.best) { q.best = r.n; q.tool = toolOf(r); }
    top.set(r.u, q);
  }
  slow.top = [...top.values()].sort((a, b) => b.n - a.n).slice(0, 40);
  for (const [id, p] of people) if (!p.on && p.seen < since) people.delete(id);
  for (const l of [fps, loads]) while (l.length && l[0].t < since) l.shift();
}
setInterval(() => safe('сводка', count), 15e3); setInterval(() => safe('диск', disk), 5 * MIN);
safe('сводка', count); safe('диск', disk);

// ---------- вся стена одной картинкой ----------
const wasm = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(at('decode.wasm', '../build/web/decode.wasm')))).exports;
const ground = require('zlib').gunzipSync(fs.readFileSync(at('now_ground.gz'))); // бетон 1280x320 RGB, делает tools/now_ground.py
let drawn = '', drawing = false;
function picture() {
  const tiles = all('SELECT tile, v FROM tiles').map((r) => ({ v: r.v, k: r.tile % 2 ** 24 })).filter((t) => t.k >> 16 === 3), key = tiles.map((t) => t.v).join();
  if (drawing || key === drawn) return;
  const px = Buffer.from(ground);
  for (const t of tiles) {
    const x0 = (t.k & 255) * 256, y0 = (t.k >> 8 & 255) * 256, f = `${DATA}/tiles/1/3/${t.k & 255}_${t.k >> 8 & 255}_${t.v}_c.webp`;
    if (!fs.existsSync(f)) continue;
    const b = fs.readFileSync(f), i0 = wasm.in_ptr(b.length); new Uint8Array(wasm.memory.buffer, i0, b.length).set(b); // in_ptr может сменить memory.buffer
    const o = wasm.decode(); if (!o) continue;
    const q = new Uint8Array(wasm.memory.buffer, o, 264 * 264 * 4);
    for (let y = 0; y < 256 && y0 + y < 320; y++) for (let x = 0; x < 256; x++) { // цвет уже умножен на прозрачность, по краю плитки 4 точки соседей
      const i = ((y + 4) * 264 + x + 4) * 4, j = ((y0 + y) * 1280 + x0 + x) * 3, a = 1 - q[i + 3] / 255;
      for (let c = 0; c < 3; c++) px[j + c] = Math.min(255, q[i + c] + px[j + c] * a);
    }
  }
  drawing = true;
  const p = execFile('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1280x320', '-i', '-', '-frames:v', '1', '-quality', '85', '-f', 'webp', OUT + '/now.tmp'], (e) => { drawing = false; if (e) return log({ ev: 'metrics-error', what: 'картинка', e: String(e).slice(0, 300) }); fs.renameSync(OUT + '/now.tmp', OUT + '/now.webp'); drawn = key; });
  p.stdin.on('error', () => {}); p.stdin.end(px);
}
setInterval(() => safe('картинка', picture), MIN); setTimeout(() => safe('картинка', picture), 3000);

// ---------- /metrics ----------
const esc = (s) => String(s).replace(/[\\"\n]/g, (c) => (c === '\n' ? '\\n' : '\\' + c));
const part = (list, q) => { const a = list.map((s) => s.v).sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * q))]; };
const cg = (u, f) => { try { return fs.readFileSync(`/sys/fs/cgroup/system.slice/${u}.service/${f}`, 'utf8'); } catch { return ''; } };
async function metrics() {
  const out = [], put = (name, v, l = {}) => { if (v !== undefined && v !== null && !Number.isNaN(v)) out.push(`wall_${name}{${Object.entries(l).map(([k, s]) => `${k}="${esc(s)}"`).join(',')}} ${v}`); };
  const now = Date.now(), t0 = performance.now();
  let online = 0, up = 0;
  try { const r = await fetch(WALL + '/wall/health', { signal: AbortSignal.timeout(3000) }); online = parseInt((await r.text()).slice(3), 10) || 0; up = 1; put('health_ms', +(performance.now() - t0).toFixed(1)); } catch { /* не отвечает */ }
  put('up', up); put('online', online);
  const on = new Map();
  for (const p of people.values()) if (exact ? p.on : now - p.seen < 5 * MIN) { const k = JSON.stringify({ from: land(p.cc), os: OS[p.os] || '?' }); on.set(k, (on.get(k) || 0) + 1); }
  for (const [k, n] of on) put('online_from', n, JSON.parse(k));
  let painting = 0;
  for (const [u, q] of now_) if (now - q.t < 20e3) { painting++; put('painting', q.ids.size, { who: '№' + u, ...known(u), tool: [...q.tools.keys()].pop() || 'Ведро', colors: [...q.colors].join(''), where: where(q.x / q.k, q.y / q.k) }); }
  put('painting_now', painting);
  const d = slow.day || {};
  for (const [k, v] of Object.entries({ 'Пришли': d.came, 'Впервые': d.fresh, 'Рисовали': d.painted, 'Мазков': d.strokes, 'Минут рисования': Math.round(d.paint / MIN), 'Пик': d.peak, 'Жалоб': d.reports })) put('day', v, { what: k });
  put('people_total', slow.total); put('reports_waiting', slow.wait);
  put('hidden_total', Math.max(0, slow.undone - slow.hid), { by: 'Сам автор' }); put('hidden_total', slow.hid, { by: 'Модератор' });
  for (const [tool, n] of slow.tools) put('strokes_total', n, { tool });
  for (const q of slow.top) { const l = { who: '№' + q.u, ...known(q.u), tool: q.tool }; put('painter_strokes', q.n, l); put('painter_seen', Math.round((now - q.t) / 1e3), l); }
  const land24 = new Map();
  for (const p of people.values()) if (p.seen > now - DAY && p.os) { const k = JSON.stringify({ from: land(p.cc), os: OS[p.os] }); land24.set(k, (land24.get(k) || 0) + 1); }
  for (const [k, n] of land24) put('visits_24h', n, JSON.parse(k));
  for (const [os, name] of Object.entries(OS)) {
    const f = fps.filter((s) => s.os === os && s.t > now - 15 * MIN), g = loads.filter((s) => s.os === os);
    if (f.length) { put('fps', part(f, 0.5), { os: name, who: 'обычно' }); put('fps', part(f, 0.1), { os: name, who: 'у медленных' }); put('live_tiles', Math.max(...f.map((s) => s.live)), { os: name }); }
    if (g.length) { put('load_seconds', part(g, 0.5), { os: name, who: 'обычно' }); put('load_seconds', part(g, 0.9), { os: name, who: 'у медленных' }); }
  }
  put('tiles_total', sum.tiles); put('sent_mb_total', +sum.sentMb.toFixed(1)); put('paint_ms_total', sum.paintMs);
  const busy = last.t > now - 90e3; put('lag_ms', busy ? last.lag : 0); put('slowest_tile_ms', busy ? last.slow : 0);
  for (const [u, name] of [['wall-server', 'Сервер стены'], ['wall-history', 'Таймлапс'], ['wall-metrics', 'Показатели']]) {
    put('mem_bytes', cg(u, 'memory.stat').match(/^anon (\d+)/m)?.[1], { part: name });
    const c = cg(u, 'cpu.stat').match(/^usage_usec (\d+)/m)?.[1]; if (c) put('cpu_seconds_total', c / 1e6, { part: name });
  }
  for (const [what, n] of Object.entries(slow.disk)) put('disk_bytes', n, { what });
  put('disk_free_bytes', slow.free);
  try { put('history_age_seconds', Math.round((now - fs.statSync(OUT + '/history/data/index.json').mtimeMs) / 1e3)); } catch { /* таймлапса нет */ }
  return out.join('\n') + '\n';
}
http.createServer((req, res) => {
  if (req.url !== '/metrics') { res.writeHead(404); return res.end(); }
  metrics().then((t) => { res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8' }); res.end(t); }, (e) => { log({ ev: 'metrics-error', e: String(e.stack || e) }); res.writeHead(500); res.end(); });
}).listen(Number(process.env.PORT || 8098), process.env.HOST || '172.17.0.1');
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => process.exit(0));

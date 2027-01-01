'use strict';
/* Таймлапс стены. Картинки уже готовы: их пишет server/history.js, формат описан в history/src/main.rs.
 * Здесь показ: у каждой видимой плитки своя дорожка «полный кадр и кусочки поверх», точка воспроизведения идёт вперёд,
 * только когда все видимые плитки до неё дошли. */
(() => {
const W = 10240, H = 2560, N = 512, LODS = 4, RATE = 30; // RATE: шагов в секунду на скорости 1
const $ = (id) => document.getElementById(id);
const saved = (() => { try { return localStorage.getItem('wall.lang'); } catch { return null; } })();
const ru = saved ? saved === 'ru' : /^(ru|uk|be|kk)/.test(navigator.language || '');
const X = ru ? {
  title: 'Стена Леннона: таймлапс', home: 'Рисовать', follow: 'За кистью', followL: 'Следить за кистью', share: 'Ссылка на этот момент', again: 'Ещё раз', load: 'Загружаю историю', wait: 'Догружаю',
  fail: 'Не получилось загрузить историю', empty: 'На стене ещё никто не рисовал', zero: 'До первого гостя', play: 'Пуск', pause: 'Пауза', restart: 'Сначала', speed: 'Скорость',
  in: 'Ближе', out: 'Дальше', all: 'Вся стена', line: 'Перемотка', copied: 'Ссылка скопирована', strokes: 'мазков', r0: 'Всё время', r1: 'Сутки', r2: 'Час', view: 'Стена', on: 'Включить звук', off: 'Выключить звук',
} : {
  title: 'Lennon Wall timelapse', home: 'Paint', follow: 'Follow the brush', followL: 'Follow the brush', share: 'Link to this moment', again: 'Try again', load: 'Loading the history', wait: 'Loading',
  fail: 'Could not load the history', empty: 'Nobody has painted here yet', zero: 'Before the first visitor', play: 'Play', pause: 'Pause', restart: 'Start over', speed: 'Speed',
  in: 'Zoom in', out: 'Zoom out', all: 'Whole wall', line: 'Timeline', copied: 'Link copied', strokes: 'strokes', r0: 'All time', r1: 'Last day', r2: 'Last hour', view: 'Wall', on: 'Turn sound on', off: 'Turn sound off',
};
document.documentElement.lang = ru ? 'ru' : 'en';
document.title = X.title;
document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = X[e.dataset.t]; });
for (const [id, t] of [['in', 'in'], ['out', 'out'], ['all', 'all'], ['follow', 'followL'], ['share', 'share'], ['line', 'line'], ['view', 'view']]) { $(id).setAttribute('aria-label', X[t]); if (id !== 'view' && id !== 'line') $(id).title = X[t]; }

const phone = Math.min(screen.width, screen.height) < 600;
const cv = $('view'), g = cv.getContext('2d', { alpha: false });
let ix = null, times = [], tracks = [], last = 0; // tracks[l][y * nx + x] = [[имя, первый шаг, последний, байт], ...]
let pos = 0, playing = false, speed = 1, from = 0, dirty = true;
const tilesX = (l) => Math.ceil((W >> l) / N), tilesY = (l) => Math.ceil((H >> l) / N);

// ---- файлы ----
const files = new Map(); // имя -> {p, items, used, size}
let held = 0, stamp = 0;
const ROOM = phone ? 50e6 : 160e6;
function file(f) {
  let q = files.get(f[0]);
  if (q) { q.used = ++stamp; return q; }
  q = { items: null, used: ++stamp, size: f[3], failed: 0 };
  files.set(f[0], q); held += q.size;
  get(f[0], 0).then((b) => {
    const d = new DataView(b), n = d.getUint32(0, true); let o = 4, at = 4 + n * 16; const items = [];
    for (let i = 0; i < n; i++, o += 16) { const s = d.getUint32(o + 12, true); items.push([d.getUint32(o, true), d.getUint16(o + 4, true), d.getUint16(o + 6, true), d.getUint16(o + 8, true), d.getUint16(o + 10, true), new Blob([new Uint8Array(b, at, s)], { type: 'image/webp' })]); at += s; }
    q.items = items;
  }).catch((e) => { files.delete(f[0]); held -= q.size; if (e.gone) renew(); else setTimeout(() => { dirty = true; }, 1500); });
  if (held > ROOM) for (const [k, v] of [...files].sort((a, b) => a[1].used - b[1].used)) { if (held < ROOM * 0.8) break; if (v.items && stamp - v.used > 400) { files.delete(k); held -= v.size; } }
  return q;
}
async function get(name, n) {
  try {
    const r = await fetch(`data/${name}.bin`);
    if (r.status === 404) throw Object.assign(new Error('404'), { gone: true });
    if (!r.ok) throw new Error(r.status);
    return await r.arrayBuffer();
  } catch (e) {
    if (e.gone || n >= 4) throw e;
    await new Promise((ok) => setTimeout(ok, 400 * 2 ** n));
    return get(name, n + 1);
  }
}

// ---- плитка ----
class Run { // проигрывание одного файла
  constructor(t, k) { this.t = t; this.k = k; this.f = tracks[t.l][t.i][k]; this.q = file(this.f); this.n = 0; this.pics = new Map(); this.step = -1; }
  /** Расшифровать кусочки до шага to */
  prepare(to) {
    if (!this.q.items) { if (files.get(this.f[0]) !== this.q) this.q = file(this.f); else this.q.used = ++stamp; return; }
    const it = this.q.items;
    for (let i = this.n, c = 0; i < it.length && it[i][0] <= to && c < 64; i++, c++) {
      if (this.pics.has(i)) continue;
      this.pics.set(i, null);
      createImageBitmap(it[i][5]).then((b) => { if (this.dead || i < this.n) b.close(); else this.pics.set(i, b); }, () => { this.pics.delete(i); });
    }
  }
  ready(s) {
    const it = this.q.items;
    if (!it) return false;
    for (let i = this.n; i < it.length && it[i][0] <= s; i++) if (!this.pics.get(i)) return false;
    return true;
  }
  draw(s) {
    const it = this.q.items, c = this.t.g;
    for (; this.n < it.length && it[this.n][0] <= s; this.n++) {
      const b = this.pics.get(this.n), p = it[this.n];
      c.drawImage(b, p[1], p[2]); b.close(); this.pics.delete(this.n); dirty = true;
    }
    this.step = s;
  }
  drop() { this.dead = true; for (const b of this.pics.values()) if (b) b.close(); this.pics.clear(); }
}
class Tile {
  constructor(l, x, y) {
    this.l = l; this.x = x; this.y = y; this.i = y * tilesX(l) + x;
    this.c = document.createElement('canvas');
    this.c.width = Math.min(N, (W >> l) - x * N); this.c.height = Math.min(N, (H >> l) - y * N);
    this.g = this.c.getContext('2d', { alpha: false });
    this.cur = this.next = null;
  }
  at(s) { const f = tracks[this.l][this.i]; let a = 0, b = f.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (f[m][1] <= s) a = m; else b = m - 1; } return a; }
  /** Какой Run приведёт к шагу s */
  pick(s, ahead) {
    const k = this.at(s);
    if (this.cur && this.cur.k === k && this.cur.step <= s) { this.cur.prepare(s + ahead); this.soon(k, s, ahead); return this.cur; }
    if (!this.next || this.next.k !== k) { this.next?.drop(); this.next = new Run(this, k); }
    this.next.prepare(s + ahead);
    return this.next;
  }
  soon(k, s, ahead) {
    const f = tracks[this.l][this.i][k + 1];
    if (f && f[1] <= s + ahead * 2) {
      if (!this.next || this.next.k !== k + 1) { this.next?.drop(); this.next = new Run(this, k + 1); }
      this.next.prepare(s + ahead);
    } else if (this.next) { this.next.drop(); this.next = null; }
  }
  ready(s, ahead) { return this.pick(s, ahead).ready(s); }
  go(s) {
    const r = this.pick(s, 0);
    if (!r.ready(s)) return false;
    r.draw(s);
    if (r === this.next) { this.cur?.drop(); this.cur = r; this.next = null; }
    this.step = s;
    return true;
  }
  drop() { this.cur?.drop(); this.next?.drop(); this.c.width = this.c.height = 0; }
}
const tiles = new Map();
function tile(l, x, y) { const k = l * 1e6 + y * 1e3 + x; let t = tiles.get(k); if (!t) tiles.set(k, t = new Tile(l, x, y)); t.used = frameNo; return t; }

// ---- камера: cx, cy точка стены в центре, z экранных точек на пиксель стены ----
let vw = 0, vh = 0, dpr = 1, cx = W / 2, cy = H / 2, z = 0.1, follow = false, frameNo = 0, shownLod = -1;
const fit = () => Math.min(vw / W, vh / H * 0.94), fill = () => vh * 0.86 / H;
const top = () => 2.5 * dpr;
function hold() {
  z = Math.min(Math.max(z, fit()), top());
  const w = vw / 2 / z, h = vh / 2 / z;
  cx = w * 2 >= W ? W / 2 : Math.min(Math.max(cx, w - 60), W - w + 60);
  cy = h * 2 >= H ? H / 2 : Math.min(Math.max(cy, h - 60), H - h + 60);
  dirty = true;
}
function resize() {
  const r = $('stage').getBoundingClientRect(), d = Math.min(window.devicePixelRatio || 1, phone ? 2 : 3), first = !vw, k = d / dpr;
  const whole = !first && z <= fit() * 1.01;
  dpr = d; vw = Math.max(1, Math.round(r.width * d)); vh = Math.max(1, Math.round(r.height * d));
  cv.width = vw; cv.height = vh;
  if (!first) z = whole ? fit() : z * k;
  hold(); strip();
}
function zoomAt(k, x = vw / 2, y = vh / 2) {
  const px = cx + (x - vw / 2) / z, py = cy + (y - vh / 2) / z;
  z = Math.min(Math.max(z * k, fit()), top());
  cx = px - (x - vw / 2) / z; cy = py - (y - vh / 2) / z; hold();
}
const lodNow = () => Math.min(LODS - 1, Math.max(0, Math.floor(-Math.log2(z) + 0.05)));
function seen(l, x0 = cx - vw / 2 / z, y0 = cy - vh / 2 / z, x1 = cx + vw / 2 / z, y1 = cy + vh / 2 / z) {
  const s = N << l, out = [];
  for (let y = Math.max(0, Math.floor(y0 / s)); y < tilesY(l) && y * s < y1; y++) for (let x = Math.max(0, Math.floor(x0 / s)); x < tilesX(l) && x * s < x1; x++) out.push(tile(l, x, y));
  return out;
}

// ---- кадр ----
let prev = 0, slow = 0, opened = false, drew = -1;
const heads = (s) => { const h = ix.heads[s] || [], out = []; for (let i = 0; i < h.length; i += 4) out.push({ x: h[i], y: h[i + 1], c: '#' + h[i + 2].toString(16).padStart(6, '0'), r: h[i + 3], v: ix.tools?.[s]?.[i / 4] ?? -1 }); return out; };
let focus = null, lost = 0;
function track(s, dt) { // камера за кистью: держимся одного художника, пока он рисует
  if (s !== track.s) {
    track.s = s;
    const h = heads(s), d = (q) => Math.hypot(q.x - focus.x, q.y - focus.y);
    if (h.length) {
      const near = focus && h.reduce((a, b) => (d(b) < d(a) ? b : a));
      if (!focus || d(near) < 900) { focus = near || h[0]; lost = 0; } else if (++lost > 12) { focus = near; lost = 0; }
    }
  }
  if (!focus) return;
  const w = vw / z, hh = vh / z, k = 1 - Math.exp(-dt / 450), ex = focus.x - cx, ey = focus.y - cy, zx = w * 0.16, zy = hh * 0.16; // в середине кадра камера стоит
  const mx = Math.sign(ex) * Math.max(0, Math.abs(ex) - zx), my = Math.sign(ey) * Math.max(0, Math.abs(ey) - zy);
  if (Math.abs(mx) + Math.abs(my) > 0.5) { cx += mx * k; cy += my * k; hold(); }
}
function frame(now) {
  requestAnimationFrame(frame);
  if (!ix) return;
  const dt = Math.min(100, now - prev); prev = now; frameNo++;
  if (follow && (playing || scrub)) track(Math.floor(pos), dt);
  const l = lodNow(), ahead = playing ? Math.min(600, Math.max(45, speed * RATE * 2)) : 2, want = seen(l), base = l < LODS - 1 ? seen(LODS - 1, 0, 0, W, H) : []; // мелкая картинка всей стены всегда под рукой
  const goal = playing ? Math.min(last, pos + dt / 1000 * RATE * speed) : pos, s = Math.floor(goal);
  let n = 0; for (const t of want) if (t.ready(s, ahead)) n++;
  let under = 0; for (const t of base) if (t.ready(s, ahead)) under++;
  const ok = n === want.length && (opened || under === base.length);
  if (follow && playing) for (const q of [...heads(Math.min(last, s + 40)), ...heads(Math.min(last, s + 80))]) { const w = vw / z * 0.4, h = vh / z * 0.4; for (const t of seen(l, q.x - w, q.y - h, q.x + w, q.y + h)) t.ready(s, 0); }
  if (ok) {
    for (const t of want) if (t.step !== s || t.cur?.step !== s) t.go(s);
    if (shownLod !== l) { shownLod = l; dirty = true; }
    pos = goal; slow = 0;
    if (!opened) { opened = true; $('first').style.opacity = 0; setTimeout(() => { $('first').hidden = true; }, 350); }
    if (playing) noise(s);
    if (playing && pos >= last) setPlay(false);
  } else {
    slow += dt;
    for (const t of want) if (!t.cur || !playing) t.go(s); // при перемотке и наезде каждая плитка показывается, как только готова
    if (!opened) $('prog').style.setProperty('--p', (0.15 + 0.85 * n / want.length).toFixed(3));
  }
  for (const t of base) t.go(s);
  let old = [];
  if (!ok && shownLod >= 0 && shownLod !== l) { old = seen(shownLod).filter((t) => t.cur); for (const t of old) t.go(s); } // прежний масштаб остаётся, пока новый не готов
  const w = $('wait'), busy = opened && slow > 450;
  if (w.hidden === busy) { w.hidden = !busy; w.textContent = X.wait; }
  if (note) { w.hidden = false; w.textContent = note; }
  if (dirty || (playing && drew !== s)) { paint(l, [base, old, want], s); dirty = false; drew = s; }
  label(s);
  if (frameNo % 60 === 0) for (const [k, t] of tiles) if (frameNo - t.used > 180) { t.drop(); tiles.delete(k); }
}
function paint(l, layers, s) {
  const X0 = vw / 2 - cx * z, Y0 = vh / 2 - cy * z;
  const bg = g.createRadialGradient(vw / 2, vh * 0.45, 0, vw / 2, vh * 0.45, Math.max(vw, vh) * 0.7); bg.addColorStop(0, '#4a3a2e'); bg.addColorStop(1, '#17100b');
  g.fillStyle = bg; g.fillRect(0, 0, vw, vh);
  g.fillStyle = '#0006'; g.fillRect(X0 - 2 * dpr, Y0 + 4 * dpr, W * z + 4 * dpr, H * z + 4 * dpr);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  const full = layers[2].every((t) => t.cur);
  for (const list of full ? [layers[2]] : layers) for (const t of list) {
    if (!t.cur) continue;
    const q = N << t.l, a = Math.round(X0 + t.x * q * z), b = Math.round(Y0 + t.y * q * z), c = Math.round(X0 + (t.x * q + (t.c.width << t.l)) * z), d = Math.round(Y0 + (t.y * q + (t.c.height << t.l)) * z);
    g.drawImage(t.c, a, b, c - a, d - b);
  }
  if (!playing) return;
  // где сейчас рисуют
  for (const q of heads(s)) {
    if (q.v === 8) continue; // потёк
    const x = X0 + q.x * z, y = Y0 + q.y * z, r = Math.max(q.r * z, 5 * dpr);
    g.beginPath(); g.arc(x, y, r + 3 * dpr, 0, 7); g.lineWidth = 4.5 * dpr; g.strokeStyle = '#000a'; g.stroke(); g.lineWidth = 2.5 * dpr; g.strokeStyle = q.c === '#000000' ? '#fff' : q.c; g.stroke();
  }
}

// ---- звук: те же записи, что в игре. Своим голосом звучит каждый инструмент, громче тот, кто ближе к середине кадра ----
const SND = window.wallSound, VOICE = ['spray', 'brush', 'marker', 'chalk', 'roller', 'splash', 'palm', 'spray'], hit = {};
function noise(s) {
  if (!SND) return;
  const w = vw / z, h = vh / z, calm = Math.min(1, 2600 / w + 0.3) / Math.sqrt(Math.max(1, speed)), best = new Map();
  SND.away(Math.min(1, w / 9000));
  for (const q of heads(s)) {
    if (q.v < 0 || q.v > 7) continue;
    const dx = (q.x - cx) / w * 2, dy = (q.y - cy) / h * 2, vol = Math.min(1, Math.max(0, 1.6 - Math.hypot(Math.max(0, Math.abs(dx) - 0.5), Math.max(0, Math.abs(dy) - 0.5)) * 1.2)) * calm;
    if (vol > 0.02 && vol > (best.get(q.v)?.vol || 0)) best.set(q.v, { vol, side: Math.min(0.8, Math.max(-0.8, dx * 0.7)), r: q.r });
  }
  for (const [v, q] of best) {
    const big = Math.min(1, q.r / (v === 4 ? 160 : v === 0 ? 110 : v === 5 ? 256 : 70));
    if (v === 5 || v === 6) { // ведро и ладонь: один удар на мазок, не чаще десяти в секунду
      if (s === noise.s || performance.now() - (hit[v] || 0) < 100) continue;
      hit[v] = performance.now(); SND.once(VOICE[v], q.vol * 0.8, v === 5 ? 1.35 - 0.5 * big : 1, q.side);
    } else SND.hold(`${VOICE[v]}@${v}`, q.vol * (v === 7 ? 0.35 : 0.5 + 0.2 * big), (v === 7 ? 1.4 : 1.12) - 0.22 * big, q.side);
  }
  noise.s = s;
}
const LOUD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16.500 9q2 3 0 6M19 6q4 6 0 12"/></svg>', MUTE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM17 9.500l5 5M22 9.500l-5 5"/></svg>';
const heard = () => SND.isOn() && SND.stat().state === 'running';
let face = '';
function soundFace() { // браузер не даёт звуку начаться до первого касания: до него кнопка жёлтая
  const on = heard(), ask = SND.isOn() && !on, f = `${on}${ask}`;
  if (f === face) return; face = f;
  const b = $('sound'); b.innerHTML = (on ? LOUD : MUTE) + (ask ? `<span class="t">${X.on}</span>` : ''); b.classList.toggle('ask', ask); b.setAttribute('aria-label', on ? X.off : X.on); b.title = on ? X.off : X.on;
}
if (SND) {
  let was = false;
  $('sound').addEventListener('pointerdown', () => { was = !$('sound').classList.contains('ask'); });
  $('sound').onclick = (e) => { if (was || (!e.detail && heard())) SND.set(!SND.isOn()); was = false; soundFace(); }; // первое касание уже включило звук само
  soundFace(); setInterval(soundFace, 250); SND.wake();
} else $('sound').hidden = true;

// ---- время ----
const clock = new Intl.DateTimeFormat(ru ? 'ru' : 'en', { hour: '2-digit', minute: '2-digit', hour12: false }), day = new Intl.DateTimeFormat(ru ? 'ru' : 'en', { day: 'numeric', month: 'long' });
const mmss = (q) => `${Math.floor(q / 60)}:${String(Math.floor(q % 60)).padStart(2, '0')}`;
let said = '';
function label(s) {
  const t = s ? `${day.format(times[s])}, ${clock.format(times[s])}` : X.zero, rest = `${mmss((s - from) / RATE / speed)} / ${mmss((last - from) / RATE / speed)}`;
  if (said !== t + rest) {
    said = t + rest; const w = $('when'); w.children[0].textContent = t; w.children[1].textContent = rest;
    $('line').setAttribute('aria-valuenow', s); $('line').setAttribute('aria-valuetext', t);
  }
  if (strip.at !== s) strip.show(s);
}

// ---- полоса: сколько и каким цветом красили ----
let art = null;
function strip() {
  const c = $('line').firstElementChild, w = c.width = Math.max(1, Math.round(c.clientWidth * dpr)), h = c.height = Math.max(1, Math.round(c.clientHeight * dpr));
  if (!ix) return;
  art = document.createElement('canvas'); art.width = w; art.height = h;
  const q = art.getContext('2d'), foot = Math.round(17 * dpr), bar = h - foot, n = Math.max(1, last - from), col = Math.max(1, Math.round(2 * dpr)), cols = Math.ceil(w / col), rows = Array.from({ length: cols }, () => new Map());
  q.fillStyle = '#0006'; q.beginPath(); q.roundRect(0, 0, w, bar, 6 * dpr); q.fill(); q.save(); q.clip();
  for (let s = from; s <= last; s++) { const m = rows[Math.min(cols - 1, Math.floor((s - from) / n * cols))], k = ix.heads[s] || []; for (let i = 0; i < k.length; i += 4) m.set(k[i + 2], (m.get(k[i + 2]) || 0) + 8 + k[i + 3]); }
  const sum = rows.map((m) => [...m.values()].reduce((a, b) => a + b, 0)), big = [...sum].sort((a, b) => a - b)[Math.floor(cols * 0.97)] || 1;
  rows.forEach((m, i) => { const tall = Math.min(1, Math.sqrt(sum[i] / big)) * (bar - 6 * dpr); let y = bar; for (const [c, v] of [...m].sort((a, b) => a[0] - b[0])) { const d = tall * v / sum[i]; q.fillStyle = '#' + c.toString(16).padStart(6, '0'); q.fillRect(i * col, y - d, col - (col > 2 ? 1 : 0), d + 0.5); y -= d; } });
  q.restore();
  // перерывы и время после них
  q.font = `600 ${11 * dpr}px system-ui, sans-serif`; q.textBaseline = 'bottom'; let free = 0;
  const put = (s, t) => { const x = (s - from) / n * w, tw = q.measureText(t).width; if (x < free || x + tw > w) return; q.fillStyle = '#fff6e6b0'; q.fillText(t, x, h); free = x + tw + 14 * dpr; };
  let d0 = ''; const mark = (s) => { const d = day.format(times[s]), t = d === d0 ? clock.format(times[s]) : `${d}, ${clock.format(times[s])}`; d0 = d; return t; };
  for (let s = Math.max(1, from); s <= last; s++) if (s === Math.max(1, from) || times[s] - times[s - 1] > 15 * 60e3) { q.fillStyle = '#fff6e650'; q.fillRect(Math.round((s - from) / n * w), 0, Math.max(1, dpr), bar); if ((s - from) / n * w >= free) put(s, mark(s)); }
  strip.at = -1;
}
strip.show = (s) => {
  if (!art) return;
  strip.at = s;
  const c = $('line').firstElementChild, q = c.getContext('2d'), w = c.width, h = c.height - Math.round(17 * dpr), x = (s - from) / Math.max(1, last - from) * w;
  q.clearRect(0, 0, w, c.height); q.globalAlpha = 0.38; q.drawImage(art, 0, 0); q.globalAlpha = 1;
  if (x >= 1) q.drawImage(art, 0, 0, x, h, 0, 0, x, h);
  q.drawImage(art, 0, h, w, c.height - h, 0, h, w, c.height - h);
  q.fillStyle = '#000a'; q.fillRect(Math.min(Math.max(x - 2.5 * dpr, 0), w - 5 * dpr), 0, 5 * dpr, h); q.fillStyle = '#ffd21f'; q.fillRect(Math.min(Math.max(x - 1.5 * dpr, dpr), w - 4 * dpr), 0, 3 * dpr, h);
};

// ---- управление ----
const ICON = { play: '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>', restart: '<svg viewBox="0 0 24 24"><path d="M12 5V1L6 6l6 5V7.500a5.500 5.500 0 1 1-5.500 5.500H4a8 8 0 1 0 8-8z"/></svg>' };
function setPlay(on) { playing = on; dirty = true; const k = on ? 'pause' : pos >= last ? 'restart' : 'play'; $('play').innerHTML = ICON[k]; $('play').setAttribute('aria-label', X[k]); $('play').title = X[k]; }
function toggle() { if (!playing && pos >= last) seek(from); setPlay(!playing); }
function seek(s) { pos = Math.min(last, Math.max(from, s)); focus = null; dirty = true; if (!playing) setPlay(false); }
const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];
function setSpeed(v) { speed = v; $('speed').textContent = (v === 0.25 ? '¼' : v === 0.5 ? '½' : v) + '×'; $('speed').setAttribute('aria-label', `${X.speed} ${v}`); $('speed').title = X.speed; }
function setFollow(on) { follow = on; focus = null; $('follow').setAttribute('aria-pressed', on); if (on && z < fill() * 0.9) { z = Math.max(fill(), fit() * 2.2); hold(); } }
$('play').onclick = toggle;
$('speed').onclick = () => setSpeed(SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]);
$('follow').onclick = () => setFollow(!follow);
$('in').onclick = () => zoomAt(1.6); $('out').onclick = () => zoomAt(1 / 1.6);
$('all').onclick = () => { setFollow(false); z = fit(); cx = W / 2; cy = H / 2; hold(); };
let note = '', noteT = 0;
function tell(t) { note = t; clearTimeout(noteT); noteT = setTimeout(() => { note = ''; }, 1800); }
$('share').onclick = async () => {
  const url = `${location.origin}${location.pathname}?t=${Math.floor(pos) ? times[Math.floor(pos)] : 0}&x=${Math.round(cx)}&y=${Math.round(cy)}&w=${Math.round(vw / z)}`;
  try { if (phone && navigator.share) await navigator.share({ title: X.title, url }); else { await navigator.clipboard.writeText(url); tell(X.copied); } } catch (e) { if (e.name !== 'AbortError') prompt(X.share, url); }
};
// полоса
let scrub = false, was = false;
const line = $('line'), toStep = (e) => { const r = line.getBoundingClientRect(); return Math.round(from + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * (last - from)); };
line.onpointerdown = (e) => { if (!ix) return; line.setPointerCapture(e.pointerId); scrub = true; was = playing; setPlay(false); seek(toStep(e)); };
line.onpointermove = (e) => { if (scrub) seek(toStep(e)); };
line.onpointerup = line.onpointercancel = () => { if (!scrub) return; scrub = false; if (was && pos < last) setPlay(true); };
// стена: один палец двигает, два приближают
const fingers = new Map();
cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.offsetX * dpr, e.offsetY * dpr]); cv.classList.add('drag'); };
cv.onpointermove = (e) => {
  const p = fingers.get(e.pointerId); if (!p) return;
  const q = [e.offsetX * dpr, e.offsetY * dpr], other = [...fingers].find(([k]) => k !== e.pointerId)?.[1];
  if (fingers.size === 1) { if (follow && Math.hypot(q[0] - p[0], q[1] - p[1]) < 3 * dpr) return; if (follow) setFollow(false); cx -= (q[0] - p[0]) / z; cy -= (q[1] - p[1]) / z; hold(); } else if (fingers.size === 2) {
    const d0 = Math.hypot(p[0] - other[0], p[1] - other[1]), d1 = Math.hypot(q[0] - other[0], q[1] - other[1]), mx = (q[0] + other[0]) / 2, my = (q[1] + other[1]) / 2;
    cx -= (q[0] - p[0]) / 2 / z; cy -= (q[1] - p[1]) / 2 / z; zoomAt(d1 / Math.max(d0, 1), mx, my);
  }
  fingers.set(e.pointerId, q);
};
cv.onpointerup = cv.onpointercancel = (e) => { fingers.delete(e.pointerId); if (!fingers.size) cv.classList.remove('drag'); };
cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 30 : 1) * (e.ctrlKey ? 0.01 : 0.0016)), e.offsetX * dpr, e.offsetY * dpr); }, { passive: false });
for (const k of ['gesturestart', 'gesturechange']) document.addEventListener(k, (e) => e.preventDefault()); // Safari
addEventListener('keydown', (e) => {
  if (!ix || e.ctrlKey || e.metaKey || e.altKey) return;
  const on = document.activeElement?.tagName === 'BUTTON' || document.activeElement?.tagName === 'A';
  if (e.key === ' ') { if (on) return; toggle(); } else if (e.key === 'ArrowRight') seek(pos + (e.shiftKey ? 1 : RATE * 5)); else if (e.key === 'ArrowLeft') seek(pos - (e.shiftKey ? 1 : RATE * 5)); else if (e.key === 'Home') seek(from); else if (e.key === 'End') seek(last); else if (e.key === '+' || e.key === '=') zoomAt(1.6); else if (e.key === '-') zoomAt(1 / 1.6); else return;
  e.preventDefault();
});

// ---- список ----
async function index() {
  const r = await fetch('data/index.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error(r.status);
  const d = await r.json(), t = []; let at = d.start;
  d.dt.forEach((v, i) => { at += v * 100; t[i] = at; });
  const tr = Array.from({ length: LODS }, (_, l) => Array.from({ length: tilesX(l) * tilesY(l) }, () => []));
  for (const f of d.files) tr[f[0]][f[2] * tilesX(f[0]) + f[1]].push([f[3], f[4], f[5], f[6]]);
  for (const row of tr) for (const f of row) f.sort((a, b) => a[1] - b[1]);
  times = t; tracks = tr; last = t.length - 1; ix = d;
}
let renewing = false;
async function renew() { // список обновился на сервере, старые файлы убраны
  if (renewing) return; renewing = true;
  try { const t = times[Math.floor(pos)]; await index(); for (const q of tiles.values()) q.drop(); tiles.clear(); pos = Math.max(0, times.findIndex((v) => v >= t)); strip(); dirty = true; } catch { /* попробуем со следующим файлом */ }
  setTimeout(() => { renewing = false; }, 5000);
}
function range(ms) { from = ms ? Math.max(0, times.findIndex((t) => t >= times[last] - ms) - 1) : 0; for (const b of $('ranges').children) b.setAttribute('aria-pressed', +b.dataset.ms === ms); $('line').setAttribute('aria-valuemin', from); $('line').setAttribute('aria-valuemax', last); strip(); seek(from); }
async function start() {
  $('again').hidden = true; $('prog').hidden = false; $('firstText').textContent = X.load;
  try { await index(); } catch { $('firstText').textContent = X.fail; $('again').hidden = false; $('prog').hidden = true; return; }
  if (last < 1) { ix = null; $('firstText').textContent = X.empty; $('prog').hidden = true; return; }
  $('prog').style.setProperty('--p', 0.15);
  for (const [t, ms] of [[X.r0, 0], [X.r1, 864e5], [X.r2, 36e5]]) { const b = document.createElement('button'); b.textContent = t; b.dataset.ms = ms; b.onclick = () => { range(ms); setPlay(true); }; $('ranges').append(b); }
  $('ranges').hidden = times[last] - times[1] < 2 * 864e5; // пока истории мало, выбирать нечего
  setSpeed(1); resize();
  z = fit(); hold();
  const q = new URLSearchParams(location.search);
  range(0);
  if (q.has('t')) { const t = +q.get('t'); seek(t ? Math.max(0, times.findIndex((v) => v >= t)) : 0); if (+q.get('w') > 0) { z = vw / +q.get('w'); cx = +q.get('x') || cx; cy = +q.get('y') || cy; hold(); } setPlay(false); } else { if (vh > vw) { setFollow(true); const h = heads(1)[0]; if (h) { cx = h.x; cy = h.y; hold(); } } setPlay(true); }
}
$('again').onclick = start;
new ResizeObserver(resize).observe($('stage'));
document.addEventListener('visibilitychange', () => { prev = performance.now(); });
requestAnimationFrame(frame);
start();
window.wallHistory = { state: () => ({ pos, last, playing, lod: shownLod, opened, slow, tiles: tiles.size, held, z, cx, cy, follow }), seek, play: setPlay, zoomAt };
})();

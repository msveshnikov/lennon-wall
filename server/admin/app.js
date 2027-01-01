'use strict';
// Страница модератора. Стена собирается из тех же плиток, что и в игре, поверх неё подсветка мазков выбранного автора.
const $ = (id) => document.getElementById(id);
const REASONS = ['Оскорбление или ненависть', 'Непристойность', 'Реклама или спам', 'Испортили чужую работу', 'Другое'];
const TOOLS = ['Баллончик', 'Кисть', 'Маркер', 'Мел', 'Валик', 'Ведро', 'Ладонь'];
const T = 256, SIZE = 264, NX = [40, 20, 10, 5, 3, 2, 1], NY = [10, 5, 3, 2, 1, 1, 1], W = NX[0] * T, H = NY[0] * T;
const css = (rgb) => '#' + rgb.toString(16).padStart(6, '0');
const when = (t) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const word = (n, a, b, c) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c}`;
const strokes = (n) => word(n, 'мазок', 'мазка', 'мазков');
/** Элемент: h('p', { class: 'x', onclick }, ...дети) */
function h(tag, o = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(o)) if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (v === true) e.setAttribute(k, ''); else if (v !== false && v != null) e.setAttribute(k, v);
  e.append(...kids.flat().filter((k) => k !== null && k !== false));
  return e;
}
const dot = (rgb) => { const d = h('span', { class: 'dot' }); d.style.background = css(rgb); return d; };

async function api(path, body) {
  const r = await fetch('/wall/admin' + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Wall-Admin': '1' }, body: JSON.stringify(body) } : {});
  const j = await r.json().catch(() => ({ error: 'Сервер не ответил' }));
  if (r.status === 401 && path !== '/login') { show(false); throw new Error('вход'); }
  if (!r.ok) throw new Error(j.error || 'Ошибка');
  return j;
}

// ---------- стена ----------
let table = null, base = null; // версии плиток по уровням; начальный рисунок
class Wall {
  constructor(canvas, onload) {
    this.c = canvas; this.onload = onload; this.tex = new Map(); this.last = new Map(); this.use = 0;
    const gl = this.gl = canvas.getContext('webgl', { alpha: false, antialias: false }), sh = (t, s) => { const q = gl.createShader(t); gl.shaderSource(q, s); gl.compileShader(q); return q; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 p; uniform vec4 r, u; varying vec2 v; void main() { v = u.xy + p * u.zw; gl_Position = vec4(r.xy + p * r.zw, 0., 1.); }'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float; uniform sampler2D t; varying vec2 v; void main() { gl_FragColor = texture2D(t, v); }')); // цвет в плитке уже умножен на плотность
    gl.linkProgram(p); gl.useProgram(p);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'p'); gl.vertexAttribPointer(gl.getAttribLocation(p, 'p'), 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.r = gl.getUniformLocation(p, 'r'); this.u = gl.getUniformLocation(p, 'u');
  }
  get(l, x, y) { // 'empty', текстура или null, пока грузится
    const v = table[l][y * NX[l] + x], k = `${l}/${x}_${y}`, id = `${k}_${v}`;
    if (!v && !base.have[l].has(`${x}_${y}`)) return 'empty';
    let t = this.tex.get(id);
    if (!t) {
      t = { tex: null, used: 0 }; this.tex.set(id, t);
      fetch(v ? `/wall/tiles/1/${id}_c.webp` : `/wall/base/${k}_c.webp?v=${base.v}`).then((r) => { if (!r.ok) throw r.status; return r.blob(); })
        .then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })).then((b) => {
          const gl = this.gl; t.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t.tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, b);
          for (const [a, q] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, a, q);
          this.last.set(k, t);
        }).catch(() => setTimeout(() => this.tex.delete(id), 3000)).finally(() => this.onload());
    }
    t.used = ++this.use;
    return t.tex ? t : (this.last.get(k)?.tex ? this.last.get(k) : null);
  }
  /** x, y: центр в пикселях стены, s: точек холста на пиксель стены. Возвращает, сколько плиток ещё не пришло */
  draw(x, y, s) {
    const gl = this.gl, w = this.c.width, hh = this.c.height, l = Math.max(0, Math.min(6, Math.floor(Math.log2(1 / s) + 0.3))), q = T << l;
    let wait = 0;
    gl.viewport(0, 0, w, hh); gl.clearColor(0.07, 0.07, 0.08, 1); gl.disable(gl.SCISSOR_TEST); gl.clear(gl.COLOR_BUFFER_BIT);
    const sx = (v) => (v - x) * s + w / 2, sy = (v) => hh / 2 - (v - y) * s; // снизу вверх, как у WebGL
    const bx0 = Math.max(0, Math.round(sx(0))), bx1 = Math.min(w, Math.round(sx(W))), by0 = Math.max(0, Math.round(sy(H))), by1 = Math.min(hh, Math.round(sy(0)));
    if (bx1 <= bx0 || by1 <= by0) return 0;
    gl.enable(gl.SCISSOR_TEST); gl.scissor(bx0, by0, bx1 - bx0, by1 - by0); gl.clearColor(0.67, 0.66, 0.64, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    const x0 = Math.max(0, Math.floor((x - w / 2 / s) / q)), x1 = Math.min(NX[l] - 1, Math.floor((x + w / 2 / s) / q)), y0 = Math.max(0, Math.floor((y - hh / 2 / s) / q)), y1 = Math.min(NY[l] - 1, Math.floor((y + hh / 2 / s) / q));
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      let t = null, k = l;
      for (; k < 7; k++) { t = this.get(k, tx >> (k - l), ty >> (k - l)); if (k === l && !t) wait++; if (t) break; }
      if (!t || t === 'empty') continue;
      const d = 1 << (k - l), f = T / d / SIZE, ux = 4 / SIZE + (tx - ((tx >> (k - l)) << (k - l))) * f, uy = 4 / SIZE + (ty - ((ty >> (k - l)) << (k - l))) * f;
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform4f(this.r, sx(tx * q) / w * 2 - 1, sy(ty * q) / hh * 2 - 1, q * s / w * 2, -q * s / hh * 2);
      gl.uniform4f(this.u, ux, uy, f, f);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (this.tex.size > 350) for (const [id, t] of [...this.tex].filter((e) => e[1].tex).sort((a, b) => a[1].used - b[1].used).slice(0, 120)) { gl.deleteTexture(t.tex); t.tex = null; this.tex.delete(id); for (const [k, v] of this.last) if (v === t) this.last.delete(k); }
    return wait;
  }
}
const cam = { x: W / 2, y: H / 2, s: 0.1 };
let wall, thumbs, queued = false, who = null, chosen = 0, range = null; // who: выбранный автор с мазками, chosen: мазок, range: период
const dpr = () => Math.min(devicePixelRatio || 1, 2);
const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; paint(); }); } };
function fit() {
  const r = $('stage').getBoundingClientRect();
  for (const c of [$('gl'), $('over')]) { c.width = Math.round(r.width * dpr()); c.height = Math.round(r.height * dpr()); }
  redraw();
}
const minScale = () => { const r = $('stage').getBoundingClientRect(); return Math.min(r.width / W, r.height / H) * 0.96; };
function clamp() { cam.s = Math.max(minScale(), Math.min(4, cam.s)); cam.x = Math.max(0, Math.min(W, cam.x)); cam.y = Math.max(0, Math.min(H, cam.y)); redraw(); }
function outline(g, s) { // путь мазка на холсте подсветки
  g.beginPath();
  if (s.p.length === 2) g.arc(s.p[0], s.p[1], s.r, 0, 7); else { g.moveTo(s.p[0], s.p[1]); for (let i = 2; i < s.p.length; i += 2) g.lineTo(s.p[i], s.p[i + 1]); }
}
function light(g, list, w, hh, x, y, s, main) {
  if (!list.length) return;
  g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(0, 0, w, hh);
  g.setTransform(s, 0, 0, s, w / 2 - x * s, hh / 2 - y * s); g.lineCap = g.lineJoin = 'round';
  const seen = list.filter((v) => v.p.length);
  g.globalCompositeOperation = 'destination-out';
  for (const v of seen) if (!v.hidden) { outline(g, v); if (v.p.length === 2) g.fill(); else { g.lineWidth = Math.max(v.r * 2, 5 / s); g.stroke(); } }
  g.globalCompositeOperation = 'source-over';
  for (const v of seen) { const on = v.id === main; outline(g, v); g.lineWidth = (on ? 3 : 1.5) * dpr() / s; g.strokeStyle = on ? '#ff4d3d' : v.hidden ? 'rgba(150,190,255,.75)' : 'rgba(255,210,31,.9)'; g.setLineDash(v.hidden ? [6 / s, 5 / s] : []); g.stroke(); }
  g.setLineDash([]);
}
function paint() {
  if (!wall || !table || !base) return;
  const c = $('over'), g = c.getContext('2d'), s = cam.s * dpr();
  $('stage').dataset.wait = wall.draw(cam.x, cam.y, s);
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
  if (who) light(g, who.strokes.filter((v) => v.id === chosen || !range || (!v.hidden && v.time >= range[0] && v.time <= range[1])), c.width, c.height, cam.x, cam.y, s, chosen);
}
function go(box) { // показать место: [x0, y0, x1, y1]
  const r = $('stage').getBoundingClientRect(), w = Math.max(box[2] - box[0], 300) * 1.5, hh = Math.max(box[3] - box[1], 300) * 1.5;
  cam.x = (box[0] + box[2]) / 2; cam.y = (box[1] + box[3]) / 2; cam.s = Math.min(r.width / w, r.height / hh, 2); clamp();
}
const boxOf = (s) => { const x = s.p.filter((_, i) => !(i & 1)), y = s.p.filter((_, i) => i & 1); return [Math.min(...x) - s.r, Math.min(...y) - s.r, Math.max(...x) + s.r, Math.max(...y) + s.r]; };
/** Картинка места для карточки жалобы, по очереди */
let chain = Promise.resolve();
function thumb(c, shape, x, y) {
  chain = chain.then(async () => {
    if (!c.isConnected) return;
    c.width = 640; c.height = 360;
    const b = shape.p.length ? boxOf(shape) : [x, y, x, y], w = Math.min(Math.max((b[2] - b[0]) * 1.3, (b[3] - b[1]) * 1.3 * 16 / 9, 700), 3000), s = 640 / w;
    let cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; if (b[2] - b[0] > 2300 || b[3] - b[1] > 1300) { cx = x; cy = y; }
    const until = Date.now() + 8000;
    while (thumbs.draw(cx, cy, s) && Date.now() < until) await new Promise((r) => setTimeout(r, 60));
    thumbs.draw(cx, cy, s);
    const g = c.getContext('2d'); g.drawImage(thumbs.c, 0, 0);
    g.setTransform(s, 0, 0, s, 320 - cx * s, 180 - cy * s); g.lineCap = g.lineJoin = 'round'; outline(g, shape); g.strokeStyle = '#ff4d3d'; g.lineWidth = 3 / s; g.setLineDash([8 / s, 6 / s]); g.stroke();
  }).catch(() => {});
}

// ---------- пальцы и мышь ----------
const fingers = new Map();
let moved = 0;
function zoomAt(px, py, k) {
  const r = $('stage').getBoundingClientRect(), dx = px - r.left - r.width / 2, dy = py - r.top - r.height / 2, was = cam.s;
  cam.s = Math.max(minScale(), Math.min(4, cam.s * k)); cam.x += dx / was - dx / cam.s; cam.y += dy / was - dy / cam.s; clamp();
}
function gestures(e) {
  const st = $('stage');
  st.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; st.setPointerCapture(e.pointerId); if (!fingers.size) moved = 0; else moved = 99; fingers.set(e.pointerId, [e.clientX, e.clientY]); });
  st.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId); if (!f) return;
    const others = [...fingers].filter(([i]) => i !== e.pointerId).map((q) => q[1]), dx = e.clientX - f[0], dy = e.clientY - f[1];
    moved += Math.abs(dx) + Math.abs(dy);
    if (others.length) { const o = others[0], d0 = Math.hypot(f[0] - o[0], f[1] - o[1]), d1 = Math.hypot(e.clientX - o[0], e.clientY - o[1]); cam.x -= dx / 2 / cam.s; cam.y -= dy / 2 / cam.s; if (d0 > 10) zoomAt((e.clientX + o[0]) / 2, (e.clientY + o[1]) / 2, d1 / d0); } else { cam.x -= dx / cam.s; cam.y -= dy / cam.s; clamp(); }
    f[0] = e.clientX; f[1] = e.clientY;
  });
  const up = (e) => { if (fingers.delete(e.pointerId) && !fingers.size && moved < 8 && e.type === 'pointerup') tap(e.clientX, e.clientY); };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  st.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  const mid = () => { const r = st.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  $('in').onclick = () => zoomAt(...mid(), 1.7); $('out').onclick = () => zoomAt(...mid(), 1 / 1.7); $('all').onclick = () => { cam.x = W / 2; cam.y = H / 2; cam.s = 0; clamp(); };
}
async function tap(px, py) {
  const r = $('stage').getBoundingClientRect(), x = cam.x + (px - r.left - r.width / 2) / cam.s, y = cam.y + (py - r.top - r.height / 2) / cam.s;
  if (x < 0 || y < 0 || x > W || y > H) return;
  await safe(async () => {
    const list = await api(`/under?x=${Math.round(x)}&y=${Math.round(y)}`);
    if (!list.length) { who = null; redraw(); tab('pick', [h('p', { class: 'empty' }, 'Здесь только начальный рисунок. Его скрыть нельзя, можно закрасить в игре.')]); return; }
    const top = list.find((s) => s.a >= 90) || list[0];
    await pick(top.user, top.id, list);
  });
}

// ---------- панель ----------
let now = 'reports', ticket = 0;
const safe = async (f) => { try { await f(); } catch (e) { if (e.message !== 'вход') toast(e.message); } };
let toastT;
function toast(text, back) {
  clearTimeout(toastT);
  $('toast').replaceChildren(h('span', {}, text), ...(back ? [h('button', { onclick: () => { $('toast').hidden = true; safe(back); } }, 'Отменить')] : []));
  $('toast').hidden = false;
  toastT = setTimeout(() => { $('toast').hidden = true; }, back ? 20000 : 5000);
}
/** Опасная кнопка: первое нажатие спрашивает, второе делает */
function sure(text, ask, f) {
  let t;
  const b = h('button', { class: 'bad', onclick: () => {
    if (b.classList.contains('sure')) { clearTimeout(t); b.disabled = true; safe(f).finally(() => { b.disabled = false; b.classList.remove('sure'); b.textContent = text; }); return; }
    b.classList.add('sure'); b.textContent = ask; t = setTimeout(() => { b.classList.remove('sure'); b.textContent = text; }, 5000);
  } }, text);
  return b;
}
async function act(body, text) {
  const r = await api('/act', body);
  toast(typeof text === 'function' ? text(r) : text, body.kind === 'undo' ? null : async () => { await act({ kind: 'undo', action: r.action }, (q) => (q.strokes ? `Вернулось: ${strokes(q.strokes)}` : 'Отменено')); });
  await poll();
  if (who && now === 'pick') await pick(who.id, chosen, null, true); else { if (who) { who = await api('/author?id=' + who.id); redraw(); } await tab(now); }
}
async function tab(name, content) {
  now = name;
  const mine = ++ticket;
  for (const b of $('tabs').children) { if (b.dataset.t === 'pick') b.hidden = !who && name !== 'pick'; b.setAttribute('aria-selected', b.dataset.t === name); }
  if (content) { $('panel').replaceChildren(...content); $('panel').scrollTop = 0; return; }
  if (name === 'pick') return who ? showPick() : undefined;
  const list = await api('/' + name);
  if (mine !== ticket) return;
  if (name === 'days') { $('panel').replaceChildren(...people(list)); return; }
  $('panel').replaceChildren(...(list.length ? list.map(CARD[name]) : [h('p', { class: 'empty' }, { reports: 'Жалоб нет', authors: 'Никто ещё не рисовал', actions: 'Действий ещё не было' }[name])]));
}
const NAME = { hide: 'Скрыт мазок', period: 'Скрыто за период', ban: 'Скрыто всё и бан', unban: 'Снят бан', reject: 'Жалоба отклонена' };
const CARD = {
  reports(r) {
    const c = h('canvas', { title: 'Показать на стене', onclick: () => safe(open) }), open = async () => { go(r.shape.p.length ? boxOf(r.shape) : [r.x, r.y, r.x, r.y]); await pick(r.user, r.stroke); };
    setTimeout(() => thumb(c, r.shape, r.x, r.y));
    return h('section', { class: 'card' }, c,
      h('p', { class: 'what' }, Object.entries(r.reasons).map(([k, n]) => REASONS[k] + (n > 1 ? ` ×${n}` : '')).join(', ')),
      h('p', {}, `${when(r.time)}. Автор №${r.user}: ${strokes(r.author.n)}, видно ${r.author.visible}`),
      h('div', { class: 'keys' }, h('button', { onclick: () => safe(() => act({ kind: 'reject', stroke: r.stroke }, 'Жалоба отклонена')) }, 'Отклонить'),
        h('button', { class: 'bad', onclick: () => safe(() => act({ kind: 'hide', stroke: r.stroke }, 'Мазок скрыт')) }, 'Скрыть мазок'), h('button', { onclick: () => safe(open) }, 'Автор и его работы')));
  },
  authors: (a) => h('button', { class: 'row', onclick: () => safe(async () => { if (a.x !== null) { cam.x = a.x; cam.y = a.y; cam.s = Math.max(cam.s, 0.35); clamp(); } await pick(a.user, 0); }) },
    h('span', {}, `Автор №${a.user}`, a.ban ? h('b', { class: 'mark' }, ' · бан') : null, h('small', {}, `${strokes(a.n)}, видно ${a.visible}. Последний ${when(a.t1)}`))),
  actions: (a) => h('section', { class: 'card' }, h('p', { class: 'what' }, NAME[a.kind] || a.kind, a.user ? ` · автор №${a.user}` : ''),
    h('p', {}, when(a.time) + (a.strokes ? `, ${strokes(a.strokes)}` : '') + (a.kind === 'period' ? (a.t0 ? `, с ${when(a.t0)} до ${when(a.t1)}` : ', за всё время') : '')),
    h('div', { class: 'keys' }, a.undone ? h('p', {}, `Отменено ${when(a.undone)}`) : h('button', { onclick: () => safe(() => act({ kind: 'undo', action: a.id }, (r) => (r.strokes ? `Вернулось: ${strokes(r.strokes)}` : 'Отменено'))) }, 'Отменить'))),
};
// ---------- люди по дням ----------
const share = (n, of) => (of ? `${Math.round(n / of * 100)}%` : '–');
const spent = (ms) => (ms < 60e3 ? `${Math.round(ms / 1e3)} с` : `${Math.round(ms / 60e3)} мин`);
const date = (d) => new Date(d * 864e5).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
let allDays = false;
function people({ today, since, list }) {
  const show = allDays ? list : list.slice(0, 14), sum = (l, k) => l.reduce((n, d) => n + d[k], 0);
  const full = (d) => d.day >= since; // раньше сервер знал только тех, кто рисовал
  const nextOf = list.filter((d) => full(d) && d.day < today - 1), weekOf = list.filter((d) => full(d) && d.day < today - 13); // срок вернуться прошёл
  const back = (l, k) => (sum(l, 'fresh') ? `${share(sum(l, k), sum(l, 'fresh'))} (${sum(l, k)} из ${sum(l, 'fresh')})` : 'ещё рано считать');
  // Пока день возврата не кончился, число может вырасти: показываем с плюсом
  const ret = (d, k, from, to) => (!full(d) || !d.fresh || d.day + from > today ? '–' : `${d[k]} · ${share(d[k], d.fresh)}${d.day + to >= today ? '+' : ''}`);
  const name = (d) => (d.day === today ? 'Сегодня' : d.day === today - 1 ? 'Вчера' : date(d.day));
  const table = (title, head, row) => h('section', { class: 'card' }, h('h3', {}, title), h('table', {},
    h('thead', {}, h('tr', {}, ['День', ...head].map((t) => h('th', { scope: 'col' }, t)))),
    h('tbody', {}, show.map((d) => h('tr', {}, h('th', { scope: 'row' }, name(d)), row(d).map((v) => h('td', {}, String(v))))))));
  return [
    h('section', { class: 'card' }, h('h2', {}, 'Возвращаются ли сами'),
      h('dl', {}, h('dt', {}, 'На следующий день'), h('dd', {}, back(nextOf, 'next')), h('dt', {}, 'Через неделю'), h('dd', {}, back(weekOf, 'week'))),
      h('p', {}, `Доля от тех, кто пришёл впервые. Считаю с ${date(since)}, человека узнаю по браузеру: другой телефон или чистка браузера для меня новый человек.`)),
    table('Кто приходит', ['Пришли', 'Рисовали', 'В среднем'], (d) => [full(d) ? d.came : '–', full(d) && d.came ? `${d.painted} · ${share(d.painted, d.came)}` : d.painted, d.painted ? spent(d.paint / d.painted) : '–']),
    table('Кто вернулся', ['Новые', 'Назавтра', 'Через неделю'], (d) => [full(d) ? d.fresh : '–', ret(d, 'next', 1, 1), ret(d, 'week', 7, 13)]),
    table('Сколько всего', ['Вместе', 'Мазки', 'Жалобы', 'Откаты'], (d) => [d.peak || '–', d.strokes, d.reports, d.rolls]),
    !allDays && list.length > show.length && h('button', { onclick: () => { allDays = true; $('panel').replaceChildren(...people({ today, since, list })); } }, `Показать все дни (${list.length})`),
  ].filter(Boolean);
}
let pile = [], span = 'hour';
async function pick(user, stroke, list, keep) {
  who = await api('/author?id=' + user); chosen = stroke;
  if (!keep) { pile = list || []; range = null; span = ''; }
  redraw();
  await tab('pick');
}
const SPANS = { hour: ['Час', 3600e3], day: ['Сутки', 864e5], week: ['Неделя', 7 * 864e5], all: ['Всё', 0], own: ['Свой', 0] };
const local = (t) => { const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
function showPick() {
  const a = who, s = a.strokes.find((v) => v.id === chosen), end = 8.64e15 - 1, hit = range && a.strokes.filter((v) => !v.hidden && v.time >= range[0] && v.time <= range[1]).length;
  const set = (k) => { span = k; range = k === 'own' ? [a.t0, Date.now() + 6e4] : k === 'all' ? [0, end] : [Date.now() - SPANS[k][1], end]; redraw(); showPick(); };
  const date = (i, text) => h('label', {}, text, h('input', { type: 'datetime-local', value: local(range[i]), onchange: (e) => { const t = +new Date(e.target.value); if (t) { range[i] = i ? t + 59999 : t; redraw(); showPick(); } } }));
  const y = $('panel').scrollTop;
  $('panel').replaceChildren(...[
    s && h('section', { class: 'card' }, h('div', { class: 'row' }, dot(s.rgb), h('span', {}, TOOLS[s.tool], h('small', {}, when(s.time) + (s.hidden ? ', скрыт' : '')))),
      h('div', { class: 'keys' }, h('button', { onclick: () => go(boxOf(s)) }, 'Показать'), s.hidden ? null : h('button', { class: 'bad', onclick: () => safe(() => act({ kind: 'hide', stroke: s.id }, 'Мазок скрыт')) }, 'Скрыть мазок'))),
    pile.length > 1 && h('section', { class: 'card' }, h('p', {}, 'В этом месте лежат, сверху вниз:'), pile.map((q) => h('button', { class: 'row', 'aria-pressed': q.id === chosen, onclick: () => safe(async () => { const l = pile; await pick(q.user, q.id, l); }) }, dot(q.rgb), h('span', {}, TOOLS[q.tool], h('small', {}, `Автор №${q.user}, ${when(q.time)}`))))),
    h('section', { class: 'card' }, h('h2', {}, `Автор №${a.id}`, a.ban ? h('span', { class: 'mark' }, ' · бан') : null),
      h('p', {}, `${strokes(a.n)}, видно ${a.visible}. Рисует с ${when(a.t0)}, последний ${when(a.t1)}. Жалоб: ${a.reports}`),
      h('p', {}, 'Жёлтым на стене его работы, голубым пунктиром скрытые.'),
      h('div', { class: 'keys' }, a.strokes.some((v) => !v.hidden && v.p.length) ? h('button', { onclick: () => { const b = a.strokes.filter((v) => !v.hidden && v.p.length).map(boxOf); go([Math.min(...b.map((v) => v[0])), Math.min(...b.map((v) => v[1])), Math.max(...b.map((v) => v[2])), Math.max(...b.map((v) => v[3]))]); } }, 'Показать все') : null,
        a.ban ? h('button', { onclick: () => safe(() => act({ kind: 'unban', user: a.id }, 'Бан снят, скрытое осталось скрытым')) }, 'Снять бан')
          : sure('Скрыть всё и забанить', `Точно? ${strokes(a.visible || 0)}`, () => act({ kind: 'ban', user: a.id }, (r) => `Бан. Скрыто: ${strokes(r.strokes)}`)))),
    a.visible > 0 && h('section', { class: 'card' }, h('h3', {}, 'Скрыть за период'),
      h('div', { class: 'keys' }, Object.keys(SPANS).map((k) => h('button', { 'aria-pressed': span === k, onclick: () => set(k) }, SPANS[k][0]))),
      span === 'own' && h('div', { class: 'dates' }, date(0, 'С'), date(1, 'До')),
      range && (hit ? sure(`Скрыть ${strokes(hit)}`, 'Точно?', () => act({ kind: 'period', user: a.id, t0: range[0], t1: range[1] }, (r) => `Скрыто: ${strokes(r.strokes)}`)) : h('p', {}, 'За это время видимых мазков нет'))),
  ].filter(Boolean));
  $('panel').scrollTop = y;
}

// ---------- запуск ----------
async function poll() {
  const s = await api('/state'), before = $('open').textContent;
  table = s.tiles; $('people').textContent = `На стене сейчас: ${s.people}`; $('open').textContent = s.open || '';
  document.title = (s.open ? `(${s.open}) ` : '') + 'Стена: модератор';
  redraw();
  return before !== $('open').textContent;
}
let timer;
function show(inside) {
  $('login').hidden = inside; $('app').hidden = !inside; clearInterval(timer);
  if (!inside) { $('pw').focus(); return; }
  if (!wall) {
    const c = document.createElement('canvas'); c.width = 640; c.height = 360;
    wall = new Wall($('gl'), redraw); thumbs = new Wall(c, () => {}); gestures();
    new ResizeObserver(fit).observe($('stage'));
  }
  fit(); cam.s = 0; clamp();
  safe(() => tab('reports'));
  timer = setInterval(() => { if (!document.hidden) poll().then((news) => { if (news && now === 'reports') return tab('reports'); }).catch(() => {}); }, 4000);
}
async function start() {
  try {
    if (!base) { const m = await (await fetch('/wall/base/manifest.json')).json(); base = { v: m.v, have: m.lods.map((l) => new Set(l.have.map((p) => p.join('_')))) }; }
    await poll(); show(true);
  } catch (e) { if (e.message !== 'вход') $('why').textContent = e.message; show(false); }
}
$('login').addEventListener('submit', async (e) => { e.preventDefault(); $('why').textContent = ''; try { await api('/login', { password: $('pw').value }); $('pw').value = ''; await start(); } catch (x) { $('why').textContent = x.message; } });
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) safe(() => tab(b.dataset.t)); });
$('exit').onclick = () => safe(async () => { await api('/logout', {}); show(false); });
start();

/* Загрузка стены, пока грузится игра, и дальше наперёд. Игра просит плитки через window.wallTiles, картинки распаковывают рабочие потоки.
 * Занавес #curtain закрывает стену, пока игра не скажет show(): никто не должен видеть её размытой или без чужих мазков.
 * Начальный рисунок лежит пачками (base/pack_far.bin уровни 2+, pack_1.bin, pack_0.bin), нарисованное людьми отдельными плитками. */
(() => {
  'use strict';
  const NX = [40, 20, 10, 5, 3, 2, 1], NY = [10, 5, 3, 2, 1, 1, 1], PXM = 512, OFF = [];
  NX.reduce((o, nx, l) => { OFF[l] = o; return o + nx * NY[l]; }, 0);
  const packs = document.currentScript.dataset, phone = matchMedia('(pointer: coarse)').matches;
  const CAP = phone ? 60e6 : 160e6, IDLE = 3, AGAIN = 1.5e6; // сколько держать в памяти сжатыми; сколько файлов качать в фоне сразу; сколько за круг тратить на плитки, которые уже есть, но старые
  const $ = (id) => document.getElementById(id);

  // ---------- язык ----------
  const memo = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* без памяти */ } } };
  const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || ''];
  let lang = memo.get('wall.lang') || (langs.some((l) => /^(ru|uk|be|kk)/i.test(l)) ? 'ru' : 'en');
  if (lang !== 'ru') lang = 'en';

  // ---------- занавес ----------
  const TXT = lang === 'ru' ? { load: 'Несу краски', wall: 'Смотрю, что нарисовали люди', offline: 'Нет связи со стеной, подключаюсь' } : { load: 'Bringing the paint', wall: 'Looking at what people painted', offline: 'No connection to the wall, reconnecting' };
  let shown = false, engine = 0, far = 0;
  const say = (k) => { const t = $('curtain-text'); if (t && t.textContent !== TXT[k]) t.textContent = TXT[k]; };
  $('curtain-name').textContent = lang === 'ru' ? 'Стена Леннона' : 'Lennon Wall';
  say('load');
  (function bar() {
    if (shown) return;
    const p = $('status-progress'), bad = $('status-notice');
    if (bad && bad.style.display === 'block') return $('curtain').remove(); // браузер не подходит: показать объяснение движка
    if (p && p.max > 0 && p.hasAttribute('value')) engine = Math.max(engine, p.value / p.max);
    if (!p) engine = 1;
    far += (engine * 0.85 - far) * 0.2;
    if (engine >= 1) far = Math.min(far + 0.004, 0.97);
    $('curtain-bar').style.transform = `scaleX(${far.toFixed(3)})`;
    requestAnimationFrame(bar);
  })();
  function show() {
    if (shown) return;
    shown = true;
    const c = $('curtain');
    $('curtain-bar').style.transform = 'scaleX(1)';
    c.style.opacity = '0'; c.style.pointerEvents = 'none';
    setTimeout(() => c.remove(), 400);
    setTimeout(background, 300);
  }

  // ---------- файлы ----------
  const store = new Map();   // 'l/x_y' -> { v, pair, size }
  const going = new Map();   // 'l/x_y_v' -> обещание
  const here = {}, packed = {};
  let kept = 0, table = null, look = [20, 5];
  const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(r.status + ' ' + u); return r.arrayBuffer(); });
  function put(k, v, pair) {
    const old = store.get(k), size = pair[0].length + pair[1].length;
    if (old) kept -= old.size;
    store.delete(k); store.set(k, { v, pair, size }); kept += size;
    if (kept > CAP * 1.2) for (const [q, s] of store) { if (kept < CAP) break; if (q[0] > 1) continue; store.delete(q); kept -= s.size; }
  }
  /** Пачка начального рисунка: u32 число; число раз u8 l, x, y, 0, u32 цвет, u32 материал; потом сами файлы */
  function pack(name) {
    return packed[name] ||= get(`base/pack_${name}.bin?h=${packs[name]}`).then((b) => {
      const d = new DataView(b), n = d.getUint32(0, true);
      let o = 4 + n * 12;
      for (let i = 0; i < n; i++) {
        const q = 4 + i * 12, c = d.getUint32(q + 4, true), m = d.getUint32(q + 8, true), l = d.getUint8(q);
        here[`${l}/${d.getUint8(q + 1)}_${d.getUint8(q + 2)}`] = [new Uint8Array(b, o, c), new Uint8Array(b, o + c, m)];
        o += c + m;
      }
    }).catch((e) => { delete packed[name]; throw e; });
  }
  function bytes(l, x, y, v) {
    const k = `${l}/${x}_${y}`, s = store.get(k), id = `${k}_${v}`;
    if (!v) return pack(l > 1 ? 'far' : l).then(() => here[k]);
    if (s && s.v === v) return Promise.resolve(s.pair);
    if (!going.has(id)) going.set(id, Promise.all(['c', 'm'].map((c) => get(`tiles/1/${id}_${c}.webp`))).then((p) => { const pair = p.map((b) => new Uint8Array(b)); put(k, v, pair); return pair; }).finally(() => going.delete(id)));
    return going.get(id);
  }

  // ---------- распаковка ----------
  const wait = new Map(), crew = Array.from({ length: Math.max(1, Math.min(phone ? 2 : 3, (navigator.hardwareConcurrency || 2) - 1)) }, () => {
    const w = new Worker('decode.js'), me = { w, busy: 0 };
    w.onmessage = (e) => { me.busy--; const f = wait.get(e.data.n); wait.delete(e.data.n); f(e.data.out); };
    return me;
  });
  let n = 0;
  const decode = (pair) => new Promise((ok) => { const me = crew.reduce((a, b) => (b.busy < a.busy ? b : a)); me.busy++; wait.set(++n, ok); const own = pair.map((b) => b.slice()); me.w.postMessage({ n, pair: own }, own.map((b) => b.buffer)); });
  const api = window.wallTiles = {
    onTile: null,
    want(l, x, y, v) {
      if (l < 3) look = [(x + 0.5) * (1 << l), (y + 0.5) * (1 << l)];
      bytes(l, x, y, v).then((p) => (p ? decode(p) : null)).catch(() => null).then((out) => api.onTile(l, x, y, v, out));
    },
    show, say,
    lang: () => lang,
    setLang(l) { lang = l; memo.set('wall.lang', l); },
    /** Один раз на браузер: true, если человек здесь впервые */
    first(k) { const was = memo.get('wall.' + k); memo.set('wall.' + k, '1'); return !was; },
  };

  // ---------- наперёд ----------
  const ver = (l, x, y) => (table ? table.getUint32((OFF[l] + y * NX[l] + x) * 8, true) : 0);
  const versions = () => get('tiles/1/table').then((b) => { table = new DataView(b); });
  const soon = (list) => Promise.all(list.map(([l, x, y]) => bytes(l, x, y, ver(l, x, y)).catch(() => 0)));
  // Пока качается движок: дальние уровни и то, что окажется на первом экране
  pack('far').catch(() => 0);
  versions().then(() => {
    const list = [];
    for (let l = 6; l > 1; l--) for (let y = 0; y < NY[l]; y++) for (let x = 0; x < NX[l]; x++) if (ver(l, x, y)) list.push([l, x, y]);
    const ppm = (innerHeight - 122) / 5.9, l = Math.max(0, Math.min(6, Math.ceil(Math.log2(PXM / (ppm * (devicePixelRatio || 1))) - 0.35)));
    if (l < 2) {
      pack(l).catch(() => 0);
      const half = innerWidth / 2 / ppm * PXM / (256 << l), c = NX[l] / 2;
      for (let y = 0; y < NY[l]; y++) for (let x = Math.max(0, Math.floor(c - half)); x <= Math.min(NX[l] - 1, Math.floor(c + half)); x++) if (ver(l, x, y)) list.push([l, x, y]);
    }
    return soon(list);
  }).catch(() => 0);
  /** После показа: вся стена понемногу, сначала ближе к месту, куда смотрят. Плитки, где сейчас рисуют, пропускаем до следующего круга */
  async function background() {
    if (navigator.connection && navigator.connection.saveData) return;
    await pack('1').catch(() => 0); await pack('0').catch(() => 0);
    let before = null;
    for (;; await new Promise((r) => setTimeout(r, 20000))) {
      if (document.hidden) continue;
      const was = before; before = table;
      try { await versions(); } catch { continue; }
      const list = [];
      for (const l of [2, 1, 0]) for (let y = 0; y < NY[l]; y++) for (let x = 0; x < NX[l]; x++) {
        const v = ver(l, x, y), s = store.get(`${l}/${x}_${y}`);
        if (v && (!s || s.v !== v) && (!was || !before || before.getUint32((OFF[l] + y * NX[l] + x) * 8, true) === v)) list.push([l, x, y]);
      }
      const far = ([l, x, y]) => (l === 0 ? 1000 : 0) + Math.hypot((x + 0.5) * (1 << l) - look[0], (y + 0.5) * (1 << l) - look[1]);
      list.sort((a, b) => far(a) - far(b));
      // Когда рисует толпа, плитки стареют быстрее, чем их качаешь: новое место важнее, а на обновление своих есть предел
      let spent = 0;
      const old = ([l, x, y]) => store.get(`${l}/${x}_${y}`);
      while (list.length && kept < CAP) {
        const some = [];
        while (list.length && some.length < IDLE) { const q = list.shift(), s = old(q); if (s && spent > AGAIN) continue; if (s) spent += s.size; some.push(q); }
        await soon(some);
      }
    }
  }
  api.stat = () => ({ kept, tiles: store.size, busy: crew.map((c) => c.busy) });
})();

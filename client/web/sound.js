/* Звуки: свои, не через движок, чтобы не ждать их на входе и не держать звуковой поток в игре.
 * Игра зовёт wallSound.hold(имя, громкость 0..1, высота, сторона) каждый кадр, пока предмет ведут, и wallSound.once(имя, громкость, высота).
 * Файлы и сам звук появляются только после первого касания: раньше браузер всё равно не разрешит. */
(() => {
  'use strict';
  const KEY = 'wall.mute', LOOPS = ['spray', 'marker', 'chalk', 'brush', 'roller', 'street'], HITS = ['shake', 'splash', 'palm', 'pick', 'lid', 'card'], PAD = 0.1, EDGE = 0.3;
  const HOME = new URL('sfx/', document.currentScript.src).href; // страница таймлапса лежит папкой глубже
  const keep = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* без памяти */ } } };
  let ctx = null, master, squeeze, muted = keep.get(KEY) === '1', street = null, far = 0.5;
  const buf = {}, live = new Map(), hist = [];
  const load = (n) => fetch(`${HOME}${n}.mp3`).then((r) => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); }).then((b) => new Promise((ok, no) => ctx.decodeAudioData(b, ok, no))).then((b) => { buf[n] = b; });
  function start() {
    if (!ctx) {
      const A = window.AudioContext || window.webkitAudioContext;
      if (!A) return;
      try { ctx = new A({ latencyHint: 'interactive' }); } catch { return; }
      squeeze = ctx.createDynamicsCompressor(); squeeze.threshold.value = -14; squeeze.ratio.value = 5;
      master = ctx.createGain(); master.gain.value = muted ? 0 : 1; master.connect(squeeze); squeeze.connect(ctx.destination);
      if (!muted) files();
    }
    if (ctx.state !== 'running' && !document.hidden) ctx.resume().catch(() => 0);
  }
  let asked = false;
  function files() {
    if (asked) return;
    asked = true;
    Promise.all([...HITS, ...LOOPS.slice(0, -1)].map((n) => load(n).catch(() => 0))).then(() => load('street')).then(() => { street = loop('street', 1, 0); level(); }).catch(() => 0);
  }
  const pan = (side) => { if (!ctx.createStereoPanner) return null; const p = ctx.createStereoPanner(); p.pan.value = side; return p; };
  function loop(n, rate, side) {
    const s = ctx.createBufferSource(), g = ctx.createGain(), p = pan(side), len = buf[n].duration;
    s.buffer = buf[n]; s.loop = true; s.loopStart = PAD; s.loopEnd = PAD + PERIOD[n]; if (s.loopEnd > len) s.loopEnd = len;
    s.playbackRate.value = rate; g.gain.value = 0; s.connect(g);
    if (p) { g.connect(p); p.connect(master); } else g.connect(master);
    s.start(0, PAD + Math.random() * PERIOD[n] * 0.9);
    return { s, g, p, t: 0 };
  }
  const PERIOD = { spray: 3.75, marker: 3.75, chalk: 3.75, brush: 3.75, roller: 3.75, street: 29.75 };
  const level = () => { if (street) street.g.gain.setTargetAtTime(0.25 + 0.4 * far, ctx.currentTime, 0.8); };
  const ready = (n) => ctx && ctx.state === 'running' && !muted && buf[n];
  const api = window.wallSound = {
    /** Звук длится, пока его зовут; замолчал зов - затих сам. Имя с @ - чужая рука, у неё свой голос */
    hold(id, vol, rate, side) {
      const n = id.split('@')[0];
      hist.push(id); if (hist.length > 40) hist.shift();
      if (!ready(n)) return;
      let l = live.get(id);
      if (!l) { if (live.size > 6) return; l = loop(n, rate, side); live.set(id, l); }
      l.t = performance.now();
      l.g.gain.setTargetAtTime(vol, ctx.currentTime, 0.04);
      l.s.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.08);
      if (l.p) l.p.pan.setTargetAtTime(side, ctx.currentTime, 0.1);
    },
    once(n, vol, rate, side) {
      hist.push('!' + n); if (hist.length > 40) hist.shift();
      if (!ready(n)) return;
      const s = ctx.createBufferSource(), g = ctx.createGain(), p = pan(side || 0);
      s.buffer = buf[n]; s.playbackRate.value = rate * (0.95 + Math.random() * 0.1); g.gain.value = vol; s.connect(g);
      if (p) { g.connect(p); p.connect(master); } else g.connect(master);
      s.start();
    },
    /** 0 = стоим вплотную, 1 = отошли далеко: улица слышнее */
    away(k) { if (Math.abs(k - far) > 0.03) { far = k; if (ctx) level(); } },
    isOn: () => !muted,
    wake: start,
    set(on) {
      muted = !on; keep.set(KEY, on ? '0' : '1');
      if (!ctx) return;
      if (on) files();
      master.gain.setTargetAtTime(on ? 1 : 0, ctx.currentTime, 0.05);
    },
    stat: () => ({ state: ctx ? ctx.state : 'none', files: Object.keys(buf), live: [...live.keys()], street: !!street, muted, hist: hist.slice() }),
  };
  setInterval(() => {
    const now = performance.now();
    for (const [id, l] of live) if (now - l.t > 120) { live.delete(id); l.g.gain.setTargetAtTime(0, ctx.currentTime, 0.05); l.s.stop(ctx.currentTime + EDGE); }
  }, 60);
  for (const e of ['pointerdown', 'pointerup', 'touchend', 'keydown']) window.addEventListener(e, start, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => 0); });
})();

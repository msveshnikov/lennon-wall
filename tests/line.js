// Мазок через мини-карту, колесо и вторая рука посреди мазка: run_e2e.sh <папка> line. В журнале не должно быть длинных прямых скачков
const { chromium } = require(process.env.PW), { DatabaseSync } = require('node:sqlite'), { unpackPts } = require('../server/store.js');
(async () => {
  const [url, out] = process.argv.slice(2); let bad = 0; const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '  да ' : '  НЕТ', t); };
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let last = 0;
  const fresh = async (p) => { await p.waitForTimeout(1500); const d = new DatabaseSync(process.env.WALL_DATA + '/wall.db', { readOnly: true }), r = d.prepare('SELECT id, hidden FROM strokes WHERE id > ? ORDER BY id').all(last).map((s) => { const q = []; for (const c of d.prepare('SELECT pts FROM chunks WHERE stroke = ? ORDER BY seq').all(s.id)) if (c.pts) { const v = unpackPts(c.pts); for (let i = 0; i < v.length; i += 2) q.push([v[i] / 8, v[i + 1] / 8]); } return q; }); last = d.prepare('SELECT max(id) m FROM strokes').get().m || 0; d.close(); return r; };
  const step = (q) => { let m = 0; for (let i = 1; i < q.length; i++) m = Math.max(m, Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); return Math.round(m); };
  const open = async (o) => { const c = await b.newContext({ locale: 'ru-RU', ...o }), p = await c.newPage(); p.on('pageerror', (e) => check(false, String(e))); p.on('console', (m) => { if (/ERROR/.test(m.text())) check(false, m.text().slice(0, 300)); });
    await p.goto(url + '?state&noscale'); await p.waitForSelector('#curtain', { state: 'detached', timeout: 200000 }); await p.waitForTimeout(1000); return p; };
  // px: сколько точек стены в точке экрана, узнаём по первому мазку
  const judge = async (p, what, px, n = 1, far = 90) => { const s = await fresh(p), m = Math.max(0, ...s.map(step)); check(s.length === n && m <= far * px, `${what}: мазков ${s.length}, точек ${s.map((q) => q.length)}, самый длинный шаг ${Math.round(m / px)} точек экрана`); return s; };
  const line = (a, z, n = 24) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (z[0] - a[0]) * i / n, a[1] + (z[1] - a[1]) * i / n]);

  { const p = await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }), cdp = await p.context().newCDPSession(p), wait = (ms) => p.waitForTimeout(ms);
    const ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q[0], y: q[1], id })) });
    const draw = async (pts) => { for (let i = 0; i < pts.length; i++) { await ev(i ? 'touchMove' : 'touchStart', [pts[i]]); await wait(35); } await ev('touchEnd', []); };
    for (let i = 0; i <= 12; i++) { const d = 30 + i * 9; await ev(i ? 'touchMove' : 'touchStart', [[195 - d, 330], [195 + d, 330]]); await wait(60); } await ev('touchEnd', []); await wait(800);
    await draw(line([100, 330], [300, 330])); let s = await fresh(p); const q = s[0], px = (q.at(-1)[0] - q[0][0]) / 200; check(s.length === 1 && px > 0.5, `телефон: одна точка экрана это ${px.toFixed(2)} точки стены`);
    await draw([...line([195, 330], [195, 60]), ...line([195, 60], [320, 50]), ...line([320, 50], [320, 330])]); await judge(p, 'палец прошёл по мини-карте и вернулся', px); await p.screenshot({ path: out + '/line_phone.png' });
    await draw(line([150, 330], [60, 55])); s = await judge(p, 'палец отпустили на мини-карте', px);
    await draw(line([100, 380], [300, 380])); s = await judge(p, 'следующий мазок', px); check(s[0] && Math.abs(s[0][0][0] - q[0][0]) < 4 * px, 'стена под пальцем не сдвинулась');
    { const a = line([120, 420], [280, 420], 30); for (let i = 0; i <= 30; i++) { const t = i > 15 && i < 24 ? [[330 - i * 6, 50]] : []; if (i === 24) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [{ x: 192, y: 50, id: 1 }] }); /* в списке тот, кого подняли */ await ev(i === 0 || i === 16 ? 'touchStart' : 'touchMove', [a[i], ...t]); await wait(45); } await ev('touchEnd', []); } await judge(p, 'второй палец на мини-карте посреди мазка', px);
    { const a = line([120, 460], [280, 460], 30); for (let i = 0; i <= 30; i++) { await ev(i === 0 || i === 16 ? 'touchStart' : 'touchMove', [a[i], ...(i > 15 ? [[300 - i * 4, 200]] : [])]); await wait(45); } await ev('touchEnd', []); } await judge(p, 'второй палец на стене посреди мазка', px);
    await draw([...line([195, 420], [195, 740]), ...line([195, 740], [260, 740]), ...line([260, 740], [260, 420])]); await judge(p, 'палец прошёл по полке', px);
    await draw(line([300, 50], [60, 50])); await wait(600); s = await fresh(p); check(!s.length, 'по мини-карте можно водить, мазков нет'); await draw(line([100, 330], [300, 330])); s = await fresh(p); check(s[0] && Math.abs(s[0][0][0] - q[0][0]) > 300, 'мини-карта двигает стену'); await p.context().close(); }

  { const p = await open({ viewport: { width: 1300, height: 800 } }), m = p.mouse, wait = (ms) => p.waitForTimeout(ms); await m.move(650, 350); for (let i = 0; i < 6; i++) { await m.wheel(0, -120); await wait(120); } await wait(800);
    const draw = async (pts, mid) => { for (let i = 0; i < pts.length; i++) { await m.move(...pts[i]); if (!i) await m.down(); await wait(30); if (mid && i === pts.length >> 1) await mid(); } await m.up(); };
    await draw(line([400, 350], [900, 350])); let s = await fresh(p); const q = s[0], px = (q.at(-1)[0] - q[0][0]) / 500; check(s.length === 1 && px > 0.5, `мышь: одна точка экрана это ${px.toFixed(2)} точки стены`);
    await draw([...line([650, 350], [650, 60]), ...line([650, 60], [800, 60]), ...line([800, 60], [800, 350])]); await judge(p, 'мышь прошла по мини-карте и вернулась', px);
    await draw(line([600, 300], [500, 55])); await judge(p, 'мышь отпустили на мини-карте', px);
    await draw(line([300, 400], [700, 400]), async () => { for (let i = 0; i < 12; i++) { await m.wheel(0, 240); await wait(60); } }); await judge(p, 'колесо посреди мазка', px);
    await draw(line([300, 440], [700, 440]), async () => { await m.down({ button: 'right' }); for (const q of [...line([500, 440], [620, 400], 12), ...line([620, 400], [500, 440], 12)]) { await m.move(...q); await wait(40); } await m.up({ button: 'right' }); }); await judge(p, 'правая кнопка посреди мазка', px);
    await draw(line([400, 480], [900, 480]), async () => { await p.setViewportSize({ width: 800, height: 1000 }); await wait(600); }); s = await fresh(p); check(s.length === 2, 'окно сменило размер посреди мазка: мазков ' + s.length); await p.screenshot({ path: out + '/line_mouse.png' }); }
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

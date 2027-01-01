// Экран телефона для ролика: настоящая игра на местном сервере, в ней рисуется сердце. node phone.js <url> <папка> [probe]
// Запуск: . tests/local.sh <папка>, COLOR=268,815 SIZE=6, снимает минут 10. Кадры в build/promo/phone/raw, view.json и stroke.json в build/promo/phone, потом touch.py и heart.py
// Кадры NNN.png и точки мазка в папку; WALL_DATA: временная база из tests/local.sh (из неё берём точные точки мазка)
const { chromium } = require(process.env.PW), fs = require('fs'), path = require('path'), { DatabaseSync } = require('node:sqlite'), { unpackPts } = require('../../server/store.js');
const [url, out, probe] = process.argv.slice(2), W = 390, H = 844, X = 13.1, Y = 1.85, N = 66, wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'en-US' }), p = await c.newPage(); p.on('console', (m) => { if (/ERROR/.test(m.text())) console.log(m.text().slice(0, 300)); });
  await p.goto(url + '?state&noscale'); await p.waitForFunction(() => window.wallState && window.wallState.online && window.wallState.same, null, { timeout: 300000 }); await p.waitForSelector('#curtain', { state: 'detached', timeout: 90000 }); await wait(1500);
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  const db = () => new DatabaseSync(path.join(process.env.WALL_DATA, 'wall.db'), { readOnly: true });
  const last = () => { const d = db(), s = d.prepare('SELECT * FROM strokes ORDER BY id DESC LIMIT 1').get(), q = s ? d.prepare('SELECT pts FROM chunks WHERE stroke = ? ORDER BY seq').all(s.id).filter((r) => r.pts).flatMap((r) => [...unpackPts(r.pts)]) : []; d.close(); return { s, q }; };
  const probeAt = async () => { // где стена под экраном: короткий мазок, его точки из базы, отмена
    await p.mouse.move(120, 300); await p.mouse.down(); await wait(120); for (let i = 1; i <= 10; i++) { await p.mouse.move(120 + i * 15, 300); await wait(60); } await p.mouse.up(); await wait(1500); const { q } = last(), n = q.length, a = [q[0] / 8 / 512, q[1] / 8 / 512], z = [q[n - 2] / 8 / 512, q[n - 1] / 8 / 512], ppm = 150 / (z[0] - a[0]);
    await p.keyboard.press('Control+z'); await wait(1200); const r = { ppm, x: a[0] + (W / 2 - 120) / ppm, y: a[1] + (H / 2 - 300) / ppm }; console.log('вид', JSON.stringify(r)); return r; };
  await p.keyboard.press('1'); for (let i = 0; i < 2; i++) { await p.mouse.move(W / 2, 380); await p.mouse.wheel(0, -120); await wait(150); } await wait(900); let v = await probeAt();
  const pan = async (dx, dy) => { while (Math.abs(dx) > 1 || Math.abs(dy) > 1) { const sx = Math.max(-300, Math.min(300, dx)), sy = Math.max(-300, Math.min(300, dy)), x = W / 2 - sx / 2, y = 380 - sy / 2; await p.mouse.move(x, y); await p.mouse.down({ button: 'right' }); for (let i = 1; i <= 6; i++) { await p.mouse.move(x + sx * i / 6, y + sy * i / 6); await wait(40); } await wait(200); await p.mouse.up({ button: 'right' }); dx -= sx; dy -= sy; await wait(150); } };
  for (let i = 0; i < 4 && Math.abs(v.x - X) * v.ppm > 3; i++) { await pan((v.x - X) * v.ppm, 0); await wait(600); v = await probeAt(); }
  fs.writeFileSync(path.join(out, 'view.json'), JSON.stringify(v));
  // размер: ползунок справа; цвет: розовый из круга (или красный по умолчанию)
  for (let i = 0; i < +(process.env.SIZE || 0); i++) { await p.keyboard.press(']'); await wait(60); }
  if (process.env.COLOR) { const [x, y] = process.env.COLOR.split(',').map(Number); await p.mouse.click(x, y); await wait(700); await shot('pick'); }
  const at = (u) => { const a = Math.PI * 2 * u + Math.PI, s = 1.16 / 2 / 16, h = [-16 * Math.sin(a) ** 3, -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))]; return [W / 2 + (X - v.x + h[0] * s) * v.ppm, H / 2 + (Y - v.y + (h[1] - 2) * s) * v.ppm]; };
  await p.mouse.move(...at(0)); await wait(500); await shot('000'); if (probe) { await b.close(); return; }
  await p.mouse.down(); await wait(100);
  for (let i = 1; i <= N; i++) { for (let j = 1; j <= 3; j++) { await p.mouse.move(...at((i - 1 + j / 3) / N * 1.015)); await wait(25); } await wait(60); await shot(String(i).padStart(3, '0')); }
  await p.mouse.up(); await wait(1500); await shot(String(N + 1).padStart(3, '0')); await p.mouse.move(W / 2, 760); await wait(1500); await shot(String(N + 2).padStart(3, '0'));
  const { s, q } = last(); fs.writeFileSync(path.join(out, 'stroke.json'), JSON.stringify({ s, q })); console.log('мазок', s, q.length / 2); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

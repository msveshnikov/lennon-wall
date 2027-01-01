// Толпа: 15 ботов рисуют без остановки на глазах у настоящей игры, вторая входит посреди этого. Потом обе картинки совпадают до пикселя.
// Запускать через run_e2e.sh <папка> crowd
const { chromium } = require(process.env.PW), { execSync } = require('child_process'), { Bot } = require('./bot.js');
const [url, out] = process.argv.slice(2), wait = (ms) => new Promise((r) => setTimeout(r, ms)), R = (a, b) => a + Math.random() * (b - a);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
  const state = (p) => p.evaluate(() => window.wallState), clip = { x: 80, y: 120, width: 700, height: 300 };
  const open = async (name, busy) => {
    const p = await (await b.newContext({ viewport: { width: 860, height: 600 }, deviceScaleFactor: 1, locale: 'ru-RU' })).newPage(); p.name_ = name;
    p.on('console', (m) => { if (/ERROR|отказала/.test(m.text())) { bad++; console.log(name, m.text().slice(0, 300)); } }); p.on('pageerror', (e) => { bad++; console.log(name, String(e)); });
    const t1 = Date.now(); await p.goto(url + '?state&noscale'); await p.waitForFunction((b) => window.wallState?.online && (b || window.wallState.same), busy, { timeout: 300000 }); await p.waitForSelector('#curtain', { state: 'detached', timeout: 400000 /* без видеокарты кадр с сотней свежих мазков идёт десятки секунд, сам движок тратит на них пару */ });
    console.log(name, 'занавес открылся через', (Date.now() - t1) / 1000, 'с'); await p.mouse.move(430, 250); for (let i = 0; i < 4; i++) { await p.mouse.wheel(0, -120); await wait(150); } await wait(500); return p;
  };
  const same = async (p) => { const t = Date.now(), ok = await p.waitForFunction(() => window.wallState.online && window.wallState.same, null, { timeout: 90000 }).then(() => true, () => false); console.log(p.name_, 'сошлась с сервером за', (Date.now() - t) / 1000, 'с', JSON.stringify(await state(p))); return ok; };
  const A = await open('A'), crew = Array.from({ length: 15 }, (_, i) => new Bot(8197, undefined, { 'x-real-ip': '9.9.9.' + i })); await Promise.all(crew.map((c) => c.ready));
  let on = true, n = 0, top = 0;
  const paint = Promise.all(crew.map(async (c, q) => { let s = 0; while (on) {
    let x = R(7300, 9300), y = R(600, 1700), a = R(0, 6); const t = [0, 0, 1, 2, 4][q % 5], l = c.begin({ tool: t, paint: [0, 1, 3, 4, 1][t], rgb: Math.random() * 0xffffff | 0, radius: [300, 200, 50, 80, 600][t], seed: ++s, variant: s & 3 });
    let k = 0; for (; k < 18 && on; k++) { const p = []; for (let i = 0; i < 4; i++) { p.push(x * 8 | 0, y * 8 | 0); a += R(-.3, .3); x += Math.cos(a) * 10; y += Math.sin(a) * 10; } c.chunk(l, k, p); await wait(80); }
    c.end(l, k); n++; await wait(300); } }));
  const f0 = await state(A), t0 = Date.now(); for (let i = 0; i < 12; i++) { await wait(1000); top = Math.max(top, (await state(A)).live); }
  const f1 = await state(A); console.log(`кадров в секунду без видеокарты ${((f1.frames - f0.frames) / (Date.now() - t0) * 1000).toFixed(1)}, живых плиток до ${top}`); check(top > 10, 'толпа рисует на глазах');
  await A.screenshot({ path: out + '/crowd_mid_A.png' }); const B = await open('B', true); await wait(3000);
  on = false; await paint; console.log('мазков', n); check(!crew.some((c) => c.closed || c.bad), 'боты без отказов');
  check(await same(A), 'старожил видит картину сервера'); check(await same(B), 'вошедший в разгар тоже');
  const f = []; for (const p of [A, B]) { await p.mouse.move(700, 60); await wait(900); f.push(`${out}/crowd_${p.name_}.png`); await p.screenshot({ path: f.at(-1), clip }); }
  const d = execSync(`${process.env.P} -c "
import sys,numpy as np
from PIL import Image
a=[np.asarray(Image.open(f).convert('RGB')).astype(int) for f in sys.argv[1:]]
print(int(abs(a[0]-a[1]).max()))" ${f.join(' ')}`).toString().trim(); check(d === '0', 'разница картинок: ' + d);
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

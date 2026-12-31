// Условия готовности этапа 2 в настоящих браузерах. node tests/two.js <url> <папка>. Запускать через run_e2e.sh
//  1. двое рисуют в одном месте одновременно, после паузы картинка совпадает до пикселя;
//  2. третий входит посреди чужого мазка и видит то же самое;
//  3. сервер убит и поднят, у всех и у вновь вошедшего стена на месте;  4. отмена исчезает у обоих.
const { chromium } = require(process.env.PW), { spawn, execSync } = require('child_process'), fs = require('fs');
const [url, out] = process.argv.slice(2), V = { width: 860, height: 600 };
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const open = async (name, busy = false) => {
    const c = await b.newContext({ viewport: V, deviceScaleFactor: 1, locale: 'ru-RU' }), p = await c.newPage(); p.name_ = name;
    p.on('console', (m) => { if (/ERROR|отказала/.test(m.text())) { console.log(name, m.text().slice(0, 300)); if (/ERROR/.test(m.text()) && !p.quiet) bad++; } }); p.on('pageerror', (e) => { bad++; console.log(name, String(e)); });
    await p.goto(url + (url.includes('?') ? '&' : '?') + 'state&noscale'); await p.waitForFunction((b) => window.wallState && window.wallState.online && (b || window.wallState.same), busy, { timeout: 300000 });
    const f = await p.evaluate(() => window.wallState.frames), t0 = Date.now(); await p.waitForSelector('#curtain', { state: 'detached', timeout: 90000 });
    if (busy) { const n = await p.evaluate(() => window.wallState.frames) - f; check(n < 50, `занавес открылся при непрерывном рисовании, кадров ${n} (без видеокарты ${(Date.now() - t0) / 1000} с)`); }
    await p.mouse.move(430, 250); for (let i = 0; i < 7; i++) { await p.mouse.wheel(0, -120); await wait(150); }
    await wait(500); return p;
  };
  const same = (p, ms = 40000) => p.waitForFunction(() => window.wallState.online && window.wallState.same, null, { timeout: ms }).then(() => true, async () => { console.log(p.name_, JSON.stringify(await p.evaluate(() => window.wallState))); return false; });
  const clip = { x: 80, y: 120, width: 700, height: 300 };
  const shot = async (p, n) => { await p.keyboard.press('1'); await p.mouse.move(700, 60); await wait(900); const f = `${out}/two_${n}_${p.name_}.png`; await p.screenshot({ path: f, clip }); return f; };
  const equal = async (list, n) => { const f = []; for (const p of list) f.push(await shot(p, n)); return execSync(`${process.env.P} -c "
import sys,numpy as np
from PIL import Image
a=[np.asarray(Image.open(f).convert('RGB')).astype(int) for f in sys.argv[1:]]
print(max(int(abs(x-a[0]).max()) for x in a[1:]))" ${f.join(' ')}`).toString().trim(); };
  const stroke = async (p, f, n = 30) => { for (let i = 0; i <= n; i++) { await p.mouse.move(...f(i / n)); if (!i) await p.mouse.down(); await wait(35); } await p.mouse.up(); };
  const [A, B] = [await open('A'), await open('B')];
  await shot(A, 0); await B.keyboard.press('4'); await A.keyboard.press('1');
  await Promise.all([stroke(A, (t) => [150 + 500 * t, 260 + 60 * Math.sin(t * 9)], 50), stroke(B, (t) => [650 - 500 * t, 270 + 60 * Math.cos(t * 8)], 50)]);
  await A.keyboard.press('5'); await B.keyboard.press('3');
  await Promise.all([stroke(A, (t) => [400 + 40 * Math.sin(t * 6), 160 + 220 * t]), stroke(B, (t) => [200 + 400 * t, 200 + 150 * t])]);
  await wait(400); await A.screenshot({ path: out + '/two_live_A.png', clip }); await B.screenshot({ path: out + '/two_live_B.png', clip });
  check(await same(A) && await same(B), 'оба показывают картину сервера'); let d = await equal([A, B], 1); check(d === '0', 'двое рисовали в одном месте, разница картинок: ' + d);
  let C, going;
  if (!process.env.ONLY_KILL) {
  // Третий входит посреди мазка
  await A.keyboard.press('4'); going = true;
  const long = (async () => { await A.mouse.move(150, 200); await A.mouse.down(); for (let i = 0; going; i++) { await A.mouse.move(400 + 260 * Math.cos(i * .05 + 3), 270 + 100 * Math.sin(i * .07)); await wait(45); } await A.mouse.up(); })();
  await wait(1500); C = await open('C', true); await wait(1500); await C.screenshot({ path: out + '/two_mid_C.png', clip }); await A.screenshot({ path: out + '/two_mid_A.png', clip });
  going = false; await long; await wait(500);
  check(await same(A) && await same(B) && await same(C), 'третий вошёл посреди мазка'); d = await equal([A, B, C], 2); check(d === '0', 'после паузы разница у троих: ' + d);
  // Отмена
  await A.mouse.move(400, 250); await A.keyboard.press('1'); await stroke(A, (t) => [200 + 380 * t, 330], 20); await same(A); await same(B); const was = await equal([A, B], 3);
  await A.keyboard.press('Control+z'); await wait(1500); check(await same(A) && await same(B) && await same(C), 'отмена дошла до всех'); d = await equal([A, B, C], 4); check(was === '0' && d === '0', 'после отмены разница: ' + d);
  const back = execSync(`cmp ${out}/two_2_A.png ${out}/two_4_A.png && echo same || true`).toString().trim(); check(back === 'same', 'после отмены стена как до мазка');
  await C.close(); }
  // Сбой сервера посреди мазка
  for (const p of [A, B]) p.quiet = true;
  going = true; const third = (async () => { await B.mouse.move(150, 200); await B.mouse.down(); for (let i = 0; going; i++) { await B.mouse.move(400 + 200 * Math.cos(i * .06), 260 + 90 * Math.sin(i * .05)); await wait(45); } await B.mouse.up(); })();
  await wait(2500); console.log('kill -9'); fs.writeFileSync(out + '/kill', ''); await wait(3000); going = false; await third; await B.screenshot({ path: out + '/two_lost_B.png' });
  await wait(9000); check(await same(A) && await same(B), 'после перезапуска оба снова на связи'); d = await equal([A, B], 5); check(d === '0', 'после перезапуска разница: ' + d);
  await A.close(); const D = await open('D'); await same(D); d = await equal([B, D], 6); check(d === '0', 'новый посетитель видит ту же стену, разница: ' + d);
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

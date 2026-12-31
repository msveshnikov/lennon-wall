// Браузерная проверка: node tests/e2e.js <url> <папка> [phone|low|wide]. Нужны PW (playwright-core) и CHROME в окружении.
// Настоящие касания: рисование, щипок, второй палец сразу после первого, выбор инструмента и цвета, отмена.
const { chromium } = require(process.env.PW);
(async () => {
  const [url, out, mode = 'phone'] = process.argv.slice(2), touch = mode !== 'wide';
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.ARGS ? [process.env.ARGS] : [])] });
  const vp = { phone: { width: 390, height: 780 }, low: { width: 800, height: 360 }, wide: { width: 1280, height: 720 } }[mode];
  const c = await b.newContext({ viewport: vp, deviceScaleFactor: +process.env.DPR || 1, hasTouch: touch, isMobile: touch, locale: 'ru-RU' });
  const p = await c.newPage(); let bad = 0;
  p.on('console', (m) => { const t = m.text(); if (!/^\s*$|GL Driver Message|GPU stall/.test(t)) console.log('[js]', t.slice(0, 300)); if (/ERROR/.test(t)) bad++; });
  p.on('pageerror', (e) => { bad++; console.log('[pageerror]', String(e).slice(0, 300)); });
  p.on('response', (r) => { if (r.status() >= 400) console.log('[http]', r.status(), r.url()); });
  const t0 = Date.now(); await p.goto(url);
  await p.waitForFunction(() => document.getElementById('status')?.style.visibility === 'hidden' || !document.getElementById('status'), null, { timeout: 180000 });
  console.log('загрузка, с:', (Date.now() - t0) / 1000);
  const wait = (ms) => p.waitForTimeout(ms), shot = (n) => p.screenshot({ path: `${out}/${mode}_${n}.png` });
  await wait(+process.env.WARM || 7000); await shot(0);
  if (/autotest/.test(url)) { await wait(+process.env.AUTOTEST || 60000); await shot('auto'); await b.close(); return; }
  const cdp = await c.newCDPSession(p), W = vp.width, H = vp.height;
  const ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q[0], y: q[1], id })) });
  const tap = async (x, y) => { if (touch) { await ev('touchStart', [[x, y]]); await wait(60); await ev('touchEnd', []); } else await p.mouse.click(x, y); await wait(350); };
  const stroke = async (f, n = 22) => { for (let i = 0; i <= n; i++) { const q = f(i / n); if (touch) await ev(i ? 'touchMove' : 'touchStart', [q]); else { await p.mouse.move(...q); if (!i) await p.mouse.down(); } await wait(30); } if (touch) await ev('touchEnd', []); else await p.mouse.up(); await wait(300); };
  const cx = W / 2, cy = H * (mode === 'phone' ? 0.45 : 0.42), sx = W * 0.3;
  if (touch) { // щипок: приблизить
    for (let i = 0; i <= 14; i++) { const d = 30 + i * 9; await ev(i ? 'touchMove' : 'touchStart', i ? [[cx - d, cy], [cx + d, cy]] : [[cx - d, cy]]); if (!i) await ev('touchStart', [[cx - d, cy], [cx + d, cy]]); await wait(40); }
    await ev('touchEnd', []);
  } else { await p.mouse.move(cx, cy); for (let i = 0; i < 6; i++) { await p.mouse.wheel(0, -120); await wait(120); } }
  await wait(4000); await shot(1);
  await stroke((t) => [cx - sx + 2 * sx * t, cy - 40 + 25 * Math.sin(t * 9)]);
  const toolAt = (i) => mode === 'phone' ? [4 + (i + .5) * (W - 8) / 8, H - 90] : mode === 'low' ? [6 + (i + .5) * 50, H - 30] : [33 + (i + .5) * 73.75, H - 50];
  await tap(...toolAt(3));
  const colorAt = (i) => mode === 'phone' ? [4 + 48 * (i + 1.5), H - 30] : mode === 'low' ? [414 + 48 * (i + 1.5), H - 30] : [646 + 48 * (i + 1.5), H - 78];
  await tap(...colorAt(5));
  await stroke((t) => [cx - sx + 2 * sx * t, cy + 30 + 20 * Math.sin(t * 7)]);
  await tap(...toolAt(6)); await tap(...colorAt(2)); await tap(cx + 30, cy + 10); await wait(4500); await shot(2);
  await tap(...toolAt(7)); await shot(3);
  await tap(...(mode === 'low' ? [32, 32] : [32, H - (mode === 'phone' ? 122 : 108) - 10 - 270 - 60 + 24])); await wait(400); await shot(4);
  console.log(bad ? 'ОШИБОК: ' + bad : 'ошибок нет'); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

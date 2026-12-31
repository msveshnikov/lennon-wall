// Браузерная проверка: node tests/e2e.js <url> <папка> [phone|wide]. Нужны PW (playwright-core) и CHROME в окружении.
const { chromium } = require(process.env.PW);
(async () => {
  const [url, out, mode = 'phone'] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.ARGS || '').split(' ').filter(Boolean)] });
  const vp = mode === 'phone' ? { width: 390, height: 780 } : mode === 'low' ? { width: 800, height: 360 } : { width: 1100, height: 620 };
  const c = await b.newContext({ viewport: vp, deviceScaleFactor: mode === 'phone' ? 2 : 1, hasTouch: mode === 'phone', isMobile: mode === 'phone', locale: 'ru-RU' });
  const p = await c.newPage();
  p.on('console', (m) => { const t = m.text(); if (!/^\s*$|GL Driver Message|GPU stall/.test(t)) console.log('[js]', t.slice(0, 300)); });
  p.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
  await p.goto(url);
  await p.waitForFunction(() => document.getElementById('status')?.style.visibility === 'hidden' || !document.getElementById('status'), null, { timeout: 180000 });
  await p.waitForTimeout(5000);
  await p.screenshot({ path: `${out}/${mode}_0.png` });
  const cdp = await c.newCDPSession(p);
  const k = mode === 'phone' ? { x: 20, y: 130, w: 300 } : { x: 250, y: 60, w: 480 };
  const at = (u, v) => ({ x: k.x + u * k.w, y: k.y + v * k.w });
  const stroke = async (f, n = 24) => {
    for (let i = 0; i <= n; i++) {
      const q = at(...f(i / n));
      if (mode === 'phone') await cdp.send('Input.dispatchTouchEvent', { type: i ? 'touchMove' : 'touchStart', touchPoints: [q] });
      else { await p.mouse.move(q.x, q.y); if (!i) await p.mouse.down(); }
      await p.waitForTimeout(30);
    }
    if (mode === 'phone') await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else await p.mouse.up();
  };
  await stroke((t) => [0.1 + 0.8 * t, 0.3 + 0.12 * Math.sin(t * 9)]);
  await stroke((t) => [0.9 - 0.8 * t, 0.6 + 0.1 * Math.sin(t * 7)]);
  await p.screenshot({ path: `${out}/${mode}_1.png` });
  await p.waitForTimeout(9000);
  await p.screenshot({ path: `${out}/${mode}_2.png` });
  if (process.env.AUTOTEST) { await p.waitForTimeout(+process.env.AUTOTEST); await p.screenshot({ path: `${out}/${mode}_3.png` }); }
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

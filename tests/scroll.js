// Телефон: сильно тянуть стену двумя пальцами во все стороны, вдали и вблизи. Снимки scroll_*.png, стена всегда должна быть видна
const { chromium } = require(process.env.PW);
(async () => {
  const [url, out] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', ...(process.env.ARGS ? [process.env.ARGS] : [])] });
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ru-RU' });
  const p = await c.newPage(); await p.goto(url); await p.waitForFunction(() => document.getElementById('status')?.style.visibility === 'hidden' || !document.getElementById('status'), null, { timeout: 180000 });
  const cdp = await c.newCDPSession(p), wait = (ms) => p.waitForTimeout(ms);
  const ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q[0], y: q[1], id })) });
  const two = async (f, k = 12) => { for (let i = 0; i <= k; i++) { await ev(i ? 'touchMove' : 'touchStart', f(i / k)); await wait(40); } await ev('touchEnd', []); await wait(300); };
  const drag = async (dx, dy, n) => { for (let i = 0; i < n; i++) await two((t) => [[140 + dx * (t - .5), 330 + dy * (t - .5)], [240 + dx * (t - .5), 330 + dy * (t - .5)]]); await wait(1800); };
  await wait(6000);
  await drag(0, -300, 3); await p.screenshot({ path: out + '/scroll_up.png' });
  await drag(0, 300, 5); await p.screenshot({ path: out + '/scroll_down.png' });
  await two((t) => [[195 - 30 - 130 * t, 330], [195 + 30 + 130 * t, 330]]); await two((t) => [[195 - 30 - 130 * t, 330], [195 + 30 + 130 * t, 330]]);
  await drag(0, -300, 12); await p.screenshot({ path: out + '/scroll_near_up.png' });
  await drag(0, 300, 24); await p.screenshot({ path: out + '/scroll_near_down.png' });
  await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

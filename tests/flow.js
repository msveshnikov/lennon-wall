// Телефон, настоящие касания: трафарет (поставить, повернуть, закрепить, закрасить, снять), прокрутка цветов, пипетка, рука, ладонь с поворотом, отмена, просмотр
const { chromium } = require(process.env.PW);
(async () => {
  const [url, out] = process.argv.slice(2);
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, locale: 'ru-RU' });
  const p = await c.newPage(); let bad = 0, n = 0;
  p.on('console', (m) => { if (/ERROR/.test(m.text())) { bad++; console.log(m.text().slice(0, 300)); } }); p.on('pageerror', (e) => { bad++; console.log(String(e)); });
  await p.goto(url); await p.waitForFunction(() => document.getElementById('status')?.style.visibility === 'hidden' || !document.getElementById('status'), null, { timeout: 180000 });
  const cdp = await c.newCDPSession(p), wait = (ms) => p.waitForTimeout(ms), shot = () => p.screenshot({ path: `${out}/flow_${n++}.png` });
  const ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q[0], y: q[1], id })) });
  const tap = async (x, y) => { await ev('touchStart', [[x, y]]); await wait(150); await ev('touchEnd', []); await wait(500); };
  const move = async (f, k = 16) => { for (let i = 0; i <= k; i++) { await ev(i ? 'touchMove' : 'touchStart', f(i / k)); await wait(60); } await ev('touchEnd', []); await wait(400); };
  await wait(6000);
  await move((t) => [[195 - 30 - 90 * t, 300], [195 + 30 + 90 * t, 300]]); await wait(2500);
  await tap(32, 342); await tap(1330 / 1 - 1182 - 0 + 0, 538); await shot();                       // стопка трафаретов, голубь
  await move((t) => { const a = -0.5 * t, d = 60 + 25 * t; return [[195 - d * Math.cos(a), 330 - d * Math.sin(a)], [195 + d * Math.cos(a), 330 + d * Math.sin(a)]]; }); await shot();
  await tap(130, 620); await shot();                                                                // закрепить
  for (const y of [270, 310, 350, 390]) await move((t) => [[80 + 230 * t, y]], 10);
  await shot(); await tap(375 - 60, 620); await shot();                                              // снять
  await move((t) => [[340 - 280 * t, 750]], 12); await shot();                                      // прокрутка цветов
  await tap(32, 450); await tap(60, 200); await shot();                                              // пипетка
  await tap(362, 690); await ev("touchStart", [[120, 470]]); await wait(900); await ev('touchStart', [[120, 470], [250, 470]]); await wait(200);
  for (let i = 0; i <= 8; i++) { await ev('touchMove', [[120, 470], [120 + 130 * Math.cos(i * .1), 470 + 130 * Math.sin(i * .1)]]); await wait(80); }
  await shot(); await ev('touchEnd', []); await wait(600); await shot();                             // ладонь
  await tap(32, 504); await wait(500); await shot();                                                 // отмена
  await tap(32, 396); await move((t) => [[300 - 150 * t, 400]]); await tap(32, 558); await wait(900); await shot(); // рука, просмотр
  console.log(bad ? 'ОШИБОК: ' + bad : 'ошибок нет'); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

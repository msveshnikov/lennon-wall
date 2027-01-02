// Звук, язык и память браузера: run_e2e.sh <папка> sound. Слышать робот не может, но видит, что и когда играет
const { chromium } = require(process.env.PW);
(async () => {
  const [url, out] = process.argv.slice(2); let bad = 0; const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '  да ' : '  НЕТ', t); };
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const c = await b.newContext({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true, locale: 'en-GB' }), p = await c.newPage(); const errs = [], asked = [];
  p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => { if (/ERROR/.test(m.text())) errs.push(m.text().slice(0, 300)); }); p.on('request', (r) => { if (/sfx/.test(r.url())) asked.push(r.url()); }); p.on('response', (r) => { if (r.status() >= 400 && !/history\/data/.test(r.url()) /* на пустом стенде таймлапс не посчитан */) errs.push(r.status() + r.url()); });
  const wait = (ms) => p.waitForTimeout(ms), stat = () => p.evaluate(() => window.wallSound.stat()), cdp = await c.newCDPSession(p);
  const ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q[0], y: q[1], id })) });
  const tap = async (x, y) => { await ev('touchStart', [[x, y]]); await wait(80); await ev('touchEnd', []); await wait(700); }, shot = (n) => p.screenshot({ path: `${out}/sound_${n}.png` });
  const open = async (q) => { await p.goto(url + q); await p.waitForSelector('#curtain', { state: 'detached', timeout: 200000 }); await wait(1200); };
  await open('?state'); await shot('hello'); check(asked.length === 0 && (await stat()).state === 'none', 'до первого касания звука нет и файлы не просили');
  check(await p.textContent('html') !== null && await p.evaluate(() => window.wallTiles.lang()) === 'en', 'язык по браузеру: английский');
  // Приблизить, иначе баллончик «слишком далеко»
  for (let i = 0; i <= 12; i++) { const d = 30 + i * 9; await ev(i ? 'touchMove' : 'touchStart', [[195 - d, 330], [195 + d, 330]]); await wait(60); } await ev('touchEnd', []);
  await p.waitForFunction(() => window.wallSound.stat().street, null, { timeout: 30000 }).catch(() => 0); let s = await stat(); check(s.state === 'running' && s.files.length === 12 && s.street, `после касания: ${s.files.length} файлов, улица играет`);
  const during = async (n) => { let s = null; for (let i = 0; i <= 24; i++) { await ev(i ? 'touchMove' : 'touchStart', [[110 + i * 7, 330 + 20 * Math.sin(i)]]); await wait(50); if (i === 18) s = await stat(); } await ev('touchEnd', []); await wait(1200); const e = await stat(); check(s.live.includes(n) && !e.live.length, `${n}: звучит, пока ведут, потом замолкает`); };
  await during('spray');
  const tool = (i) => tap(4 + (i + .5) * 382 / 8, 690), names = ['spray', 'marker', 'chalk', 'brush', 'roller'];
  for (const i of [1, 2, 3, 4]) { await tool(i); await during(names[i]); }
  await tool(6); await tap(200, 350); await wait(900); await tool(7); await tap(230, 300); await wait(400); s = await stat(); check(s.hist.includes('!splash') && s.hist.includes('!palm') && s.hist.includes('!pick'), 'ведро, ладонь и выбор предмета слышны'); await tool(0); check((await stat()).hist.includes('!shake'), 'баллончик встряхнули');
  await tap(304, 133); await shot('menu'); await tap(280, 210); check((await stat()).muted, 'звук выключен'); await tap(235, 268); await wait(500); await shot('ru'); check(await p.evaluate(() => window.wallTiles.lang()) === 'ru', 'язык сменился на русский');
  let tabs = 0; c.on('page', () => tabs++); await tap(258, 323); await p.waitForURL(/\/history\/$/, { timeout: 15000 }).catch(() => 0);
  check(/\/history\/$/.test(p.url()) && !tabs, 'таймлапс на телефоне открывается из меню в той же вкладке: ' + p.url());
  asked.length = 0; await open('?state'); await tap(195, 330); await wait(1500); check(asked.length === 0 && (await stat()).muted && await p.evaluate(() => window.wallTiles.lang()) === 'ru', 'после перезагрузки помнит язык и тишину, файлы не качает'); await shot('again');
  check(!errs.length, 'ошибок в консоли: ' + errs.length + ' ' + errs.slice(0, 3).join(' | ')); console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: всё верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

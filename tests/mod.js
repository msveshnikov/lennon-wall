// Жалоба и модератор в настоящих браузерах: один рисует, второй с телефона жалуется, третий входит на /wall/admin, банит и отменяет.
// tests/run_e2e.sh <папка> mod
const { chromium } = require(process.env.PW), { execFileSync } = require('child_process'), path = require('path');
const [url, out] = process.argv.slice(2), wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const pw = execFileSync('node', [path.join(__dirname, '../tools/password.js'), process.env.WALL_DATA]).toString().trim();
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
  const watch = (p, n) => { p.on('console', (m) => { if (/ERROR|error|отказала|Refused/i.test(m.text())) { console.log(n, m.text().slice(0, 300)); if (!/отказала|401|403/.test(m.text())) bad++; } }); p.on('pageerror', (e) => { bad++; console.log(n, String(e)); }); };
  const game = async (n, o) => { const p = await (await b.newContext({ locale: 'ru-RU', ...o })).newPage(); watch(p, n); await p.goto(url + '?state&noscale'); await p.waitForFunction(() => window.wallState?.online && window.wallState.same, null, { timeout: 200000 }); return p; };
  const same = (p) => p.waitForFunction(() => window.wallState.online && window.wallState.same, null, { timeout: 60000 });
  // Нарушитель рисует крупно
  const A = await game('A', { viewport: { width: 860, height: 600 } }); await A.mouse.move(430, 250); for (let i = 0; i < 5; i++) { await A.mouse.wheel(0, -120); await wait(150); } await wait(800);
  await A.keyboard.press('5'); const line = async (f) => { for (let i = 0; i <= 25; i++) { await A.mouse.move(...f(i / 25)); if (!i) await A.mouse.down(); await wait(30); } await A.mouse.up(); await wait(300); };
  await line((t) => [230 + 400 * t, 180 + 160 * t]); await line((t) => [630 - 400 * t, 180 + 160 * t]); await wait(500); await same(A); await A.mouse.move(700, 60); await A.screenshot({ path: out + '/mod_A1.png' });
  // Второй с телефона жалуется
  const B = await game('B', { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }); await wait(1500); await same(B);
  const cdp = await B.context().newCDPSession(B), ev = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((q, id) => ({ x: q[0], y: q[1], id })) }), tap = async (x, y) => { await ev('touchStart', [[x, y]]); await wait(80); await ev('touchEnd', []); await wait(500); };
  await tap(358, 133); await wait(300); await B.screenshot({ path: out + '/mod_B1.png' });
  await tap(195, 358); await wait(400); await B.screenshot({ path: out + '/mod_B2.png' });
  await tap(195, 266); await wait(1200); await B.screenshot({ path: out + '/mod_B3.png' });
  // Модератор
  const open = async (o) => { const p = await (await b.newContext({ locale: 'ru-RU', timezoneId: 'Europe/Prague', ...o })).newPage(); watch(p, 'M'); await p.goto(url + 'admin'); return p; };
  b.contexts().forEach((c) => c.setDefaultTimeout(90000));
  const M = await open({ viewport: { width: 1280, height: 800 } }); await M.fill('#pw', 'не тот'); await M.click('#login button'); await M.waitForSelector('#why:not(:empty)'); check(/не подош/.test(await M.textContent('#why')), 'неверный пароль: ' + await M.textContent('#why'));
  await M.fill('#pw', pw); await M.click('#login button'); await M.waitForSelector('#app:not([hidden])'); await M.waitForSelector('.card canvas'); await wait(4000); await M.screenshot({ path: out + '/mod_M1.png' });
  check((await M.textContent('#open')) === '1', 'одна жалоба: ' + (await M.textContent('.card .what')));
  await M.click('text=Автор и его работы'); await M.waitForSelector('text=Скрыть всё и забанить'); await wait(3000); await M.screenshot({ path: out + '/mod_M2.png' });
  await M.click('button:text-is("Час")'); await wait(600); await M.screenshot({ path: out + '/mod_M3.png' });
  await M.click('text=Скрыть всё и забанить'); await wait(200); await M.click('button.sure'); await wait(2500); await M.screenshot({ path: out + '/mod_M4.png' });
  await same(A); await same(B); await A.mouse.move(430, 250); await A.mouse.down(); await A.mouse.move(500, 280, { steps: 5 }); await A.mouse.up(); await wait(700); await A.screenshot({ path: out + '/mod_A2.png' }); await B.screenshot({ path: out + '/mod_B4.png' });
  await M.click('[data-t=actions]'); await M.click('#panel button:text-is("Отменить")'); await wait(3500); await same(A); await line((t) => [300 + 200 * t, 420]); await same(A); await A.mouse.move(700, 60); await wait(400); await A.screenshot({ path: out + '/mod_A3.png' });
  await M.click('[data-t=actions]'); await wait(700); check(/Отменено/.test(await M.textContent('#panel')), 'журнал: действие отменено'); await M.screenshot({ path: out + '/mod_M5.png' });
  // Модератор с телефона: касание стены
  const P = await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true }); await P.fill('#pw', pw); await P.click('#login button'); await P.waitForSelector('.card canvas'); await wait(3500); await P.screenshot({ path: out + '/mod_P1.png' });
  await P.touchscreen.tap(313, 159); await P.waitForSelector('text=Скрыть всё и забанить', { timeout: 8000 }).catch(() => check(false, 'касание стены не нашло автора')); await wait(1200); await P.screenshot({ path: out + '/mod_P2.png' });
  console.log('ширина', await P.evaluate(() => document.documentElement.scrollWidth));
  await P.click('[data-t=authors]'); await wait(700); await P.screenshot({ path: out + '/mod_P3.png' });
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

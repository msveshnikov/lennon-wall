// Живой сайт: один маленький мазок, плитка сервера, отмена. Следов на стене не остаётся. node tests/live.js <папка>
const { chromium } = require(process.env.PW), out = process.argv[2];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--host-resolver-rules=MAP maxims.top 127.0.0.1'] });
  const p = await (await b.newContext({ viewport: { width: 860, height: 600 }, locale: 'ru-RU' })).newPage(), wait = (ms) => p.waitForTimeout(ms), tiles = [];
  p.on('console', (m) => { if (/ERROR|WARN|отказала/.test(m.text())) console.log(m.text().slice(0, 200)); });
  p.on('response', (r) => { if (/\/tiles\//.test(r.url())) tiles.push(r.status() + ' ' + r.headers()['cache-control'] + ' ' + r.url().split('/tiles/')[1]); });
  const same = () => p.waitForFunction(() => window.wallState?.online && window.wallState.same, null, { timeout: 90000 }), st = async (n) => { await p.mouse.move(700, 60); await wait(1200); console.log(n, await p.evaluate(() => JSON.stringify(window.wallState))); await p.screenshot({ path: `${out}/live_${n}.png` }); };
  await p.goto('https://maxims.top/wall/?state&noscale'); await p.waitForFunction(() => window.wallState, null, { timeout: 90000 }); await same();
  await p.mouse.move(430, 250); for (let i = 0; i < 7; i++) { await p.mouse.wheel(0, -120); await wait(150); } await wait(1500); await same(); await p.keyboard.press('2'); await st(0);
  for (let i = 0; i <= 12; i++) { await p.mouse.move(400 + i * 6, 300 + (i % 3) * 4); if (!i) await p.mouse.down(); await wait(40); } await p.mouse.up();
  await wait(1000); await same(); await st(1); await p.keyboard.press('Control+z'); await wait(1500); await same(); await st(2);
  console.log(tiles.length, tiles.slice(0, 2).join('\n')); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });

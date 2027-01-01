// Первый взгляд и приближение. Мазки, сделанные секунду назад, видны сразу, как открылся занавес, и вблизи, и на медленной связи;
// при приближении картинка не остаётся размытой. tests/run_e2e.sh <папка> first
const { chromium } = require(process.env.PW), { execSync } = require('child_process'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const [url, out] = process.argv.slice(2), { Bot } = require('./bot.js'), PORT = 8197;
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
  const bot = new Bot(PORT); await bot.ready;
  const line = async (y, rgb, n = 14) => { const l = bot.begin({ tool: 1, paint: 1, rgb, radius: 60 * 8, seed: y }); for (let i = 0; i < n; i++) { bot.chunk(l, i, [(5700 + i * 250) * 8, y * 8, (5850 + i * 250) * 8, (y + 30) * 8]); await wait(20); } bot.end(l, n); };
  const diff = (a, c, y) => execSync(`${process.env.P} -c "
import sys,numpy as np
from PIL import Image
a,b=[np.asarray(Image.open(f).convert('RGB')).astype(int) for f in sys.argv[1:3]]
d=abs(a-b).max(2)>24;y=sys.argv[3]; print(int(d[int(y):].sum()),int(d[:int(y)].sum()))" ${a} ${c} ${y}`).toString().trim().split(' ').map(Number); // ниже карты и сама карта: она вся из мелких плиток, далёкое свежее доходит до неё за несколько секунд
  for (const [name, o, slow] of (process.env.ONLY ? [['desk', { viewport: { width: 1000, height: 640 } }, 0]] : [['desk', { viewport: { width: 1000, height: 640 } }, 0], ['phone', { viewport: { width: 390, height: 780 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true }, 0], ['slow', { viewport: { width: 1000, height: 640 } }, 1]])) {
    const p = await (await b.newContext({ locale: 'ru-RU', ...o })).newPage();
    p.on('console', (m) => { if (/ERROR/.test(m.text())) { bad++; console.log(name, m.text().slice(0, 300)); } }); p.on('pageerror', (e) => { bad++; console.log(name, String(e)); });
    if (slow) { const c = await p.context().newCDPSession(p); await c.send('Network.enable'); await c.send('Network.emulateNetworkConditions', { offline: false, latency: 300, downloadThroughput: 1.2e6, uploadThroughput: 2e5 }); }
    const t0 = Date.now(); let run = true;
    const work = (async () => { for (let i = 0; run; i++) { await line(700 + (i * 97) % 1100, [0xff0000, 0x00c0ff, 0xffe000][i % 3]); await wait(300); } })(); // рисуют всё время, пока он входит
    await p.goto(url + '?state&noscale'); await wait(1500); if (name === 'phone') await p.screenshot({ path: `${out}/first_curtain.png` });
    await wait(slow ? 9000 : 3000); run = false; await work; const told = Date.now();
    if (await p.locator('#curtain').count() === 0) console.log('    занавес открылся раньше, чем перестали рисовать');
    await p.waitForSelector('#curtain', { state: 'detached', timeout: 200000 }); await p.screenshot({ path: `${out}/first_${name}_0.png` }); console.log(name, 'открылась через', (Date.now() - t0) / 1000, 'с');
    await wait(9000); await p.waitForFunction(() => window.wallState?.same, null, { timeout: 60000 }); await p.screenshot({ path: `${out}/first_${name}_1.png` });
    const [d, map] = diff(`${out}/first_${name}_0.png`, `${out}/first_${name}_1.png`, name === 'phone' ? 208 : 108); check(d < 60, `первый кадр уже такой, каким остался: изменилось точек ${d}, на карте ${map}`);
    if (name !== 'phone') { // приблизить рывком
      await wait(6000); await p.mouse.move(500, 250); const was = await p.evaluate(() => window.wallState);
      for (let i = 0; i < 12; i++) { await p.mouse.wheel(0, -120); await wait(60); } await wait(1500);
      const s = await p.evaluate(() => ({ ...window.wallState, ...window.wallTiles.stat() })); console.log('   ', JSON.stringify(s)); check(s.blurN - was.blurN <= 10, /* без видеокарты кадр 200 мс и плитка идёт ровно два; на устройстве это десятки мс */ `приблизил в 7 раз за секунду: кадров ${s.frames - was.frames}, размытых ${s.blurN - was.blurN} (${s.blur - was.blur} мс)`); await p.screenshot({ path: `${out}/first_${name}_2.png` });
    }
    await p.context().close();
  }
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

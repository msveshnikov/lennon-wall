// Вход, когда другие рисуют не отрываясь: занавес не ждёт тишины, а под мазками нет ни дыр, ни размытых пятен.
// tests/run_e2e.sh <папка> enter
const { chromium } = require(process.env.PW), { execSync } = require('child_process'), { Bot } = require('./bot.js'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const [url, out] = process.argv.slice(2);
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  let bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
  for (const n of [1, 3]) {
    let run = true; const crew = Array.from({ length: n }, () => new Bot(8197)); await Promise.all(crew.map((q) => q.ready));
    const work = crew.map(async (q, k) => {
      for (let j = 0; run; j++) {
        const l = q.begin({ tool: 0, paint: 0, rgb: [0xff0000, 0x00ff00, 0x0000ff][k], radius: 300, seed: j + 1 }), at = (i) => [(5000 + k * 600 + 500 * Math.cos(i * .05)) * 8 | 0, (1200 + 300 * Math.sin(i * .07)) * 8 | 0]; let i = 0;
        for (; run && i < 400; i++) { q.chunk(l, i, [...at(i), ...at(i + .5)]); await wait(45); }
        q.end(l, i);
      }
    });
    await wait(3000);
    const p = await (await b.newContext({ viewport: { width: 860, height: 600 }, locale: 'ru-RU' })).newPage(); p.on('pageerror', (e) => { bad++; console.log(String(e)); });
    await p.goto(url + '?state&noscale'); await p.waitForFunction(() => window.wallState?.online, null, { timeout: 120000 }); const f = await p.evaluate(() => window.wallState.frames);
    await p.waitForSelector('#curtain', { state: 'detached', timeout: 90000 }); const s = await p.evaluate(() => window.wallState), a = `${out}/enter_${n}_0.png`, c = `${out}/enter_${n}_1.png`; await p.screenshot({ path: a });
    check(!crew.some((q) => q.closed), `рисуют ${n}, занавес открылся посреди рисования, кадров ${s.frames - f}, живых плиток ${s.live}, ботов отключено ${crew.filter((q) => q.closed).length}`);
    run = false; await Promise.all(work); await wait(8000); await p.waitForFunction(() => window.wallState.same, null, { timeout: 60000 }); await p.screenshot({ path: c });
    // Чистая краска ботов могла добавиться, всё остальное обязано остаться прежним
    const d = +execSync(`${process.env.P} -c "
import sys,numpy as np
from PIL import Image
a,b=[np.asarray(Image.open(f).convert('RGB')).astype(int)[110:475,60:790] for f in sys.argv[1:]]
print(int(((abs(a-b).max(2)>40)&(b.max(2)-b.min(2)<120)).sum()))" ${a} ${c}`);
    // Нарисованное до входа уже на месте: чистой краски ботов в первом кадре почти столько же, сколько в конце
    const pure = execSync(`${process.env.P} -c "
import sys,numpy as np
from PIL import Image
print(*[int((lambda q:(q.max(2)-q.min(2)>170).sum())(np.asarray(Image.open(f).convert('RGB')).astype(int)[110:475,60:750])) for f in sys.argv[1:]])" ${a} ${c}`).toString().trim().split(' ').map(Number);
    check(pure[1] < 500 || pure[0] > pure[1] * 0.5, `чужая краска видна сразу: точек ${pure[0]} из ${pure[1]}`);
    check(d < 400, `кроме новой краски ничего не изменилось: точек ${d}`); await p.context().close(); for (const q of crew) q.ws.close(); await wait(1000);
  }
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

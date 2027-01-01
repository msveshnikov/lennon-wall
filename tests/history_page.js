// Страница таймлапса: node tests/history_page.js <адрес> <папка снимков>. Показ, перемотка, звук. Слышать робот не может, но видит, что и когда играет
const { chromium, devices } = require(process.env.PW);
(async () => {
  const [url, out] = process.argv.slice(2); let bad = 0; const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '  да ' : '  НЕТ', t); };
  const b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--host-resolver-rules=MAP maxims.top 127.0.0.1'] });
  for (const [name, opt] of [['pc', { viewport: { width: 1440, height: 810 } }], ['phone', { ...devices['iPhone 13'], defaultBrowserType: undefined }]]) {
    const c = await b.newContext({ ...opt, locale: 'ru-RU' }), p = await c.newPage(), errs = []; console.log(name);
    p.on('pageerror', (e) => errs.push(String(e))); p.on('response', (r) => { if (r.status() >= 400) errs.push(r.status() + r.url()); });
    // headless играет звук и без касания, настоящие браузеры нет: изображаем запрет
    await p.addInitScript(() => { const A = window.AudioContext, ok = () => navigator.userActivation.hasBeenActive; window.AudioContext = class extends A { constructor(o) { super(o); if (!ok()) super.suspend(); } resume() { return ok() ? super.resume() : Promise.reject(new Error('нет касания')); } }; });
    const st = () => p.evaluate(() => ({ ...wallHistory.state(), ...wallSound.stat() })), wait = (ms) => p.waitForTimeout(ms);
    await p.goto(url); await p.waitForFunction(() => wallHistory.state().opened, null, { timeout: 60000 }); await wait(800);
    let s = await st(); check(s.pos > 5 && s.playing, 'играет сразу'); check(s.state !== 'running' && await p.locator('#sound.ask').count() === 1, 'до касания тихо, кнопка звука зовёт'); await p.screenshot({ path: `${out}/hist_${name}0.png` });
    await p.click('#sound'); await p.waitForFunction(() => wallSound.stat().street, null, { timeout: 15000 }); s = await st(); check(!s.muted && s.state === 'running' && s.files.length === 12, 'первое касание кнопки включает звук, а не выключает');
    const live = new Set(); for (let i = 0; i < 100; i++) { for (const v of (await st()).live) live.add(v); await wait(100); } s = await st(); for (const v of s.hist) if (v[0] === '!') live.add(v);
    check(live.size >= 2, 'звучали: ' + [...live].join(', ')); await p.screenshot({ path: `${out}/hist_${name}1.png` });
    await p.click('#play'); await wait(600); check(!(await st()).live.length, 'пауза: инструменты замолчали');
    await p.evaluate(() => { wallHistory.seek(wallHistory.state().last / 2); }); await wait(500); check(!(await st()).live.length && (await st()).slow === 0, 'перемотка тихая и догружена');
    await p.click('#sound'); check((await st()).muted, 'кнопка выключает звук'); await p.reload(); await p.waitForFunction(() => wallHistory.state().opened); await wait(300); check((await st()).muted && await p.locator('#sound.ask').count() === 0, 'после перезагрузки помнит тишину');
    await p.click('#sound'); await wait(300); check(!(await st()).muted, 'и включает обратно'); check(!errs.length, 'ошибок: ' + errs.join(' | ')); await c.close();
  }
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: всё верно'); await b.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

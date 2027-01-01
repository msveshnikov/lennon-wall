'use strict';
// Счёт людей по дням: кто пришёл, кто рисовал и сколько, кто вернулся; старые мазки из журнала; свои проверки не в счёт. node tests/visits.js <пустая папка>
const { spawn, execFileSync } = require('child_process'), fs = require('fs'), path = require('path'), { DatabaseSync } = require('node:sqlite');
const { Bot } = require('./bot.js'), { dayOf } = require('../server/visits.js');
const dir = process.argv[2], root = path.join(__dirname, '..'), PORT = 8195, wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.symlinkSync(root + '/build/zero', dir + '/zero');
const pw = execFileSync('node', [root + '/tools/password.js', dir]).toString().trim();
let srv;
const up = () => new Promise((ok) => { srv = spawn('node', ['--no-warnings', root + '/server/server.js'], { env: { ...process.env, PORT, DATA: dir, PUBLISH_MS: 500, COUNT_LOCAL: 0 }, stdio: ['ignore', 'pipe', 'inherit'] }); srv.stdout.on('data', (d) => { if (/"start"/.test(d)) ok(); }); });
const down = () => new Promise((ok) => { srv.once('exit', ok); srv.kill(); });
const man = async (ip, token) => { const b = new Bot(PORT, token, ip ? { 'x-real-ip': ip } : {}); await b.ready; b.view(1000, 1000, 3000, 2000, 0); await wait(60); return b; };
const draw = async (b, ms) => { const l = b.begin({ tool: 0, paint: 0, rgb: 0xff0000, radius: 200, seed: 5 }), t = Date.now(); let k = 0; while (Date.now() - t < ms) { b.chunk(l, k, [12000 + k * 80, 9000, 12040 + k * 80, 9000]); k++; await wait(50); } b.end(l, k); await wait(60); };
(async () => {
  await up();
  let jar;
  const U = `http://127.0.0.1:${PORT}/wall/admin`, login = async () => { jar = (await fetch(U + '/login', { method: 'POST', headers: { 'x-wall-admin': '1' }, body: JSON.stringify({ password: pw }) })).headers.get('set-cookie').split(';')[0]; };
  const days = async () => (await fetch(U + '/days', { headers: { cookie: jar } })).json();
  await login();
  check((await fetch(U + '/days')).status === 401, 'без входа не отдаёт');
  const A = await man('5.5.5.1'), B = await man('5.5.5.2'), C = await man('5.5.5.3'), me = await man('');
  await draw(A, 1500); await wait(500); await draw(A, 500); await draw(me, 300);
  A.ws.close(); await wait(100);
  const A2 = await man('5.5.5.9', A.token); await draw(A2, 300); A2.ws.close(); B.flag(0, 12100, 9000); await wait(400);
  let r = await days(), d = r.list[0];
  check(d.day === dayOf(Date.now()) && d.came === 3 && d.fresh === 3, `пришли трое, свой не в счёт: ${d.came}`);
  check(d.painted === 1 && d.strokes === 3, `рисовал один, мазков ${d.strokes}`);
  check(d.paint > 2300 && d.paint < 3600, `время рисования с короткой паузой: ${d.paint} мс`);
  check(d.peak === 4 && d.reports === 1 && d.rolls === 0, `вместе ${d.peak}, жалоб ${d.reports}`);
  await down();
  // Прошлое: 20 дней назад пришли десять, назавтра вернулись четверо, через неделю трое (один дважды), ещё один через три недели
  const db = new DatabaseSync(dir + '/wall.db'), T = d.day, put = db.prepare('INSERT OR IGNORE INTO days (day, who, strokes, paint) VALUES (?, ?, ?, ?)'), who = (i) => Buffer.from(String(i).padStart(8, '0'));
  for (let i = 0; i < 10; i++) put.run(T - 20, who(i), i < 6 ? 3 : 0, i < 6 ? 120e3 : 0);
  for (const i of [0, 1, 2, 3]) put.run(T - 19, who(i), 1, 60e3);
  for (const [i, k] of [[0, 7], [0, 9], [1, 13], [5, 8], [6, 15]]) put.run(T - 20 + k, who(i), 0, 0);
  for (let i = 20; i < 25; i++) put.run(T - 1, who(i), 0, 0);
  put.run(T, who(20), 0, 0);
  db.exec(`UPDATE meta SET v = ${T - 20} WHERE k = 'visits_since'`); db.close();
  await up(); await login(); r = await days();
  const q = (n) => r.list.find((v) => v.day === T - n);
  check(r.list.length === 21, `пустые дни на месте: ${r.list.length}`);
  check(q(20).fresh === 10 && q(20).next === 4 && q(20).week === 3 && q(20).painted === 6, `из десяти назавтра ${q(20).next}, через неделю ${q(20).week}`);
  check(q(19).came === 4 && q(19).fresh === 0, 'вернувшиеся не новые');
  check(q(1).fresh === 5 && q(1).next === 1, 'вчерашние: один уже вернулся сегодня');
  if (process.env.PW) { // как это выглядит
    const { chromium } = require(process.env.PW), b = await chromium.launch({ executablePath: process.env.CHROME, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
    for (const [n, o] of [['pc', { viewport: { width: 1280, height: 800 }, screen: { width: 1280, height: 800 } }], ['phone', { viewport: { width: 360, height: 740 }, screen: { width: 360, height: 740 }, isMobile: true, hasTouch: true }]]) {
      const p = await (await b.newContext({ locale: 'ru-RU', deviceScaleFactor: 2, ...o })).newPage(); p.on('pageerror', (e) => { bad++; console.log(String(e)); });
      await p.route('**/wall/base/manifest.json', (v) => v.fulfill({ body: fs.readFileSync(root + '/build/base/manifest.json') }));
      await p.goto(U); await p.fill('#pw', pw); await p.click('#login button'); await p.waitForSelector('#app:not([hidden])'); await p.click('[data-t=days]'); await p.waitForSelector('table'); await wait(500);
      const w = await p.evaluate(() => [document.documentElement.scrollWidth - screen.width, document.getElementById('panel').scrollWidth - document.getElementById('panel').clientWidth, document.getElementById('tabs').scrollWidth - document.getElementById('tabs').clientWidth]);
      check(w.every((v) => v <= 0), `${n}: ничего не вылезает ${w}`);
      await p.screenshot({ path: `${dir}/days_${n}.png` }); await p.evaluate(() => { document.getElementById('panel').scrollTop = 1e5; }); await wait(200); await p.screenshot({ path: `${dir}/days_${n}2.png` });
    }
    await b.close();
  }
  await down();
  // Сервер до этой версии: таблицы days не было, рисовавшие берутся из журнала
  const old = new DatabaseSync(dir + '/wall.db'); old.exec("DROP TABLE days; DELETE FROM meta WHERE k = 'visits_since'"); old.close();
  await up(); await login(); d = (await days()).list[0];
  check(d.painted === 2 && d.strokes === 4 && d.paint > 2300, `из журнала: рисовали ${d.painted}, мазков ${d.strokes}, ${d.paint} мс`);
  await down();
  console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); srv?.kill(); process.exit(1); });

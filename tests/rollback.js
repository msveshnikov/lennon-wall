'use strict';
/* Условие готовности этапа 3: откат автора с сотней мазков возвращает стену, а чужие работы поверх целы. Плюс жалобы, бан, период, отмена действий,
 * сбой сразу после отката и вход модератора. Всё через настоящий сервер на временной папке. node tests/rollback.js <пустая папка> [мазков у нарушителя] */
const fs = require('fs'), path = require('path'), { spawn, execFileSync } = require('child_process');
const { Bot } = require('./bot.js'), { Store } = require('../server/store.js'), { replay } = require('./replay.js');
const dir = process.argv[2], N = +process.argv[3] || 130, PORT = 8195, wait = (ms) => new Promise((r) => setTimeout(r, ms)), U = `http://127.0.0.1:${PORT}/wall/admin`;
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.symlinkSync(path.join(__dirname, '../build/zero'), dir + '/zero');
let srv, bad = 0, jar = ''; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
async function up() {
  srv = spawn('node', ['--no-warnings', path.join(__dirname, '../server/server.js')], { env: { ...process.env, PORT, DATA: dir, PUBLISH_MS: 500, SNAP_CHUNKS: 12 }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok) => { srv.stdout.on('data', (d) => { for (const l of String(d).split('\n')) { if (/"start"/.test(l)) { console.log('запуск', l); ok(); } else if (/error|fatal|"admin"/.test(l)) console.log(l); } }); });
}
const down = async (sig) => { const e = new Promise((r) => srv.on('exit', r)); srv.kill(sig); await e; };
async function call(p, body, headers = {}) {
  const go = () => fetch(U + p, body ? { method: 'POST', body: JSON.stringify(body), headers: { 'x-wall-admin': '1', cookie: jar, ...headers } } : { headers: { cookie: jar, ...headers } });
  const r = await go().catch((e) => { if (e.cause?.code !== 'UND_ERR_SOCKET') throw e; return go(); }); // пока тест считал, сервер закрыл простаивающее соединение
  const c = r.headers.get('set-cookie'); if (c) jar = c.split(';')[0];
  return { code: r.status, d: await r.json().catch(() => null) };
}
let rs = 777; const rnd = (a, b) => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return a + (rs / 0x7fffffff) * (b - a); };
const KIND = [[0, 0, 14, 60], [1, 1, 10, 50], [1, 2, 8, 40], [2, 3, 3, 14], [3, 4, 5, 24], [4, 1, 40, 120], [6, 1, 46, 46]];
async function paint(b, n, pause = 15) {
  for (let i = 0; i < n && !b.closed; i++) {
    const k = KIND[Math.floor(rnd(0, KIND.length))], one = k[0] >= 5; let x = rnd(8300, 9300), y = rnd(500, 1500), a = rnd(0, 6.28);
    const l = b.begin({ tool: k[0], paint: k[1], variant: Math.floor(rnd(0, 3.99)), rgb: Math.floor(rnd(0, 0xffffff)), radius: Math.round(rnd(k[2], k[3]) * 8), seed: Math.floor(rnd(1, 2e9)), angle: Math.floor(rnd(0, 1023)) }), chunks = one ? 1 : Math.floor(rnd(2, 7));
    for (let c = 0; c < chunks; c++) { const p = []; for (let q = 0; q < (one ? 1 : 6); q++) { p.push(Math.round(x * 8), Math.round(y * 8)); a += rnd(-.4, .4); x += Math.cos(a) * 9; y += Math.sin(a) * 9; } b.chunk(l, c, p); await wait(pause); }
    b.end(l, chunks); await wait(pause);
  }
}
const db = (f) => { const s = new Store(dir + '/wall.db', 1); try { return f(s.db); } finally { s.close(); } };
const settle = async () => { for (let t = 0, was = ''; t < 60; t++) { await wait(1000); const now = JSON.stringify((await call('/state')).d.tiles); if (now === was) return; was = now; } };
/** Опубликованная стена = журнал. Возвращает содержимое плиток */
async function wallIs(what) {
  await settle(); const b = new Bot(PORT); await b.ready; await wait(200); const r = replay(dir, b.tiles); b.ws.terminate();
  check(!r.differ && !r.forgotten && r.compared > 50, `${what}: стена = журналу, файлов ${r.compared}, отличий ${r.differ}, скрыто мазков ${r.hidden}`);
  return new Map([...b.tiles].map(([k, t]) => [k, t.v ? fs.readFileSync(`${dir}/tiles/1/${k}_${t.v}_c.webp`).toString('base64') : '']));
}
// Плитка без файла ('') это начальный рисунок, её сверяет wallIs
const equal = (a, b) => [...a].filter(([k, v]) => v && b.get(k) && v !== b.get(k)).length;
const mine = (key) => db((d) => d.prepare('SELECT u.id, u.ban, count(s.id) n, sum(s.hidden = 0) v FROM users u JOIN strokes s ON s.user = u.id WHERE u.token = ?').get(require('crypto').createHash('sha256').update(key).digest()));
(async () => {
  const pw = execFileSync('node', [path.join(__dirname, '../tools/password.js'), dir]).toString().trim();
  await up();
  console.log('Вход');
  check((await call('/state')).code === 401 && (await call('/act', { kind: 'ban', user: 1 })).code === 401, 'без входа ничего не отдаёт и не делает');
  check((await call('/login', { password: 'нет' })).code === 403, 'неверный пароль');
  check((await fetch(U + '/login', { method: 'POST', body: JSON.stringify({ password: pw }) })).status === 403, 'чужая форма без заголовка');
  check((await call('/login', { password: pw })).code === 200 && (await call('/state')).code === 200, 'верный пароль');
  const good = jar; jar = good.replace(/=\d/, '=9'); check((await call('/state')).code === 401, 'подделанная cookie'); jar = good;
  const crew = Array.from({ length: 3 }, () => new Bot(PORT)); await Promise.all(crew.map((b) => b.ready)); const [bad1, ann, bob] = crew; crew.forEach((b) => b.view(8000, 300, 9700, 1700, 0));
  console.log('Рисуют трое, у нарушителя мазков:', N);
  await Promise.all([paint(bad1, N, N > 300 ? 2 : 15), paint(ann, 40, 40), paint(bob, 40, 40)]); await wait(500);
  // Отменённое самим автором откат не должен потом вернуть
  bad1.undo([[...bad1.ids.values()].pop()]); await wait(300); check(bad1.undone.length === 1, 'автор сам отменил один мазок');
  const full = await wallIs('до отката');
  console.log('Жалоба');
  // Одинокий мазок в чистом месте: жалоба обязана найти именно его
  const l = bad1.begin({ tool: 1, paint: 1, rgb: 0xff0000, radius: 240, seed: 5 }); bad1.chunk(l, 0, [12000, 12000, 13600, 12000]); bad1.end(l, 1); await wait(400);
  ann.flag(1, 12800, 12000); bob.flag(0, 12800, 12010); ann.flag(1, 12800, 12000); ann.flag(2, 12800, 12000 + 8 * 200); await wait(1200);
  check(ann.flags.join() === '0,0,1' && bob.flags.join() === '0', `ответы: ${ann.flags} / ${bob.flags}; мимо краски: здесь только начальный рисунок`);
  let r = (await call('/reports')).d; check(r.length === 1 && r[0].stroke === bad1.ids.get(l) && r[0].reasons[1] === 1 && r[0].reasons[0] === 1, 'жалобы сложились по мазку, повтор не считается');
  check((await call('/under?x=1600&y=1500')).d[0]?.id === bad1.ids.get(l), 'модератор находит мазок касанием');
  const rej = (await call('/act', { kind: 'reject', stroke: r[0].stroke })).d; check((await call('/reports')).d.length === 0, 'жалоба отклонена'); await call('/act', { kind: 'undo', action: rej.action }); check((await call('/reports')).d.length === 1, 'и возвращена');
  const one = (await call('/act', { kind: 'hide', stroke: r[0].stroke })).d; await wait(300); check(one.strokes === 1 && (await call('/reports')).d.length === 0 && ann.undone.includes(r[0].stroke), 'скрыт один мазок, у зрителей он исчез сразу');
  const without = await wallIs('скрыт один'); check(equal(full, without) === 0, 'стена как до него');
  await call('/act', { kind: 'undo', action: one.action }); const again = await wallIs('скрытие отменено'); check(equal(full, again) > 0, 'мазок вернулся');
  console.log('Откат автора и бан, пока он и другие рисуют');
  const id = mine(bad1.token).id; const before = mine(bad1.token), work = Promise.all([paint(bad1, 60, 30), paint(ann, 12, 60)]); await wait(700);
  const t0 = Date.now(), ban = (await call('/act', { kind: 'ban', user: id })).d; console.log('    ответ за', Date.now() - t0, 'мс, скрыто', ban.strokes); await work; await wait(500);
  const after = mine(bad1.token); check(after.v === 0 && after.ban === 1 && ban.strokes >= before.v, `у автора видно ${after.v} из ${after.n}`);
  check(bad1.mute === 1 && /ban/.test(bad1.closed), 'он узнал о бане и рисовать не может: ' + bad1.closed);
  const others = mine(ann.token).v + mine(bob.token).v; check(others === 92 && !ann.closed && !bob.closed, 'чужие мазки все на месте: ' + others);
  await wallIs('после отката');
  const back = new Bot(PORT, bad1.token); await back.ready; await wait(200); check(back.mute === 1 && !back.closed, 'после бана можно смотреть');
  const fresh = new Bot(PORT); await fresh.ready; await wait(200); check(fresh.mute === 2, 'новый человек с того же адреса час не рисует'); fresh.begin({ tool: 0, paint: 0, rgb: 0, radius: 272, seed: 5 }); await wait(200); check(/ban/.test(fresh.closed), 'и сервер это проверяет');
  await paint(ann, 2); await wait(300); check(!ann.closed && mine(ann.token).v === 54, 'остальные с этого адреса рисуют');
  console.log('kill -9 сразу после отмены отката'); 
  await call('/act', { kind: 'undo', action: ban.action }); await down('SIGKILL'); await up(); jar = good; check((await call('/state')).code === 200, 'вход модератора пережил перезапуск');
  const ret = mine(bad1.token); check(ret.v === ban.strokes && ret.ban === 0 && ret.n > ret.v, `вернулось ${ret.v}, своя отмена автора осталась в силе, бан снят`); await wallIs('откат отменён, после сбоя');
  console.log('Период');
  const tm = db((d) => d.prepare('SELECT time FROM strokes WHERE user = ? AND hidden = 0 ORDER BY time').all(id).map((q) => q.time)), a = tm[20], b = tm[60], want = tm.filter((t) => t >= a && t <= b).length;
  const per = (await call('/act', { kind: 'period', user: id, t0: a, t1: b })).d; check(per.strokes === want && mine(bad1.token).v === ret.v - want, `скрыто за период ${per.strokes}`);
  const all = (await call('/act', { kind: 'ban', user: id })).d; await call('/act', { kind: 'undo', action: per.action }); check(mine(bad1.token).v === per.strokes && mine(bad1.token).ban === 1, 'отмена первого действия не трогает второе и бан');
  await down('SIGTERM'); await up(); await wallIs('после перезапуска');
  await call('/act', { kind: 'undo', action: all.action }); await call('/act', { kind: 'unban', user: id }); check(mine(bad1.token).ban === 0, 'бан снят');
  const acts = (await call('/actions')).d; check(acts.length === 6 && acts.filter((q) => q.undone).length === 5, 'журнал действий: ' + acts.map((q) => q.kind + (q.undone ? '*' : '')).join(' '));
  const w = (await call('/author?id=' + id)).d; check(w.strokes.length === w.n && w.strokes.every((s) => s.p.length), `страница автора: ${w.strokes.length} мазков`);
  let codes = []; for (let i = 0; i < 10; i++) codes.push((await call('/login', { password: 'x' + i })).code); check(codes[9] === 429, 'подбор пароля упирается в предел: ' + codes);
  for (const q of [...crew, back, fresh]) if (q.bad) check(false, q.bad);
  await down('SIGTERM'); console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); srv?.kill('SIGKILL'); process.exit(1); });

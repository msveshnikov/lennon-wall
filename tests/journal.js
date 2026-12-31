'use strict';
/* Проверка сервера без браузера, на своей временной папке данных:
 *  1. шестеро рисуют в одном месте, кто-то отменяет, сервер убивают на ходу и поднимают снова;
 *  2. опубликованная стена обязана байт в байт совпасть с чистым проигрыванием журнала, все уровни;
 *  3. зритель, вошедший посреди мазка, получает все порции, которых нет в скачанных плитках.
 * node tests/journal.js <пустая папка> */
const fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const { Bot } = require('./bot.js'), { Store, tileXY } = require('../server/store.js'), { replay } = require('./replay.js');
const dir = process.argv[2], PORT = 8196, wait = (ms) => new Promise((r) => setTimeout(r, ms));
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); fs.symlinkSync(path.join(__dirname, '../build/zero'), dir + '/zero');
let srv, bad = 0; const check = (ok, what) => { console.log(ok ? '  да ' : '  НЕТ', what); if (!ok) bad++; };
async function up() {
  srv = spawn('node', ['--no-warnings', path.join(__dirname, '../server/server.js')], { env: { ...process.env, PORT, DATA: dir, PUBLISH_MS: 500, SNAP_CHUNKS: 12 }, stdio: ['ignore', 'pipe', 'inherit'] });
  const t = Date.now();
  await new Promise((ok) => { srv.stdout.on('data', (d) => { for (const l of String(d).split('\n')) { if (/"start"/.test(l)) { console.log('запуск', l, Date.now() - t, 'мс'); ok(); } else if (l && !/"ev":"tiles"/.test(l)) console.log(l); } }); });
}
let rs = 12345; const rnd = (a, b) => { rs = (rs * 1103515245 + 12345) & 0x7fffffff; return a + (rs / 0x7fffffff) * (b - a); };
const KIND = [[0, 0, 14, 60], [0, 0, 4, 12], [1, 1, 10, 50], [1, 2, 8, 40], [2, 3, 3, 14], [3, 4, 5, 24], [4, 1, 40, 120], [5, 1, 90, 200], [6, 1, 46, 46]];
async function paint(b, n) {
  for (let i = 0; i < n && !b.closed; i++) {
    const k = KIND[Math.floor(rnd(0, KIND.length))], r = rnd(k[2], k[3]), one = k[0] >= 5;
    let x = rnd(8300, 9300), y = rnd(500, 1500), a = rnd(0, 6.28);
    const sten = !one && rnd(0, 1) < 0.25 ? { id: 1 + Math.floor(rnd(0, 6.99)), x: Math.round(x * 8), y: Math.round(y * 8), angle: Math.floor(rnd(0, 1023)), size: Math.round(rnd(150, 500)) } : null;
    const l = b.begin({ tool: k[0], paint: k[1], variant: Math.floor(rnd(0, 3.99)), rgb: Math.floor(rnd(0, 0xffffff)), radius: Math.round(r * 8), seed: Math.floor(rnd(1, 2e9)), angle: Math.floor(rnd(0, 1023)), mirror: rnd(0, 1) < .5 ? 1 : 0, sten });
    const chunks = one ? 1 : Math.floor(rnd(2, 14));
    for (let c = 0; c < chunks && !b.closed; c++) {
      const p = [];
      for (let q = 0; q < (one ? 1 : 6); q++) { p.push(Math.round(x * 8), Math.round(y * 8)); a += rnd(-.4, .4); x += Math.cos(a) * 9; y += Math.sin(a) * 9; }
      b.chunk(l, c, p); await wait(25);
    }
    b.end(l, chunks); await wait(rnd(10, 80));
    if (b.mayUndo && rnd(0, 1) < 0.35 && b.ids.has(l)) { b.undo([b.ids.get(l)]); b.undos = (b.undos || 0) + 1; }
  }
}
/** Дождаться, пока плитки учтут все порции журнала и 2 с ничего не меняется */
const caught = async (b) => {
  const db = new Store(dir + '/wall.db', 1), rows = db.db.prepare('SELECT tile, max(seq) m FROM tile_chunks GROUP BY tile').all().map((r) => [tileXY(r.tile), r.m]); db.close();
  let was = '', still = 0;
  for (let i = 0; i < 600; i++) {
    await wait(100); const now = JSON.stringify([...b.tiles.values()].map((t) => [t.v, t.a])); still = now === was ? still + 1 : 0; was = now;
    if (still >= 20 && rows.every(([k, m]) => b.tiles.get(`0/${k.x}_${k.y}`).a >= m)) return true;
  }
  return false;
};
(async () => {
  await up();
  const crew = Array.from({ length: 6 }, () => new Bot(PORT)); await Promise.all(crew.map((b) => b.ready));
  crew.forEach((b, i) => { b.mayUndo = i % 2 === 0; b.view(8000, 300, 9700, 1700, 0); });
  let work = Promise.all(crew.map((b) => paint(b, 24)));
  await wait(2600);
  // Вошедший посреди чужих мазков
  const guest = new Bot(PORT); await guest.ready; const seen = new Map([...guest.tiles].map(([k, t]) => [k, t.a])); guest.view(8000, 300, 9700, 1700, 0);
  await wait(1500); const far = new Bot(PORT); await far.ready; far.view(0, 0, 10240, 2560, 4); await wait(400); const had = far.strokes.size;
  const other = new Bot(PORT); await other.ready; other.view(0, 0, 1000, 1000, 0);
  await wait(500); check(guest.around > 0, 'видно, где рисуют другие: ' + guest.around);
  await work; await wait(300);
  crew[1].undo([[...crew[0].ids.values()][3]]); await wait(300); check(crew[1].kept.length === 1, 'чужой мазок отменить нельзя');
  const missing = () => {
    const db = new Store(dir + '/wall.db', 1), gone = new Set(guest.undone), got = new Set([...guest.strokes.values()].flat()); let n = 0, all = 0;
    for (const r of db.db.prepare('SELECT t.tile, t.seq, c.stroke, s.hidden FROM tile_chunks t JOIN chunks c ON c.seq = t.seq JOIN strokes s ON s.id = c.stroke').all()) {
      const k = tileXY(r.tile); if (k.x < 32 || k.x > 37 || k.y < 2 || k.y > 6 || r.hidden || gone.has(r.stroke) || r.seq <= seen.get(`0/${k.x}_${k.y}`)) continue;
      all++; if (!got.has(r.seq)) n++;
    }
    db.close(); return [n, all];
  };
  const [n, all] = missing(); check(n === 0 && all > 100, `вошедший посреди мазка получил все порции новее своих плиток: ${all}, пропущено ${n}`);
  check(far.placed && had > 0 && far.strokes.size === had && [...far.tiles.values()].some((t) => t.v), `издалека: сначала всё, чего ещё нет в плитках (${had}), дальше только плитки`); check(other.strokes.size === 0, 'другому концу стены чужие порции не шлём');
  // Убить на ходу и поднять
  work = Promise.all(crew.map((b) => paint(b, 6))); await wait(1200); console.log('kill -9'); srv.kill('SIGKILL'); await work; await wait(300); await up();
  const back = new Bot(PORT, crew[0].token); await back.ready; check(back.token.equals(crew[0].token) && !back.closed, 'прежний ключ узнан');
  const again = [back, new Bot(PORT), new Bot(PORT)]; await Promise.all(again.map((b) => b.ready)); again.forEach((b) => { b.mayUndo = true; b.view(8000, 300, 9700, 1700, 0); });
  await Promise.all(again.map((b) => paint(b, 6)));
  await wait(400); console.log('SIGTERM'); const down = new Promise((r) => srv.on('exit', r)); srv.kill('SIGTERM'); await down;
  { // пропавший файл плитки сервер обязан собрать заново
    const db = new Store(dir + '/wall.db', 1), t = db.db.prepare('SELECT * FROM tiles WHERE v > 0 ORDER BY a DESC').all().find((r) => tileXY(r.tile).lod < 3), k = tileXY(t.tile); db.close();
    fs.rmSync(`${dir}/tiles/1/${k.lod}/${k.x}_${k.y}_${t.v}_c.webp`); console.log('удалён файл плитки ' + k.lod + '/' + k.x + '_' + k.y);
  }
  await up();
  const last = new Bot(PORT); await last.ready;
  check(await caught(last), 'после запуска всё нарисованное опубликовано');
  for (const b of [...crew, guest, far, other, ...again]) if (b.bad) check(false, b.bad);
  check(crew.every((b) => /^closed$/.test(b.closed)), 'никого не отключили за нарушение: ' + crew.map((b) => b.closed));
  // Чистое проигрывание журнала: с начального рисунка, без снимков
  const r = replay(dir, last.tiles);
  check(r.differ === 0 && r.compared > 50, `стена после сбоя и перезапуска = чистому журналу: порций ${r.chunks}, отменено мазков ${r.hidden}, файлов сверено ${r.compared}, отличий ${r.differ}`);
  check(r.forgotten === 0, 'все изменившиеся плитки опубликованы');
  srv.kill('SIGTERM'); await wait(500); console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: верно'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); srv?.kill('SIGKILL'); process.exit(1); });

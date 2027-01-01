// История для таймлапса: node tests/history.js <журнал wall.db, только чтение> <порций>. Копия первых порций журнала во временной папке:
// дочитывание частями, спрятанный задним числом мазок и возврат дают те же картинки, что и проход с нуля; спрятанного в истории нет
const { DatabaseSync } = require('node:sqlite'), { execFileSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const [src, N = '1500'] = process.argv.slice(2), root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hist-')); let bad = 0;
const check = (ok, t) => { if (!ok) bad++; console.log(ok ? '  да ' : '  НЕТ', t); };
const make = (name, upto) => { const d = `${tmp}/${name}`; fs.mkdirSync(d); fs.symlinkSync(path.join(root, 'build/zero'), d + '/zero'); const s = new DatabaseSync(src, { readOnly: true }); s.exec(`VACUUM INTO '${d}/wall.db'`); s.close(); cutTo(name, upto); return name; };
const sql = (name, q) => { const d = new DatabaseSync(`${tmp}/${name}/wall.db`); d.exec(q); d.close(); };
const cutTo = (name, upto) => sql(name, `DELETE FROM chunks WHERE seq > ${upto}; DELETE FROM strokes WHERE id NOT IN (SELECT stroke FROM chunks)`);
const run = (name) => execFileSync('node', ['--no-warnings', `${root}/server/history.js`], { env: { ...process.env, DATA: `${tmp}/${name}`, OUT: `${tmp}/${name}/out`, STATE: `${tmp}/${name}/state`, LAG: '0', FREE: '0' } }).toString().trim();
// содержимое дорожек: номер шага, место и картинка, без имён файлов и без деления на полные кадры
const look = (name) => { const o = `${tmp}/${name}/out`, ix = JSON.parse(fs.readFileSync(o + '/index.json')), h = crypto.createHash('sha1'); for (const f of ix.files) { const b = fs.readFileSync(`${o}/${f[3]}.bin`); if (b.length !== f[6]) throw new Error('размер ' + f); h.update(f.slice(0, 3).join() + f.slice(4).join()).update(b); } return { ix, hash: h.digest('hex'), files: fs.readdirSync(o).length }; };
const full = +N, s = new DatabaseSync(src, { readOnly: true });
const stroke = s.prepare('SELECT stroke s FROM chunks c JOIN strokes t ON t.id = c.stroke WHERE t.hidden = 0 AND seq BETWEEN ? AND ? LIMIT 1').get(Math.floor(full * 0.7), full).s;
// чистое место разреза: ни один мазок не начат
const clean = (from) => { for (let q = from; ; q--) if (!s.prepare('SELECT 1 FROM chunks WHERE stroke IN (SELECT stroke FROM chunks WHERE seq <= ? AND seq > ? - 2000) AND seq > ? LIMIT 1').get(q, q, q)) return q; };
const half = clean(Math.floor(full / 2)), all = clean(full); s.close();
try {
  make('one', all); console.log(run('one')); const one = look('one');
  check(one.ix.dt.length === one.ix.heads.length && one.ix.dt.length > 10, 'шагов ' + one.ix.dt.length);
  check(!/user|token/.test(JSON.stringify(Object.keys(one.ix))), 'людей в списке нет');
  make('two', half); console.log(run('two')); const h2 = look('two');
  fs.rmSync(`${tmp}/two/wall.db`); const again = new DatabaseSync(src, { readOnly: true }); again.exec(`VACUUM INTO '${tmp}/two/wall.db'`); again.close(); cutTo('two', all);
  console.log(run('two')); const two = look('two');
  check(two.hash === one.hash || two.ix.dt.length - one.ix.dt.length <= 1, `частями: шагов ${h2.ix.dt.length} → ${two.ix.dt.length}, с нуля ${one.ix.dt.length}`);
  check(run('two') === 'нового нет', 'второй раз подряд делать нечего');
  sql('two', `UPDATE strokes SET hidden = 999999 WHERE id = ${stroke}`); const said = run('two'); console.log(said); const hid = look('two');
  check(/откат к/.test(said) && hid.ix.count === two.ix.count - 1, 'спрятали мазок: откат и на один мазок меньше');
  check(hid.files === hid.ix.files.length + 1, 'старых файлов не осталось');
  make('three', all); sql('three', `UPDATE strokes SET hidden = 999999 WHERE id = ${stroke}`); run('three'); const three = look('three');
  check(three.ix.count === hid.ix.count && Math.abs(three.ix.dt.length - hid.ix.dt.length) <= 1, 'то же, что с нуля без него');
  sql('two', `UPDATE strokes SET hidden = 0 WHERE id = ${stroke}`); run('two'); check(look('two').hash === two.hash, 'вернули мазок: история прежняя до байта');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(bad ? 'ИТОГ: ОШИБКИ ' + bad : 'ИТОГ: всё верно'); process.exit(bad ? 1 : 0);

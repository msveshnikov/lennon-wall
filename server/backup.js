'use strict';
/* Копия стены в один файл: журнал (средствами SQLite, на ходу), начальный рисунок и свежайший снимок каждой плитки.
 * node backup.js <папка данных> <файл.tar>. Восстановить: tools/restore.sh. Проверяет копию, прежде чем сказать «готово». */
const { DatabaseSync, backup } = require('node:sqlite'), fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const [data, out] = process.argv.slice(2), tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), 'wall-'));
(async () => {
  const src = new DatabaseSync(data + '/wall.db', { readOnly: true });
  await backup(src, tmp + '/wall.db');
  const db = new DatabaseSync(tmp + '/wall.db');
  db.exec('PRAGMA journal_mode = DELETE');
  const ok = Object.values(db.prepare('PRAGMA integrity_check').get())[0];
  if (ok !== 'ok') throw new Error('копия журнала повреждена: ' + ok);
  const snaps = [];
  for (const c of db.prepare('SELECT tile, max(seq) seq FROM checkpoints GROUP BY tile').all()) {
    const k = c.tile % 2 ** 24, f = `snap/${k & 255}_${(k >> 8) & 255}_${c.seq}.z`;
    if (fs.existsSync(`${data}/${f}`)) snaps.push(f);
  }
  const strokes = db.prepare('SELECT count(*) n FROM strokes').get().n;
  db.close(); src.close();
  fs.writeFileSync(tmp + '/list', snaps.join('\n') + (snaps.length ? '\n' : ''));
  // Снимок, исчезнувший за эти секунды, не беда: восстановление пересоберёт плитку из журнала
  execFileSync('tar', ['--ignore-failed-read', '--dereference', '-cf', out, '-C', tmp, 'wall.db', '-C', fs.realpathSync(data), 'zero', '-T', tmp + '/list']);
  const names = execFileSync('tar', ['-tf', out], { maxBuffer: 1e8 }).toString().split('\n');
  if (!names.includes('wall.db') || names.filter((n) => /^zero\/\d/.test(n)).length < 100) throw new Error('в архиве не всё');
  console.log(`мазков ${strokes}, снимков ${snaps.length}, МБ ${(fs.statSync(out).size / 1e6).toFixed(1)}`);
})().catch((e) => { console.error(String(e.stack || e)); process.exitCode = 1; }).finally(() => fs.rmSync(tmp, { recursive: true, force: true }));

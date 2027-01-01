'use strict';
/* Кто приходит и возвращается. Считает сам сервер, по дням (местное время): человек узнаётся по хэшу ключа из его браузера,
 * адресов и имён здесь нет. Строка в days появляется, когда человеку открылась стена; рисовал ли он, видно по мазкам.
 * Время рисования: от порции до порции, паузы длиннее PAUSE_MS не в счёт. */
const PAUSE_MS = 30e3;
const SCHEMA = `
CREATE TABLE IF NOT EXISTS days (day INTEGER, who BLOB, strokes INTEGER NOT NULL DEFAULT 0, paint INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, who)) WITHOUT ROWID;  -- paint: мс
CREATE INDEX IF NOT EXISTS days_who ON days (who, day);
CREATE TABLE IF NOT EXISTS peaks (day INTEGER PRIMARY KEY, people INTEGER);
`;
/** Номер дня по местному времени: соседние дни отличаются на 1, и при переводе часов тоже */
const dayOf = (t) => { const d = new Date(t); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
const whoOf = (hash) => Buffer.from(hash).subarray(0, 8);

class Visits {
  constructor(store, countLocal) {
    this.store = store; this.local = countLocal; this.peak = { day: 0, n: 0 };
    const db = store.db;
    db.exec(SCHEMA);
    this.put = db.prepare('INSERT INTO days (day, who, strokes, paint) VALUES (?, ?, ?, ?) ON CONFLICT (day, who) DO UPDATE SET strokes = strokes + excluded.strokes, paint = paint + excluded.paint');
    this.top = db.prepare('INSERT INTO peaks (day, people) VALUES (?, ?) ON CONFLICT (day) DO UPDATE SET people = max(people, excluded.people)');
    if (!db.prepare("SELECT 1 FROM meta WHERE k = 'visits_since'").get()) this.fromJournal(db);
  }
  /** Первый запуск: кто рисовал раньше, известно из журнала. Кто только смотрел, нет, поэтому помним, с какого дня счёт полный */
  fromJournal(db) {
    const all = new Map();
    let prev = null;
    for (const r of db.prepare('SELECT c.time, c.stroke, u.token FROM chunks c JOIN strokes s ON s.id = c.stroke JOIN users u ON u.id = s.user ORDER BY s.user, c.time').iterate()) {
      const who = whoOf(r.token), day = dayOf(r.time), k = day + who.toString('hex'), q = all.get(k) || { day, who, strokes: new Set(), paint: 0 };
      q.strokes.add(r.stroke);
      if (prev && prev.k === k && r.time - prev.time < PAUSE_MS) q.paint += r.time - prev.time;
      prev = { k, time: r.time }; all.set(k, q);
    }
    db.exec('BEGIN');
    for (const q of all.values()) this.put.run(q.day, q.who, q.strokes.size, q.paint);
    db.prepare("INSERT INTO meta (k, v) VALUES ('visits_since', ?)").run(dayOf(Date.now()));
    db.exec('COMMIT');
  }
  /** Свои проверки идут с этой же машины, это не люди */
  counts(s) { return this.local || !/^(::ffff:)?127\.|^::1$/.test(s.ip); }
  write(s, strokes, paint) { const day = dayOf(Date.now()), who = whoOf(s.hash); this.store.later(() => this.put.run(day, who, strokes, Math.round(paint))); }
  came(s, online) {
    if (!this.counts(s)) return;
    this.write(s, 0, 0);
    const day = dayOf(Date.now());
    if (day !== this.peak.day || online > this.peak.n) { this.peak = { day, n: online }; this.store.later(() => this.top.run(day, online)); }
  }
  /** Человек рисует: зовут на каждую порцию */
  paint(s, begins) {
    const now = Date.now(), gap = now - s.painted;
    if (gap < PAUSE_MS) s.work += gap;
    s.painted = now; s.fresh += begins;
    if (s.work > 20e3 || s.fresh > 20) this.save(s);
  }
  save(s) {
    if ((s.work || s.fresh) && this.counts(s)) this.write(s, s.fresh, s.work);
    s.work = s.fresh = 0;
  }
}

/** Таблица по дням для страницы модератора, свежие сверху. Только чтение: зовёт desk.js */
function byDay(db, limit = 120) {
  const all = (q, ...a) => db.prepare(q).all(...a), today = dayOf(Date.now()), days = new Map();
  const since = db.prepare("SELECT v FROM meta WHERE k = 'visits_since'").get()?.v ?? today;
  const at = (d) => { if (!days.has(d)) days.set(d, { day: d, came: 0, fresh: 0, painted: 0, strokes: 0, paint: 0, next: 0, week: 0, peak: 0, reports: 0, rolls: 0 }); return days.get(d); };
  for (const r of all('SELECT day, count(*) came, sum(strokes > 0) painted, sum(strokes) strokes, sum(paint) paint FROM days GROUP BY day')) Object.assign(at(r.day), r);
  // Новые в этот день и сколько из них пришло назавтра и через неделю (на 7..13-й день)
  for (const r of all(`WITH f AS (SELECT who, min(day) d FROM days GROUP BY who)
    SELECT f.d day, count(*) fresh, sum(EXISTS (SELECT 1 FROM days x WHERE x.who = f.who AND x.day = f.d + 1)) next,
      sum(EXISTS (SELECT 1 FROM days x WHERE x.who = f.who AND x.day BETWEEN f.d + 7 AND f.d + 13)) week FROM f GROUP BY f.d`)) Object.assign(at(r.day), r);
  for (const r of all('SELECT day, people FROM peaks')) at(r.day).peak = r.people;
  for (const r of all('SELECT time FROM reports')) at(dayOf(r.time)).reports++;
  for (const r of all("SELECT time FROM actions WHERE kind IN ('hide', 'period', 'ban') AND undone IS NULL")) at(dayOf(r.time)).rolls++;
  at(today);
  const first = Math.min(...days.keys());
  const list = [];
  for (let d = today; d >= first && list.length < limit; d--) list.push(at(d)); // пустые дни тоже видны
  return { today, since, list };
}
module.exports = { Visits, byDay, dayOf };

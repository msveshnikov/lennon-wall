'use strict';
/* Страница модератора /wall/admin: вход по паролю, списки, откат, бан, журнал действий с отменой.
 * Пароль: tools/password.js пишет DATA/admin.json { salt, hash, secret }. Вход держится на подписанной cookie, смена пароля гасит все входы.
 * Каждое действие получает строку в actions; спрятанные им мазки помечены его seq, поэтому отмена возвращает ровно их. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DAYS = 30, TRIES = 8, TRIES_MS = 15 * 60e3;
const HEAD = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
const FILES = { '': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/app.css': ['app.css', 'text/css; charset=utf-8'] };

module.exports = function createAdmin({ store, data, desk, roll, setBan, log, state }) {
  // ---------- вопросы потоку поиска ----------
  const waits = new Map();
  let n = 0;
  desk.on('message', (m) => { const w = waits.get(m.n); waits.delete(m.n); if (m.e) w.no(new Error(m.e)); else w.ok(m.r); });
  const ask = (what, args = {}) => new Promise((ok, no) => { waits.set(++n, { ok, no }); desk.postMessage({ n, what, args }); });

  // ---------- вход ----------
  let key = null, keyTime = -1;
  const readKey = () => {
    try { const t = fs.statSync(data + '/admin.json').mtimeMs; if (t !== keyTime) { key = JSON.parse(fs.readFileSync(data + '/admin.json', 'utf8')); keyTime = t; } } catch { key = null; keyTime = -1; }
    return key;
  };
  const sign = (exp) => crypto.createHmac('sha256', readKey().secret).update('wall-admin ' + exp).digest('hex');
  const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
  const inside = (req) => {
    const m = /(?:^|;\s*)wall_admin=(\d{13})\.([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || '');
    return !!(m && readKey() && +m[1] > Date.now() && same(m[2], sign(m[1])));
  };
  const cookie = (req, value, age) => `wall_admin=${value}; Path=/wall/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-real-ip'] ? '; Secure' : ''}`;
  const tries = new Map();
  let checking = 0;
  async function login(req, res, body) {
    const ip = req.headers['x-real-ip'] || req.socket.remoteAddress, now = Date.now(), t = tries.get(ip);
    if (!readKey()) return json(res, 503, { error: 'Пароль ещё не задан' });
    if ((t && t.until > now && t.n >= TRIES) || checking >= 3) return json(res, 429, { error: 'Слишком много попыток, подожди 15 минут' });
    if (typeof body.password !== 'string' || body.password.length > 200) return json(res, 400, { error: 'Нет пароля' });
    tries.set(ip, t && t.until > now ? { n: t.n + 1, until: t.until } : { n: 1, until: now + TRIES_MS });
    if (tries.size > 5000) tries.delete(tries.keys().next().value);
    checking++;
    const h = await new Promise((ok, no) => crypto.scrypt(body.password.trim(), key.salt, 32, (e, k) => (e ? no(e) : ok(k.toString('hex'))))).finally(() => { checking--; });
    if (!same(h, key.hash)) { log({ ev: 'admin', what: 'неверный пароль' }); return json(res, 403, { error: 'Пароль не подошёл' }); }
    tries.delete(ip);
    const exp = now + DAYS * 864e5;
    log({ ev: 'admin', what: 'вход' });
    json(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, `${exp}.${sign(exp)}`, DAYS * 86400) });
  }

  // ---------- действия ----------
  /** ids: что прятать. Пустой список тоже действие: бан без мазков */
  function act(kind, { user = null, stroke = null, t0 = null, t1 = null, ids = null }) {
    const id = (store.q.lastAction.get().n || 0) + 1, now = Date.now();
    const write = (seq) => (q) => {
      q.action.run(id, now, kind, user, stroke, t0, t1, seq, ids ? ids.length : 0);
      if (seq !== null) q.closeHidden.run(id);                          // жалобы на спрятанное разобраны
      if (kind === 'reject') q.closeStroke.run(id, stroke);
      if (kind === 'ban' || kind === 'unban') q.ban.run(kind === 'ban' ? 1 : 0, user);
    };
    if (ids && ids.length) roll(ids, true, (q, seq) => write(seq)(q));
    else { store.later(write(null)); store.flush(); }
    if (kind === 'ban' || kind === 'unban') setBan(user, kind === 'ban');
    log({ ev: 'admin', what: kind, action: id, user, stroke, strokes: ids ? ids.length : 0 });
    return { action: id, strokes: ids ? ids.length : 0 };
  }
  function undo(id) {
    const a = store.q.getAction.get(id);
    if (!a || a.undone) return { error: 'Уже отменено' };
    const ids = a.seq ? store.q.hiddenBy.all(a.seq).map((r) => r.id) : [];
    let ban = null;
    const write = (q) => {
      q.undoAction.run(Date.now(), id);
      q.reopen.run(id);
      if (a.kind === 'ban' || a.kind === 'unban') { ban = q.banNow.get(a.user)?.kind === 'ban'; q.ban.run(ban ? 1 : 0, a.user); }
    };
    if (ids.length) roll(ids, false, write); else { store.later(write); store.flush(); }
    if (ban !== null) setBan(a.user, ban);
    log({ ev: 'admin', what: 'отмена действия', action: id, strokes: ids.length });
    return { action: id, strokes: ids.length };
  }
  const num = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : null);
  const ACT = {
    hide(b) { store.flush(); const s = store.q.visible.get(num(b.stroke) ?? -1); return s ? act('hide', { stroke: s.id, user: s.user, ids: [s.id] }) : { error: 'Этот мазок уже скрыт' }; },
    period(b) {
      const user = num(b.user), t0 = num(b.t0), t1 = Math.min(num(b.t1) ?? -1, Date.now());
      if (!user || t0 === null || t1 === null || t1 < t0) return { error: 'Неверный период' };
      store.flush();
      const ids = store.q.ofUser.all(user, t0, t1).map((r) => r.id);
      return ids.length ? act('period', { user, t0, t1, ids }) : { error: 'За это время видимых мазков нет' };
    },
    ban(b) { const user = num(b.user); store.flush(); return user ? act('ban', { user, ids: store.q.ofUser.all(user, 0, Number.MAX_SAFE_INTEGER).map((r) => r.id) }) : { error: 'Нет автора' }; },
    unban(b) { const user = num(b.user); return user ? act('unban', { user }) : { error: 'Нет автора' }; },
    reject(b) { const stroke = num(b.stroke); return stroke ? act('reject', { stroke }) : { error: 'Нет мазка' }; },
    undo(b) { return undo(num(b.action) ?? -1); },
  };

  // ---------- HTTP ----------
  function json(res, code, o, more = {}) { res.writeHead(code, { ...HEAD, ...more, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(o)); }
  const read = (req) => new Promise((ok, no) => {
    let s = '';
    req.on('data', (d) => { s += d; if (s.length > 4000) { no(new Error('много')); req.destroy(); } });
    req.on('end', () => { try { const o = JSON.parse(s); ok(o && typeof o === 'object' ? o : {}); } catch { ok({}); } });
    req.on('error', no);
  });
  async function route(req, res) {
    const u = new URL(req.url, 'http://x'), p = u.pathname.slice('/wall/admin'.length).replace(/^\/$/, ''), arg = (k) => Math.round(+u.searchParams.get(k) || 0);
    if (req.method === 'GET' && Object.hasOwn(FILES, p)) {
      const [f, type] = FILES[p];
      res.writeHead(200, { ...HEAD, 'Content-Type': type });
      return res.end(fs.readFileSync(path.join(__dirname, 'admin', f)));
    }
    if (req.method === 'POST') {
      if (req.headers['x-wall-admin'] !== '1') return json(res, 403, { error: 'нельзя' }); // такой заголовок чужой сайт не пришлёт
      const b = await read(req);
      if (p === '/login') return login(req, res, b);
      if (!inside(req)) return json(res, 401, { error: 'Нужен вход' });
      if (p === '/logout') return json(res, 200, { ok: true }, { 'Set-Cookie': cookie(req, 'x', 0) });
      if (p === '/act') { const r = Object.hasOwn(ACT, b.kind) ? ACT[b.kind](b) : { error: 'Нет такого действия' }; return json(res, r.error ? 409 : 200, r); }
      return json(res, 404, { error: 'нет' });
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'нельзя' });
    if (!inside(req)) return json(res, 401, { error: 'Нужен вход' });
    store.flush();
    switch (p) {
      case '/state': return json(res, 200, { ...state(), open: await ask('open') });
      case '/reports': return json(res, 200, await ask('reports'));
      case '/under': return json(res, 200, await ask('under', { x: arg('x') * 8, y: arg('y') * 8 }));
      case '/author': { const a = await ask('author', { id: arg('id') }); return json(res, a ? 200 : 404, a || { error: 'Нет такого автора' }); }
      case '/authors': return json(res, 200, await ask('authors'));
      case '/days': return json(res, 200, await ask('days'));
      case '/actions': return json(res, 200, await ask('actions'));
      default: return json(res, 404, { error: 'нет' });
    }
  }
  const handle = (req, res) => route(req, res).catch((e) => { log({ ev: 'admin-error', e: String(e && e.stack || e) }); if (!res.headersSent) json(res, 500, { error: 'Ошибка сервера' }); });
  return { handle, ask };
};

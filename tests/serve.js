// Локальная проверка: статика build/web + прокси на сервер стены, как nginx. node tests/serve.js [порт]
const http = require('http'), fs = require('fs'), path = require('path'), net = require('net');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const root = path.join(__dirname, '../build/web'), up = { host: '127.0.0.1', port: +process.env.WALL_PORT || 8097 };
http.createServer((q, r) => {
  if (/^\/wall\/(tiles|admin)/.test(q.url)) return q.pipe(http.request({ ...up, path: q.url, method: q.method, headers: q.headers }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }).on('error', () => { r.writeHead(502); r.end(); }));
  const u = path.normalize(q.url.split('?')[0].replace(/^\/wall\/?/, '/') || '/').replace(/\/$/, '/index.html');
  const f = u.startsWith('/base/') ? path.join(root, '..', u) : path.join(root, u);
  // JSON и скрипты сжимаем, как nginx
  fs.readFile(f, (e, d) => { const x = path.extname(f), z = !e && ['.json', '.js', '.wasm'].includes(x) && /gzip/.test(q.headers['accept-encoding'] || '');
    r.writeHead(e ? 404 : 200, { 'Content-Type': T[x] || 'application/octet-stream', ...(z ? { 'Content-Encoding': 'gzip' } : {}) }); r.end(z ? require('zlib').gzipSync(d) : d); });
}).on('upgrade', (q, s, h) => {
  const c = net.connect(up.port, up.host, () => { c.write(`GET ${q.url} HTTP/1.1\r\n` + Object.entries(q.headers).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'); c.write(h); c.pipe(s); s.pipe(c); });
  c.on('error', () => s.destroy()); s.on('error', () => c.destroy());
}).listen(+process.argv[2] || 8098, '127.0.0.1');

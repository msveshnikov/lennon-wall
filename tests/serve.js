// Локальная проверка: статика build/web + прокси на сервер стены, как nginx. node tests/serve.js [порт]
const http = require('http'), fs = require('fs'), path = require('path'), net = require('net');
const T = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.png': 'image/png' };
const root = path.join(__dirname, '../build/web'), up = { host: '127.0.0.1', port: +process.env.WALL_PORT || 8097 };
http.createServer((q, r) => {
  if (q.url.startsWith('/wall/tiles/')) return q.pipe(http.request({ ...up, path: q.url }, (a) => { r.writeHead(a.statusCode, a.headers); a.pipe(r); }));
  const f = path.join(root, path.normalize(q.url.split('?')[0].replace(/^\/wall\/?/, '/') || '/').replace(/\/$/, '/index.html'));
  fs.readFile(f, (e, d) => { r.writeHead(e ? 404 : 200, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); r.end(d); });
}).on('upgrade', (q, s, h) => {
  const c = net.connect(up.port, up.host, () => { c.write(`GET ${q.url} HTTP/1.1\r\n` + Object.entries(q.headers).map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n'); c.write(h); c.pipe(s); s.pipe(c); });
  c.on('error', () => s.destroy()); s.on('error', () => c.destroy());
}).listen(+process.argv[2] || 8098, '127.0.0.1');

// Мусор и спешка: сервер должен отказать и жить дальше. node tests/abuse.js ws://127.0.0.1:8197/wall/ws
const WebSocket = require('../server/node_modules/ws'), url = process.argv[2];
const go = (name, f) => new Promise((ok) => { const w = new WebSocket(url); const t = setTimeout(() => { console.log(name, '-> соединение живо'); w.close(); ok(); }, 2500);
  w.on('open', () => f(w)); w.on('error', () => {}); w.on('close', (c, r) => { clearTimeout(t); console.log(name, '->', c, r.toString()); ok(); }); });
const hello = (w) => w.send(Buffer.from([1, 1]));
const begin = (w, tool = 0, paint = 0, rad = 400) => { const b = Buffer.alloc(14); b[0] = 2; b[3] = tool; b[4] = paint; b.writeUInt16LE(rad, 8); w.send(b); };
const chunk = (w, n, dx = 0) => { const b = Buffer.alloc(14 + (n - 1) * 4); b[0] = 3; b[5] = n; for (let i = 1; i < n; i++) b.writeInt16LE(i & 1 ? dx : -dx, 10 + i * 4); w.send(b); };
(async () => {
  await go('мусор', (w) => w.send(Buffer.from([99, 1, 2])));
  await go('без hello', (w) => begin(w));
  await go('огромная кисть', (w) => { hello(w); begin(w, 1, 1, 60000); });
  await go('чужой инструмент', (w) => { hello(w); begin(w, 7, 1); });
  await go('слишком большое', (w) => w.send(Buffer.alloc(9000)));
  await go('короткий chunk', (w) => { hello(w); begin(w); w.send(Buffer.from([3, 0, 0, 0, 0, 64])); });
  await go('поток точек', (w) => { hello(w); begin(w); for (let i = 0; i < 300; i++) chunk(w, 64, 800); });
  await go('стояние', (w) => { hello(w); begin(w); for (let i = 0; i < 30; i++) chunk(w, 10); });
  await go('пустые', (w) => { for (let i = 0; i < 100; i++) w.send(Buffer.alloc(0)); w.send('text'); });
  await go('обычный', (w) => { hello(w); begin(w); chunk(w, 5, 40); });
  process.exit(0);
})();

// Образцовые мазки для сверки клиента и сервера: node tests/strokes.js > strokes.json
const S = [];
const line = (x0, y0, x1, y1, n, amp = 0, f = 1) => { const p = []; for (let i = 0; i <= n; i++) { const t = i / n; p.push(Math.round((x0 + (x1 - x0) * t) * 8), Math.round((y0 + (y1 - y0) * t + amp * Math.sin(t * Math.PI * 2 * f)) * 8)); } return p; };
const add = (tool, paint, rgb, r, seed, pts) => S.push({ tool, paint, rgb, radius: Math.round(r * 8), seed, pts });
add(1, 1, 0xf2c51d, 30, 11, line(-20, 60, 280, 50, 30, 10));
add(1, 2, 0x1b4fae, 20, 22, line(20, 110, 240, 120, 40, 18, 2));
add(1, 1, 0xd8232f, 12, 33, line(20, 160, 200, 150, 25, 8, 1.5));
add(1, 2, 0xffffff, 6, 44, line(30, 185, 230, 180, 40, 6, 3));
add(0, 0, 0xe0379a, 14, 55, line(30, 225, 225, 215, 40, 14, 2));
add(0, 0, 0x18a6c4, 34, 66, line(200, 40, 210, 200, 30, 0));
add(0, 0, 0x111111, 5, 77, line(120, 20, 140, 240, 50, 0));
add(0, 0, 0x2fae4a, 60, 88, Array(20).fill([60 * 8, 60 * 8]).flat());
add(1, 1, 0x111111, 16, 99, [220 * 8, 230 * 8]);
if (require.main === module) process.stdout.write(JSON.stringify(S));
module.exports = S;

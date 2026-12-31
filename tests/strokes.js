// Образцовые мазки для сверки клиента и сервера. Участок 2x2 плитки в дальнем углу стены: плитки 37..38, 7..8
const TX = 37, TY = 7, OX = TX * 256, OY = TY * 256, S = [];
const line = (x0, y0, x1, y1, n, amp = 0, f = 1) => { const p = []; for (let i = 0; i <= n; i++) { const t = i / n; p.push(Math.round((OX + x0 + (x1 - x0) * t) * 8), Math.round((OY + y0 + (y1 - y0) * t + amp * Math.sin(t * Math.PI * 2 * f)) * 8)); } return p; };
const at = (x, y) => [(OX + x) * 8, (OY + y) * 8];
const add = (tool, paint, rgb, r, seed, pts, more = {}) => S.push({ tool, paint, rgb, radius: Math.round(r * 8), seed, pts, variant: tool ? seed & 3 : 0, angle: 0, mirror: 0, sten: null, ...more });
add(5, 1, 0x2fae4a, 150, 5, at(400, 390));                                        // ведро
add(4, 1, 0x18a6c4, 64, 6, line(-40, 80, 560, 100, 40, 14));                      // валик
add(1, 1, 0xf2c51d, 30, 11, line(-20, 190, 560, 180, 50, 14, 2));                 // кисть, акрил
add(1, 2, 0x1b4fae, 20, 22, line(20, 230, 500, 270, 60, 18, 2));                  // кисть, масло
add(1, 2, 0xffffff, 6, 44, line(30, 300, 230, 310, 40, 6, 3));
add(0, 0, 0xe0379a, 24, 55, line(30, 340, 300, 330, 40, 14, 2));                  // баллончик
add(0, 0, 0x111111, 6, 77, line(256, 20, 262, 500, 80, 4, 3), { variant: 1 });    // тонкая насадка по стыку плиток
add(0, 0, 0x6a3aa8, 90, 88, line(60, 440, 130, 450, 10));
add(2, 3, 0x111111, 7, 12, line(20, 120, 490, 140, 60, 24, 3));                   // маркер
add(3, 4, 0xffffff, 12, 13, line(290, 200, 500, 330, 30, 12, 2));                 // мел
add(3, 4, 0xd8232f, 20, 14, line(20, 400, 220, 500, 30));
add(6, 1, 0xd8232f, 46, 15, at(420, 90), { angle: 60 });                          // ладони
add(6, 1, 0x111111, 30, 16, at(256, 256), { angle: 900, mirror: 1 });
const sten = (id, x, y, size, angle) => ({ sten: { id, x: (OX + x) * 8, y: (OY + y) * 8, size, angle } });
add(0, 0, 0xd8232f, 40, 17, line(120, 60, 220, 180, 20, 20), sten(1, 170, 120, 180, 40)); // сердце баллончиком
add(4, 1, 0xffffff, 50, 18, line(300, 440, 520, 440, 20), sten(2, 410, 430, 220, 990));   // голубь валиком
add(1, 1, 0x111111, 16, 99, at(220, 230));
module.exports = { S, TX, TY, NX: 2, NY: 2 };

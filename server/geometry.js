'use strict';
// Размеры стены. Те же числа в client/scripts/wall_canvas.gd
const T = 256, LODS = 7, NX = [40, 20, 10, 5, 3, 2, 1], NY = [10, 5, 3, 2, 1, 1, 1];
const cfg = require(require('fs').existsSync(__dirname + '/shared/brush_config.json') ? './shared/brush_config.json' : '../client/shared/brush_config.json');
const SPRAY = 0, BRUSH = 1, ROLLER = 4, SPLAT = 5, PALM = 6;

/** Как далеко от точки мазка может лечь краска, пиксели. С запасом: лишняя плитка не страшна, пропущенная потеряет краску */
function reach(tool, r) {
  switch (tool) {
    case SPRAY: return r * cfg.spray_extent + 2;
    case BRUSH: return Math.hypot((r * cfg.brush_half_len + cfg.brush_half_add) * (1 + cfg.brush_lag) + 1, r + 1) + r * 0.5 + 1;
    case ROLLER: return Math.hypot(r * cfg.roller_half_len + cfg.roller_half_add + 1, r + 1) + r * 0.5 + 1;
    case SPLAT: return r * 1.65 + 4;
    case PALM: return r * 1.42 + 2;
  }
  return r + 3;
}

/** Плитки уровня 0, которых касается ломаная из точек [x, y, ...] в 1/8 px. Кривая между точками не выходит за треугольник трёх соседних */
function tilesOf(pts, far, out = new Set()) {
  const m = far + 5, n = pts.length / 2; // 4 px поля соседней плитки и округление
  for (let i = 0; i < Math.max(n - 2, 1); i++) {
    const j = Math.min(i + 2, n - 1);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let k = i; k <= j; k++) { const x = pts[k * 2] / 8, y = pts[k * 2 + 1] / 8; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const a = Math.max(Math.floor((x0 - m) / T), 0), b = Math.min(Math.floor((x1 + m) / T), NX[0] - 1), c = Math.max(Math.floor((y0 - m) / T), 0), d = Math.min(Math.floor((y1 + m) / T), NY[0] - 1);
    for (let y = c; y <= d; y++) for (let x = a; x <= b; x++) out.add(y << 8 | x);
  }
  return out;
}
module.exports = { T, LODS, NX, NY, W: NX[0] * T, H: NY[0] * T, reach, tilesOf };

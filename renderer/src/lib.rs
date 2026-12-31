//! Эталонная отрисовка плитки. Формулы описаны в BRUSH_SPEC.md.
//! Парные файлы клиента: client/shaders/dab.gdshader (отпечаток), client/scripts/stroke_path.gd (путь).
//! Менять только вместе.

const TILE: usize = 256;
const ATLAS_W: usize = 1536;
const ATLAS_H: usize = 1024;
const CFG_LEN: usize = 28;

#[derive(Clone, Copy, Default)]
struct Paint {
    height: f32,
    gloss: f32,
    cover: f32,
}

#[derive(Clone, Copy, Default)]
struct Cfg {
    spray_extent: f32,
    spray_falloff: f32,
    spray_spacing: f64,
    spray_flow: f64,
    spray_flow_ref: f64,
    spray_drop_alpha: f32,
    spray_drop_every: u32,
    spray_quant: f32,
    min_alpha: f32,
    half_len: f64,
    half_add: f64,
    spacing: f64,
    load_len: f64,
    alpha: f32,
    shade_lo: f32,
    shade_amp: f32,
    ridge: f32,
    lag: f32,
    tex_len: f32,
    paints: [Paint; 3],
}

/// Один отпечаток. Те же поля клиент кладёт в вершины.
#[derive(Clone, Copy)]
struct Dab {
    x: f32,
    y: f32,
    dx: f32,
    dy: f32,
    dist: f32,
    amount: f32,
    rnd: u32,
}

struct Stroke {
    tool: u32,
    paint: usize,
    rgb: [f32; 3],
    r: f64,
    seed: u32,
    n_points: u32,
    last: (f64, f64),
    cur: (f64, f64),
    need: f64,
    dist: f64,
    k: u32,
}

struct Tile {
    color: Vec<u8>,
    mat: Vec<u8>,
    stroke: Option<Stroke>,
    dabs: u32,
}

struct State {
    cfg: Cfg,
    atlas: Vec<u8>,
    tiles: Vec<Option<Tile>>,
    out: Vec<u8>,
    buf: Vec<u8>,
}

static mut STATE: Option<State> = None;

#[allow(static_mut_refs)]
fn st() -> &'static mut State {
    // WASM-модуль однопоточный: у каждого worker свой экземпляр
    unsafe {
        STATE.get_or_insert_with(|| State {
            cfg: Cfg::default(),
            atlas: vec![0; ATLAS_W * ATLAS_H],
            tiles: Vec::new(),
            out: Vec::new(),
            buf: vec![0; 65536],
        })
    }
}

pub fn hash(x: u32, y: u32, s: u32) -> u32 {
    let mut h = x
        .wrapping_mul(374761393)
        .wrapping_add(y.wrapping_mul(668265263))
        .wrapping_add(s.wrapping_mul(2246822519));
    h ^= h >> 13;
    h = h.wrapping_mul(1274126177);
    h ^ (h >> 16)
}

fn smoothstep(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Уровень атласа, при котором тексель не мельче пикселя
fn lod_for(texels_per_px: f32) -> usize {
    let mut l = 0;
    let mut t = texels_per_px;
    while t > 1.5 && l < 4 {
        t *= 0.5;
        l += 1;
    }
    l
}

fn texel(atlas: &[u8], x: i32, y: i32) -> f32 {
    atlas[y as usize * ATLAS_W + x as usize] as f32 / 255.0
}

/// Билинейная выборка из уровня; uv в долях блока. wrap: повтор по x
fn sample(atlas: &[u8], x0: i32, w0: i32, h0: i32, variant: i32, lod: usize, u: f32, v: f32, wrap: bool) -> f32 {
    let mut ox = x0;
    let (mut w, mut h) = (w0, h0);
    for _ in 0..lod {
        ox += w;
        w >>= 1;
        h >>= 1;
    }
    let px = u * w as f32 - 0.5;
    let py = v * h as f32 - 0.5;
    let (fx, fy) = (px.floor(), py.floor());
    let (tx, ty) = (px - fx, py - fy);
    let (ix, iy) = (fx as i32, fy as i32);
    let (xa, xb) = if wrap {
        (ix & (w - 1), (ix + 1) & (w - 1))
    } else {
        (ix.clamp(0, w - 1), (ix + 1).clamp(0, w - 1))
    };
    let ya = iy.clamp(0, h - 1) + variant * 256;
    let yb = (iy + 1).clamp(0, h - 1) + variant * 256;
    let a = texel(atlas, ox + xa, ya) * (1.0 - tx) + texel(atlas, ox + xb, ya) * tx;
    let b = texel(atlas, ox + xa, yb) * (1.0 - tx) + texel(atlas, ox + xb, yb) * tx;
    a * (1.0 - ty) + b * ty
}

/// Как смешивание видеокарты: premultiplied over, округление до 8 бит после каждого отпечатка
fn blend(dst: &mut [u8], src: [f32; 4]) {
    let k = 1.0 - src[3];
    for i in 0..4 {
        let v = src[i].min(1.0) * 255.0 + dst[i] as f32 * k;
        dst[i] = (v + 0.5).min(255.0) as u8;
    }
}

fn draw_dab(cfg: &Cfg, atlas: &[u8], color: &mut [u8], mat: &mut [u8], s: &Stroke, d: &Dab) {
    let r = s.r as f32;
    let paint = cfg.paints[s.paint];
    let ext = if s.tool == 0 {
        (r * cfg.spray_extent + 1.0, r * cfg.spray_extent + 1.0)
    } else {
        let hl = (s.r * cfg.half_len + cfg.half_add) as f32;
        let a = hl * (1.0 + cfg.lag) + 1.0;
        let b = r + 1.0;
        (d.dx.abs() * a + d.dy.abs() * b, d.dy.abs() * a + d.dx.abs() * b)
    };
    let t = TILE as f32;
    let x0 = (d.x - ext.0).floor().clamp(0.0, t) as usize;
    let x1 = (d.x + ext.0).ceil().clamp(0.0, t) as usize;
    let y0 = (d.y - ext.1).floor().clamp(0.0, t) as usize;
    let y1 = (d.y + ext.1).ceil().clamp(0.0, t) as usize;
    let variant = (d.rnd & 3) as i32;
    let stroke_variant = (s.seed & 3) as i32;

    let spray = s.tool == 0;
    let ang = ((d.rnd >> 2) & 1023) as f32 * (6.2831853 / 1024.0);
    let (sa, ca) = ang.sin_cos();
    let has_drops = (d.rnd >> 12) % cfg.spray_drop_every == 0;
    let drop_lod = lod_for(256.0 / (2.0 * cfg.spray_extent * r));
    let bristle_lod = lod_for(128.0 / r);
    let hl = (s.r * cfg.half_len + cfg.half_add) as f32;

    for py in y0..y1 {
        for px in x0..x1 {
            let ox = px as f32 + 0.5 - d.x;
            let oy = py as f32 + 0.5 - d.y;
            let (a, b);
            let mut h = paint.height;
            let mut cover_old = paint.cover;
            if spray {
                let q = (ox * ox + oy * oy).sqrt() / r;
                if q >= cfg.spray_extent {
                    continue;
                }
                let hs = hash(px as u32, py as u32, d.rnd);
                let n = (hs >> 16) as f32 / 65536.0;
                let mist = d.amount
                    * (-cfg.spray_falloff * q * q).exp()
                    * (1.0 - smoothstep(cfg.spray_extent * 0.7, cfg.spray_extent, q));
                // Случайное округление: в пиксель попадает либо заметная порция, либо ничего
                let mist = (mist / cfg.spray_quant + n).floor() * cfg.spray_quant;
                let mut drop = 0.0;
                if has_drops {
                    let k = 0.5 / (r * cfg.spray_extent);
                    let u = (ox * ca - oy * sa) * k + 0.5;
                    let v = (ox * sa + oy * ca) * k + 0.5;
                    drop = sample(atlas, 0, 256, 256, variant, drop_lod, u, v, false) * cfg.spray_drop_alpha;
                }
                a = 1.0 - (1.0 - mist) * (1.0 - drop);
                cover_old = if (hs & 65535) as f32 / 65536.0 < paint.cover { 1.0 } else { 0.0 };
                b = 1.0;
            } else {
                let u = ox * d.dx + oy * d.dy;
                let v = (oy * d.dx - ox * d.dy) / r;
                let av = v.abs();
                if av >= 1.0 {
                    continue;
                }
                let vv = v * 0.5 + 0.5;
                let tip = sample(atlas, 512, 512, 256, (stroke_variant + 1) & 3, bristle_lod, 0.5, vv, true);
                let along = (u + (tip - 0.5) * 2.0 * cfg.lag * hl).abs() / hl;
                if along >= 1.0 {
                    continue;
                }
                let bb = sample(atlas, 512, 512, 256, stroke_variant, bristle_lod, (d.dist + u) / (r * cfg.tex_len), vv, true);
                let q = 1.0 - d.amount;
                let th = 1.1 * q * q;
                let cover = smoothstep(th - 0.1, th + 0.1, bb);
                let edge = 1.0 - smoothstep(0.86 - 1.5 / r, 1.0, av + 0.1 * (1.0 - bb));
                a = cfg.alpha * cover * edge * (1.0 - smoothstep(0.5, 1.0, along));
                b = cfg.shade_lo + cfg.shade_amp * bb;
                h = (paint.height * (0.25 + 0.75 * bb + cfg.ridge * smoothstep(0.55, 0.85, av))).min(1.0);
            }
            if a < cfg.min_alpha {
                continue;
            }
            let i = (py * TILE + px) * 4;
            let c = [
                (s.rgb[0] * b).min(1.0) * a,
                (s.rgb[1] * b).min(1.0) * a,
                (s.rgb[2] * b).min(1.0) * a,
                a,
            ];
            blend(&mut color[i..i + 4], c);
            let m = a * cover_old;
            blend(&mut mat[i..i + 4], [h * m, paint.gloss * m, 0.0, m]);
        }
    }
}

impl Tile {
    fn new() -> Tile {
        Tile { color: vec![0; TILE * TILE * 4], mat: vec![0; TILE * TILE * 4], stroke: None, dabs: 0 }
    }
}

/// Путь мазка: точки -> отпечатки. Состояние живёт между порциями.
impl Stroke {
    fn amount(&self, cfg: &Cfg) -> f64 {
        if self.tool == 0 {
            cfg.spray_flow * 2.0 * cfg.spray_flow_ref / (cfg.spray_flow_ref + self.r)
        } else {
            (1.0 - self.dist / (cfg.load_len * self.r)).max(0.0)
        }
    }
    fn step(&self, cfg: &Cfg) -> f64 {
        if self.tool == 0 {
            (self.r * cfg.spray_spacing).max(0.75)
        } else {
            (self.r * cfg.half_len + cfg.half_add) * cfg.spacing
        }
    }
    fn emit(&mut self, cfg: &Cfg, x: f64, y: f64, dx: f64, dy: f64, out: &mut Vec<Dab>) {
        let rnd = hash(self.k, 77, self.seed) & 0x7fffff;
        out.push(Dab {
            x: x as f32,
            y: y as f32,
            dx: dx as f32,
            dy: dy as f32,
            dist: self.dist as f32,
            amount: self.amount(cfg) as f32,
            rnd,
        });
        self.k += 1;
    }
    fn line(&mut self, cfg: &Cfg, ax: f64, ay: f64, bx: f64, by: f64, out: &mut Vec<Dab>) {
        let (vx, vy) = (bx - ax, by - ay);
        let len = (vx * vx + vy * vy).sqrt();
        if len < 1e-9 {
            return;
        }
        let (dx, dy) = (vx / len, vy / len);
        let step = self.step(cfg);
        let mut t = 0.0;
        while self.need <= len - t {
            t += self.need;
            self.dist += self.need;
            self.need = step;
            self.emit(cfg, ax + dx * t, ay + dy * t, dx, dy, out);
        }
        self.need -= len - t;
        self.dist += len - t;
    }
    fn point(&mut self, cfg: &Cfg, x: f64, y: f64, out: &mut Vec<Dab>) {
        self.n_points += 1;
        if self.n_points == 1 {
            self.last = (x, y);
            self.cur = (x, y);
            self.need = 0.0;
            if self.tool == 0 {
                self.emit(cfg, x, y, 1.0, 0.0, out);
                self.need = self.step(cfg);
            }
            return;
        }
        let (lx, ly) = self.last;
        if x == lx && y == ly {
            if self.tool == 0 {
                self.emit(cfg, self.cur.0, self.cur.1, 1.0, 0.0, out);
            }
            return;
        }
        // Квадратичная кривая: от прошлой середины через прошлую точку к новой середине
        let (cx, cy) = self.cur;
        let (mx, my) = ((lx + x) * 0.5, (ly + y) * 0.5);
        let approx = ((lx - cx).powi(2) + (ly - cy).powi(2)).sqrt() + ((mx - lx).powi(2) + (my - ly).powi(2)).sqrt();
        let n = (approx / 4.0).ceil().clamp(1.0, 64.0);
        let (mut px, mut py) = (cx, cy);
        let mut i = 1.0;
        while i <= n {
            let t = i / n;
            let q = 1.0 - t;
            let nx = q * q * cx + 2.0 * q * t * lx + t * t * mx;
            let ny = q * q * cy + 2.0 * q * t * ly + t * t * my;
            self.line(cfg, px, py, nx, ny, out);
            px = nx;
            py = ny;
            i += 1.0;
        }
        self.cur = (mx, my);
        self.last = (x, y);
    }
    fn end(&mut self, cfg: &Cfg, out: &mut Vec<Dab>) {
        if self.n_points == 0 {
            return;
        }
        let (cx, cy) = self.cur;
        let (lx, ly) = self.last;
        self.line(cfg, cx, cy, lx, ly, out);
        if self.k == 0 {
            // Одиночное касание кистью: короткий мазок сверху вниз
            let q = self.r * 0.5;
            self.line(cfg, lx, ly - q, lx, ly + q, out);
        }
    }
}

fn run(id: usize, f: impl FnOnce(&Cfg, &mut Stroke, &mut Vec<Dab>)) -> u32 {
    let s = st();
    let Some(Some(tile)) = s.tiles.get_mut(id) else { return 0 };
    let Some(mut stroke) = tile.stroke.take() else { return 0 };
    let mut dabs = Vec::new();
    f(&s.cfg, &mut stroke, &mut dabs);
    for d in &dabs {
        draw_dab(&s.cfg, &s.atlas, &mut tile.color, &mut tile.mat, &stroke, d);
    }
    tile.dabs += dabs.len() as u32;
    tile.stroke = Some(stroke);
    dabs.len() as u32
}

// ---- Внешние функции для Node ----

#[no_mangle]
pub extern "C" fn buf_ptr() -> *mut u8 {
    st().buf.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn atlas_ptr() -> *mut u8 {
    st().atlas.as_mut_ptr()
}
#[no_mangle]
pub extern "C" fn cfg_len() -> u32 {
    CFG_LEN as u32
}

/// Числа из brush_config.json в порядке ключа order, f64 LE в buf
#[no_mangle]
pub extern "C" fn set_config() {
    let s = st();
    let c: Vec<f64> = (0..CFG_LEN).map(|i| f64::from_le_bytes(s.buf[i * 8..i * 8 + 8].try_into().unwrap())).collect();
    let paint = |i: usize| Paint { height: c[i] as f32, gloss: c[i + 1] as f32, cover: c[i + 2] as f32 };
    s.cfg = Cfg {
        spray_extent: c[0] as f32,
        spray_falloff: c[1] as f32,
        spray_spacing: c[2],
        spray_flow: c[3],
        spray_flow_ref: c[4],
        spray_drop_alpha: c[5] as f32,
        spray_drop_every: c[6] as u32,
        spray_quant: c[7] as f32,
        min_alpha: c[8] as f32,
        half_len: c[9],
        half_add: c[10],
        spacing: c[11],
        load_len: c[12],
        alpha: c[13] as f32,
        shade_lo: c[14] as f32,
        shade_amp: c[15] as f32,
        ridge: c[16] as f32,
        lag: c[17] as f32,
        tex_len: c[18] as f32,
        paints: [paint(19), paint(22), paint(25)],
    };
}

#[no_mangle]
pub extern "C" fn tile_new() -> u32 {
    let s = st();
    if let Some(i) = s.tiles.iter().position(|t| t.is_none()) {
        s.tiles[i] = Some(Tile::new());
        return i as u32;
    }
    s.tiles.push(Some(Tile::new()));
    s.tiles.len() as u32 - 1
}
#[no_mangle]
pub extern "C" fn tile_free(id: u32) {
    if let Some(t) = st().tiles.get_mut(id as usize) {
        *t = None;
    }
}
#[no_mangle]
pub extern "C" fn tile_clear(id: u32) {
    if let Some(Some(t)) = st().tiles.get_mut(id as usize) {
        *t = Tile::new();
    }
}

/// radius в 1/8 px
#[no_mangle]
pub extern "C" fn stroke_begin(id: u32, tool: u32, paint: u32, rgb: u32, radius: u32, seed: u32) {
    if let Some(Some(t)) = st().tiles.get_mut(id as usize) {
        t.stroke = Some(Stroke {
            tool,
            paint: (paint as usize).min(2),
            rgb: [
                ((rgb >> 16) & 255) as f32 / 255.0,
                ((rgb >> 8) & 255) as f32 / 255.0,
                (rgb & 255) as f32 / 255.0,
            ],
            r: radius as f64 / 8.0,
            seed,
            n_points: 0,
            last: (0.0, 0.0),
            cur: (0.0, 0.0),
            need: 0.0,
            dist: 0.0,
            k: 0,
        });
    }
}

/// n точек i32 x, i32 y (1/8 px) в buf
#[no_mangle]
pub extern "C" fn stroke_points(id: u32, n: u32) -> u32 {
    let pts: Vec<(f64, f64)> = {
        let b = &st().buf;
        let rd = |o: usize| i32::from_le_bytes(b[o..o + 4].try_into().unwrap()) as f64 / 8.0;
        (0..(n as usize).min(4096)).map(|i| (rd(i * 8), rd(i * 8 + 4))).collect()
    };
    run(id as usize, |cfg, s, out| {
        for (x, y) in pts {
            s.point(cfg, x, y, out);
        }
    })
}
#[no_mangle]
pub extern "C" fn stroke_end(id: u32) -> u32 {
    let n = run(id as usize, |cfg, s, out| s.end(cfg, out));
    if let Some(Some(t)) = st().tiles.get_mut(id as usize) {
        t.stroke = None;
    }
    n
}

/// which: 0 цвет, 1 материал. Возвращает длину WebP без потерь, данные по out_ptr()
#[no_mangle]
pub extern "C" fn tile_webp(id: u32, which: u32) -> u32 {
    let s = st();
    let Some(Some(t)) = s.tiles.get(id as usize) else { return 0 };
    let data = if which == 0 { &t.color } else { &t.mat };
    s.out.clear();
    let enc = image_webp::WebPEncoder::new(&mut s.out);
    if enc.encode(data, TILE as u32, TILE as u32, image_webp::ColorType::Rgba8).is_err() {
        return 0;
    }
    s.out.len() as u32
}
#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    st().out.as_ptr()
}
/// Сырые RGBA для тестов
#[no_mangle]
pub extern "C" fn tile_ptr(id: u32, which: u32) -> *const u8 {
    match st().tiles.get(id as usize) {
        Some(Some(t)) => if which == 0 { t.color.as_ptr() } else { t.mat.as_ptr() },
        _ => std::ptr::null(),
    }
}

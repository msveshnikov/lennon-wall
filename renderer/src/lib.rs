//! Эталонная отрисовка плиток стены. Формулы описаны в BRUSH_SPEC.md.
//! Парные файлы клиента: client/shaders/dab.gdshader (отпечаток), client/scripts/stroke_path.gd (путь).
//! Менять только вместе.

use std::collections::BTreeMap;

const TILE: usize = 256;
const GUT: usize = 4; // поля готовой плитки
const PACK: usize = TILE + 2 * GUT;
const ATLAS_W: usize = 2048;
const ATLAS_H: usize = 1536;
const CFG_LEN: usize = 51;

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
    paints: [Paint; 5],
    thin_falloff: f32,
    thin_flow: f64,
    marker_spacing: f64,
    marker_alpha: f32,
    chalk_spacing: f64,
    chalk_alpha: f32,
    chalk_th: f32,
    roller_half_len: f64,
    roller_half_add: f64,
    roller_spacing: f64,
    roller_load: f64,
    roller_alpha: f32,
    roller_pore: f32,
    roller_height: f32,
    roller_ridge: f32,
    splat_alpha: f32,
    palm_alpha: f32,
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
    r8: u32,
}

/// Трафарет: центр, поворот, сторона картона в пикселях стены
#[derive(Clone, Copy)]
struct Stencil {
    id: i32,
    x: f64,
    y: f64,
    c: f64,
    s: f64,
    size: f64,
}

struct Stroke {
    tool: u32,
    variant: u32, // щетина; у баллончика 1 = тонкая насадка
    paint: usize,
    dir: (f64, f64), // куда смотрит ладонь
    mirror: bool,
    sten: Option<Stencil>,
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
}

/// Участок стены: nx x ny плиток, начиная с плитки (tx, ty)
struct Canvas {
    tx: i32,
    ty: i32,
    nx: i32,
    ny: i32,
    tiles: Vec<Tile>,
    open: BTreeMap<u32, Open>,
}

/// Начатый мазок и его отпечатки, которые ещё не положены
struct Open {
    stroke: Stroke,
    dabs: Vec<Dab>,
}

struct State {
    cfg: Cfg,
    atlas: Vec<u8>,
    canvases: Vec<Option<Canvas>>,
    out: Vec<u8>,
    buf: Vec<u8>,
    mist: Mist,
}

/// Куда легли отпечатки: нужно только истории стены (history/)
#[cfg(feature = "track")]
pub static mut TRACK: Vec<[f32; 4]> = Vec::new();
static mut STATE: Option<State> = None;

#[allow(static_mut_refs)]
fn st() -> &'static mut State {
    // WASM-модуль однопоточный: у каждого worker свой экземпляр
    unsafe {
        STATE.get_or_insert_with(|| State {
            cfg: Cfg::default(),
            atlas: vec![0; ATLAS_W * ATLAS_H],
            canvases: Vec::new(),
            out: Vec::new(),
            buf: vec![0; 65536],
            mist: Mist { key: (-1.0, 0.0), hi: [0.0; MIST + 2], lo: [0.0; MIST + 2] },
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

/// Квадратный участок n x n, p в текселях; wrap: повтор в обе стороны
fn patch(atlas: &[u8], x0: i32, y0: i32, n: i32, px: f32, py: f32, wrap: bool) -> f32 {
    let (px, py) = (px - 0.5, py - 0.5);
    let (fx, fy) = (px.floor(), py.floor());
    let (tx, ty) = (px - fx, py - fy);
    let (ix, iy) = (fx as i32, fy as i32);
    let g = |v: i32| if wrap { v & (n - 1) } else { v.clamp(0, n - 1) };
    let (xa, xb, ya, yb) = (x0 + g(ix), x0 + g(ix + 1), y0 + g(iy), y0 + g(iy + 1));
    let a = texel(atlas, xa, ya) * (1.0 - tx) + texel(atlas, xb, ya) * tx;
    let b = texel(atlas, xa, yb) * (1.0 - tx) + texel(atlas, xb, yb) * tx;
    a * (1.0 - ty) + b * ty
}

/// Как смешивание видеокарты: premultiplied over, округление до 8 бит после каждого отпечатка
#[cfg(target_arch = "wasm32")]
#[inline(always)]
fn blend(dst: &mut [u8], src: [f32; 4]) {
    use core::arch::wasm32::*;
    let old = u32::from_le_bytes([dst[0], dst[1], dst[2], dst[3]]);
    let d = f32x4_convert_u32x4(u32x4_extend_low_u16x8(u16x8_extend_low_u8x16(u32x4(old, 0, 0, 0))));
    let c = f32x4(src[0], src[1], src[2], src[3]);
    let v = f32x4_add(f32x4_mul(f32x4_pmin(c, f32x4_splat(1.0)), f32x4_splat(255.0)), f32x4_mul(d, f32x4_splat(1.0 - src[3])));
    let q = u32x4_trunc_sat_f32x4(f32x4_add(v, f32x4_splat(0.5)));
    let w = i16x8_narrow_i32x4(q, q);
    dst.copy_from_slice(&i32x4_extract_lane::<0>(u8x16_narrow_i16x8(w, w)).to_le_bytes());
}
#[cfg(not(target_arch = "wasm32"))]
fn blend(dst: &mut [u8], src: [f32; 4]) {
    let k = 1.0 - src[3];
    for i in 0..4 {
        let v = src[i].min(1.0) * 255.0 + dst[i] as f32 * k;
        dst[i] = (v + 0.5).min(255.0) as u8;
    }
}

/// Насколько далеко отпечаток достаёт по x и y
fn extent(cfg: &Cfg, s: &Stroke, d: &Dab) -> (f32, f32) {
    let r = d.r8 as f32 / 8.0;
    match s.tool {
        0 => (r * cfg.spray_extent + 1.0, r * cfg.spray_extent + 1.0),
        1 | 4 => {
            let a = if s.tool == 1 {
                (r * cfg.half_len as f32 + cfg.half_add as f32) * (1.0 + cfg.lag) + 1.0
            } else {
                r * cfg.roller_half_len as f32 + cfg.roller_half_add as f32 + 1.0
            };
            let b = r + 1.0;
            (d.dx.abs() * a + d.dy.abs() * b, d.dy.abs() * a + d.dx.abs() * b)
        }
        6 => (r * 1.42 + 1.0, r * 1.42 + 1.0),
        _ => (r + 2.0, r + 2.0),
    }
}

const MIST: usize = 256;
/// Туман баллончика: между каким и каким числом порций попадёт в точку. Номер строки: доля квадрата расстояния до края, с запасом на округление.
/// Если оба числа с учётом случая дают одну и ту же целую порцию, точный расчёт не нужен, итог тот же до байта
struct Mist {
    key: (f32, f32),
    hi: [f32; MIST + 2],
    lo: [f32; MIST + 2],
}
impl Mist {
    fn set(&mut self, cfg: &Cfg, amount: f32, fall: f32) {
        if self.key == (amount, fall) {
            return;
        }
        self.key = (amount, fall);
        let e = cfg.spray_extent;
        let f = |i: usize| {
            let q = (i as f32 / MIST as f32).min(1.0).sqrt() * e;
            amount * (-fall * q * q).exp() * (1.0 - smoothstep(e * 0.7, e, q)) / cfg.spray_quant
        };
        for i in 0..MIST + 2 {
            self.hi[i] = f(i) * 1.001 + 0.001;
            self.lo[i] = (f(i + 1) * 0.999 - 0.001).max(0.0);
        }
    }
}

/// Баллончик: первая точка строки от i, в которую может попасть краска; проверяет по четыре. Отсеивает только заведомо пустые
#[cfg(target_arch = "wasm32")]
#[inline(always)]
fn skip(mut i: i32, end: i32, ox0: i32, gy: u32, cx: f32, oy: f32, ring: f32, most: &[f32; MIST + 2], rnd: u32) -> i32 {
    use core::arch::wasm32::*;
    let row = u32x4_splat(gy.wrapping_mul(668265263).wrapping_add(rnd.wrapping_mul(2246822519)));
    while i + 4 <= end {
        let ox = (ox0 + i) as f32 + 0.5 - cx;
        // ближе всего к центру один из краёв четвёрки, а если центр внутри неё, то он сам
        let near = if ox > 0.0 { ox } else if ox + 3.0 < 0.0 { ox + 3.0 } else { 0.0 };
        let m = most[((near * near + oy * oy) * ring * 0.999) .min(MIST as f32) as usize];
        // попасть может, если старшие 16 бит случайного числа не меньше порога
        let need = ((1.0 - m) * 65536.0 - 2.0).max(0.0) as u32;
        let g = (ox0 + i) as u32;
        let x = u32x4(g, g.wrapping_add(1), g.wrapping_add(2), g.wrapping_add(3));
        let mut h = u32x4_add(u32x4_mul(x, u32x4_splat(374761393)), row);
        h = v128_xor(h, u32x4_shr(h, 13));
        h = u32x4_mul(h, u32x4_splat(1274126177));
        h = v128_xor(h, u32x4_shr(h, 16));
        let hit = u32x4_bitmask(u32x4_ge(u32x4_shr(h, 16), u32x4_splat(need)));
        if hit != 0 {
            return i + hit.trailing_zeros() as i32;
        }
        i += 4;
    }
    i
}
#[cfg(not(target_arch = "wasm32"))]
fn skip(i: i32, _: i32, _: i32, _: u32, _: f32, _: f32, _: f32, _: &[f32; MIST + 2], _: u32) -> i32 {
    i
}

fn draw_dab(cfg: &Cfg, atlas: &[u8], mist: &mut Mist, tile: &mut Tile, ox0: i32, oy0: i32, s: &Stroke, d: &Dab) {
    let r = d.r8 as f32 / 8.0;
    let ext = extent(cfg, s, d);
    let t = TILE as f32;
    let (lx, ly) = (d.x - ox0 as f32, d.y - oy0 as f32);
    let x0 = (lx - ext.0).floor().clamp(0.0, t) as i32;
    let x1 = (lx + ext.0).ceil().clamp(0.0, t) as i32;
    let y0 = (ly - ext.1).floor().clamp(0.0, t) as i32;
    let y1 = (ly + ext.1).ceil().clamp(0.0, t) as i32;
    if x0 >= x1 || y0 >= y1 {
        return;
    }
    let rgb0 = s.rgb;
    let sv = s.variant as i32;
    let ang = ((d.rnd >> 2) & 1023) as f32 * (6.2831853 / 1024.0);
    let (sa, ca) = ang.sin_cos();
    let has_drops = (d.rnd >> 12) % cfg.spray_drop_every == 0;
    let drop_lod = lod_for(256.0 / (2.0 * cfg.spray_extent * r));
    let bristle_lod = lod_for(128.0 / r);
    let fall = if s.variant & 1 == 1 { cfg.thin_falloff } else { cfg.spray_falloff };
    let q1 = 1.0 - d.amount;
    let th = 1.1 * q1 * q1;

    let ring = MIST as f32 / (r * r * cfg.spray_extent * cfg.spray_extent);
    let far = r * r * cfg.spray_extent * cfg.spray_extent * 1.0001;
    if s.tool == 0 {
        mist.set(cfg, d.amount, fall);
    }
    // Без трафарета плотность зависит только от числа порций: почти все точки обходятся таблицей
    let plain = s.sten.is_none();
    let round = s.tool == 2 || s.tool == 3;
    let rim = (r + 1.0) * (r + 1.0) * 1.0001;

    // Полоса кисти и валика: вдоль движения не дальше long, поперёк не дальше r. Дальше неё краски нет
    let long = match s.tool {
        1 => (r * cfg.half_len as f32 + cfg.half_add as f32) * (1.0 + cfg.lag),
        4 => r * cfg.roller_half_len as f32 + cfg.roller_half_add as f32,
        _ => 0.0,
    };
    let wide = match s.tool {
        0 => far,
        2 | 3 => rim,
        _ => 0.0,
    };

    for j in y0..y1 {
        // Какие столбцы вообще могут задеть отпечаток: дальше точные проверки, здесь только с запасом в точку
        let oy = (oy0 + j) as f32 + 0.5 - d.y;
        let (mut a0, mut a1) = (-1e9f32, 1e9f32);
        if s.tool == 1 || s.tool == 4 {
            for (k, c, lim) in [(d.dx, oy * d.dy, long), (-d.dy, oy * d.dx, r)] {
                if k.abs() > 1e-3 {
                    let (p, q) = ((-lim - c) / k, (lim - c) / k);
                    a0 = a0.max(p.min(q));
                    a1 = a1.min(p.max(q));
                }
            }
        } else if wide > 0.0 {
            a1 = (wide - oy * oy).max(0.0).sqrt();
            a0 = -a1;
        }
        let at = lx - 0.5;
        let xa = (at + a0 - 1.5).floor().clamp(x0 as f32, x1 as f32) as i32;
        let xb = (at + a1 + 2.5).ceil().clamp(x0 as f32, x1 as f32) as i32;
        let mut i = xa - 1;
        loop {
            i += 1;
            if s.tool == 0 && !has_drops {
                i = skip(i, xb, ox0, (oy0 + j) as u32, d.x, oy, ring, &mist.hi, d.rnd);
            }
            if i >= xb {
                break;
            }
            let (gx, gy) = (ox0 + i, oy0 + j);
            let ox = gx as f32 + 0.5 - d.x;
            let oy = gy as f32 + 0.5 - d.y;
            let mut hs = 0;
            if s.tool == 0 {
                let q2 = ox * ox + oy * oy;
                if q2 >= far {
                    continue;
                }
                hs = hash(gx as u32, gy as u32, d.rnd);
                let n = (hs >> 16) as f32 / 65536.0;
                let x = q2 * ring;
                let up = (mist.hi[(x * 0.9999) as usize] + n) as u32;
                if !has_drops && up == 0 {
                    continue;
                }
                if plain && up == (mist.lo[(x * 1.0001 + 0.01) as usize] + n) as u32 {
                    let drop = if has_drops {
                        let k = 0.5 / (r * cfg.spray_extent);
                        let (uu, vv) = ((ox * ca - oy * sa) * k + 0.5, (ox * sa + oy * ca) * k + 0.5);
                        sample(atlas, 0, 256, 256, (d.rnd & 3) as i32, drop_lod, uu, vv, false) * cfg.spray_drop_alpha
                    } else {
                        0.0
                    };
                    let a = 1.0 - (1.0 - (up as f32 * cfg.spray_quant).min(1.0)) * (1.0 - drop);
                    if a < cfg.min_alpha {
                        continue;
                    }
                    let k = (j as usize * TILE + i as usize) * 4;
                    blend(&mut tile.color[k..k + 4], [rgb0[0] * a, rgb0[1] * a, rgb0[2] * a, a]);
                    let p = &cfg.paints[s.paint];
                    if (hs & 65535) as f32 / 65536.0 < p.cover {
                        blend(&mut tile.mat[k..k + 4], [p.height * a, p.gloss * a, 0.0, a]);
                    }
                    continue;
                }
            } else if round && ox * ox + oy * oy > rim {
                continue;
            } else if (s.tool == 1 || s.tool == 4) && (oy * d.dx - ox * d.dy).abs() >= r * 1.0001 {
                continue;
            }
            let mut paint = cfg.paints[s.paint];
            let a: f32;
            let mut b = 1.0f32;
            let mut h = paint.height;
            let mut cover_old = paint.cover;
            let mut rgb = rgb0;

            let mut mask = 1.0f32;
            if let Some(t) = &s.sten {
                let (dx, dy) = ((gx as f64 + 0.5 - t.x) / t.size, (gy as f64 + 0.5 - t.y) / t.size);
                let u = (dx * t.c + dy * t.s + 0.5) as f32;
                let v = (-dx * t.s + dy * t.c + 0.5) as f32;
                if (0.0..=1.0).contains(&u) && (0.0..=1.0).contains(&v) {
                    let q = patch(atlas, 1536 + ((t.id - 1) & 1) * 256, ((t.id - 1) >> 1) * 256, 256, u * 256.0, v * 256.0, false);
                    let ds = (q - 0.5) * 0.25 * t.size as f32;
                    mask = if s.tool == 0 {
                        smoothstep(-1.5, 1.5, ds).max(0.3 * (ds.min(0.0) / 5.0).exp())
                    } else {
                        smoothstep(-0.8, 0.8, ds)
                    };
                }
            }
            let tooth = texel(atlas, gx & 511, 1024 + (gy & 511));
            let u = ox * d.dx + oy * d.dy;
            let vp = oy * d.dx - ox * d.dy;

            match s.tool {
                0 => {
                    let q = (ox * ox + oy * oy).sqrt() / r;
                    if q >= cfg.spray_extent {
                        continue;
                    }
                    let n = (hs >> 16) as f32 / 65536.0;
                    let mist = d.amount * (-fall * q * q).exp() * (1.0 - smoothstep(cfg.spray_extent * 0.7, cfg.spray_extent, q)) * mask;
                    // Случайное округление: в пиксель попадает либо заметная порция, либо ничего
                    let mist = (mist / cfg.spray_quant + n).floor() * cfg.spray_quant;
                    let mut drop = 0.0;
                    if has_drops {
                        let k = 0.5 / (r * cfg.spray_extent);
                        let uu = (ox * ca - oy * sa) * k + 0.5;
                        let vv = (ox * sa + oy * ca) * k + 0.5;
                        drop = sample(atlas, 0, 256, 256, (d.rnd & 3) as i32, drop_lod, uu, vv, false) * cfg.spray_drop_alpha * mask;
                    }
                    a = 1.0 - (1.0 - mist.min(1.0)) * (1.0 - drop);
                    cover_old = if (hs & 65535) as f32 / 65536.0 < paint.cover { 1.0 } else { 0.0 };
                }
                1 => {
                    let hl = r * cfg.half_len as f32 + cfg.half_add as f32;
                    let v = vp / r;
                    let av = v.abs();
                    if av >= 1.0 {
                        continue;
                    }
                    let vv = v * 0.5 + 0.5;
                    let tip = sample(atlas, 512, 512, 256, (sv + 1) & 3, bristle_lod, 0.5, vv, true);
                    let along = (u + (tip - 0.5) * 2.0 * cfg.lag * hl).abs() / hl;
                    if along >= 1.0 {
                        continue;
                    }
                    let bb = sample(atlas, 512, 512, 256, sv, bristle_lod, (d.dist + u) / (r * cfg.tex_len), vv, true);
                    let cover = smoothstep(th - 0.1, th + 0.1, bb);
                    let edge = 1.0 - smoothstep(0.86 - 1.5 / r, 1.0, av + 0.1 * (1.0 - bb));
                    a = cfg.alpha * cover * edge * (1.0 - smoothstep(0.5, 1.0, along)) * mask;
                    b = cfg.shade_lo + cfg.shade_amp * bb;
                    h = (paint.height * (0.25 + 0.75 * bb + cfg.ridge * smoothstep(0.55, 0.85, av))).min(1.0);
                }
                4 => {
                    let hl = r * cfg.roller_half_len as f32 + cfg.roller_half_add as f32;
                    let av = (vp / r).abs();
                    let along = u.abs() / hl;
                    if av >= 1.0 || along >= 1.0 {
                        continue;
                    }
                    let nap = patch(atlas, 1280, 1024, 128, d.dist + u, vp, true);
                    let cover = smoothstep(th - 0.15, th + 0.15, nap * 0.6 + tooth * 0.4);
                    let pore = smoothstep(cfg.roller_pore - 0.06, cfg.roller_pore + 0.06, tooth);
                    let edge = 1.0 - smoothstep(0.97 - 2.0 / r, 1.0, av + 0.05 * nap);
                    a = cfg.roller_alpha * cover * pore * edge * (1.0 - smoothstep(0.5, 1.0, along)) * mask;
                    b = 0.95 + 0.08 * nap;
                    h = (paint.height * cfg.roller_height * (0.45 + 0.75 * nap + cfg.roller_ridge * smoothstep(0.92, 0.97, av))).min(1.0);
                }
                2 => {
                    let q = (ox * ox + oy * oy).sqrt();
                    if q >= r + 1.0 {
                        continue;
                    }
                    a = cfg.marker_alpha * (1.0 - smoothstep(r - 1.0, r + 0.6, q)) * mask;
                    let v = vp / r;
                    let bb = sample(atlas, 512, 512, 256, sv, 2, (d.dist + u) / 256.0, (v * 0.5 + 0.5).clamp(0.0, 1.0), true);
                    b = 0.94 + 0.08 * bb;
                    h = paint.height * (1.0 - 0.4 * q * q / (r * r + 2.0));
                }
                3 => {
                    let q = (ox * ox + oy * oy).sqrt() / r;
                    if q >= 1.0 {
                        continue;
                    }
                    let n = (hash(gx as u32, gy as u32, d.rnd) >> 16) as f32 / 65536.0;
                    let g = tooth + (n - 0.5) * 0.4 + (smoothstep(0.0, 0.5, 1.0 - q) - 1.0) * 0.55;
                    a = cfg.chalk_alpha * smoothstep(cfg.chalk_th - 0.1, cfg.chalk_th + 0.1, g) * mask;
                    for c in rgb.iter_mut() {
                        *c = *c * 0.88 + 0.12;
                    }
                }
                5 => {
                    let uu = (ox * ca - oy * sa) / (2.0 * r) + 0.5;
                    let vv = (ox * sa + oy * ca) / (2.0 * r) + 0.5;
                    if uu <= 0.0 || vv <= 0.0 || uu >= 1.0 || vv >= 1.0 {
                        continue;
                    }
                    let q = patch(atlas, 512 + ((d.rnd & 3) % 3) as i32 * 256, 1024, 256, uu * 256.0, vv * 256.0, false);
                    let ds = (q - 0.5) * 0.5 * r;
                    a = cfg.splat_alpha * smoothstep(-0.8, 0.8, ds) * mask;
                    let e = (ds - 3.5) / 4.0;
                    h = (paint.height * (0.7 + 0.9 * (-e * e).exp())).min(1.0);
                    paint.gloss += 0.25;
                }
                _ => {
                    let uu = (if d.amount < 0.0 { -u } else { u }) / (2.0 * r) + 0.5;
                    let vv = vp / (2.0 * r) + 0.5;
                    if uu <= 0.0 || vv <= 0.0 || uu >= 1.0 || vv >= 1.0 {
                        continue;
                    }
                    let q = patch(atlas, 512 + (d.rnd % 6) as i32 * 128, 1280, 128, uu * 128.0, vv * 128.0, false);
                    let ds = (q - 0.5) * 0.5 * r;
                    let (o1, o2) = (((d.rnd >> 4) & 255) as f32 * 2.0, ((d.rnd >> 12) & 255) as f32 * 2.0);
                    let bb = tooth * 0.4 + patch(atlas, 0, 1024, 512, gx as f32 * 0.22 + o1, gy as f32 * 0.22 + o2, true) * 0.6;
                    let tp = 0.14 + 0.02 * ((d.rnd >> 9) & 7) as f32;
                    a = cfg.palm_alpha * smoothstep(-0.7, 0.9, ds) * smoothstep(tp - 0.12, tp + 0.12, bb);
                    let e = (ds - 1.5) / 2.0;
                    h = (paint.height * (0.4 + 0.8 * (-e * e).exp() + 0.2 * bb)).min(1.0);
                    b = 0.93 + 0.1 * bb;
                    paint.gloss += 0.15;
                }
            }
            if a < cfg.min_alpha {
                continue;
            }
            let k = (j as usize * TILE + i as usize) * 4;
            let c = [(rgb[0] * b).min(1.0) * a, (rgb[1] * b).min(1.0) * a, (rgb[2] * b).min(1.0) * a, a];
            blend(&mut tile.color[k..k + 4], c);
            let m = a * cover_old;
            blend(&mut tile.mat[k..k + 4], [h * m, paint.gloss * m, 0.0, m]);
        }
    }
}

/// Путь мазка: точки -> отпечатки. Состояние живёт между порциями.
impl Stroke {
    fn amount(&self, cfg: &Cfg) -> f64 {
        match self.tool {
            0 => {
                let k = if self.variant & 1 == 1 { cfg.thin_flow } else { 1.0 };
                cfg.spray_flow * k * 2.0 * cfg.spray_flow_ref / (cfg.spray_flow_ref + self.r)
            }
            1 => (1.0 - self.dist / (cfg.load_len * self.r)).max(0.0),
            4 => (1.0 - self.dist / (cfg.roller_load * self.r)).max(0.0),
            6 => if self.mirror { -1.0 } else { 1.0 },
            _ => 1.0,
        }
    }
    fn step(&self, cfg: &Cfg) -> f64 {
        match self.tool {
            0 => (self.r * cfg.spray_spacing).max(0.75),
            1 => (self.r * cfg.half_len + cfg.half_add) * cfg.spacing,
            2 => (self.r * cfg.marker_spacing).max(0.5),
            3 => (self.r * cfg.chalk_spacing).max(0.5),
            _ => (self.r * cfg.roller_half_len + cfg.roller_half_add) * cfg.roller_spacing,
        }
    }
    fn emit(&mut self, cfg: &Cfg, x: f64, y: f64, dx: f64, dy: f64, r: f64, out: &mut Vec<Dab>) {
        let rnd = hash(self.k, 77, self.seed) & 0x7fffff;
        out.push(Dab {
            x: x as f32,
            y: y as f32,
            dx: dx as f32,
            dy: dy as f32,
            dist: self.dist as f32,
            amount: self.amount(cfg) as f32,
            rnd,
            r8: (r * 8.0 + 0.5).floor() as u32,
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
            self.emit(cfg, ax + dx * t, ay + dy * t, dx, dy, self.r, out);
        }
        self.need -= len - t;
        self.dist += len - t;
    }
    /// Ведро: клякса и брызги вокруг
    fn splat(&mut self, cfg: &Cfg, x: f64, y: f64, out: &mut Vec<Dab>) {
        self.emit(cfg, x, y, 1.0, 0.0, self.r, out);
        let n = 10 + hash(1, 5, self.seed) % 9;
        for i in 0..n {
            let (a, b) = (hash(i, 11, self.seed), hash(i, 12, self.seed));
            let ang = (a & 4095) as f64 * (std::f64::consts::TAU / 4096.0);
            let far = self.r * (0.75 + 0.75 * ((a >> 12) & 1023) as f64 / 1024.0);
            let q = (b & 1023) as f64 / 1024.0;
            let r = (self.r * (0.03 + 0.10 * q * q)).max(2.0);
            self.emit(cfg, x + ang.cos() * far, y + ang.sin() * far, 1.0, 0.0, r, out);
        }
    }
    fn point(&mut self, cfg: &Cfg, x: f64, y: f64, out: &mut Vec<Dab>) {
        self.n_points += 1;
        if self.n_points == 1 {
            self.last = (x, y);
            self.cur = (x, y);
            self.need = 0.0;
            match self.tool {
                0 | 2 | 3 => {
                    self.emit(cfg, x, y, 1.0, 0.0, self.r, out);
                    self.need = self.step(cfg);
                }
                5 => self.splat(cfg, x, y, out),
                6 => self.emit(cfg, x, y, self.dir.0, self.dir.1, self.r, out),
                _ => {}
            }
            return;
        }
        if self.tool >= 5 {
            return;
        }
        let (lx, ly) = self.last;
        if x == lx && y == ly {
            if self.tool == 0 {
                self.emit(cfg, self.cur.0, self.cur.1, 1.0, 0.0, self.r, out);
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
        if self.n_points == 0 || self.tool >= 5 {
            return;
        }
        let (cx, cy) = self.cur;
        let (lx, ly) = self.last;
        self.line(cfg, cx, cy, lx, ly, out);
        if self.k == 0 {
            // Одиночное касание кистью или валиком: короткий мазок сверху вниз
            let q = self.r * 0.5;
            self.line(cfg, lx, ly - q, lx, ly + q, out);
        }
    }
}

/// Отпечатки мазка ложатся на плитки участка
fn put(s: &mut State, id: usize, sid: u32) {
    let Some(Some(cv)) = s.canvases.get_mut(id) else { return };
    let Some(o) = cv.open.get_mut(&sid) else { return };
    let n = TILE as f32;
    for d in &o.dabs {
        let e = extent(&s.cfg, &o.stroke, d);
        #[cfg(feature = "track")]
        #[allow(static_mut_refs)]
        unsafe {
            TRACK.push([d.x - e.0, d.y - e.1, d.x + e.0, d.y + e.1]);
        }
        let x0 = (((d.x - e.0) / n).floor() as i32 - cv.tx).max(0);
        let x1 = (((d.x + e.0) / n).floor() as i32 - cv.tx).min(cv.nx - 1);
        let y0 = (((d.y - e.1) / n).floor() as i32 - cv.ty).max(0);
        let y1 = (((d.y + e.1) / n).floor() as i32 - cv.ty).min(cv.ny - 1);
        for y in y0..=y1 {
            for x in x0..=x1 {
                let t = &mut cv.tiles[(y * cv.nx + x) as usize];
                draw_dab(&s.cfg, &s.atlas, &mut s.mist, t, (cv.tx + x) * TILE as i32, (cv.ty + y) * TILE as i32, &o.stroke, d);
            }
        }
    }
    o.dabs.clear();
}

/// Продвинуть мазок. draw = 0: только путь, краска не ложится (восстановление мазка, начало которого уже есть в снимке)
fn run(id: usize, sid: u32, draw: u32, f: impl FnOnce(&Cfg, &mut Stroke, &mut Vec<Dab>)) -> u32 {
    let s = st();
    let Some(Some(cv)) = s.canvases.get_mut(id) else { return 0 };
    let Some(o) = cv.open.get_mut(&sid) else { return 0 };
    f(&s.cfg, &mut o.stroke, &mut o.dabs);
    let n = o.dabs.len() as u32;
    if draw == 0 {
        o.dabs.clear();
    } else {
        put(s, id, sid);
    }
    n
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
        paints: [paint(19), paint(22), paint(25), paint(45), paint(48)],
        thin_falloff: c[28] as f32,
        thin_flow: c[29],
        marker_spacing: c[30],
        marker_alpha: c[31] as f32,
        chalk_spacing: c[32],
        chalk_alpha: c[33] as f32,
        chalk_th: c[34] as f32,
        roller_half_len: c[35],
        roller_half_add: c[36],
        roller_spacing: c[37],
        roller_load: c[38],
        roller_alpha: c[39] as f32,
        roller_pore: c[40] as f32,
        roller_height: c[41] as f32,
        roller_ridge: c[42] as f32,
        splat_alpha: c[43] as f32,
        palm_alpha: c[44] as f32,
    };
}

/// Пустой участок nx x ny плиток, начиная с (tx, ty)
#[no_mangle]
pub extern "C" fn canvas_new(tx: i32, ty: i32, nx: i32, ny: i32) -> u32 {
    let tiles = (0..nx * ny).map(|_| Tile { color: vec![0; TILE * TILE * 4], mat: vec![0; TILE * TILE * 4] }).collect();
    let c = Some(Canvas { tx, ty, nx, ny, tiles, open: BTreeMap::new() });
    let v = &mut st().canvases;
    if let Some(i) = v.iter().position(|t| t.is_none()) {
        v[i] = c;
        return i as u32;
    }
    v.push(c);
    v.len() as u32 - 1
}
#[no_mangle]
pub extern "C" fn canvas_free(id: u32) {
    if let Some(t) = st().canvases.get_mut(id as usize) {
        *t = None;
    }
}
#[no_mangle]
pub extern "C" fn canvas_clear(id: u32) {
    if let Some(Some(c)) = st().canvases.get_mut(id as usize) {
        c.open.clear();
        for t in &mut c.tiles {
            t.color.fill(0);
            t.mat.fill(0);
        }
    }
}

/// Мазок, 13 чисел i32 LE в buf: инструмент, вариант, краска, rgb, радиус (1/8 px), seed, угол ладони (1/1024 оборота), зеркало,
/// трафарет (0 нет), его центр x, y (1/8 px), угол (1/1024 оборота), сторона (px)
#[no_mangle]
pub extern "C" fn stroke_begin(id: u32, sid: u32) {
    let s = st();
    let p: Vec<i32> = (0..13).map(|i| i32::from_le_bytes(s.buf[i * 4..i * 4 + 4].try_into().unwrap())).collect();
    let turn = |v: i32| v as f64 * (std::f64::consts::TAU / 1024.0);
    let c = |sh: i32| ((p[3] >> sh) & 255) as f32 / 255.0;
    if let Some(Some(t)) = s.canvases.get_mut(id as usize) {
        let stroke = Stroke {
            tool: p[0] as u32 % 7,
            variant: p[1] as u32 & 3,
            paint: (p[2] as usize).min(4),
            rgb: [c(16), c(8), c(0)],
            r: p[4] as f64 / 8.0,
            seed: p[5] as u32,
            dir: (turn(p[6]).cos(), turn(p[6]).sin()),
            mirror: p[7] != 0,
            sten: (p[8] >= 1 && p[8] <= 7 && p[12] > 0).then(|| Stencil {
                id: p[8],
                x: p[9] as f64 / 8.0,
                y: p[10] as f64 / 8.0,
                c: turn(p[11]).cos(),
                s: turn(p[11]).sin(),
                size: p[12] as f64,
            }),
            n_points: 0,
            last: (0.0, 0.0),
            cur: (0.0, 0.0),
            need: 0.0,
            dist: 0.0,
            k: 0,
        };
        t.open.insert(sid, Open { stroke, dabs: Vec::new() });
    }
}

/// n точек i32 x, i32 y (1/8 px стены) в buf
#[no_mangle]
pub extern "C" fn stroke_points(id: u32, sid: u32, n: u32, draw: u32) -> u32 {
    let pts: Vec<(f64, f64)> = {
        let b = &st().buf;
        let rd = |o: usize| i32::from_le_bytes(b[o..o + 4].try_into().unwrap()) as f64 / 8.0;
        (0..(n as usize).min(4096)).map(|i| (rd(i * 8), rd(i * 8 + 4))).collect()
    };
    run(id as usize, sid, draw, |cfg, s, out| {
        for (x, y) in pts {
            s.point(cfg, x, y, out);
        }
    })
}
#[no_mangle]
pub extern "C" fn stroke_end(id: u32, sid: u32, draw: u32) -> u32 {
    let n = run(id as usize, sid, draw, |cfg, s, out| s.end(cfg, out));
    if let Some(Some(t)) = st().canvases.get_mut(id as usize) {
        t.open.remove(&sid);
    }
    n
}

/// Память плитки, RGBA 256x256: и читать, и заполнять из снимка. which: 0 цвет, 1 материал
#[no_mangle]
pub extern "C" fn tile_ptr(id: u32, tile: u32, which: u32) -> *mut u8 {
    match st().canvases.get_mut(id as usize) {
        Some(Some(c)) if (tile as usize) < c.tiles.len() => {
            let t = &mut c.tiles[tile as usize];
            if which == 0 { t.color.as_mut_ptr() } else { t.mat.as_mut_ptr() }
        }
        _ => std::ptr::null_mut(),
    }
}

/// Готовая плитка с полями от соседей, 264x264: сначала цвет, потом материал, по out_ptr().
/// Возвращает отпечаток содержимого: не изменился, значит публиковать нечего
#[no_mangle]
pub extern "C" fn tile_pack(id: u32, x: i32, y: i32) -> u64 {
    let s = st();
    let Some(Some(c)) = s.canvases.get(id as usize) else { return 0 };
    let plane = PACK * PACK * 4;
    s.out.clear();
    s.out.resize(plane * 2, 0); // за краем стены поля пустые
    let t = TILE as i32;
    let g = GUT as i32;
    for (dy, y0, y1) in [(-1, t - g, t), (0, 0, t), (1, 0, g)] {
        for (dx, x0, x1) in [(-1, t - g, t), (0, 0, t), (1, 0, g)] {
            let (nx, ny) = (x + dx, y + dy);
            if nx < 0 || ny < 0 || nx >= c.nx || ny >= c.ny {
                continue;
            }
            let src = &c.tiles[(ny * c.nx + nx) as usize];
            let w = (x1 - x0) as usize * 4;
            for yy in y0..y1 {
                let from = (yy as usize * TILE + x0 as usize) * 4;
                let to = ((yy + dy * t + g) as usize * PACK + (x0 + dx * t + g) as usize) * 4;
                s.out[to..to + w].copy_from_slice(&src.color[from..from + w]);
                s.out[plane + to..plane + to + w].copy_from_slice(&src.mat[from..from + w]);
            }
        }
    }
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.out.chunks_exact(8) {
        h = (h ^ u64::from_le_bytes(b.try_into().unwrap())).wrapping_mul(0x100000001b3);
        h ^= h >> 29;
    }
    h
}

/// Две строки RGBA в одну вдвое короче: среднее четырёх с округлением. По две точки за раз, это самое частое действие сервера
#[cfg(target_arch = "wasm32")]
fn halve(r0: &[u8], r1: &[u8], out: &mut [u8]) {
    use core::arch::wasm32::*;
    for ((a, b), o) in r0.chunks_exact(16).zip(r1.chunks_exact(16)).zip(out.chunks_exact_mut(8)) {
        unsafe {
            let (a, b) = (v128_load(a.as_ptr() as *const v128), v128_load(b.as_ptr() as *const v128));
            let lo = u16x8_add(u16x8_extend_low_u8x16(a), u16x8_extend_low_u8x16(b));
            let hi = u16x8_add(u16x8_extend_high_u8x16(a), u16x8_extend_high_u8x16(b));
            let sum = u16x8_add(i64x2_shuffle::<0, 2>(lo, hi), i64x2_shuffle::<1, 3>(lo, hi));
            let q = u16x8_shr(u16x8_add(sum, u16x8_splat(2)), 2);
            v128_store64_lane::<0>(u8x16_narrow_i16x8(q, q), o.as_mut_ptr() as *mut u64);
        }
    }
}
#[cfg(not(target_arch = "wasm32"))]
fn halve(r0: &[u8], r1: &[u8], out: &mut [u8]) {
    for ((a, b), o) in r0.chunks_exact(8).zip(r1.chunks_exact(8)).zip(out.chunks_exact_mut(4)) {
        for k in 0..4 {
            o[k] = ((a[k] as u32 + a[k + 4] as u32 + b[k] as u32 + b[k + 4] as u32 + 2) >> 2) as u8;
        }
    }
}

/// Плитка (x, y) участка src уменьшается вдвое в свою четверть плитки участка dst. Так же считает client/shaders/down.gdshader
#[no_mangle]
pub extern "C" fn tile_down(src: u32, x: i32, y: i32, dst: u32) {
    let v = &mut st().canvases;
    let Some(Some(a)) = v.get_mut(src as usize) else { return };
    let i = (y * a.nx + x) as usize;
    let t = Tile { color: std::mem::take(&mut a.tiles[i].color), mat: std::mem::take(&mut a.tiles[i].mat) };
    if let Some(Some(b)) = v.get_mut(dst as usize) {
        let q = &mut b.tiles[((y >> 1) * b.nx + (x >> 1)) as usize];
        let half = TILE / 2;
        let (ox, oy) = ((x & 1) as usize * half, (y & 1) as usize * half);
        for (from, to) in [(&t.color, &mut q.color), (&t.mat, &mut q.mat)] {
            for yy in 0..half {
                let p = yy * 2 * TILE * 4;
                let (r0, r1) = from[p..p + TILE * 8].split_at(TILE * 4);
                let o = ((oy + yy) * TILE + ox) * 4;
                halve(r0, r1, &mut to[o..o + half * 4]);
            }
        }
    }
    if let Some(Some(a)) = v.get_mut(src as usize) {
        a.tiles[i] = t;
    }
}
#[no_mangle]
pub extern "C" fn out_ptr() -> *const u8 {
    st().out.as_ptr()
}

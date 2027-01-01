//! Кинокамера ролика. wallcam <сцена.txt> <с кадра> <по кадр> <шаг> <папка> [отсчётов на точку] [доля размера]
//! Стена это полотно с высотой: краска ложится слоями по времени, лицо двигает высоту и рисунок, сама стена умеет сворачиваться в трубу.
//! Мир: x вправо, y вниз, z к зрителю. Кадры пишутся в PPM.
use std::{env, fs, io::Write, sync::atomic::{AtomicUsize, Ordering::Relaxed}, thread};
type V = [f32; 3];
#[inline(always)] fn add(a: V, b: V) -> V { [a[0] + b[0], a[1] + b[1], a[2] + b[2]] }
#[inline(always)] fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
#[inline(always)] fn mul(a: V, k: f32) -> V { [a[0] * k, a[1] * k, a[2] * k] }
#[inline(always)] fn had(a: V, b: V) -> V { [a[0] * b[0], a[1] * b[1], a[2] * b[2]] }
#[inline(always)] fn dot(a: V, b: V) -> f32 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
#[inline(always)] fn norm(a: V) -> V { mul(a, 1. / dot(a, a).sqrt().max(1e-9)) }
#[inline(always)] fn mix(a: f32, b: f32, t: f32) -> f32 { a + (b - a) * t }
#[inline(always)] fn sst(a: f32, b: f32, x: f32) -> f32 { let t = ((x - a) / (b - a)).clamp(0., 1.); t * t * (3. - 2. * t) }
#[inline(always)] fn hash(mut x: u32) -> u32 { x = x.wrapping_mul(0x9E3779B1); x ^= x >> 15; x = x.wrapping_mul(0x85EBCA77); x ^= x >> 13; x = x.wrapping_mul(0xC2B2AE3D); x ^ (x >> 16) }
#[inline(always)] fn rnd(x: u32) -> f32 { (hash(x) >> 8) as f32 / 16777216. }
fn vnoise(x: f32, y: f32) -> f32 {
    let (i, j) = (x.floor(), y.floor()); let (fx, fy) = (x - i, y - j); let (ux, uy) = (fx * fx * (3. - 2. * fx), fy * fy * (3. - 2. * fy));
    let h = |a: f32, b: f32| rnd((a as i32 as u32).wrapping_mul(73856093) ^ (b as i32 as u32).wrapping_mul(19349663));
    mix(mix(h(i, j), h(i + 1., j), ux), mix(h(i, j + 1.), h(i + 1., j + 1.), ux), uy) * 2. - 1.
}
fn fbm(x: f32, y: f32) -> f32 { vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 7., y * 2.1) * 0.28 + vnoise(x * 4.3, y * 4.3 + 3.) * 0.17 }

struct Raw { w: usize, h: usize, d: Vec<u8> }
impl Raw {
    fn wrap(&self, x: f32, y: f32) -> [f32; 4] {
        let (i, j) = (x.floor(), y.floor()); let (fx, fy) = (x - i, y - j); let g = |a: i32, b: i32| { let k = (b.rem_euclid(self.h as i32) as usize * self.w + a.rem_euclid(self.w as i32) as usize) * 4; &self.d[k..k + 4] };
        let (a, b, c, d) = (g(i as i32, j as i32), g(i as i32 + 1, j as i32), g(i as i32, j as i32 + 1), g(i as i32 + 1, j as i32 + 1)); let mut o = [0.; 4];
        for k in 0..4 { o[k] = mix(mix(a[k] as f32, b[k] as f32, fx), mix(c[k] as f32, d[k] as f32, fx), fy) / 255. } o
    }
}
struct Layer { x: usize, y: usize, w: usize, c: Vec<u8>, m: Vec<u8>, t: Vec<u16>, order: Vec<u32>, at: usize }
fn rd(p: &str) -> Vec<u8> { fs::read(p).unwrap_or_else(|e| panic!("{p}: {e}")) }
fn layer(p: &str) -> Layer {
    let b = rd(p); let u = |i: usize| u32::from_le_bytes(b[i * 4..i * 4 + 4].try_into().unwrap()) as usize; let (x, y, w, h) = (u(0), u(1), u(2), u(3)); let n = w * h;
    let c = b[16..16 + n * 4].to_vec(); let m = b[16 + n * 4..16 + n * 8].to_vec(); let t: Vec<u16> = b[16 + n * 8..].chunks_exact(2).map(|q| u16::from_le_bytes([q[0], q[1]])).collect();
    // сортировка подсчётом по времени
    let mut cnt = vec![0u32; 65537]; for (i, &v) in t.iter().enumerate() { if c[i * 4 + 3] > 0 { cnt[v as usize + 1] += 1 } } for i in 0..65536 { cnt[i + 1] += cnt[i] }
    let mut order = vec![0u32; cnt[65536] as usize]; for (i, &v) in t.iter().enumerate() { if c[i * 4 + 3] > 0 { let k = &mut cnt[v as usize]; order[*k as usize] = i as u32; *k += 1 } }
    Layer { x, y, w, c, m, t, order, at: 0 }
}
const HU: f32 = 0.03 / 65535.; // высота в файле: 0..0.03
struct Canvas { w: usize, h: usize, pxu: f32, ox: f32, oy: f32, col: Vec<u8>, mat: Vec<u8>, alb: Vec<Vec<[u8; 4]>>, hgt: Vec<Vec<u16>>, dim: Vec<(usize, usize)>, con: Raw, mac: Raw }
impl Canvas {
    fn bake_row(&self, y: usize, x0: usize, x1: usize, a: &mut [[u8; 4]], h: &mut [u16]) {
        for x in x0..x1 {
            let i = (y * self.w + x) * 4; let (c, m) = (&self.col[i..i + 4], &self.mat[i..i + 4]); let (ux, uy) = (x as f32 / self.pxu, y as f32 / self.pxu);
            let k = self.con.wrap(ux * 1024. * 0.8, uy * 1024. * 0.8); let s = self.mac.wrap(ux * 102.4, uy * 102.4); let stain = 0.74 + 0.5 * s[0];
            let cov = c[3] as f32 / 255.; let ma = m[3] as f32 / 255.; let mut o = [0u8; 4];
            for q in 0..3 { let bare = k[q] * stain * [0.97, 1., 1.03][q]; o[q] = ((bare * (1. - cov) * 255. + (c[q].min(c[3])) as f32 * mix(1., stain, 0.2)).clamp(0., 255.)) as u8 }
            o[3] = ((m[1] as f32 / 255. + (1. - ma) * 0.28 * cov).clamp(0., 1.) * 255.) as u8;
            a[x - x0] = o; h[x - x0] = (((k[3] * 0.0075 * (1. - 0.55 * ma - 0.2 * cov)) + m[0] as f32 / 255. * 5.5 / self.pxu) / HU).clamp(0., 65535.) as u16;
        }
    }
    /// Пересчитать готовые карты в прямоугольнике и все уровни уменьшения
    fn bake(&mut self, r: [usize; 4]) {
        let [x0, y0, x1, y1] = r; if x1 <= x0 || y1 <= y0 { return } let w = self.w; let n = y1 - y0; let (mut a, mut h) = (std::mem::take(&mut self.alb[0]), std::mem::take(&mut self.hgt[0]));
        { let me = &*self; let next = AtomicUsize::new(0); let (pa, ph) = (a.as_mut_ptr() as usize, h.as_mut_ptr() as usize);
          thread::scope(|s| for _ in 0..4 { s.spawn(|| loop { let j = next.fetch_add(1, Relaxed); if j >= n { break } let o = (y0 + j) * w + x0;
            unsafe { me.bake_row(y0 + j, x0, x1, std::slice::from_raw_parts_mut((pa as *mut [u8; 4]).add(o), x1 - x0), std::slice::from_raw_parts_mut((ph as *mut u16).add(o), x1 - x0)) } }); }); }
        self.alb[0] = a; self.hgt[0] = h; let (mut x0, mut y0, mut x1, mut y1) = (x0, y0, x1, y1);
        for l in 1..self.dim.len() {
            let (pw, _) = self.dim[l - 1]; let (w, h) = self.dim[l]; x0 /= 2; y0 /= 2; x1 = ((x1 + 1) / 2).min(w); y1 = ((y1 + 1) / 2).min(h);
            let (lo, hi) = self.alb.split_at_mut(l); let (src, dst) = (&lo[l - 1], &mut hi[0]); let (lh, hh) = self.hgt.split_at_mut(l); let (sh, dh) = (&lh[l - 1], &mut hh[0]);
            for y in y0..y1 { for x in x0..x1 { let k = y * 2 * pw + x * 2; let p = [k, k + 1, k + pw, k + pw + 1]; let mut o = [0u8; 4]; for q in 0..4 { o[q] = ((p.iter().map(|&i| src[i][q] as u32).sum::<u32>() + 2) / 4) as u8 } dst[y * w + x] = o; dh[y * w + x] = (p.iter().map(|&i| sh[i] as u32).sum::<u32>() / 4) as u16; } }
        }
    }
    #[inline(always)] fn uv(&self, x: f32, y: f32) -> (f32, f32) { let mut u = (x - self.ox) * self.pxu; let w = self.w as f32; if u < 0. || u >= w { let t = (u / (2. * w)).fract(); let t = if t < 0. { t + 1. } else { t } * 2.; u = if t < 1. { t * w } else { (2. - t) * w }; } (u, (y - self.oy) * self.pxu) }
    #[inline(always)] fn cell(&self, l: usize, u: f32, v: f32) -> (usize, usize, usize, usize, f32, f32) {
        let k = 1. / (1 << l) as f32; let (w, h) = self.dim[l]; let (x, y) = ((u * k - 0.5).clamp(0., w as f32 - 1.001), (v * k - 0.5).clamp(0., h as f32 - 1.001)); let (i, j) = (x as usize, y as usize); let a = j * w + i; (a, a + 1, a + w, a + w + 1, x - i as f32, y - j as f32) }
    #[inline(always)] fn a(&self, l: usize, x: f32, y: f32) -> [f32; 4] { let (u, v) = self.uv(x, y); let (a, b, c, d, fx, fy) = self.cell(l, u, v); let t = &self.alb[l]; let mut o = [0.; 4];
        let (wa, wb, wc, wd) = ((1. - fx) * (1. - fy), fx * (1. - fy), (1. - fx) * fy, fx * fy); let (ta, tb, tc, td) = (t[a], t[b], t[c], t[d]); for q in 0..4 { o[q] = (ta[q] as f32 * wa + tb[q] as f32 * wb + tc[q] as f32 * wc + td[q] as f32 * wd) / 255. } o }
    #[inline(always)] fn hh(&self, l: usize, x: f32, y: f32) -> f32 { let (u, v) = self.uv(x, y); let (a, b, c, d, fx, fy) = self.cell(l, u, v); let t = &self.hgt[l]; ((t[a] as f32 * (1. - fx) + t[b] as f32 * fx) * (1. - fy) + (t[c] as f32 * (1. - fx) + t[d] as f32 * fx) * fy) * HU }
}

// ---------- лицо ----------
const NP: usize = 84;
type P = [f32; NP];
const FR: [f32; 4] = [-0.60, -0.62, 0.60, 0.80]; // область лица
const GS: f32 = 640.;
#[derive(Clone, Copy, Default)] struct G { h: f32, wx: f32, wy: f32, white: f32, pupil: f32, brick: f32, glint: f32 }
fn face_at(x: f32, y: f32, p: &P) -> G {
    let mut g = G::default(); let (open, wide, smile) = (p[38], p[39], p[40]);
    // рот: трещина, которая раскрывается
    let w = 0.285 * (1. + 0.22 * wide); let xm = x / w; let ax = xm.abs().min(1.); let jag = fbm(x * 11. + 3., 1.7) * 0.030 + fbm(x * 38., 9.) * 0.010;
    let y0 = 0.36 - smile * 0.105 * (ax * ax - 0.30) + jag; let half = (open * 0.16 + 0.0045) * (1. - ax.powf(2.6)).max(0.).powf(0.55); let chip = |s: f32| fbm(x * 26. + s, s) * 0.016 * (half * 14.).min(1.);
    let (yu, yl) = (y0 - half * 0.42 + chip(2.), y0 + half + chip(5.)); let side = (1. - sst(0.6, 1.5, xm.abs())).max(0.);
    if y > yl { g.wy -= (yl - y0) * side * (-(y - yl) / 0.26).exp() } else if y < yu { g.wy += (y0 - yu) * side * (-(yu - y) / 0.12).exp() }
    let din = (y - yu).min(yl - y); let in_x = xm.abs() < 1.;
    if in_x && din > 0. {
        g.h = -0.13 * sst(0., 0.030, din); let th = 0.062 * (open * 3.2).min(1.); let ty = y - yu;
        if ty < th + fbm(x * 30., 4.) * 0.006 { let b = (x / 0.082 + 0.5 + fbm(x * 7., 2.) * 0.12).rem_euclid(1.); let gap = (b - 0.5).abs() > 0.44; g.h = if gap { -0.075 } else { -0.040 + 0.010 * (1. - ((b - 0.5) * 2.).powi(4)) }; g.brick = if gap { 0.25 } else { 1. }; }
    } else { let d = if in_x { -din } else { ((xm.abs() - 1.) * w).hypot(y - y0) }; g.h += 0.020 * (-(d / 0.040).powi(2)).exp() * (0.35 + open * 2.).min(1.);
        // волосяные трещины от углов рта
        let e = x.abs() - w; if e > -0.01 && e < 0.20 { let yc = y0 + (fbm(x * 9., x.signum() * 5.) - 0.2) * 0.10 * (e * 9.).min(1.) - smile * 0.05 * e * 8.; let q = (y - yc).abs(); g.h -= 0.016 * sst(0.0052, 0.0008, q) * sst(0.20, 0.05, e) } }
    for s in [-1f32, 1.] {
        let (i, cx, cy, r) = (if s < 0. { 0 } else { 1 }, s * 0.285, -0.165, 0.118); let (dx, dy) = (x - cx, y - cy); let d = dx.hypot(dy);
        // брови: выступы бетона
        let by = -0.375 - p[45 + i]; let tilt = p[47] * s; let (bx, yy) = (x - cx, y - by); let ca = (1. + tilt * tilt).sqrt(); let (lx, ly) = ((bx + yy * tilt) / ca, (yy - bx * tilt) / ca);
        let sd = ((lx.abs() - 0.100).max(0.)).hypot(ly) - 0.036 + fbm(x * 22. + s, y * 22. - by * 22.) * 0.012; g.h += 0.046 * sst(0.010, -0.016, sd); g.wy += p[45 + i] * (-(sd.max(0.) / 0.05).powi(2)).exp();
        if d < r * 1.5 { g.h += 0.017 * (-((d - r * 1.10) / 0.020).powi(2)).exp() + if d > r { fbm(x * 40., y * 40.) * 0.004 } else { 0. } }
        if d < r {
            let e = p[41 + i]; let dome = (1. - (d / r).powi(2)).max(0.).sqrt(); let up = -r * 1.05 + 2.1 * r * (1. - e) - dx * dx / r * 0.38 * e + dx * s * p[47] * -0.35 + fbm(x * 50., 1.) * 0.003; let lo = r * 1.06 - p[48] * r * 0.95 - dx * dx / r * 0.30 * p[48];
            if dy < up { g.h = 0.004 + 0.026 * dome - 0.012 * sst(0.008, 0., up - dy); g.wy += (1. - e) * -0.03 } else if dy > lo { g.h = 0.003 + 0.022 * dome }
            else { g.h = -0.058 + 0.052 * dome; g.white = 1.; let (px, py) = (dx - p[43] * 0.052, dy - p[44] * 0.048); let q = px.hypot(py); g.pupil = sst(0.055, 0.049, q); g.glint = sst(0.0155, 0.0125, (px + 0.018).hypot(py + 0.020)) + 0.5 * sst(0.008, 0.006, (px - 0.020).hypot(py - 0.016)); let sh = sst(0.030, 0., dy - up); g.h -= 0.012 * sh; }
        }
    } g
}
struct Face { w: usize, h: usize, g: Vec<G>, on: bool, cx: f32, cy: f32 }
impl Face {
    fn bake(&mut self, p: &P) { self.on = p[35] > 0.5; self.cx = p[36]; self.cy = p[37]; if !self.on { return } let w = self.w; let next = AtomicUsize::new(0); let ptr = self.g.as_mut_ptr() as usize; let h = self.h;
        thread::scope(|s| for _ in 0..4 { s.spawn(|| loop { let j = next.fetch_add(1, Relaxed); if j >= h { break } let row = unsafe { std::slice::from_raw_parts_mut((ptr as *mut G).add(j * w), w) }; for i in 0..w { row[i] = face_at(FR[0] + i as f32 / GS, FR[1] + j as f32 / GS, p) } }); }); }
    #[inline(always)] fn at(&self, x: f32, y: f32) -> G { let (u, v) = ((x - self.cx - FR[0]) * GS, (y - self.cy - FR[1]) * GS); if u < 0. || v < 0. || u >= self.w as f32 - 1.01 || v >= self.h as f32 - 1.01 { return G::default() } let (i, j) = (u as usize, v as usize); let (fx, fy) = (u - i as f32, v - j as f32); let k = j * self.w + i;
        let (a, b, c, d) = (&self.g[k], &self.g[k + 1], &self.g[k + self.w], &self.g[k + self.w + 1]); let l = |f: fn(&G) -> f32| mix(mix(f(a), f(b), fx), mix(f(c), f(d), fx), fy);
        G { h: l(|g| g.h), wx: l(|g| g.wx), wy: l(|g| g.wy), white: l(|g| g.white), pupil: l(|g| g.pupil), brick: l(|g| g.brick), glint: l(|g| g.glint) } }
    #[inline(always)] fn hh(&self, x: f32, y: f32) -> f32 { let (u, v) = ((x - self.cx - FR[0]) * GS, (y - self.cy - FR[1]) * GS); if u < 0. || v < 0. || u >= self.w as f32 - 1.01 || v >= self.h as f32 - 1.01 { return 0. } let (i, j) = (u as usize, v as usize); let (fx, fy) = (u - i as f32, v - j as f32); let k = j * self.w + i; mix(mix(self.g[k].h, self.g[k + 1].h, fx), mix(self.g[k + self.w].h, self.g[k + self.w + 1].h, fx), fy) }
}

// ---------- луч ----------
struct Scene { c: Canvas, f: Face, high: f32 }
struct Hit { u: f32, v: f32, t: f32, n: V, tv: V }
fn hit(s: &Scene, o: V, d: V, p: &P, j: f32) -> Option<Hit> {
    let k = p[17];
    if k < 1e-4 {
        if d[2] > -1e-5 { return None } let t = -o[2] / d[2]; let (x, y) = (o[0] + d[0] * t, o[1] + d[1] * t);
        if s.f.on && x > s.f.cx + FR[0] - 0.1 && x < s.f.cx + FR[2] + 0.1 && y > s.f.cy + FR[1] - 0.1 && y < s.f.cy + FR[3] + 0.1 {
            let (ta, tb) = ((0.055 - o[2]) / d[2], (-0.14 - o[2]) / d[2]); let n = 30; let dt = (tb - ta) / n as f32; let mut a = ta + dt * (j - 1.).min(0.); let mut ga = 0.1f32;
            for _ in 0..=n + 1 { let q = a + dt; let g = o[2] + d[2] * q - s.f.hh(o[0] + d[0] * q, o[1] + d[1] * q); if g < 0. { let r = ga / (ga - g).max(1e-6); let t = a + dt * r; return Some(Hit { u: o[0] + d[0] * t, v: o[1] + d[1] * t, t, n: [0., 0., 1.], tv: [0., 1., 0.] }) } a = q; ga = g }
        }
        return Some(Hit { u: x, v: y, t, n: [0., 0., 1.], tv: [0., 1., 0.] })
    }
    let r = 1. / k; let (oy, oz) = (o[1] - p[18], o[2] - r); let a = d[1] * d[1] + d[2] * d[2]; let b = oy * d[1] + oz * d[2]; let c = oy * oy + oz * oz - r * r; let q = b * b - a * c; if q < 0. || a < 1e-9 { return None } let q = q.sqrt();
    for t in [(-b - q) / a, (-b + q) / a] { if t < 1e-3 { continue } let (y, z) = (oy + d[1] * t, oz + d[2] * t); let th = y.atan2(-z); let v = th * r; if v.abs() <= s.high * 0.5 { let (sn, cs) = (y / r, -z / r); return Some(Hit { u: o[0] + d[0] * t, v: p[18] + v, t, n: [0., -sn, cs], tv: [0., cs, sn] }) } }
    None
}
#[inline(always)] fn lin(c: f32) -> f32 { let c = c.max(0.); c * c * (c * 0.3053 + 0.6822) + c * 0.0125 }
fn shade(s: &Scene, o: V, d: V, p: &P, px: f32, seed: u32) -> V {
    let fog = [p[58], p[59], p[60]]; let h = match hit(s, o, d, p, rnd(seed ^ 77)) { Some(h) => h, None => { // в щель развёрнутой стены видно небо, в конце тоннеля свет
        let w = sst(0.999, 0.955, d[0].abs() / dot(d, d).sqrt()); let up = (-d[1] / dot(d, d).sqrt() * 0.5 + 0.5).clamp(0., 1.); let sky = [mix(1.05, 0.16, up), mix(1.02, 0.42, up), mix(1.00, 0.95, up)]; return [mix(fog[0], sky[0], w), mix(fog[1], sky[1], w), mix(fog[2], sky[2], w)] } };
    let g = if s.f.on { s.f.at(h.u, h.v) } else { G::default() }; let cosv = (-dot(d, h.n)).abs().max(0.05); let foot = h.t * px * s.c.pxu / cosv.sqrt(); let l = (foot.max(1.).log2() + rnd(seed ^ 991) - 0.35).clamp(0., (s.c.dim.len() - 1) as f32) as usize;
    let (x, y) = (h.u + g.wx, h.v + g.wy); let t = s.c.a(l, x, y); let e = (1 << l) as f32 / s.c.pxu; let h0 = s.c.hh(l, x, y); let (mut hx, mut hy) = ((s.c.hh(l, x + e, y) - h0) / e, (s.c.hh(l, x, y + e) - h0) / e);
    let mut al = [lin(t[0]), lin(t[1]), lin(t[2])]; let mut gl = t[3];
    if foot < 1.6 { let (qx, qy) = (x * 4400. + 300., y * 4400.); let a = s.c.con.wrap(qx, qy)[3]; let k = 0.0016 * sst(1.6, 0.6, foot) * (1. - gl * 0.6); hx += (s.c.con.wrap(qx + 1.5, qy)[3] - a) * k * 2900.; hy += (s.c.con.wrap(qx, qy + 1.5)[3] - a) * k * 2900. }
    if s.f.on { let e = 1.2 / GS; let f0 = g.h; hx += (s.f.hh(h.u + e, h.v) - f0) / e; hy += (s.f.hh(h.u, h.v + e) - f0) / e }
    let mut ao = (1. + (h0 - s.c.hh((l + 4).min(s.c.dim.len() - 1), x, y)) * 90.).clamp(0.45, 1.15);
    if g.white > 0. { let w = [0.62, 0.58, 0.50]; let n = 1. + fbm(h.u * 60., h.v * 60.) * 0.18; for q in 0..3 { al[q] = mix(al[q], w[q] * n, g.white); al[q] = mix(al[q], [0.012, 0.012, 0.016][q], g.pupil) } gl = mix(gl, 0.55, g.white); hx *= 1. - 0.6 * g.white; hy *= 1. - 0.6 * g.white }
    if g.brick > 0. { let n = 1. + fbm(h.u * 50., h.v * 50.) * 0.4; for q in 0..3 { al[q] = mix(al[q], [0.36, 0.095, 0.050][q] * n, g.brick) } gl *= 0.3 }
    if g.h < 0. && g.white < 0.5 { ao *= (g.h * 22.).exp() } else if g.white > 0. { ao *= (g.h * 5.).exp() }
    let deep = if g.h < -0.045 && g.white < 0.5 { ((g.h + 0.045) * 34.).exp() } else { 1. };
    let bu = [1., 0., 0.]; let n = norm(add(h.n, add(mul(bu, -hx), mul(h.tv, -hy)))); let pos = add(o, mul(d, h.t)); let v = mul(d, -1.);
    let amb = [p[32], p[33], p[34]]; let up = 0.55 - 0.45 * n[1]; let mut out = had(al, mul(amb, ao * (0.55 + 0.75 * up) * (0.6 + 0.4 * dot(n, h.n))));
    let sh = mix(10., 180., gl * gl); let sp = (sh + 8.) / 25. * mix(0.006, 0.11, gl);
    for q in 0..2 {
        let b = [19, 26][q]; let lc = [p[b + 3], p[b + 4], p[b + 5]]; if lc[0] + lc[1] + lc[2] <= 0. { continue } let mut lp = [p[b], p[b + 1], p[b + 2]]; let sr = p[b + 6]; if sr > 0. { for z in 0..3 { lp[z] += (rnd(seed ^ (z as u32 * 31 + 5 + q as u32 * 101)) - 0.5) * sr } }
        let ld = sub(lp, pos); let d2 = dot(ld, ld); let ld = mul(ld, 1. / d2.sqrt()); let nl = dot(n, ld); let ng = dot(h.n, ld); if nl <= 0. || ng <= 0.02 { continue }
        let mut vis = 1f32;
        if q == 0 { // тень от рельефа: вдоль стены к лампе, шаги растут
            let (lu, lv, lz) = (ld[0], dot(ld, h.tv), ng); let base = g.h + h0; let f = (1.6 + rnd(seed ^ 4242) * 0.5) as f32; let mut r = 0.0016 * (0.6 + 0.8 * rnd(seed ^ 17));
            for _ in 0..9 { let (qx, qy) = (h.u + lu * r, h.v + lv * r); let g2 = if s.f.on { s.f.hh(qx, qy) } else { 0. }; let hz = g2 + if r < 0.05 { s.c.hh(l, qx, qy) } else { 0.003 }; let ray = base + lz * r + 0.0006; if hz > ray { vis *= (1. - (hz - ray) / (0.0015 + r * 0.10)).clamp(0., 1.); if vis < 0.02 { break } } r *= f; if base + lz * r > 0.075 { break } } }
        let hv = norm(add(ld, v)); let spec = dot(n, hv).max(0.).powf(sh) * sp; let k = vis * deep / d2; for z in 0..3 { out[z] += lc[z] * k * (al[z] * nl + spec * nl.sqrt()) }
    }
    if g.glint > 0. { for z in 0..3 { out[z] += g.glint * g.white * p[61] } }
    // небо в глянце
    let fr = 0.04 + 0.5 * (1. - dot(n, v).max(0.)).powi(5); for z in 0..3 { out[z] += amb[z] * fr * gl * up * 0.9 }
    let fk = 1. - (-h.t * p[57]).exp(); [mix(out[0], fog[0], fk), mix(out[1], fog[1], fk), mix(out[2], fog[2], fk)]
}
/// Краска на стекле объектива: капли растут, пока не закроют кадр (вид 1), потом стекает вниз (вид 2)
fn wipe(x: f32, y: f32, amt: f32, mode: f32) -> f32 {
    if mode < 1.5 { let mut f = 0f32; for i in 0..46u32 { let (bx, by) = (rnd(i * 7 + 1) * 1.2 - 0.1, rnd(i * 7 + 2) * 1.95 - 0.09); let t0 = rnd(i * 7 + 3) * 0.5; let r = (amt - t0).max(0.) / (1. - t0) * (0.25 + 0.35 * rnd(i * 7 + 4)) * 1.25; if r <= 0. { continue } let d2 = (x - bx).powi(2) + (y - by).powi(2); f += r * r * 0.5 / (d2 + 0.0006) } f * (1. + 0.30 * vnoise(x * 6., y * 6.) + 0.14 * vnoise(x * 15., y * 15.)) - 1. }
    else { let n = vnoise(x * 7., 1.) * 0.5 + vnoise(x * 17., 5.) * 0.25; let fr = amt * 2.9 - 0.5 - amt * (0.55 + 0.55 * n); (y - fr) * 9. }
}
fn main() {
    let a: Vec<String> = env::args().collect(); let (from, to, step): (usize, usize, usize) = (a[2].parse().unwrap(), a[3].parse().unwrap(), a[4].parse().unwrap()); let out = &a[5]; let spp: u32 = a.get(6).map_or(8, |v| v.parse().unwrap()); let scale: f32 = a.get(7).map_or(1., |v| v.parse().unwrap());
    let txt = fs::read_to_string(&a[1]).unwrap(); let mut it = txt.lines(); let (mut w, mut h) = (1080usize, 1920usize); let mut cv = (0, 0, 0., 0., 0.); let (mut con, mut mac, mut lays, mut ov, mut high) = (String::new(), String::new(), vec![], String::new(), 99f32); let mut first = 0usize;
    while let Some(l) = it.next() { let q: Vec<&str> = l.split_whitespace().collect(); let f = |i: usize| q[i].parse::<f32>().unwrap(); match q[0] { "size" => { w = (f(1) * scale) as usize; h = (f(2) * scale) as usize } "canvas" => cv = (f(1) as usize, f(2) as usize, f(3), f(4), f(5)), "concrete" => con = q[1].into(), "macro" => mac = q[1].into(), "layer" => lays.push(layer(q[1])), "overlay" => ov = q[1].into(), "high" => high = f(1), "first" => first = f(1) as usize, "frames" => break, _ => panic!("{l}") } }
    let fr: Vec<P> = it.map(|l| { let mut p = [0f32; NP]; for (i, v) in l.split_whitespace().enumerate() { p[i] = v.parse().unwrap() } p }).collect();
    let (cw, ch, pxu, ox, oy) = cv; let mut dim = vec![(cw, ch)]; while dim.last().unwrap().0 > 40 && dim.last().unwrap().1 > 40 { let (x, y) = *dim.last().unwrap(); dim.push((x / 2, y / 2)) }
    let c = Canvas { w: cw, h: ch, pxu, ox, oy, col: vec![0; cw * ch * 4], mat: vec![0; cw * ch * 4], alb: dim.iter().map(|d| vec![[0; 4]; d.0 * d.1]).collect(), hgt: dim.iter().map(|d| vec![0; d.0 * d.1]).collect(), dim, con: Raw { w: 1024, h: 1024, d: rd(&con) }, mac: Raw { w: 2048, h: 512, d: rd(&mac) } };
    let (fw, fh) = (((FR[2] - FR[0]) * GS) as usize, ((FR[3] - FR[1]) * GS) as usize); let mut s = Scene { c, f: Face { w: fw, h: fh, g: vec![G::default(); fw * fh], on: false, cx: 0., cy: 0. }, high }; let mut whole = true;
    for i in 0..fr.len().min(to.saturating_sub(first) + 1) {
        let p = &fr[i]; let f = first + i; let show = f >= from && (f - from) % step == 0; let now = (p[0] * 600.) as u32;
        // краска, которая успела лечь
        let mut r = if whole { [0, 0, cw, ch] } else { [cw, ch, 0, 0] };
        for l in lays.iter_mut() { while l.at < l.order.len() { let k = l.order[l.at] as usize; if l.t[k] as u32 > now { break } l.at += 1; let (x, y) = (l.x + k % l.w, l.y + k / l.w); if x >= cw || y >= ch { continue } let d = (y * cw + x) * 4; let (lc, lm) = (&l.c[k * 4..k * 4 + 4], &l.m[k * 4..k * 4 + 4]); let (ia, im) = (255 - lc[3] as u32, 255 - lm[3] as u32);
            for q in 0..4 { let v = &mut s.c.col[d + q]; *v = (lc[q] as u32 + (*v as u32 * ia + 127) / 255).min(255) as u8; let v = &mut s.c.mat[d + q]; *v = (lm[q] as u32 + (*v as u32 * im + 127) / 255).min(255) as u8 }
            r[0] = r[0].min(x); r[1] = r[1].min(y); r[2] = r[2].max(x + 1); r[3] = r[3].max(y + 1); } }
        // показать можно реже, чем рисовать: грязное накапливается
        unsafe { static mut ACC: [usize; 4] = [usize::MAX, usize::MAX, 0, 0]; let c = &mut *std::ptr::addr_of_mut!(ACC); c[0] = c[0].min(r[0]); c[1] = c[1].min(r[1]); c[2] = c[2].max(r[2]); c[3] = c[3].max(r[3]); whole = false; if !show { continue } s.c.bake(*c); *c = [usize::MAX, usize::MAX, 0, 0]; }
        s.f.bake(p); let nx = if i + 1 < fr.len() && p[16] < 0.5 { fr[i + 1] } else { *p }; let px = 2. * p[13] / h as f32; let mut buf = vec![[0f32; 3]; w * h]; let next = AtomicUsize::new(0); let ptr = buf.as_mut_ptr() as usize; let asp = w as f32 / h as f32;
        thread::scope(|sc| for _ in 0..4 { sc.spawn(|| loop { let y = next.fetch_add(1, Relaxed); if y >= h { break } let row = unsafe { std::slice::from_raw_parts_mut((ptr as *mut V).add(y * w), w) };
            for x in 0..w { let hp = hash((y * w + x) as u32 ^ (f as u32).wrapping_mul(0x1F123BB5)); let (r0, r1, r2, r3, r4) = (rnd(hp), rnd(hp ^ 1), rnd(hp ^ 2), rnd(hp ^ 3), rnd(hp ^ 4)); let mut acc = [0f32; 3];
                for q in 0..spp { let qf = q as f32; let j = |b: f32, k: f32| (b + qf * k).fract(); let (sx, sy) = (j(r0, 0.7548777), j(r1, 0.5698403)); let tm = (qf + r2) / spp as f32 * 0.5; let mut c = *p; if nx[16] < 0.5 || p[16] < 0.5 { for k in (1..13).chain(17..19) { c[k] = mix(p[k], nx[k], tm) } }
                    let (ri, up, fw) = ([c[4], c[5], c[6]], [c[7], c[8], c[9]], norm([c[10], c[11], c[12]])); let (u, v) = (((x as f32 + sx) / w as f32 * 2. - 1.) * p[13] * asp, ((y as f32 + sy) / h as f32 * 2. - 1.) * p[13]);
                    let dir = add(fw, add(mul(ri, u), mul(up, -v))); let mut o = [c[1], c[2], c[3]]; let mut d = dir; if p[15] > 0. { let (rr, th) = (j(r3, 0.8191725).sqrt() * p[15], j(r4, 0.6710436) * 6.2831853); let of = add(mul(ri, rr * th.cos()), mul(up, rr * th.sin())); let fp = mul(dir, p[14]); o = add(o, of); d = sub(fp, of) }
                    let col = shade(&s, o, norm(d), &c, px, hp.wrapping_add(q.wrapping_mul(0x9E3779B9))); for k in 0..3 { acc[k] += col[k].min(12.) } }
                row[x] = mul(acc, 1. / spp as f32) } }); });
        // туман из баллончика: до 3 струй
        for m in 0..3 { let b = 62 + m * 7; if p[b] <= 0. { continue } let (ax, ay, bx, by) = (p[b + 1] * w as f32, p[b + 2] * h as f32, p[b + 3] * w as f32, p[b + 4] * h as f32); let rgb = p[b + 5] as u32; let c = [lin((rgb >> 16 & 255) as f32 / 255.), lin((rgb >> 8 & 255) as f32 / 255.), lin((rgb & 255) as f32 / 255.)]; let r1 = p[b + 6] * w as f32; let (dx, dy) = (bx - ax, by - ay); let l2 = dx * dx + dy * dy; let ln = l2.sqrt();
            for y in 0..h { for x in 0..w { let (qx, qy) = (x as f32 - ax, y as f32 - ay); let t = (qx * dx + qy * dy) / l2; if t < 0. || t > 1.25 { continue } let pr = (qx * dy - qy * dx).abs() / ln; let rr = r1 * (0.10 + 0.90 * t); if pr > rr * 2.2 { continue } let n = 1. + 0.45 * fbm(x as f32 / w as f32 * 26. - f as f32 * 1.7 * dx / ln, y as f32 / w as f32 * 26. - f as f32 * 1.7 * dy / ln); let dr = if rnd((y * w + x) as u32 ^ hash(f as u32)) > 0.985 { 2.6 } else { 1. }; let a = (p[b] * (-(pr / rr).powi(2) * 1.6).exp() * (1. - 0.45 * t) * sst(1.25, 0.85, t) * n * dr * 0.55).clamp(0., 0.93); let o = &mut buf[y * w + x]; for k in 0..3 { o[k] = mix(o[k], (c[k] * 0.9 + 0.03) * p[83].max(0.2), a) } } } }
        // предметы из Blender
        if !ov.is_empty() { let pth = ov.replace("{}", &format!("{f:05}")); if let Ok(b) = fs::read(&pth) { let n = (b.len() / 4) as f32; let ow = (n * 9. / 16.).sqrt().round() as usize; let oh = b.len() / 4 / ow; for y in 0..h { for x in 0..w { let (u, v) = (((x as f32 + 0.5) * ow as f32 / w as f32 - 0.5).clamp(0., ow as f32 - 1.001), ((y as f32 + 0.5) * oh as f32 / h as f32 - 0.5).clamp(0., oh as f32 - 1.001)); let (i, j) = (u as usize, v as usize); let (fx, fy) = (u - i as f32, v - j as f32); let g = |i: usize, j: usize| { let k = (j * ow + i) * 4; let a = b[k + 3] as f32 / 255.; [lin(b[k] as f32 / 255.) * a, lin(b[k + 1] as f32 / 255.) * a, lin(b[k + 2] as f32 / 255.) * a, a] }; let (q, r, s_, t) = (g(i, j), g(i + 1, j), g(i, j + 1), g(i + 1, j + 1)); let mut c = [0f32; 4]; for k in 0..4 { c[k] = mix(mix(q[k], r[k], fx), mix(s_[k], t[k], fx), fy) } if c[3] > 0. { let o = &mut buf[y * w + x]; for k in 0..3 { o[k] = o[k] * (1. - c[3]) + c[k] } } } } } }
        if p[54] > 0.5 { let (am, md) = (p[53], p[54]); let blue = [0.008f32, 0.085, 0.62]; for y in 0..h { for x in 0..w { let (u, v) = (x as f32 / w as f32, y as f32 / w as f32); let q = wipe(u, v, am, md); if q < -0.25 { continue } let o = &mut buf[y * w + x]; if q < 0. { let k = 1. - (1. + q / 0.25) * 0.45; for z in 0..3 { o[z] *= k } continue }
            let e = 0.004; let hh = |q: f32| if md > 1.5 { 1. - (-q.max(0.) * 3.).exp() } else { (q.max(0.)).sqrt().min(1.6) }; let wob = |u: f32, v: f32| fbm(u * 3.1 + f as f32 * 0.03, v * 3.1 - f as f32 * 0.05) * 0.12 + fbm(u * 9., v * 9. - f as f32 * 0.04) * 0.05; let h0 = hh(q) + wob(u, v); let n = norm([-(hh(wipe(u + e, v, am, md)) + wob(u + e, v) - h0) / e * 0.22, -(hh(wipe(u, v + e, am, md)) + wob(u, v + e) - h0) / e * 0.22, 1.]);
            let l = norm([-0.5, -0.65, 0.6]); let hv = norm([-0.25, -0.33, 0.9]); let nl = dot(n, l).max(0.); let sp = dot(n, hv).max(0.).powf(70.) * 1.6 + dot(n, norm([0.5, 0.1, 0.8])).max(0.).powf(24.) * 0.10; let a = sst(0., 0.05, q); for z in 0..3 { o[z] = mix(o[z], blue[z] * (0.30 + 1.15 * nl) + sp, a) } } } }
        post(&buf, w, h, p, f, &format!("{out}/{f:05}.ppm")); println!("{f}");
    }
}
fn post(buf: &[V], w: usize, h: usize, p: &P, f: usize, path: &str) {
    // свечение: четверть размера, два размытия
    let (bw, bh) = (w / 4, h / 4); let mut b = vec![[0f32; 3]; bw * bh]; for y in 0..bh { for x in 0..bw { let mut a = [0f32; 3]; for j in 0..4 { for i in 0..4 { let c = buf[(y * 4 + j) * w + x * 4 + i]; for k in 0..3 { a[k] += (c[k] - 0.55).max(0.).min(6.) + c[k] * 0.05 } } } b[y * bw + x] = mul(a, 1. / 16.) } }
    let r = (w as f32 * 0.028 / 4. * 3.) as i32; for _ in 0..3 { for hor in [true, false] { let src = b.clone(); let (n, m) = if hor { (bh, bw) } else { (bw, bh) }; let ix = |a: usize, c: i32| { let c = c.clamp(0, m as i32 - 1) as usize; if hor { a * bw + c } else { c * bw + a } }; for a in 0..n { let mut s = [0f32; 3]; for c in -r..=r { s = add(s, src[ix(a, c)]) } for c in 0..m as i32 { b[ix(a, c)] = mul(s, 1. / (2 * r + 1) as f32); s = add(s, sub(src[ix(a, c + r + 1)], src[ix(a, c - r)])) } } } }
    let mut o = vec![0u8; w * h * 3]; let next = AtomicUsize::new(0); let ptr = o.as_mut_ptr() as usize; let b = &b;
    thread::scope(|sc| for _ in 0..4 { sc.spawn(|| loop { let y = next.fetch_add(1, Relaxed); if y >= h { break } let row = unsafe { std::slice::from_raw_parts_mut((ptr as *mut u8).add(y * w * 3), w * 3) };
        for x in 0..w { let (u, v) = ((x as f32 / w as f32 - 0.5) * 2., (y as f32 / h as f32 - 0.5) * 2.); let ca = (u * u + v * v) * 0.0011 * w as f32 * p[56].max(0.4); let g = |k: f32, c: usize| buf[y * w + ((x as f32 + u * ca * k).round().clamp(0., w as f32 - 1.)) as usize][c]; let c0 = [g(1., 0), g(0., 1), g(-1., 2)];
            let (bx, by) = ((x as f32 / 4. - 0.5).clamp(0., bw as f32 - 1.001), (y as f32 / 4. - 0.5).clamp(0., bh as f32 - 1.001)); let (i, j) = (bx as usize, by as usize); let (fx, fy) = (bx - i as f32, by - j as f32); let k = j * bw + i; let vg = 1. - p[50] * ((u * u * 0.55 + v * v * 0.6).powf(1.35)).min(1.); let gr = (rnd((y * w + x) as u32 ^ hash(f as u32 + 9)) + rnd((y * w + x) as u32 ^ hash(f as u32 + 77)) - 1.) * p[51];
            let mut c = [0f32; 3]; for q in 0..3 { let bl = mix(mix(b[k][q], b[k + 1][q], fx), mix(b[k + bw][q], b[k + bw + 1][q], fx), fy); let z = (c0[q] + bl * p[52]) * p[49] * vg; c[q] = (z * (2.35 * z + 0.03)) / (z * (2.10 * z + 0.62) + 0.16) } // плёночная кривая
            let l = c[0] * 0.25 + c[1] * 0.65 + c[2] * 0.1; for q in 0..3 { let z = (l + (c[q] - l) * p[55]).clamp(0., 1.); let z = z.powf(1. / 2.2) + gr * (1. - (z.sqrt() - 0.45).abs()); row[x * 3 + q] = ((z * p[82]) * 255. + 0.5).clamp(0., 255.) as u8 } } }); });
    let mut fl = std::io::BufWriter::new(fs::File::create(path).unwrap()); write!(fl, "P6\n{w} {h}\n255\n").unwrap(); fl.write_all(&o).unwrap();
}

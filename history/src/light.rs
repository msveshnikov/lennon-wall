//! Освещение стены: то же, что client/shaders/wall3d.gdshader при взгляде прямо, без тени листвы (она шевелится и мешает видеть рисунок).
//! light.bin (tools/history_tex.py): бетон RGBA 512, 256, 128, 64 (по уровню на масштаб), потом крупная карта 2048x512 RGBA.

const M: (usize, usize) = (2048, 512);
const RELIEF: f32 = 5.0;
const CONCRETE: f32 = 6.0;
const AERO_GLOSS: f32 = 0.25;
const SUN: [f32; 3] = [1.10, 1.02, 0.90];
const SKY: [f32; 3] = [0.40, 0.44, 0.50];
const LIN: usize = 4096;

pub struct Light {
    concrete: Vec<Vec<f32>>, // по уровням, цвет и высота
    macro_: Vec<f32>,
    lin: Vec<f32>,
    srgb: Vec<u8>,
    l: [f32; 3],
    hv: [f32; 3],
}

fn norm(v: [f32; 3]) -> [f32; 3] {
    let n = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    v.map(|q| q / n)
}
fn smooth(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn fract(x: f32) -> f32 {
    x - x.floor()
}

impl Light {
    pub fn new(file: &str) -> Light {
        let b: Vec<f32> = std::fs::read(file).expect("light.bin").iter().map(|v| *v as f32 / 255.0).collect();
        let mut o = 0;
        let mut take = |n: usize| {
            o += n;
            b[o - n..o].to_vec()
        };
        let concrete = (0..4).map(|l| take((512usize >> l).pow(2) * 4)).collect();
        let macro_ = take(M.0 * M.1 * 4);
        let l = norm([-0.62, -0.55, 0.56]);
        Light {
            concrete,
            macro_,
            lin: (0..=LIN).map(|i| (i as f32 / LIN as f32 * 2.0).powf(2.2)).collect(),
            srgb: (0..=65535).map(|i| ((i as f32 / 65535.0).powf(1.0 / 2.2) * 255.0 + 0.5) as u8).collect(),
            l,
            hv: norm([l[0], l[1], l[2] + 1.0]),
        }
    }
    fn lin(&self, c: f32) -> f32 {
        self.lin[((c.clamp(0.0, 2.0) * 0.5 * LIN as f32) + 0.5) as usize]
    }

    /// Строка y от x0 до x1 в out, RGB
    #[allow(clippy::too_many_arguments)]
    pub fn row(&self, lod: usize, w: usize, h: usize, color: &[u8], mat: &[u8], x0: usize, x1: usize, y: usize, out: &mut [u8]) {
        let px = (1 << lod) as f32 / 512.0; // метров в точке
        let fw = px;
        let my = (y as f32 + 0.5) * px;
        let cs = 512usize >> lod;
        let con = &self.concrete[lod];
        let (cy, cy1) = (y % cs, (y + 1) % cs);
        let ce = 0.5 / (1 << lod) as f32; // полточки текстуры 1024
        let depth = RELIEF / 2f32.powf(lod as f32 * 0.7);
        // крупная карта, по вертикали
        let v = (my / 5.0 * M.1 as f32 - 0.5).clamp(0.0, M.1 as f32 - 1.0);
        let (v0, vf) = (v as usize, v.fract());
        let v1 = (v0 + 1).min(M.1 - 1);
        let sy = (fract(my / 1.25 + 0.5) - 0.5) * 1.25;
        let hy = (fract(my / 1.25) - 0.5) * 1.25;
        let jw = 0.006;
        let line = |d: f32| 1.0 - smooth(jw * 0.4, jw + fw, d.abs());
        let row_seam = if (0.1..=4.9).contains(&my) { line(sy) } else { 0.0 };
        let ao = (0.55 + 0.45 * smooth(0.0, 0.45, my)) * (0.62 + 0.38 * smooth(0.0, 0.35, 5.0 - my));
        let byte = |b: &[u8], x: usize, y: usize, k: usize| b[(y * w + x) * 4 + k] as f32 / 255.0;
        for (x, o) in (x0..x1).zip(out.chunks_exact_mut(3)) {
            let mx = (x as f32 + 0.5) * px;
            let a = byte(color, x, y, 3);
            let (gloss_m, body_m) = (byte(mat, x, y, 1), byte(mat, x, y, 3));
            let (xa, xb, ya, yb) = (x.saturating_sub(1), (x + 1).min(w - 1), y.saturating_sub(1), (y + 1).min(h - 1));
            let mut dx = (byte(mat, xb, y, 0) - byte(mat, xa, y, 0)) * 0.5 * depth;
            let mut dy = (byte(mat, x, yb, 0) - byte(mat, x, ya, 0)) * 0.5 * depth;
            // бетон
            let cx = x % cs;
            let c = &con[(cy * cs + cx) * 4..];
            let body = 1.0 - 0.55 * body_m - 0.2 * a;
            let k = ce * 0.5 * CONCRETE * 4.0 * 0.5 * body;
            dx += (con[(cy * cs + (cx + 1) % cs) * 4 + 3] - c[3]) * k;
            dy += (con[(cy1 * cs + cx) * 4 + 3] - c[3]) * k;
            let u = (mx / 20.0 * M.0 as f32 - 0.5).clamp(0.0, M.0 as f32 - 1.0);
            let (u0, uf) = (u as usize, u.fract());
            let u1 = (u0 + 1).min(M.0 - 1);
            let mc = |k: usize| {
                let g = |x: usize, y: usize| self.macro_[(y * M.0 + x) * 4 + k];
                mix(mix(g(u0, v0), g(u1, v0), uf), mix(g(u0, v1), g(u1, v1), uf), vf)
            };
            let (stain_m, warm, crack_m, seam_m) = (mc(0), mc(1), mc(2), mc(3));
            // швы опалубки и отверстия
            let sx = (fract(mx / 2.5 + 0.5) - 0.5) * 2.5;
            let q = (0.008 / fw).clamp(0.0, 1.0) * (0.45 + 0.55 * smooth(0.35, 0.6, seam_m)) * (1.0 - 0.75 * a);
            let (seam_x, seam_y) = (line(sx) * q, row_seam * q);
            let soft = 0.55 * (1.0 - 0.5 * body_m);
            dx -= sx.signum() * seam_x * soft;
            dy -= sy.signum() * seam_y * soft;
            let hx = (fract(mx / 1.25) - 0.5) * 1.25;
            let hr = (hx * hx + hy * hy).sqrt();
            let mut hole = 0.0;
            if hr < 0.03 + fw {
                hole = 1.0 - smooth(0.013, 0.015 + fw, hr);
                let e = (smooth(0.009, 0.013, hr) - smooth(0.014, 0.018, hr)) * -1.1 / hr.max(0.001);
                dx += hx * e;
                dy += hy * e;
            }
            let crack = (1.0 - smooth(0.0012, 0.0035 + fw * 0.8, crack_m * 0.08)) * (0.005 / fw).clamp(0.25, 1.0) * (1.0 - 0.5 * a);

            let n = norm([-dx, -dy, 1.0]);
            let stain = 0.72 + 0.56 * stain_m;
            let dark = (1.0 - 0.38 * seam_x.max(seam_y)) * (1.0 - 0.5 * hole * (0.02 / fw).clamp(0.0, 1.0)) * (1.0 - 0.75 * crack);
            let shade = mix(0.42, 1.0, smooth(0.10, 0.30, my + 0.02 * seam_m));
            let gloss = (gloss_m + (1.0 - body_m) * AERO_GLOSS * a).clamp(0.0, 1.0);
            let nl = (n[0] * self.l[0] + n[1] * self.l[1] + n[2] * self.l[2]).max(0.0) / self.l[2];
            let shin = mix(10.0, 160.0, gloss * gloss);
            let nh = (n[0] * self.hv[0] + n[1] * self.hv[1] + n[2] * self.hv[2]).max(0.0);
            let spec = nh.powf(shin) * (shin + 8.0) / 25.0 * mix(0.004, 0.09, gloss);
            let up = (-n[1] * 0.5 + 0.5).clamp(0.0, 1.0);
            let tint = [mix(0.97, 1.05, warm), 1.0, mix(1.03, 0.93, warm)];
            for k in 0..3 {
                let p = byte(color, x, y, k).min(a);
                let base = self.lin((c[k] * stain * tint[k] * (1.0 - a) + p * mix(1.0, stain, 0.25)) * dark);
                let v = base * (SUN[k] * nl * 0.72 * shade + SKY[k] * (0.55 + 0.3 * up) * ao) + SUN[k] * spec * shade + SKY[k] * gloss * 0.05 * up * ao;
                o[k] = self.srgb[(v.clamp(0.0, 1.0) * 65535.0) as usize];
            }
        }
    }
}

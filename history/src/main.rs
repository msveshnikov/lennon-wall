//! История стены для таймлапса. Проигрывает журнал эталонным отрисовщиком, освещает стену как в игре и складывает
//! изменившиеся кусочки картинкой на четырёх масштабах: браузеру остаётся только показывать их по порядку.
//!
//! Плитка истории 512x512. У каждой своя дорожка из кадров: полный (вся плитка) и за ним кусочки поверх. Дорожка порезана
//! на файлы, каждый начинается с полного кадра, поэтому с любого места можно начать, не читая прошлого.
//! Файл: u32 n, n * (u32 шаг, u16 x, y, w, h, u32 размер), дальше сами WebP подряд.
//!
//! Команды на входе (u8 и поля LE), их шлёт server/history.js:
//!   1 загрузить: str файл состояния   2 сохранить: str файл   3 мазок: u32 sid, 13 * i32   4 точки: u32 sid, u32 n, n * (i32, i32)
//!   5 конец мазка: u32 sid   6 шаг: u32 номер, запечь всё, что изменилось   7 плитка начального рисунка: u32 номер, 2 * 256*256*4
//!   9 имена файлов не меньше: u32   8 готово: дописать открытые файлы, список файлов в {out}/files.txt
#[allow(dead_code)]
#[path = "../../renderer/src/lib.rs"]
mod renderer;
mod light;

use libwebp_sys::*;
use renderer as r;
use std::io::{BufReader, Read, Write};

const W: usize = 10240;
const H: usize = 2560;
const T: usize = 256; // плитка отрисовщика
const N: usize = 512; // плитка истории
const LODS: usize = 4;
const PLANE: usize = T * T * 4;
const KEY_ITEMS: usize = 48; // новый полный кадр, когда кусочков накопилось столько
const KEY_BYTES: f64 = 2.0; // или когда они тяжелее полного кадра во столько раз

type Rect = [i32; 4]; // x0, y0, x1, y1, конец не входит

/// Картинка одного масштаба: краска, материал и освещённый результат
struct Level {
    w: usize,
    h: usize,
    color: Vec<u8>,
    mat: Vec<u8>,
    lit: Vec<u8>, // RGB, то же, что видит зритель
}

#[derive(Default, Clone)]
struct Item {
    step: u32,
    at: [u16; 4],
    data: Vec<u8>,
}

#[derive(Default, Clone)]
struct Track {
    items: Vec<Item>, // открытый файл
    first: u32,       // имя открытого файла на диске, 0 нет
    changed: bool,
    closed: Vec<(u32, u32, u32, u32)>, // имя, первый шаг, последний, байт
}

struct App {
    out: String,
    canvas: u32,
    lv: Vec<Level>,
    light: light::Light,
    tracks: Vec<Vec<Track>>,
    name: u32, // следующее свободное имя файла
    quality: f32,
}

fn tiles(l: usize) -> (usize, usize) {
    ((W >> l).div_ceil(N), (H >> l).div_ceil(N))
}

fn webp(px: &[u8], stride: usize, w: usize, h: usize, q: f32) -> Vec<u8> {
    unsafe {
        let mut c = std::mem::MaybeUninit::<WebPConfig>::zeroed().assume_init();
        assert!(WebPConfigInitInternal(&mut c, WebPPreset::WEBP_PRESET_PHOTO, q, WEBP_ENCODER_ABI_VERSION as i32) != 0);
        c.method = 4;
        c.use_sharp_yuv = 1;
        let mut p = std::mem::MaybeUninit::<WebPPicture>::zeroed().assume_init();
        assert!(WebPPictureInitInternal(&mut p, WEBP_ENCODER_ABI_VERSION as i32) != 0);
        p.width = w as i32;
        p.height = h as i32;
        p.use_argb = 1;
        let mut m = std::mem::MaybeUninit::<WebPMemoryWriter>::zeroed().assume_init();
        WebPMemoryWriterInit(&mut m);
        p.writer = Some(WebPMemoryWrite);
        p.custom_ptr = &mut m as *mut _ as *mut _;
        assert!(WebPPictureImportRGB(&mut p, px.as_ptr(), stride as i32) != 0 && WebPEncode(&c, &mut p) != 0, "WebP");
        let out = std::slice::from_raw_parts(m.mem, m.size).to_vec();
        WebPPictureFree(&mut p);
        WebPMemoryWriterClear(&mut m);
        out
    }
}

fn clip(q: Rect, w: usize, h: usize) -> Option<Rect> {
    let c = [q[0].max(0), q[1].max(0), q[2].min(w as i32), q[3].min(h as i32)];
    (c[0] < c[2] && c[1] < c[3]).then_some(c)
}
fn join(a: Rect, b: Rect) -> Rect {
    [a[0].min(b[0]), a[1].min(b[1]), a[2].max(b[2]), a[3].max(b[3])]
}
fn area(a: Rect) -> i64 {
    (a[2] - a[0]) as i64 * (a[3] - a[1]) as i64
}
/// Слить прямоугольники, если вместе выходит ненамного больше: два художника в разных углах остаются двумя кусочками
fn merge(mut v: Vec<Rect>) -> Vec<Rect> {
    loop {
        let mut best = None;
        for i in 0..v.len() {
            for j in i + 1..v.len() {
                let extra = area(join(v[i], v[j])) - area(v[i]) - area(v[j]);
                if extra <= 1500 + (area(v[i]) + area(v[j])) / 4 && best.is_none_or(|(e, _, _)| extra < e) {
                    best = Some((extra, i, j));
                }
            }
        }
        let Some((_, i, j)) = best else { return v };
        v[i] = join(v[i], v[j]);
        v.swap_remove(j);
    }
}

impl App {
    fn new(out: String, tex: &str, quality: f32) -> App {
        let lv = (0..LODS)
            .map(|l| {
                let (w, h) = (W >> l, H >> l);
                Level { w, h, color: vec![0; w * h * 4], mat: vec![0; w * h * 4], lit: vec![0; w * h * 3] }
            })
            .collect();
        App {
            out,
            canvas: r::canvas_new(0, 0, (W / T) as i32, (H / T) as i32),
            lv,
            light: light::Light::new(tex),
            tracks: (0..LODS).map(|l| vec![Track::default(); tiles(l).0 * tiles(l).1]).collect(),
            name: 1,
            quality,
        }
    }

    /// Забрать у отрисовщика прямоугольник уровня 0 и уменьшить его на остальные
    fn pull(&mut self, q: Rect) {
        let [x0, y0, x1, y1] = q.map(|v| v as usize);
        let Level { color, mat, .. } = &mut self.lv[0];
        for ty in y0 / T..=(y1 - 1) / T {
            for tx in x0 / T..=(x1 - 1) / T {
                let (a, b) = (x0.max(tx * T), x1.min(tx * T + T));
                for (which, to) in [(0, &mut *color), (1, &mut *mat)] {
                    let src = unsafe { std::slice::from_raw_parts(r::tile_ptr(self.canvas, (ty * (W / T) + tx) as u32, which), PLANE) };
                    for y in y0.max(ty * T)..y1.min(ty * T + T) {
                        let s = ((y - ty * T) * T + a - tx * T) * 4;
                        to[(y * W + a) * 4..(y * W + b) * 4].copy_from_slice(&src[s..s + (b - a) * 4]);
                    }
                }
            }
        }
        let mut q = q;
        for l in 1..LODS {
            q = [q[0] >> 1, q[1] >> 1, (q[2] + 1) >> 1, (q[3] + 1) >> 1];
            let (up, down) = self.lv.split_at_mut(l);
            let (a, b) = (&up[l - 1], &mut down[0]);
            for (src, to) in [(&a.color, &mut b.color), (&a.mat, &mut b.mat)] {
                for y in q[1] as usize..q[3] as usize {
                    for x in q[0] as usize..q[2] as usize {
                        let (o, p) = ((y * b.w + x) * 4, (y * 2 * a.w + x * 2) * 4);
                        for k in 0..4 {
                            to[o + k] = ((src[p + k] as u32 + src[p + 4 + k] as u32 + src[p + a.w * 4 + k] as u32 + src[p + a.w * 4 + 4 + k] as u32 + 2) >> 2) as u8;
                        }
                    }
                }
            }
        }
    }

    /// Осветить прямоугольник. Возвращает, что в нём на самом деле изменилось
    fn bake(&mut self, l: usize, q: Rect) -> Option<Rect> {
        let v = &mut self.lv[l];
        let mut got: Option<Rect> = None;
        let mut row = vec![0u8; (q[2] - q[0]) as usize * 3];
        for y in q[1]..q[3] {
            self.light.row(l, v.w, v.h, &v.color, &v.mat, q[0] as usize, q[2] as usize, y as usize, &mut row);
            let o = (y as usize * v.w + q[0] as usize) * 3;
            let old = &mut v.lit[o..o + row.len()];
            let differs = |(a, b): (&[u8], &[u8])| (0..3).any(|k| a[k].abs_diff(b[k]) > 2);
            if let Some(a) = old.chunks_exact(3).zip(row.chunks_exact(3)).position(differs) {
                let b = old.chunks_exact(3).zip(row.chunks_exact(3)).rposition(differs).unwrap();
                let line = [q[0] + a as i32, y, q[0] + b as i32 + 1, y + 1];
                got = Some(got.map_or(line, |g| join(g, line)));
            }
            old.copy_from_slice(&row);
        }
        got
    }

    fn cut(&self, l: usize, q: Rect) -> Vec<u8> {
        let v = &self.lv[l];
        webp(&v.lit[(q[1] as usize * v.w + q[0] as usize) * 3..], v.w * 3, (q[2] - q[0]) as usize, (q[3] - q[1]) as usize, self.quality)
    }

    fn push(&mut self, l: usize, tx: usize, ty: usize, step: u32, q: Rect) {
        let (ox, oy) = ((tx * N) as i32, (ty * N) as i32);
        let full = clip([ox, oy, ox + N as i32, oy + N as i32], self.lv[l].w, self.lv[l].h).unwrap();
        let i = ty * tiles(l).0 + tx;
        let t = &self.tracks[l][i];
        let (key, rest) = (t.items.first().map_or(0, |k| k.data.len()), t.items.iter().skip(1).map(|k| k.data.len()).sum::<usize>());
        let fresh = t.items.is_empty() || (t.items.last().unwrap().step != step && (t.items.len() > KEY_ITEMS || rest as f64 > key as f64 * KEY_BYTES));
        if fresh {
            self.close(l, i);
        }
        let q = if fresh { full } else { q };
        let data = self.cut(l, q);
        let t = &mut self.tracks[l][i];
        t.items.push(Item { step, at: [(q[0] - ox) as u16, (q[1] - oy) as u16, (q[2] - q[0]) as u16, (q[3] - q[1]) as u16], data });
        t.changed = true;
    }

    /// Записать открытый файл дорожки. Имя каждый раз новое: браузер и сервер хранят файлы навсегда
    fn write(&mut self, l: usize, i: usize) {
        let name = self.name;
        let t = &mut self.tracks[l][i];
        if !t.changed || t.items.is_empty() {
            return;
        }
        let mut b = (t.items.len() as u32).to_le_bytes().to_vec();
        for k in &t.items {
            b.extend(k.step.to_le_bytes());
            k.at.iter().for_each(|v| b.extend(v.to_le_bytes()));
            b.extend((k.data.len() as u32).to_le_bytes());
        }
        t.items.iter().for_each(|k| b.extend(&k.data));
        let f = format!("{}/{}.bin", self.out, name);
        std::fs::write(format!("{f}.tmp"), &b).and_then(|_| std::fs::rename(format!("{f}.tmp"), &f)).expect("запись истории");
        t.first = name;
        t.changed = false;
        self.name += 1;
    }
    fn close(&mut self, l: usize, i: usize) {
        self.write(l, i);
        let t = &mut self.tracks[l][i];
        if let (Some(a), Some(b)) = (t.items.first(), t.items.last()) {
            let size = 4 + t.items.iter().map(|k| k.data.len() + 16).sum::<usize>();
            t.closed.push((t.first, a.step, b.step, size as u32));
        }
        t.items.clear();
        t.first = 0;
    }

    #[allow(static_mut_refs)]
    fn step(&mut self, step: u32) {
        // Отпечатки собираются по плиткам отрисовщика, чтобы не тащить лишнее
        let mut by = std::collections::BTreeMap::<(i32, i32), Rect>::new();
        for d in unsafe { r::TRACK.drain(..) } {
            let Some(q) = clip([d[0].floor() as i32 - 1, d[1].floor() as i32 - 1, d[2].ceil() as i32 + 2, d[3].ceil() as i32 + 2], W, H) else { continue };
            let t = T as i32;
            for y in q[1] / t..=(q[3] - 1) / t {
                for x in q[0] / t..=(q[2] - 1) / t {
                    let c = [q[0].max(x * t), q[1].max(y * t), q[2].min(x * t + t), q[3].min(y * t + t)];
                    by.entry((y, x)).and_modify(|o| *o = join(*o, c)).or_insert(c);
                }
            }
        }
        if by.is_empty() {
            return;
        }
        let rects: Vec<Rect> = by.into_values().collect();
        for q in &rects {
            self.pull(*q);
        }
        for l in 0..LODS {
            let (nx, ny) = tiles(l);
            let s = 1 << l;
            let mut per = vec![Vec::<Rect>::new(); nx * ny];
            for q in &rects {
                // на пиксель шире: рельеф смотрит на соседей
                let Some(c) = clip([q[0] / s - 1, q[1] / s - 1, (q[2] + s - 1) / s + 1, (q[3] + s - 1) / s + 1], self.lv[l].w, self.lv[l].h) else { continue };
                let n = N as i32;
                for y in c[1] / n..=(c[3] - 1) / n {
                    for x in c[0] / n..=(c[2] - 1) / n {
                        per[y as usize * nx + x as usize].push([c[0].max(x * n), c[1].max(y * n), c[2].min(x * n + n), c[3].min(y * n + n)]);
                    }
                }
            }
            for (i, v) in per.into_iter().enumerate() {
                let found: Vec<Rect> = merge(v).into_iter().filter_map(|q| self.bake(l, q)).collect();
                for q in found {
                    self.push(l, i % nx, i / nx, step, q);
                }
            }
        }
    }

    /// Картинка целиком по тому, что у отрисовщика
    fn all(&mut self) {
        self.pull([0, 0, W as i32, H as i32]);
        for l in 0..LODS {
            self.bake(l, [0, 0, self.lv[l].w as i32, self.lv[l].h as i32]);
        }
    }

    fn save(&self, file: &str) {
        let mut b: Vec<u8> = Vec::new();
        let mut put = |v: u32| b.extend(v.to_le_bytes());
        put(self.name);
        for t in self.tracks.iter().flatten() {
            put(t.first);
            put(t.closed.len() as u32);
            t.closed.iter().for_each(|c| [c.0, c.1, c.2, c.3].into_iter().for_each(&mut put));
            put(t.items.len() as u32);
            for k in &t.items {
                put(k.step);
                k.at.iter().for_each(|v| put(*v as u32));
                put(k.data.len() as u32);
            }
        }
        for k in self.tracks.iter().flatten().flat_map(|t| &t.items) {
            b.extend(&k.data);
        }
        for i in 0..(W / T * H / T) as u32 {
            for which in 0..2 {
                b.extend(unsafe { std::slice::from_raw_parts(r::tile_ptr(self.canvas, i, which), PLANE) });
            }
        }
        std::fs::write(file, b).expect("состояние");
    }
    fn load(&mut self, file: &str) {
        let b = std::fs::read(file).expect("состояние");
        let mut o = 0;
        let mut get = || {
            o += 4;
            u32::from_le_bytes(b[o - 4..o].try_into().unwrap())
        };
        self.name = get();
        for t in self.tracks.iter_mut().flatten() {
            t.first = get();
            t.closed = (0..get()).map(|_| (get(), get(), get(), get())).collect();
            t.items = (0..get()).map(|_| Item { step: get(), at: [get() as u16, get() as u16, get() as u16, get() as u16], data: vec![0; get() as usize] }).collect();
            t.changed = true; // файл мог быть уже убран: запишется заново
        }
        for k in self.tracks.iter_mut().flatten().flat_map(|t| &mut t.items) {
            let n = k.data.len();
            k.data.copy_from_slice(&b[o..o + n]);
            o += n;
        }
        for i in 0..(W / T * H / T) as u32 {
            for which in 0..2 {
                unsafe { std::slice::from_raw_parts_mut(r::tile_ptr(self.canvas, i, which), PLANE) }.copy_from_slice(&b[o..o + PLANE]);
                o += PLANE;
            }
        }
        assert!(o == b.len(), "состояние");
        self.all();
    }

    fn finish(&mut self) {
        let mut s = String::new();
        for l in 0..LODS {
            for i in 0..self.tracks[l].len() {
                self.write(l, i);
                let (x, y) = (i % tiles(l).0, i / tiles(l).0);
                let t = &self.tracks[l][i];
                let size = 4 + t.items.iter().map(|k| k.data.len() + 16).sum::<usize>();
                let open = (t.first, t.items[0].step, t.items.last().unwrap().step, size as u32);
                for c in t.closed.iter().chain([&open]) {
                    s += &format!("{l} {x} {y} {} {} {} {}\n", c.0, c.1, c.2, c.3);
                }
            }
        }
        std::fs::write(format!("{}/files.txt", self.out), s).expect("список");
    }
}

fn main() {
    let a: Vec<String> = std::env::args().collect(); // папка файлов, папка shared (stamps.raw, config.bin, light.bin), качество
    let mut app = App::new(a[1].clone(), &format!("{}/light.bin", a[2]), a.get(3).map_or(80.0, |q| q.parse().unwrap()));
    let (stamps, cfg) = (std::fs::read(format!("{}/stamps.raw", a[2])).unwrap(), std::fs::read(format!("{}/config.bin", a[2])).unwrap());
    assert!(cfg.len() == r::cfg_len() as usize * 8 && stamps.len() == 2048 * 1536, "таблицы");
    let buf = |b: &[u8]| {
        assert!(b.len() <= 65536);
        unsafe { std::ptr::copy_nonoverlapping(b.as_ptr(), r::buf_ptr(), b.len()) }
    };
    unsafe { std::ptr::copy_nonoverlapping(stamps.as_ptr(), r::atlas_ptr(), stamps.len()) };
    buf(&cfg);
    r::set_config();
    let mut inp = BufReader::with_capacity(1 << 20, std::io::stdin().lock());
    let mut op = [0u8; 1];
    let mut ready = false;
    while inp.read_exact(&mut op).is_ok() {
        let mut bytes = |n: usize| {
            let mut b = vec![0u8; n];
            inp.read_exact(&mut b).expect("обрыв команды");
            b
        };
        let num = |b: Vec<u8>| u32::from_le_bytes(b.try_into().unwrap());
        match op[0] {
            1 | 2 => {
                let n = num(bytes(4));
                let f = String::from_utf8(bytes(n as usize)).unwrap();
                if op[0] == 1 { app.load(&f); ready = true; } else { app.save(&f); }
            }
            3 => {
                let sid = num(bytes(4));
                buf(&bytes(52));
                r::stroke_begin(app.canvas, sid);
            }
            4 => {
                let (sid, n) = (num(bytes(4)), num(bytes(4)));
                buf(&bytes(n as usize * 8));
                r::stroke_points(app.canvas, sid, n, 1);
            }
            5 => {
                r::stroke_end(app.canvas, num(bytes(4)), 1);
            }
            6 => {
                let step = num(bytes(4));
                if !ready {
                    // нулевой кадр: стена до первого гостя
                    ready = true;
                    app.all();
                    for l in 0..LODS {
                        for i in 0..app.tracks[l].len() {
                            app.push(l, i % tiles(l).0, i / tiles(l).0, 0, [0; 4]);
                        }
                    }
                }
                app.step(step);
            }
            7 => {
                let i = num(bytes(4));
                for which in 0..2 {
                    let b = bytes(PLANE);
                    unsafe { std::slice::from_raw_parts_mut(r::tile_ptr(app.canvas, i, which), PLANE) }.copy_from_slice(&b);
                }
            }
            8 => app.finish(),
            9 => app.name = app.name.max(num(bytes(4))),
            _ => panic!("неизвестная команда {}", op[0]),
        }
    }
    println!("ok");
    std::io::stdout().flush().unwrap();
}

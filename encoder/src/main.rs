//! Сжатие готовых плиток в WebP. Отдельная программа, потому что libwebp написана на C.
//! Вход, stdin, по кругу: u32 LE длина пути, путь без окончания, u8 способ, 264*264*4 байт цвета, столько же материала.
//! Выход: файлы {путь}_c.webp и {путь}_m.webp, в stdout строка «размер цвета, размер материала» или «!» при ошибке.
use libwebp_sys::*;
use std::io::{Read, Write};

const N: usize = 264;

#[derive(Clone, Copy)]
enum How {
    Near(i32), // почти без потерь, число от 0 (грубо) до 100 (точно)
    Lossy(f32),
    FastNear, // под нагрузкой: втрое быстрее, точно так же без потерь, файл на четверть больше
    FastLossy, // втрое быстрее, на глаз и по замеру не отличить от Lossy(90)
}

fn encode(px: &[u8], how: How) -> Option<Vec<u8>> {
    unsafe {
        let mut c = std::mem::MaybeUninit::<WebPConfig>::zeroed().assume_init();
        if WebPConfigInitInternal(&mut c, WebPPreset::WEBP_PRESET_DEFAULT, 75.0, WEBP_ENCODER_ABI_VERSION as i32) == 0 {
            return None;
        }
        c.exact = 1; // цвет под прозрачным не трогать, иначе по краям краски кайма
        match how {
            How::Near(n) => {
                c.lossless = 1;
                c.method = 1;
                c.quality = 20.0;
                c.near_lossless = n;
            }
            How::Lossy(q) => {
                c.quality = q;
                c.method = 2;
                c.use_sharp_yuv = 1;
                c.alpha_quality = 95;
            }
            How::FastNear => {
                c.lossless = 1;
                c.method = 0;
                c.quality = 0.0;
                c.near_lossless = 100;
            }
            How::FastLossy => {
                c.quality = 90.0;
                c.method = 0;
                c.alpha_quality = 95;
            }
        }
        let mut p = std::mem::MaybeUninit::<WebPPicture>::zeroed().assume_init();
        if WebPPictureInitInternal(&mut p, WEBP_ENCODER_ABI_VERSION as i32) == 0 {
            return None;
        }
        p.width = N as i32;
        p.height = N as i32;
        p.use_argb = 1;
        let mut w = std::mem::MaybeUninit::<WebPMemoryWriter>::zeroed().assume_init();
        WebPMemoryWriterInit(&mut w);
        p.writer = Some(WebPMemoryWrite);
        p.custom_ptr = &mut w as *mut _ as *mut _;
        let ok = WebPPictureImportRGBA(&mut p, px.as_ptr(), (N * 4) as i32) != 0 && WebPEncode(&c, &mut p) != 0;
        let out = ok.then(|| std::slice::from_raw_parts(w.mem, w.size).to_vec());
        WebPPictureFree(&mut p);
        WebPMemoryWriterClear(&mut w);
        out
    }
}

/// Сначала временный файл, потом переименование: недописанную плитку никто не увидит
fn save(path: &str, data: &[u8]) -> std::io::Result<()> {
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, data)?;
    std::fs::rename(tmp, path)
}

fn main() {
    let mut inp = std::io::stdin().lock();
    let mut out = std::io::stdout().lock();
    let mut len = [0u8; 4];
    let mut px = vec![0u8; N * N * 8];
    while inp.read_exact(&mut len).is_ok() {
        let mut path = vec![0u8; u32::from_le_bytes(len) as usize];
        let mut how = [0u8; 1];
        if inp.read_exact(&mut path).is_err() || inp.read_exact(&mut how).is_err() || inp.read_exact(&mut px).is_err() {
            return;
        }
        let path = String::from_utf8_lossy(&path).to_string();
        let (c, m) = match how[0] {
            0 => (How::Near(60), How::Near(60)),
            1 => (How::Lossy(88.0), How::Lossy(80.0)),
            n if n < 101 => (How::Near(n as i32), How::Near(n as i32)), // для замеров
            201 => (How::FastNear, How::FastNear),
            202 => (How::FastLossy, How::FastLossy),
            n => (How::Lossy(n as f32 - 100.0), How::Lossy(n as f32 - 100.0)),
        };
        let (a, b) = px.split_at(N * N * 4);
        let line = match (encode(a, c), encode(b, m)) {
            (Some(x), Some(y)) if save(&format!("{path}_c.webp"), &x).is_ok() && save(&format!("{path}_m.webp"), &y).is_ok() => format!("{} {}\n", x.len(), y.len()),
            _ => "!\n".to_string(),
        };
        if out.write_all(line.as_bytes()).and_then(|_| out.flush()).is_err() {
            return;
        }
    }
}

//! Распаковка плиток в браузере, вне потока игры. Память: in_ptr(n) -> куда положить WebP, decode(n) -> RGBA 264x264 или 0.
use std::io::Cursor;
const SIDE: usize = 264;
static mut INPUT: Vec<u8> = Vec::new();
static mut OUT: Vec<u8> = Vec::new();

#[no_mangle]
#[allow(static_mut_refs)]
pub extern "C" fn in_ptr(n: usize) -> *mut u8 {
    unsafe {
        INPUT.clear();
        INPUT.resize(n, 0);
        INPUT.as_mut_ptr()
    }
}

#[no_mangle]
#[allow(static_mut_refs)]
pub extern "C" fn decode() -> *const u8 {
    let (input, out) = unsafe { (&INPUT, &mut OUT) };
    let Ok(mut d) = image_webp::WebPDecoder::new(Cursor::new(input.as_slice())) else { return std::ptr::null() };
    if d.dimensions() != (SIDE as u32, SIDE as u32) {
        return std::ptr::null();
    }
    out.resize(SIDE * SIDE * 4, 0);
    if d.has_alpha() {
        if d.read_image(out).is_err() {
            return std::ptr::null();
        }
        return out.as_ptr();
    }
    let mut rgb = vec![0; SIDE * SIDE * 3];
    if d.read_image(&mut rgb).is_err() {
        return std::ptr::null();
    }
    for (o, i) in out.chunks_exact_mut(4).zip(rgb.chunks_exact(3)) {
        o[..3].copy_from_slice(i);
        o[3] = 255;
    }
    out.as_ptr()
}

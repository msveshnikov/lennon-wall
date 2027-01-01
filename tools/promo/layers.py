"""Слои, которые не рисуются мазками: старая роспись стены с волной времени, роспись вокруг лица, надписи. -> build/promo/t/*.lay"""
import numpy as np, os, struct, sys
from PIL import Image, ImageDraw, ImageFont
from scipy.ndimage import gaussian_filter, zoom, binary_dilation
from scipy.spatial import cKDTree
B = os.path.dirname(os.path.abspath(__file__)) + '/../../build/promo/'; T = B + 't/'; rng = np.random.default_rng(5)
def save(name, x, y, col, mat, t):
    h, w = t.shape; 
    with open(T + name + '.lay', 'wb') as f: f.write(struct.pack('<4I', x, y, w, h)); f.write(col.astype(np.uint8).tobytes()); f.write(mat.astype(np.uint8).tobytes()); f.write(np.clip(t * 600, 0, 65535).astype('<u2').tobytes())
    print(name, x, y, w, h, 'время', round(float(t.min()), 2), round(float(t.max()), 2))
def noise(h, w, s, seed=1): r = np.random.default_rng(seed); n = gaussian_filter(r.normal(size=(int(h / s) + 4, int(w / s) + 4)), 1.2); n /= n.std(); return zoom(n, s, order=1)[:h, :w]
def text(name, s, font, size, cx, cy, rgb, t0, t1, cv, halo=.35, gloss=.35, height=.35, rot=0, edge=None, tight=0):
    """cv: (точек на единицу, x нуля, y нуля). Надпись ложится слева направо, с ореолом баллончика"""
    pxu, ox, oy = cv; px = int(size * pxu); f = ImageFont.truetype(f'{B}{font}.ttf', px); l, tp, r, b = f.getbbox(s); m = int(px * .5); w, h = r - l + 2 * m, b - tp + 2 * m
    im = Image.new('L', (w, h), 0); ImageDraw.Draw(im).text((m - l, m - tp), s, font=f, fill=255)
    if rot: im = im.rotate(rot, Image.BICUBIC, expand=True)
    a = np.asarray(im).astype(np.float32) / 255; h, w = a.shape; col = np.zeros((h, w, 4), np.float32); k = np.array([rgb >> 16 & 255, rgb >> 8 & 255, rgb & 255], np.float32)
    if edge is not None:
        from scipy.ndimage import distance_transform_edt as edt
        e = np.clip((px * .055 - edt(a < .5)) / 2 + .5, 0, 1); ek = np.array([edge >> 16 & 255, edge >> 8 & 255, edge & 255], np.float32)
    else: e = a; ek = k
    hl = np.clip(gaussian_filter(e, px * .075) * 1.25, 0, 1) * halo; grain = rng.random((h, w)); hl = np.where(hl > grain * .55, hl * 1.15, hl * .5); A = np.maximum(e, hl * (1 - e)); rgbm = ek * (1 - a[..., None]) + k * a[..., None]; full = np.maximum(A, a)
    shade = 1 + noise(h, w, 24, 3)[..., None] * .025; col[..., :3] = np.clip(rgbm * shade, 0, 255) * full[..., None]; col[..., 3] = full * 255; mat = np.zeros_like(col); body = e * .9; mat[..., 0] = np.clip(height + noise(h, w, 7, 8) * .05, 0, 1) * body * 255; mat[..., 1] = gloss * body * 255; mat[..., 3] = body * 255
    yy, xx = np.mgrid[0:h, 0:w]; t = t0 + (t1 - t0) * np.clip((xx - m * .6) / (w - 1.2 * m) + (yy / h - .5) * .05 + noise(h, w, 18, 4) * .006, 0, 1); save(name, int(cx * pxu + ox - w / 2), int(cy * pxu + oy - h / 2), col, mat, t)
def wave(front, t_end):
    """Вся старая роспись: клетка за клеткой закрашивается впереди камеры. front(x, м) -> время"""
    c, m = np.load(T + 'wall_c.npy'), np.load(T + 'wall_m.npy'); h, w = c.shape[:2]; n = 1500; pts = np.stack([rng.random(n) * w, rng.random(n) * h], 1); q = 4; yy, xx = np.mgrid[0:h // q, 0:w // q] * q
    jx, jy = noise(h // q, w // q, 16, 1) * 26, noise(h // q, w // q, 16, 2) * 26; P = np.stack([xx + jx, yy + jy], -1).reshape(-1, 2); _, i = cKDTree(pts).query(P); d = rng.random(n) * 6.283; sweep = ((P - pts[i]) * np.stack([np.cos(d), np.sin(d)], 1)[i]).sum(1) / 900
    t = (front(pts[i][:, 0] / 512) + rng.random(n)[i] * .55 + sweep * .9).reshape(h // q, w // q); t = zoom(t.astype(np.float32), q, order=0); save('base', 0, 0, c, m, np.clip(t, 0, t_end))
def around(cv, W, H, x0=12.35, t=0.):
    """Роспись вокруг лица: кусок стены, в середине и на свободном месте остаётся бетон"""
    c, m = np.load(T + 'wall_c.npy'), np.load(T + 'wall_m.npy'); k = W / (H / 2560 * 1.) / 1.; cw = int(2560 * W / H); a = int(x0 * 512); c, m = (np.asarray(Image.fromarray(q[:, a:a + cw]).resize((W, H), Image.LANCZOS)).astype(np.float32) for q in (c, m))
    pxu, ox, oy = cv; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); x, y = (xx - ox) / pxu, (yy - oy) / pxu; n = noise(H, W, 40, 7) * .045 + noise(H, W, 11, 9) * .014
    face = np.hypot(x / .78, (y - .08) / 1.02) - 1 + n; qx, qy = np.abs(x) - .70, np.abs(y - 1.50) - .46; spot = np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - .10 + n * .7; d = np.minimum(face * .8, spot); mask = np.clip(d / .012, 0, 1)[..., None]
    save('around', 0, 0, c * mask, m * mask, np.full((H, W), t, np.float32)); return
def buff(name, cx, cy, w, h, cv, rgb=(236, 232, 222)):
    """Белое пятно, как закрашивают надписи: неровные проходы валика, под ними чуть видна старая краска"""
    pxu, ox, oy = cv; m = 70; W, H = int(w * pxu) + 2 * m, int(h * pxu) + 2 * m; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); n = 7; row = np.clip((yy - m) / (H - 2 * m) * n, 0, n - 1e-3).astype(int); r = np.random.default_rng(len(name) + int(cx)); e0, e1 = r.normal(0, 24, n)[row], r.normal(0, 24, n)[row]
    d = np.minimum(np.minimum(xx - m - e0, W - m + e1 - xx), np.minimum(yy - m, H - m - yy)) + noise(H, W, 14, 5) * 5 + noise(H, W, 4, 6) * 2; a = np.clip(d / 3, 0, 1) * np.clip(.97 - .05 * np.maximum(0, noise(H, W, 30, 9)) - .10 * np.maximum(0, noise(H, W, 5, 10) - 1), 0, 1); col = np.zeros((H, W, 4), np.float32); col[..., :3] = np.array(rgb) * (1 + noise(H, W, 26, 2)[..., None] * .02) * a[..., None]; col[..., 3] = a * 255
    mat = np.zeros_like(col); mat[..., 0] = np.clip(.22 + noise(H, W, 5, 3) * .05, 0, 1) * a * 255; mat[..., 1] = .12 * a * 255; mat[..., 3] = a * 255; save(name, int(cx * pxu + ox - W / 2), int(cy * pxu + oy - H / 2), np.clip(col, 0, 255), mat, np.full((H, W), 27.5, np.float32))
def frame(cv, x=.69, y0=1.08, y1=1.90):
    """Меловая рамка вокруг свободного места"""
    pxu, ox, oy = cv; m = 40; W, H = int(2 * x * pxu) + 2 * m, int((y1 - y0) * pxu) + 2 * m; yy, xx = np.mgrid[0:H, 0:W].astype(np.float32); wx, wy = xx + noise(H, W, 60, 1) * 2.5, yy + noise(H, W, 60, 2) * 2.5; l, r_, t_, b_ = m, W - m, m, H - m; e = np.minimum(np.minimum(np.abs(wx - l), np.abs(wx - r_)), np.minimum(np.abs(wy - t_), np.abs(wy - b_))); ins = (wx > l - 9) & (wx < r_ + 9) & (wy > t_ - 9) & (wy < b_ + 9)
    hor = np.minimum(np.abs(wy - t_), np.abs(wy - b_)) < np.minimum(np.abs(wx - l), np.abs(wx - r_)); s = np.where(hor, xx, yy); dash = (s % 78) < 50; a = np.clip((6.5 - e) / 3, 0, 1) * ins * dash * np.clip(.85 + noise(H, W, 2.2, 3) * .35, 0, 1); per = np.where(hor & (wy < H / 2), xx, np.where(~hor & (wx > W / 2), W + yy, np.where(hor, 2 * W + H - xx, 2 * W + 2 * H - yy))) / (2 * W + 2 * H)
    col = np.stack([a * 250, a * 250, a * 245, a * 255], -1); mat = np.stack([a * 30, a * 5, a * 0, a * 255], -1); save('frame', int(-x * pxu + ox - m), int(y0 * pxu + oy - m), col, mat, 36.55 + .85 * per)
if __name__ == '__main__':
    import marks; FC = (marks.PXU, marks.OX, marks.OY); WC = (512, 0, 0); who = sys.argv[1:]
    SP, WP = 'RubikSprayPaint-Regular', 'RubikWetPaint-Regular'
    if not who or 'base' in who: from film import paint_front; wave(paint_front, 27.)
    if not who or 'around' in who: around(FC, marks.W, marks.H)
    if not who or 'text' in who:
        text('title', 'LENNON WALL', SP, .178, 0, 1.27, 0x16151a, 39.0, 39.6, FC); text('url', 'maxims.top/wall', SP, .146, 0, 1.53, 0xff2d86, 39.65, 40.4, FC, halo=.5)
        text('sub', 'free. in your browser.', SP, .098, 0, 1.76, 0x16151a, 40.42, 40.5, FC, halo=.25)
        for n, x, y, w, h in (('no1b', 3.0, 2.30, 1.62, 1.50), ('no2b', 7.0, 2.26, 1.72, 1.34)): buff(n, x, y, w, h, WC)
        for n, s, x, y, t, sz, c in (('no1', 'NO', 3.0, 1.98, 30.62, .66, 0x16151a), ('no2', 'APP', 3.0, 2.62, 30.80, .66, 0xff2d86), ('no3', 'NO', 7.0, 2.02, 31.56, .66, 0x16151a), ('no4', 'SIGN-UP', 7.0, 2.58, 31.72, .335, 0x1f5fe0)): text(n, s, WP, sz, x, y, c, t, t + .14, WC, halo=.15)
        frame(FC)

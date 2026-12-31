"""Мостовая client/assets/cobble.png: 2 x 2 м, 1024 px, бесшовная. RGB цвет, A высота. Тёсаный камень 11 см рядами, в швах песок и мох."""
import os, numpy as np
from PIL import Image
rng = np.random.default_rng(1980); N = 1024
def fnoise(sy, sx):
    n = np.fft.fft2(rng.standard_normal((N, N))); f = np.fft.fftfreq(N); n = np.fft.ifft2(n * np.exp(-2 * np.pi ** 2 * ((f[:, None] * sy) ** 2 + (f[None, :] * sx) ** 2))).real; return (n - n.mean()) / n.std()
yy, xx = np.mgrid[0:N, 0:N].astype(float); wx = xx + 3.2 * fnoise(16, 16); wy = yy + 3.2 * fnoise(16, 16); rows, cols = 18, 16; rh, cw = N / rows, N / cols
ri = np.floor(wy / rh); off = rng.uniform(-.16, .16, (rows, cols + 1)); off[:, -1] = off[:, 0]; sh = (ri % 2) * cw / 2; u = (wx + sh) / cw; ci = np.floor(u)
r_, c_ = (ri % rows).astype(int), (ci % cols).astype(int); a, b = off[r_, c_], 1 + off[r_, (c_ + 1) % cols]; t = u - ci
left = t < a; right = t > b; c_ = np.where(left, (c_ - 1) % cols, np.where(right, (c_ + 1) % cols, c_)); lo = np.where(left, off[r_, c_] - 1, np.where(right, b, a)); hi = np.where(left, a, np.where(right, 1 + off[r_, (c_ + 1) % cols] + 1, b))
fx = (t - (lo + hi) / 2) / (hi - lo) * 2; fy = (wy / rh - ri - .5) * 2; k = r_ * 37 + c_
tone = rng.uniform(.72, 1.22, 2000)[k]; warm = rng.normal(.02, .035, 2000)[k]; tilt = rng.uniform(-.12, .12, (2, 2000))
gap = np.maximum((1 - np.abs(fx)) * (hi - lo) * cw / 2, 0); gap = np.minimum(gap, np.maximum((1 - np.abs(fy)) * rh / 2, 0)); d = gap - 3.2 - 1.2 * fnoise(5, 5)
top = np.clip(d / 9, 0, 1); top = np.sqrt(top) * (1.6 - .6 * top); f1, f2, f3 = fnoise(1.1, 1.1), fnoise(6, 6), fnoise(45, 45)
ht = .12 + .70 * top * (1 + tilt[0][k] * fx + tilt[1][k] * fy) + .025 * f1 + .04 * f2 * top
s = (.30 * tone) * (1 + .11 * f1 + .06 * f2) * (.62 + .38 * top); stone = np.dstack([s * (1.05 + warm), s * 1.0, s * (.955 - warm)])
moss = np.clip(.5 + .9 * f3, 0, 1)[..., None]; dirt = (np.array([.19, .16, .12]) * (1 - moss) + np.array([.13, .155, .075]) * moss) * (1 + .22 * f1)[..., None]
m = np.clip(d / 2.5, 0, 1)[..., None]; col = dirt * (1 - m) + stone * m
Image.fromarray(np.round(np.clip(np.dstack([col, ht]), 0, 1) * 255).astype(np.uint8), "RGBA").save(os.path.expanduser("~/wall/client/assets/cobble.png"))

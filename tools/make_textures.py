"""Текстуры отпечатков (общие для клиента и сервера) и бетон (только клиент).
stamps.png, L8, 1536x1024: слева 4 варианта брызг, справа 4 варианта щетины, у каждого 5 уровней уменьшения.
Уровни лежат в самом атласе, чтобы клиент и сервер брали одни и те же пиксели."""
import sys, numpy as np
from PIL import Image
out = sys.argv[1]
rng = np.random.default_rng(1980)

def fnoise(h, w, sy, sx):
    """Бесшовный гауссов шум с размером пятна sy, sx."""
    n = np.fft.fft2(rng.standard_normal((h, w)))
    fy = np.fft.fftfreq(h)[:, None]; fx = np.fft.fftfreq(w)[None, :]
    n = np.fft.ifft2(n * np.exp(-2 * np.pi**2 * ((fy*sy)**2 + (fx*sx)**2))).real
    return (n - n.mean()) / n.std()

def equalize(a):
    r = np.empty(a.size); r[np.argsort(a, axis=None)] = np.linspace(0, 1, a.size)
    return r.reshape(a.shape)

def half(a):
    return (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4

atlas = np.zeros((1024, 1536))
def put(a, x, y):
    for _ in range(5):
        atlas[y:y+a.shape[0], x:x+a.shape[1]] = a
        x += a.shape[1]; a = half(a)

yy, xx = np.mgrid[0:256, 0:256] + 0.5
for k in range(4):
    a = np.zeros((256, 256))
    for _ in range(34):
        ang = rng.uniform(0, 2*np.pi); d = 116 * rng.uniform(0.05, 1) ** 0.6
        r = min(0.7 + rng.exponential(0.7), 3.6)
        cx, cy = 128 + d*np.cos(ang), 128 + d*np.sin(ang)
        a = np.maximum(a, np.clip((r + 0.8 - np.hypot(xx-cx, yy-cy)) / 1.6, 0, 1))
    put(a, 0, k*256)
    # щетина: по x вдоль мазка (бесшовно), по y поперёк
    b = 0.55*fnoise(256, 512, 1.3, 70) + 0.75*fnoise(256, 512, 4.5, 110) + 0.45*fnoise(256, 512, 16, 160) + 0.12*fnoise(256, 512, 0.8, 6)
    put(equalize(b), 512, k*256)
Image.fromarray(np.round(atlas*255).astype(np.uint8)).save(f"{out}/shared/stamps.png")

# Бетон 0,5 x 0,5 м, 1024 px, бесшовный. RGB цвет, A высота
N = 1024
big = fnoise(N, N, 150, 150); mid = fnoise(N, N, 34, 34); sm = fnoise(N, N, 7, 7); fine = fnoise(N, N, 1.4, 1.4)
h = 0.60 + 0.035*mid + 0.03*sm + 0.03*fine
y, x = np.mgrid[0:N, 0:N]
shade = np.zeros((N, N))
for _ in range(420):                      # поры
    cx, cy = rng.uniform(0, N, 2); r = min(1.3 + rng.exponential(2.0), 13)
    R = int(r*2 + 4); ix = (np.arange(-R, R+1) + int(cx)) % N; iy = (np.arange(-R, R+1) + int(cy)) % N
    gx, gy = np.meshgrid(np.arange(-R, R+1), np.arange(-R, R+1)); e = rng.uniform(0.75, 1.3)
    m = np.clip((r - np.hypot(gx*e, gy/e)) / (0.35*r + 0.8), 0, 1); sel = np.ix_(iy, ix)
    h[sel] = np.minimum(h[sel], h[sel]*(1-m) + m*(0.6 - 0.05*min(r, 9)))
    shade[sel] = np.maximum(shade[sel], m*0.75)
h = np.clip(h, 0, 1)
v = 0.655 + 0.022*big + 0.016*mid + 0.012*sm + 0.018*fine
v = v * (1 - 0.42*shade)
warm = 0.008*fnoise(N, N, 90, 90)
rgb = np.stack([v*1.012 + warm, v*1.0, v*0.965 - warm], -1)
Image.fromarray(np.round(np.clip(np.dstack([rgb, h]), 0, 1)*255).astype(np.uint8), "RGBA").save(f"{out}/assets/concrete.png")

"""Из build/street (assets/blender/trees.py) в client/assets: backdrop.jpg 26 x 13 м, leaves.png, shade.png (тень листвы на стене, 6 x 6 м, бесшовная)."""
import numpy as np, os
from PIL import Image, ImageDraw
from scipy.ndimage import gaussian_filter as blur
B, C = "build/street/", "client/assets/"
im = Image.open(B + "back_a.png").resize((1536, 768), Image.LANCZOS); a = np.asarray(im).astype(float) / 255; H, W = a.shape[:2]
g = np.linspace(0, 1, H)[:, None, None]; sky = np.array([.60, .73, .89]) * (1 - g) + np.array([.93, .92, .88]) * g
rng = np.random.default_rng(5); n = np.fft.fft2(rng.standard_normal((H, W))); n = np.fft.ifft2(n * np.exp(-2 * np.pi ** 2 * ((np.fft.fftfreq(H)[:, None] * 38) ** 2 + (np.fft.fftfreq(W)[None] * 110) ** 2))).real; n = np.clip(n / n.std() * .5, 0, 1)[..., None]
sky = sky + (np.array([.97, .96, .94]) - sky) * n * .75      # лёгкие облака
c = a[..., :3]; c = c * .90 + np.array([.62, .68, .74]) * .10; out = c * a[..., 3:] + sky * (1 - a[..., 3:])
out = np.dstack([blur(out[..., i], 2.2, mode=("nearest", "wrap")) for i in range(3)])      # не в фокусе: смотрим на стену
Image.fromarray((np.clip(out, 0, 1) * 255 + .5).astype("uint8")).save(C + "backdrop.jpg", quality=93)
Image.open(B + "leaves_a.png").resize((512, 128), Image.LANCZOS).save(C + "leaves.png", optimize=True)
N = 1024; im = Image.new("L", (N, N), 0); d = ImageDraw.Draw(im); P = [(0, 1.1), (.3, .5), (.85, .5), (.5, .1), (.6, -.4), (.2, -.3), (0, -.5), (-.2, -.3), (-.6, -.4), (-.5, .1), (-.85, .5), (-.3, .5)]
cl = [(rng.uniform(0, N), rng.uniform(0, N), rng.uniform(60, 150)) for _ in range(17)]
for x, y, r in cl:
    for _ in range(int(r * .42)):
        px, py, s, t = x + rng.normal(0, r), y + rng.normal(0, r * .6), rng.uniform(24, 44), rng.uniform(0, 6.28)
        for ox in (-N, 0, N):
            for oy in (-N, 0, N):
                if -30 < px + ox < N + 30 and -30 < py + oy < N + 30: d.polygon([(px + ox + s * (u * np.cos(t) - v * np.sin(t)), py + oy + s * (u * np.sin(t) + v * np.cos(t))) for u, v in P], fill=255)
s = np.asarray(im).astype(float) / 255; s = blur(s, 9, mode="wrap") * .75 + blur(s, 26, mode="wrap") * .35
Image.fromarray((np.clip(s, 0, 1) * 255).astype("uint8")).resize((256, 256), Image.LANCZOS).save(C + "shade.png", optimize=True)

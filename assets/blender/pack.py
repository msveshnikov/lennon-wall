"""Из build/props и build/crate в client/assets/ui: python assets/blender/pack.py (из корня)"""
import numpy as np, os
from PIL import Image, ImageFilter
P, C, U = "build/props/", "build/crate/", "client/assets/ui/"
lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.clip(x, 1e-8, 1) ** (1 / 2.4) - .055)
def small(im, size): return im.resize(size, Image.LANCZOS)
def put(im, name): im.save(U + name + ".png", optimize=True)
for n in "spray marker chalk brush roller pole bucket palm".split():
    a, b = Image.open(f"{P}{n}_a.png"), Image.open(f"{P}{n}_b.png"); al = small(a.split()[3], (240, 315))
    for q, im in (("a", a.convert("RGB")), ("b", b)): r = small(im, (240, 315)); r.putalpha(al); put(r, f"{n}_{q}")
a = Image.open(P + "tin_a.png"); al = small(a.split()[3], (144, 144))
for q, im in (("a", a.convert("RGB")), ("b", Image.open(P + "tin_b.png"))): r = small(im, (144, 144)); r.putalpha(al); put(r, f"tin_{q}")
for n in ("mixtin", "cards"): put(small(Image.open(f"{P}{n}_a.png"), (144, 144)), n)
put(Image.open(C + "board_a.png").convert("RGB"), "board"); put(Image.open(C + "lip_a.png"), "lip"); put(Image.open(C + "frame_a.png"), "frame")
r = np.asarray(Image.open(C + "recess_a.png").convert("RGB")) / 255.; g = np.ones(200); g[18:] = np.interp(np.arange(182), [0, 60, 182], [.45, .85, .55]); put(Image.fromarray((r * g[:, None, None] * 255).astype("uint8")), "recess")
a = np.asarray(Image.open(C + "plate_a.png")) / 255.; b = np.asarray(Image.open(C + "plate_b.png")) / 255.
for n, c in (("blue", "14346b"), ("yellow", "e9a90c"), ("red", "9c1a1f")):
    col = lin(np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)]) / 255.); put(Image.fromarray((np.dstack([srgb(lin(a[..., :3]) + lin(b[..., :3]) * col), a[..., 3]]) * 255 + .5).astype("uint8"), "RGBA"), "plate_" + n)
# Картон для окошек: 3 точки на пиксель, поля 60
from scipy.ndimage import gaussian_filter as blur
rng = np.random.default_rng(2); W = 300
def noise(s): q = blur(rng.standard_normal((W, W)), s, mode="wrap"); return q / q.std()
y, x = np.mgrid[0:W, 0:W].astype(float); edge = np.minimum(np.minimum(x, W - 1 - x), np.minimum(y, W - 1 - y)) - 18 + noise(4) * 1.1
al = np.clip(edge, 0, 1); tone = 1 + noise(.6) * .018 + noise((.7, 9)) * .022 + noise(14) * .02
rgb = np.array([.80, .655, .47]) * (tone * (1 - .25 * np.exp(-np.clip(edge, 0, 99) / 5)))[..., None] + (np.clip(1 - np.abs(edge - 2) / 2, 0, 1) * ((x + y) < W) * .10)[..., None]
sh = np.roll(blur(al, 7), 5, 0) * .5; out = al + sh * (1 - al)
put(Image.fromarray((np.clip(np.dstack([rgb * (al / np.maximum(out, 1e-3))[..., None], out]), 0, 1) * 255).astype("uint8"), "RGBA"), "paper")

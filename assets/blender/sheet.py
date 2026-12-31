"""Проверочный лист: python sheet.py <папка> <куда.png>. Каждый предмет в трёх красках, как его соберёт игра."""
import sys, os, numpy as np
from PIL import Image
O, out = sys.argv[1:3]
lin = lambda x: np.where(x <= .04045, x / 12.92, ((x + .055) / 1.055) ** 2.4)
srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.clip(x, 1e-8, 1) ** (1 / 2.4) - .055)
cols = [(.89, .15, .13), (.98, .80, .10), (.10, .35, .75), (.07, .07, .08), (.97, .97, .95)]
names = [n for n in "spray marker chalk brush roller pole bucket palm tin mixtin cards".split() if os.path.exists(f"{O}/{n}_a.png")]
W, H = 200, 262; sheet = Image.new("RGB", (W * len(names), H * len(cols)), (92, 74, 58))
for i, n in enumerate(names):
    a = np.asarray(Image.open(f"{O}/{n}_a.png")) / 255.
    b = np.asarray(Image.open(f"{O}/{n}_b.png")) / 255. if os.path.exists(f"{O}/{n}_b.png") else np.zeros_like(a[..., :3])
    for j, c in enumerate(cols):
        rgb = srgb(lin(a[..., :3]) + lin(b[..., :3]) * lin(np.array(c)))
        im = Image.fromarray((np.dstack([rgb, a[..., 3]]) * 255).astype("uint8"), "RGBA"); im.thumbnail((W, H), Image.LANCZOS)
        sheet.paste(im, (i * W + (W - im.width) // 2, j * H + H - im.height), im)
sheet.save(out)

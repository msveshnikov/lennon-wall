"""Рисунки на этикетках: python masks.py <папка>. 0 = краска, 1 = белое."""
import sys, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
O = sys.argv[1]
F = "/home/ubuntu/maxcraft/assets/fonts/Rubik.ttf"
def font(px, w=900):
    f = ImageFont.truetype(F, px); f.set_variation_by_axes([w]); return f
# Баллончик: разворачивается на весь оборот, лицо посередине
W, H = 2048, 1024
im = Image.new("L", (W, H), 0); d = ImageDraw.Draw(im)
d.rectangle([0, 0, W, 46], fill=255); d.rectangle([0, H - 150, W, H], fill=255)
c = W // 2
d.text((c, 330), "WALL", font=font(250), fill=255, anchor="mm")
d.text((c, 520), "LENNONOVA ZEĎ", font=font(62, 700), fill=255, anchor="mm")
d.line([(c - 270, 440), (c + 270, 440)], fill=255, width=10)
# знак мира
r = 105; y = 700
d.ellipse([c - r, y - r, c + r, y + r], outline=255, width=22)
d.line([(c, y - r), (c, y + r)], fill=255, width=22)
for s in (-1, 1): d.line([(c, y), (c + s * r * .7, y + r * .7)], fill=255, width=22)
d.text((c, H - 74), "400 ml", font=font(80, 700), fill=0, anchor="mm")
im.filter(ImageFilter.GaussianBlur(1.2)).save(f"{O}/can.png")
# Банка с ладонью: 1 = краска, форма та же, что оставляет ладонь в игре
s = Image.open("../../client/shared/stamps.png").convert("RGBA").split()[0].crop((512, 1280, 640, 1408)).resize((1024, 1024), Image.BICUBIC)
a = np.clip((np.asarray(s).astype(float) / 255 - .5) * 30 + .5, 0, 1)
full = np.zeros((1024, 2600)); full[:, 788:1812] = a
Image.fromarray((full * 255).astype("uint8")).save(f"{O}/hand.png")
# Сердце для трафарета, 1 = прорезь
h = Image.new("L", (512, 512), 0); p = []
for t in np.linspace(0, 2 * np.pi, 200):
    p.append((256 + 9.6 * 16 * np.sin(t) ** 3, 250 - 9.6 * (13 * np.cos(t) - 5 * np.cos(2 * t) - 2 * np.cos(3 * t) - np.cos(4 * t))))
ImageDraw.Draw(h).polygon(p, fill=255); h.save(f"{O}/heart.png")

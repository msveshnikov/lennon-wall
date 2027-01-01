"""Светлый кружок под пальцем на снимках экрана, чтобы было видно, где рисуют. Берёт phone/raw, пишет phone/"""
import json, math, os
from PIL import Image, ImageDraw, ImageFilter
B = os.path.abspath(os.path.dirname(os.path.abspath(__file__)) + '/../../build/promo/phone') + '/'; W, H, X, Y, N = 390, 844, 13.1, 1.85, 66; V = json.load(open(B + 'view.json'))
def at(u): a = math.pi * 2 * u + math.pi; s = 1.16 / 2 / 16; h = (-16 * math.sin(a) ** 3, -(13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))); return W / 2 + (X - V['x'] + h[0] * s) * V['ppm'], H / 2 + (Y - V['y'] + (h[1] - 2) * s) * V['ppm']
for i in range(N + 3):
    im = Image.open(f'{B}raw/{i:03}.png').convert('RGB')
    if i <= N:
        x, y = (2 * v for v in at(i / N * 1.015)); o = Image.new('L', im.size, 0); d = ImageDraw.Draw(o); d.ellipse([x - 62, y - 62, x + 62, y + 62], fill=120); d.ellipse([x - 44, y - 44, x + 44, y + 44], fill=235); im.paste((255, 255, 255), (0, 0), o.filter(ImageFilter.GaussianBlur(3)))
    im.save(f'{B}{i:03}.png')

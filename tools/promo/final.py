"""Сборка: кадры wallcam + подписи + звук -> build/promo/lennon-wall.mp4. final.py [папка кадров] [выход] [crf]"""
import json, math, os, subprocess, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
B = os.path.abspath(os.path.dirname(os.path.abspath(__file__)) + '/../../build/promo') + '/'; FR = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else B + 'fr'; OUT = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else B + 'lennon-wall.mp4'; CRF = sys.argv[3] if len(sys.argv) > 3 else '17'
V = json.load(open(B + 'voice.json')); FPS = 30; N = int(V['len'] * FPS); W, H = 1080, 1920; FONT = os.environ.get('FONT', B + '../../client/assets/ui/rubik.ttf')
def place(t): return .092 if 26.6 < t < 30.6 else .80 if t < 33.7 and t > 30.6 else .775 if t < 37.5 else .418
def font(s):
    f = ImageFont.truetype(FONT, s)
    try: f.set_variation_by_axes([900])
    except OSError: pass
    return f
def rows(words, f, w):
    o, cur = [], []
    for k in words:
        if cur and f.getlength(' '.join(cur + [k])) > w: o.append(cur); cur = []
        cur.append(k)
    return o + [cur]
def draw(c, t):
    a, b, text, line = c; words = text.split(); n = sum(len(w) + 1 for w in words); at, s = [], 0
    for w in words: at.append(a + (b - a) * s / n); s += len(w) + 1
    now = max((i for i, x in enumerate(at) if x <= t + .02), default=0); size = 112; f = font(size)
    while len(rows(words, f, 900)) > 2: size -= 4; f = font(size)
    rs = rows(words, f, 900); lo = 400
    while len(rs) == 2 and lo < 900 and len(rows(words, f, lo)) > 2: lo += 20
    rs = rows(words, f, lo) if len(rs) == 2 else rs; lh = size * 1.12; im = Image.new('RGBA', (W, int(lh * len(rs) + 90)), (0, 0, 0, 0)); d = ImageDraw.Draw(im); k = 0; sw = round(size * .11)
    for pas in (0, 1):
        k = 0
        for j, r in enumerate(rs):
            x = (W - f.getlength(' '.join(r))) / 2; y = 45 + j * lh
            for w in r:
                if not pas: d.text((x, y + 5), w, font=f, fill=(12, 10, 16, 255), stroke_width=sw, stroke_fill=(12, 10, 16, 255))
                else: d.text((x, y), w, font=f, fill=(255, 214, 40, 255) if k == now else (255, 255, 255, 255))
                x += f.getlength(w + ' '); k += 1
    e = min(1, (t - a) / .12); z = .82 + .18 * (1 - (1 - e) ** 3) + .05 * math.sin(math.pi * min(1, (t - a) / .2)); return im.resize((round(im.width * z), round(im.height * z)), Image.BICUBIC)
p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-i', B + 'sound.wav', '-af', 'loudnorm=I=-14:TP=-1.2:LRA=9,aresample=48000', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', CRF, '-profile:v', 'high', '-g', '60', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-c:a', 'aac', '-b:a', '192k', '-shortest', '-movflags', '+faststart', OUT], stdin=subprocess.PIPE)
last = None
for i in range(N):
    t = i / FPS; q = f'{FR}/{i:05}.ppm'
    if os.path.exists(q): last = Image.open(q).convert('RGB'); last = last if last.size == (W, H) else last.resize((W, H), Image.BICUBIC)
    im = last.copy(); cs = V['cap']; c = next((c for j, c in enumerate(cs) if c[0] - .03 <= t < min(c[1] + .30, *([x for x in (21.13, 30.6, 33.7) if x > c[0]] or [99])[:1], cs[j + 1][0] - .03 if j + 1 < len(cs) else 99)), None)
    if c and c[2] not in ('No app.', 'No sign-up.'): g = draw(c, t); im.paste(g, ((W - g.width) // 2, int(place(c[0]) * H - g.height / 2)), g)
    p.stdin.write(np.asarray(im).tobytes())
p.stdin.close(); print('готово', p.wait(), OUT, os.path.getsize(OUT) // 1024, 'КБ')

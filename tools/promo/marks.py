"""Мазки ролика на полотне лица: точки в единицах лица (x вправо, y вниз, 0 между глазами и ртом) и время каждой. -> build/promo/t/marks.json"""
import json, math, os, random
PXU, OX, OY, W, H = 900, 1536, 1500, 3072, 4864
SPRAY, BRUSH, MARKER, CHALK, ROLLER, BUCKET, PALM = range(7); AERO, ACRYL, OIL, INK, CH = range(5)
PINK, GOLD, TEAL, RED, ORANGE, GREEN, BLUE, WHITE, VIOLET = 0xff2d86, 0xf9b81a, 0x12a5a0, 0xe0302c, 0xf0641e, 0x3fae4a, 0x1f5fe0, 0xffffff, 0x7a3fc0
L = {}
def mark(name, tool, paint, rgb, r, pts, t0, t1, ease=True, variant=0, angle=0, mirror=0, seed=7):
    """pts: список точек или функция 0..1"""
    n = 90; q = [pts(i / n) for i in range(n + 1)] if callable(pts) else None
    if q is None:  # ломаная с равным шагом
        d = [0]
        for a, b in zip(pts, pts[1:]): d.append(d[-1] + math.dist(a, b))
        q = []
        for i in range(n + 1):
            s = d[-1] * i / n; k = max(j for j in range(len(d)) if d[j] <= s + 1e-9); k = min(k, len(pts) - 2) if len(pts) > 1 else 0
            if len(pts) == 1: q.append(pts[0]); continue
            f = (s - d[k]) / max(d[k + 1] - d[k], 1e-9); q.append((pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f))
    e = lambda f: f - math.sin(2 * math.pi * f) / (2 * math.pi) * .55 if ease else f
    L[name] = dict(name=name, tool=tool, paint=paint, rgb=rgb, radius=r, variant=variant, angle=angle, mirror=mirror, seed=seed, pts=[(x, y, t0 + (t1 - t0) * e(i / n)) for i, (x, y) in enumerate(q)] if tool not in (BUCKET, PALM) else [(*pts[0], t0)])
def drips(name, xs, y, rgb, t, r=.010, seed=1):
    g = random.Random(seed)
    for i, (x, ln) in enumerate(xs): mark(f'{name}{i}', MARKER, ACRYL, rgb, r * g.uniform(.8, 1.3), [(x, y), (x + g.uniform(-.004, .004), y + ln)], t + g.uniform(0, .5), t + 1.2 + ln * 5, ease=False, seed=i)
EY, EX, ER = -.165, .285, .178
ring = lambda cx, a0, turn: (lambda f: (cx + ER * math.cos(a0 + turn * 2 * math.pi * 1.04 * f), EY + ER * .98 * math.sin(a0 + turn * 2 * math.pi * 1.04 * f)))
mark('glass_r', SPRAY, AERO, PINK, .0235, ring(EX, math.pi, 1), 9.80, 10.72)
mark('glass_r2', SPRAY, AERO, PINK, .0200, ring(EX, math.pi, 1), 9.84, 10.76, seed=21)
mark('glass_b', SPRAY, AERO, PINK, .0235, [(EX - ER, EY - .02), (0, EY - .065), (-EX + ER, EY - .02)], 10.82, 11.05)
mark('glass_l2', SPRAY, AERO, PINK, .0200, ring(-EX, 0, -1), 11.09, 11.89, seed=22)
mark('glass_b2', SPRAY, AERO, PINK, .0200, [(EX - ER, EY - .02), (0, EY - .065), (-EX + ER, EY - .02)], 10.86, 11.07, seed=23)
mark('glass_l', SPRAY, AERO, PINK, .0235, ring(-EX, 0, -1), 11.05, 11.85)
drips('gd', [(EX + .03, .17), (-EX - .05, .22), (EX - .09, .10)], EY + ER, PINK, 11.4)
CROWN = [(-.34, -.50), (-.38, -.82), (-.19, -.66), (-.01, -.94), (.17, -.66), (.37, -.83), (.33, -.50)]
mark('crown', BRUSH, OIL, GOLD, .066, CROWN, 13.30, 14.35); mark('crown2', BRUSH, OIL, 0xf07f14, .050, [(-.345, -.525), (.345, -.525)], 14.45, 14.80, seed=9)
BEARD = lambda f: (-.53 * math.cos(math.pi * f) , .04 + .80 * math.sin(math.pi * f) ** .8)
mark('beard', ROLLER, ACRYL, TEAL, .110, BEARD, 15.05, 16.45)
PALMS = [((-.74, -.30), RED, 16.62, -60, 0), ((.76, -.42), ORANGE, 16.87, 70, 1), ((-.74, .86), GREEN, 17.12, -20, 1), ((.74, .86), WHITE, 17.37, 40, 0)]
for i, (p, c, t, a, m) in enumerate(PALMS): mark(f'palm{i}', PALM, ACRYL, c, .200, [p], t, t, angle=a, mirror=m, seed=i * 5 + 2)
SWP = [(-.95, -1.10), (-.50, -1.02), (-.92, -.80), (-.56, -.62), (-.94, -.42), (-.66, -.10), (-.96, .20), (-.68, .55), (-.90, .85)]
mark('pink', SPRAY, AERO, PINK, .120, SWP, 18.10, 18.78, seed=3); mark('pink2', SPRAY, AERO, PINK, .10, [(x + .03, y + .1) for x, y in SWP], 18.14, 18.82, seed=4)
SWG = [(-x, y) for x, y in SWP]
mark('gold', SPRAY, AERO, GOLD, .120, SWG, 18.80, 19.55, seed=5); mark('gold2', SPRAY, AERO, GOLD, .10, [(x - .03, y + .1) for x, y in SWG], 18.84, 19.6, seed=6)
mark('blue', BUCKET, ACRYL, BLUE, .48, [(.10, -1.16)], 20.98, 20.98, seed=11); drips('bd', [(-.22, .32), (.02, .45), (.30, .38)], -.95, BLUE, 21.0)
if __name__ == '__main__':
    o = []
    for m in L.values(): o.append({**m, 'radius': round(m['radius'] * PXU * 8), 'pts': [(round((x * PXU + OX) * 8), round((y * PXU + OY) * 8), round(t, 4)) for x, y, t in m['pts']]})
    json.dump(o, open(os.path.dirname(os.path.abspath(__file__)) + '/../../build/promo/t/marks.json', 'w')); print(len(o))

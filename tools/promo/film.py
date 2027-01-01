"""Режиссёр: камеры, свет, мимика, предметы. Пишет build/promo/t/scene_{a,b,c}.txt для wallcam и props.json для Blender.
Время ролика в секундах, 30 кадров. Сцены: a лицо и незнакомцы (0-21,1), b тоннель, телефон, слова (21,1-33,7), c финал (33,7-42,8)."""
import json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import marks
B = os.path.dirname(os.path.abspath(__file__)) + '/../../build/promo/'; T = os.path.abspath(B + 't') + '/'; FPS, NP = 30, 84; LEN = 42.8
CUT_B, CUT_C = 21.1333, 33.7; R0 = 5 / (2 * math.pi); HX, HY = 13.1, 1.85      # сердце на стене, метры
def ss(a, b, x): x = min(1, max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x)
def K(t, *k):
    """Ключи (время, значение), между ними плавно"""
    if t <= k[0][0]: return np.asarray(k[0][1], float)
    for (a, u), (b, v) in zip(k, k[1:]):
        if t <= b: return np.asarray(u, float) + (np.asarray(v, float) - np.asarray(u, float)) * ss(a, b, t)
    return np.asarray(k[-1][1], float)
def wob(t, s, a=1.): return a * (math.sin(t * 1.3 + s * 7) * .5 + math.sin(t * 2.17 + s * 3) * .3 + math.sin(t * 3.9 + s) * .12)
V = json.load(open(B + 'voice.json')); env = np.array(V['env']); amp = env[:, 0] / .16; br = env[:, 1]
mouth = np.zeros(len(amp)); last = 0
near = np.array([amp[max(0, i - 4):i + 5].max() for i in range(len(amp))]); dip = np.clip((amp / np.maximum(near, .12) - .22) / .33, 0, 1)   # п, б, м: звук проваливается, рот смыкается
for i, a in enumerate(amp): w = min(1.15, max(0, a - .06) ** .75 * 1.25) * dip[i]; last = last + (w - last) * (.85 if w > last else .68); mouth[i] = last
mouth = np.append(mouth[1:], 0)   # рот на кадр раньше звука
wide = np.convolve(np.clip((br - .5) / 1.2, -.5, 1) * (amp > .1), np.ones(3) / 3, 'same')
def kick(t, *ts, d=.28):
    """Толчок камеры на удар"""
    return sum(math.exp(-(t - a) / d * 4) * math.cos((t - a) * 34) for a in ts if a <= t < a + d * 2)
# ---------- камера ----------
def look(pos, at, roll=0.):
    pos, at = np.array(pos, float), np.array(at, float); f = at - pos; f /= np.linalg.norm(f); u = np.array([0, -1., 0]); r = np.cross(u, f) if np.linalg.norm(np.cross(u, f)) > 1e-6 else np.array([1., 0, 0]); r /= np.linalg.norm(r)
    return pos, r, f
def basis(pos, at, roll=0.):
    f = np.array(at, float) - np.array(pos, float); f /= np.linalg.norm(f); up = np.array([0, -1., 0]); up = up - f * up.dot(f); up /= np.linalg.norm(up); r = np.array([up[1] * f[2] - up[2] * f[1], up[2] * f[0] - up[0] * f[2], up[0] * f[1] - up[1] * f[0]])   # при взгляде на стену вправо = +x
    if abs(f[2]) > .5 and r[0] * -f[2] < 0: r = -r
    c, s = math.cos(roll), math.sin(roll); return r * c + up * s, up * c - r * s, f
class F:
    def __init__(s, t):
        s.t = t; p = s.p = np.zeros(NP); p[0] = t; p[49] = 1; p[50] = .55; p[51] = .035; p[52] = .55; p[55] = 1.08; p[56] = 1; p[61] = 3; p[82] = 1; p[83] = 1; p[25] = .15; p[32] = .01; s.items = []; s.mist = 0
    def cam(s, pos, at, fov=46, ap=.018, roll=0., focus=None, f=None):
        pos = np.array(pos, float); r, u, fw = basis(pos, at, roll) if f is None else f; p = s.p; p[1:4] = pos; p[4:7] = r; p[7:10] = u; p[10:13] = fw; p[13] = math.tan(math.radians(fov / 2)); p[14] = focus or np.linalg.norm(np.array(at, float) - pos); p[15] = ap; s.M = (pos, r, u, fw, p[13]); return s
    def light(s, pos, col, k=1., pos2=(1.6, .6, 1.3), col2=(.35, .5, .9), k2=1., amb=(.12, .14, .18)): p = s.p; p[19:22] = pos; p[22:25] = np.array(col) * k; p[26:29] = pos2; p[29:32] = np.array(col2) * k2; p[32:35] = amb; return s
    def proj(s, q): pos, r, u, f, tn = s.M; d = np.array(q, float) - pos; z = d.dot(f); return (d.dot(r) / z / (tn * 9 / 16) * .5 + .5, .5 - d.dot(u) / z / tn * .5)
    def spray(s, a, b, rgb, r, k=1.):
        i = 62 + s.mist * 7; s.mist += 1; (ax, ay), (bx, by) = s.proj(a), s.proj(b); s.p[i:i + 7] = (k, ax, ay, bx, by, rgb, r)
    def face(s, t, cx=0, cy=0, **e):
        i = min(len(mouth) - 1, int(t * FPS)); d = dict(open=mouth[i], wide=wide[i], smile=0, l=.75, r=.75, gx=0, gy=0, bl=0, br=0, tilt=0, sq=0); d.update(e)
        d['bl'] += mouth[i] * .018; d['br'] += mouth[i] * .018; b = max([0] + [1 - abs(t - a) / .085 for a in BLINK if abs(t - a) < .085]); d['l'] *= 1 - b; d['r'] *= 1 - b
        s.p[35:38] = (1, cx, cy); s.p[38:49] = [d[x] for x in ('open', 'wide', 'smile', 'l', 'r', 'gx', 'gy', 'bl', 'br', 'tilt', 'sq')]; return s
BLINK = [1.98, 4.2, 5.65, 7.4, 8.56, 13.25, 16.62, 16.87, 17.12, 17.37, 19.9, 34.9, 36.4, 37.72, 38.75, 41.1]
COLD, WARM = (1.0, .93, .86), (1.06, .96, .80)
def at_path(name, t):
    """Где сейчас кончик мазка: точка и рисует ли он"""
    q = marks.L[name]['pts']; ts = [p[2] for p in q]; return np.array([np.interp(t, ts, [p[0] for p in q]), np.interp(t, ts, [p[1] for p in q])]), ts[0] <= t <= ts[-1]
# поворот предметов: градусы Эйлера XYZ в осях Blender; мир ролика (x, y вниз, z к зрителю) = Blender (x, z, -y)
def eul(rx, ry, rz):
    a, b, c = (math.radians(v) for v in (rx, ry, rz)); X = np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]]); Y = np.array([[math.cos(b), 0, math.sin(b)], [0, 1, 0], [-math.sin(b), 0, math.cos(b)]]); Z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]]); return Z @ Y @ X
def hold(tip, local, rot, k):
    """Куда поставить предмет, чтобы его точка local оказалась в tip"""
    o = eul(*rot) @ (np.array(local) * k); return [tip[0] - o[0], tip[1] + o[2], tip[2] + o[1]]
NOZ, CAN = (.10, -.52, 7.33), .054
def can(f, target, off, rgb, rot=(12, 8, 205), spray=True, r=.05, k=CAN):
    tip = [target[0] + off[0], target[1] + off[1], off[2]]; f.items.append(dict(kind='spray', pos=hold(tip, NOZ, rot, k), rot=rot, k=k, rgb=rgb))
    if spray: f.spray(tip, (target[0], target[1], 0.), rgb, r)

# ================= a: лицо =================
def scene_a(t):
    f = F(t); sad = ss(5.6, 6.6, t) * (1 - ss(8.3, 8.6, t)); wake = ss(.10, .34, t)
    if t < 5.7:    # знакомство: медленный наезд
        if t < 2.3: f.cam((wob(t, 1, .03) - .05, .12 + wob(t, 2, .02), K(t, (0, 2.72), (2.3, 2.36))), (0, .09, 0), ap=.02)
        elif t < 4.2: f.cam((-.62 + .05 * (t - 2.3), .50, 2.02 - .05 * (t - 2.3)), (-.02, .13, 0), ap=.024, roll=-.05)
        else: f.cam((.04, .04 + wob(t, 2, .02), K(t, (4.2, 2.55), (5.7, 2.30))), (0, .09, 0), ap=.02)
    elif t < 8.45: f.cam((.66 + wob(t, 3, .02), .46, 1.72 - .05 * (t - 5.7)), (.0, .10, 0), ap=.026)
    elif t < 9.66: f.cam((0, .06, K(t, (8.45, 2.25), (8.75, 2.0), (9.66, 1.93))), (0, .07, 0), ap=.022)
    elif t < 13.1: f.cam((.10 + wob(t, 4, .03), .10 + wob(t, 5, .02), K(t, (9.66, 2.72), (12.5, 2.55), (13.1, 2.7))), (0, .05, 0), ap=.014, roll=.02 * math.sin(t * 5) * ss(11.2, 11.6, t))
    elif t < 15.0: k = kick(t, 13.12); f.cam((-.50 + .30 * (t - 13.1) + .02 * k, .52 - .1 * (t - 13.1), 2.86 - .10 * (t - 13.1) + .08 * k), (0, -.10, 0), ap=.016, roll=-.05)
    elif t < 16.55: f.cam((.62 - .28 * (t - 15), .62, 2.95), (0, .14, 0), ap=.016, roll=.05)
    elif t < 18.08: k = kick(t, 16.62, 16.87, 17.12, 17.37, d=.16); f.cam((0, .22, 3.75 - .12 * (t - 16.5) - .10 * max(0, k)), (0, .22, 0), ap=.010, roll=.018 * k)
    elif t < 19.70: k = kick(t, 18.12, 18.82, d=.2); f.cam((wob(t, 6, .05), .14, 3.72 + .08 * k), (.0, .14, 0), ap=.010, roll=K(t, (18.1, -.05), (18.75, -.05), (18.95, .05), (19.7, .05)))
    else: f.cam((.05, .06 + .1 * ss(19.7, 21, t), K(t, (19.7, 3.2), (21.1, 2.9))), (.0, .02, 0), ap=.012)
    w = ss(13.02, 13.16, t); f.light(K(t, (0, (-1.25, -1.35, .62)), (13, (-1.35, -1.25, .80)), (13.15, (-1.7, -1.9, 1.9)), (21, (-1.5, -1.9, 2.0))), np.array(COLD) * (1 - w) + np.array(WARM) * w, (4.1 * ss(-.45, .4, t)) * (1 - w) + 10.5 * w, col2=np.array((.30, .46, .9)) * (1 - w) + np.array((.9, .55, .75)) * w, k2=.8 + .5 * w, amb=np.array((.075, .095, .135)) * (1 - w) + np.array((.27, .28, .31)) * w)
    f.p[55] = .80 + .36 * w; f.p[50] = .85 - .35 * w; tick = ss(10.9, 11.3, t) * (1 - ss(13.15, 13.4, t)); joy = ss(13.1, 13.3, t); scared = ss(9.70, 9.82, t) * (1 - ss(10.9, 11.25, t)); alert = ss(8.55, 8.65, t) * (1 - ss(9.7, 9.8, t))
    gx, gy = K(t, (0, (0, 0)), (2.2, (0, .05)), (2.5, (-.5, .15)), (4.1, (-.5, .15)), (4.3, (.1, 0)), (5.7, (0, .1)), (6.1, (-.3, .8)), (8.3, (-.2, .8)), (8.55, (.2, .1)), (8.7, (1, -.05)), (9.65, (1, 0)))
    if 9.65 < t < 12.1: q, _ = at_path('glass_r' if t < 10.78 else 'glass_l', t); gx, gy = np.clip(q[0] * 1.9, -1, 1), np.clip((q[1] + .165) * 4, -1, 1)
    elif 13.12 < t < 14.95: q, _ = at_path('crown', t); gx, gy = q[0] * 1.6, -1
    elif 14.95 <= t < 16.5: q, _ = at_path('beard', t); gx, gy = q[0] * 1.9, np.clip(q[1] * 1.6, -.2, 1)
    elif 16.5 <= t < 18.05: gx, gy = K(t, (16.55, (-.9, -.1)), (16.75, (-.9, -.1)), (16.85, (.9, -.3)), (17.0, (.9, -.3)), (17.1, (-.7, .9)), (17.25, (-.7, .9)), (17.36, (.7, .9)), (17.8, (0, 0)))
    elif 18.05 <= t < 19.7: gx, gy = K(t, (18.05, (-.3, 0)), (18.15, (-1, -.2)), (18.75, (-1, .2)), (18.86, (1, -.2)), (19.6, (1, .2)))
    elif t >= 19.7: gx, gy = K(t, (19.7, (.9, .8)), (20.3, (.5, .9)), (20.6, (.2, .4)), (20.85, (0, -.3)))
    o = K(t, (0, .0), (.10, .0), (.32, .92), (.7, .66), (2.1, .62), (5.5, .58), (6.2, .50), (8.4, .52), (8.6, .95), (9.68, .85), (9.8, 1.0), (10.8, 1.0), (11.2, .42), (12.95, .30), (13.15, 1.0), (16.5, .92), (18.0, .95), (20.4, .9), (20.7, 1.06))
    sm = -.35 * (1 - ss(8.4, 8.6, t)) - .35 * sad + .15 * alert * 0 - .2 * scared + .85 * tick + .95 * joy * (1 - .8 * ss(20.55, 20.75, t)); oh = ss(20.45, 20.7, t)
    f.face(t, smile=sm, l=o * (1 - .25 * sad), r=o * (1 - .25 * sad), gx=float(gx), gy=float(gy), tilt=-.28 * (1 - ss(5.4, 6, t)) * (1 - 0) * wake + .42 * sad + .25 * tick, bl=.05 * scared + .035 * alert + .035 * joy + .055 * oh, br=.05 * scared + .075 * alert + .035 * joy + .055 * oh, sq=.55 * tick + .22 * joy * (1 - oh) + .25 * sad)
    f.p[38] = max(f.p[38], .35 * tick * (t < 13.1) * (.6 + .4 * math.sin(t * 30)), .40 * joy * (t < 13.4), .75 * oh)
    # предметы
    if 9.35 < t < 12.55:
        q, on = at_path('glass_r' if t < 10.78 else 'glass_b' if t < 11.05 else 'glass_l', t); e = K(t, (9.35, (1.2, .5, .7)), (9.74, (0, 0, 0)), (11.92, (0, 0, 0)), (12.5, (1.3, .7, .8))); can(f, q + e[:2], (.11 + .03 * math.sin(t * 9), .07, .30 + e[2]), marks.PINK, rot=(12 + 5 * math.sin(t * 7), 10 + 6 * math.sin(t * 5), 205), spray=9.78 < t < 11.90, r=.050)
    if 13.05 < t < 15.0:
        q, _ = at_path('crown' if t < 14.4 else 'crown2', t); e = K(t, (13.05, (.5, .9, .6)), (13.28, (0, 0, 0)), (14.35, (0, 0, .0)), (14.40, (0, 0, .07)), (14.46, (0, 0, 0)), (14.82, (0, 0, 0)), (15.05, (.6, 1.0, .5))); rot = (40, 14 + 8 * math.sin(t * 6), 180); f.items.append(dict(kind='brush', pos=hold((q[0] + e[0], q[1] + e[1], .02 + e[2]), (0, 0, 7.55), rot, .088), rot=rot, k=.088, rgb=marks.GOLD if t < 14.42 else 0xf07f14))
    if 14.95 < t < 16.62:
        q, _ = at_path('beard', t); g = ss(15.05, 16.45, t); e = K(t, (14.95, (-.5, .6, .5)), (15.06, (0, 0, 0)), (16.44, (0, 0, 0)), (16.65, (.6, .6, .6))); rot = (34, 78 * math.sin(math.pi * g), 180); f.items.append(dict(kind='roller', pos=hold((q[0] + e[0], q[1] + e[1], .082 * 1.06 + e[2]), (0, 0, 6.7), rot, .098), rot=rot, k=.098, rgb=marks.TEAL, spin=q[0] * 9 + q[1] * 9))
    if 18.05 < t < 19.7:
        for nm, c, sd, a, b in (('pink', marks.PINK, -1, 18.05, 18.80), ('gold', marks.GOLD, 1, 18.74, 19.58)):
            if a - .1 < t < b + .12: q, on = at_path(nm, t); e = K(t, (a - .1, .9), (a + .06, 0), (b, 0), (b + .12, .9)); can(f, (q[0] + sd * e * .6, q[1] + e * .5), (-sd * .26, .16, .55 + e * .3), c, k=.078, rot=(12, sd * 10, 180 - sd * 24), spray=on, r=.16)
    if t > 19.62:
        sw = K(t, (19.6, 0), (20.1, 0), (20.42, -.35), (20.72, 1), (21.1, 1.1)); e = K(t, (19.62, (.9, .9, .3)), (20.0, (0, 0, 0)), (21.1, (0, -.05, 0))); rot = (-92 * float(sw) + 4, 10 - 16 * float(sw), 175); f.items.append(dict(kind='bucket', pos=[.40 - .22 * float(sw) + e[0], 1.06 - .30 * float(sw) + e[1], 1.02 + e[2]], rot=rot, k=.082, rgb=marks.BLUE, splash=max(0., t - 20.52)))
        f.p[53] = np.clip((t - 20.74) / .36, 0, 1) ** 1.25; f.p[54] = 1 if t > 20.74 else 0
    return f

# ================= b: тоннель, телефон, слова =================
X0, X1 = 1.2, HX
def fly(t): return X0 + (X1 - X0) * (.10 * ss(CUT_B, 22.2, t) + .90 * ss(CUT_B - 1.2, 26.7, t) ** 1.0)
_tt = np.linspace(CUT_B, 27, 600); _xx = np.array([fly(v) for v in _tt])
def paint_front(x): return np.interp(np.asarray(x), _xx + 3.9, np.minimum(_tt, 24.6), left=0) - .5 * (np.asarray(x) > 5.1)
TEXTV = [(30.60, 3.0, 2.30), (31.55, 7.0, 2.46), (32.46, 10.55, 2.35)]
def scene_b(t):
    f = F(t); f.p[35] = 0; beat = (t - 13.12) % .5; pulse = math.exp(-beat * 7)
    if t < 30.60:
        u = ss(25.75, 26.95, t); k = (1 / R0) * (1 - u) ** 2.2; f.p[17] = k if k > 1e-3 else 0; f.p[18] = 2.5; x = fly(t); a = math.radians(90 * (1 - ss(25.85, 26.9, t))); look_ = np.array([math.sin(a), .0, -math.cos(a)])
        sway = (1 - u); pos = np.array([x, 2.5 - .24 * ss(26.2, 27.3, t) + .03 * max(0, t - 27) + .17 * sway * math.sin(t * 1.9), K(t, (25.75, R0), (26.95, 4.72), (30.6, 4.25)) + .15 * sway * math.sin(t * 1.35)]); fv = look_ + np.array([0, .07 * sway * math.sin(t * 2.4), .10 * sway * math.sin(t * 1.7)]); r, up, fw = basis(pos, pos + fv)
        if r.dot([math.cos(a), 0, math.sin(a)]) < 0: r = -r
        ro = sway * (.55 * math.sin((t - 21.1) * 1.15) + .25 * math.sin(t * .7)); c, s = math.cos(ro), math.sin(ro); r, up = r * c + up * s, up * c - r * s
        f.cam(pos, pos + fw * 2, fov=K(t, (25.7, 96), (26.9, 46)), ap=.006 if u < .9 else .012, focus=K(t, (25.7, 1.6), (26.95, 4.5)), f=(r, up, fw))
        if u < 1: f.light(pos + fw * (1.35 + .3 * pulse) + np.array([0, -.25, 0]), WARM, .50 * (1 - u) + u ** 3 * 24 + .30 * pulse * (1 - u), pos2=pos - fw * .3 + np.array([0, .3, 0]), col2=(.95, .30, .62) if int((t - 13.12) / .5) % 2 else (.25, .65, 1.0), k2=.30 * (1 - u) + .28 * pulse * (1 - u), amb=(.13 + .16 * u, .135 + .165 * u, .16 + .17 * u)); f.p[57] = .06 * (1 - u) ** 2; f.p[58:61] = np.array((.75, .50, .30)) * (1 + .5 * pulse) * (1 - u)
        if u > .5: L = ss(.5, 1, u); f.light(pos * (1 - L) + np.array([HX - 3.4, -.7, 3.6]) * L, WARM, 8 + 24 * L, pos2=(HX + 3, 2, 3), col2=(.5, .6, 1), k2=2.2 * L, amb=(.29, .30, .33))
        if t < 22.1: f.p[53] = (t - CUT_B) / .85; f.p[54] = 2
        if t >= 26.7: phone(f, t)
        f.p[55] = 1.14
    else:
        i = 2 if t >= TEXTV[2][0] else 1 if t >= TEXTV[1][0] else 0; t0, x, y = TEXTV[i]; k = kick(t, t0 + .03, d=.22); d = t - t0; sg = (-1, 1, -1)[i]; f.cam((x + sg * (.55 - .30 * d), y + .35, 3.55 - .22 * d + .12 * k), (x, y, 0), ap=.014, roll=sg * .05); f.light((x - 2.2, y - 2.4, 2.1), WARM, 13.5, pos2=(x + 2, y + .8, 1.6), col2=(1, .45, .7) if i != 1 else (.35, .6, 1), k2=2.0, amb=(.27, .28, .31)); f.p[55] = 1.14
        if i == 2: # баллончик влетает и замирает перед камерой
            g = K(t, (32.46, 0), (32.72, 1)); q = d * 5; rot = (10 + 8 * math.sin(q * 1.6) , 14 - 26 * (1 - float(g)), -30 + 420 * (1 - float(g)) + 26 * d); c = np.array([x - .02, y + .02 + .6 * (1 - float(g)), 1.25]); f.items.append(dict(kind='spray', pos=hold(c, (0, 0, 3.9), rot, .135), rot=rot, k=.135, rgb=marks.PINK))
    return f
def phone(f, t):
    e = float(K(t, (26.75, 1), (27.25, 0), (30.15, 0), (30.6, .9))); f.items.append(dict(kind='phone', pos=[HX + .05 + 1.1 * e * (1 if t < 29 else -1), 3.08 + 1.5 * e + .012 * math.sin(t * 2), 1.35], rot=[6 + 3 * math.sin(t * 1.3), 0, -8 + 5 * math.sin(t * .9) + 40 * e, ], k=1.5, shot=round((t - 27.5) * FPS)))

# ================= c: финал =================
def scene_c(t):
    f = F(t); w = ss(37.55, 38.35, t); z = K(t, (33.7, 2.25), (34.9, 2.5), (36.9, 4.10), (37.5, 4.10), (38.35, 3.70), (42.8, 3.58)); y = K(t, (33.7, .10), (35, .12), (36.9, .46), (37.5, .46), (38.35, 1.02)); k = kick(t, 40.44, d=.25)
    f.cam((wob(t, 8, .03), y + .05, z + .07 * k), (0, y, 0), ap=.012, roll=.008 * math.sin(t)); f.light((-1.9, -2.0, 2.2), WARM, 12.5, pos2=(1.9, .8, 1.5), col2=(.95, .55, .8), k2=1.5, amb=(.27, .28, .31)); f.p[55] = 1.14; f.p[50] = .5
    gx, gy = K(t, (33.7, (0, 0)), (34.9, (0, 0)), (35.1, (-.8, .1)), (35.5, (-.8, .1)), (35.75, (.8, -.1)), (36.2, (.8, -.1)), (36.45, (0, 0)), (37.7, (0, .1)), (38.1, (0, 1)), (38.75, (0, .3)), (38.95, (-.6, 1)), (39.55, (.6, 1)), (39.68, (-.6, 1)), (40.32, (.6, 1)), (40.42, (0, 1)), (40.65, (0, .1)), (42.8, (0, .05)))
    wr = ss(40.55, 40.8, t); wk = ss(42.42, 42.5, t)
    o = .92 + .12 * wr; f.face(t, smile=1.0 - .75 * wr + .6 * wk, l=o, r=o * (1 - wk), gx=float(gx), gy=float(gy), bl=.03 + .035 * wr, br=.03 + .035 * wr - .05 * wk, tilt=.34 * wr * (1 - wk), sq=.2 * (1 - wr) + .25 * wk); f.p[38] = max(f.p[38] * (.62 if t > 40.6 else 1), .16 * (1 - wr)); return f

SC = dict(a=(scene_a, 0., CUT_B), b=(scene_b, CUT_B, CUT_C), c=(scene_c, CUT_C, LEN))
CAM_CUTS = [2.3, 4.2, 5.7, 8.45, 9.66, 13.1, 15.0, 16.55, 18.08, 19.70, 30.60, 31.55, 32.46]
def main():
    props = {}
    for n, (fn, a, b) in SC.items():
        i0, i1 = round(a * FPS), round(b * FPS); fr = [fn(i / FPS) for i in range(i0, i1)]
        for j, f in enumerate(fr):
            t = (i0 + j) / FPS; f.p[16] = float(j == len(fr) - 1 or any(t < c <= t + 1 / FPS + 1e-6 for c in CAM_CUTS))
            if f.items: pos, r, u, fw, tn = f.M; props[i0 + j] = dict(cam=[list(map(float, v)) for v in (pos, r, u, fw)], tan=float(tn), focus=float(f.p[14]), ap=float(f.p[15]), cut=int(f.p[16]), light=[float(v) for v in f.p[19:25]], amb=[float(v) for v in f.p[32:35]], items=[{k: ([float(x) for x in v] if isinstance(v, (list, tuple, np.ndarray)) else float(v) if isinstance(v, (float, np.floating)) else v) for k, v in it.items()} for it in f.items])
        ml = list(marks.L); lay = dict(a=ml, b=['base', 'heart'] + ['no1b', 'no2b', 'no1', 'no2', 'no3', 'no4'], c=['around', 'frame'] + [x for x in ml if not x.startswith('bd')] + ['title', 'url', 'sub'])[n]; lay = [x for x in lay if os.path.exists(f'{T}{x}.lay')]
        cv = 'canvas 10240 2560 512 0 0\nhigh 5' if n == 'b' else f'canvas {marks.W} {marks.H} {marks.PXU} {-marks.OX / marks.PXU:.6f} {-marks.OY / marks.PXU:.6f}'
        open(f'{T}scene_{n}.txt', 'w').write(f'size 1080 1920\n{cv}\nconcrete {T}concrete.raw\nmacro {T}macro.raw\noverlay {T}ov/{{}}.raw\nfirst {i0}\n' + ''.join(f'layer {T}{x}.lay\n' for x in lay) + 'frames\n' + '\n'.join(' '.join(f'{v:.5f}' if v % 1 else str(int(v)) for v in f.p) for f in fr)); print(n, i0, i1, len(lay), 'слоёв')
    json.dump(props, open(T + 'props.json', 'w')); print('кадров с предметами', len(props))
if __name__ == '__main__': main()

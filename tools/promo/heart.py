"""Сердце с телефона на большой стене: те же точки мазка, что ушли на сервер, время растянуто на съёмку экрана"""
import json, os, subprocess
H = os.path.dirname(os.path.abspath(__file__)); B = os.path.abspath(H + '/../../build/promo') + '/'; d = json.load(open(B + 'phone/stroke.json')); s, q = d['s'], d['q']; n = len(q) // 2
m = dict(name='heart', tool=s['tool'], paint=s['paint'], rgb=s['rgb'], radius=s['radius'], variant=s['variant'] or 0, angle=s['angle'] or 0, mirror=s.get('mirror') or 0, seed=s['seed'], pts=[(q[2 * i], q[2 * i + 1], round(27.56 + 2.2 * i / (n - 1), 4)) for i in range(n)])
json.dump([m], open(B + 't/heart.json', 'w')); subprocess.run(['node', '--no-warnings', H + '/paint.js', B + 't/heart.json', B + 't'], check=True)

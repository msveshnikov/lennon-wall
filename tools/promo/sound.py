"""Звук ролика: реплики по местам, музыка уступает голосу, шорохи из игры. -> build/promo/sound.wav и build/promo/voice.json
(громкость и «яркость» голоса по кадрам: ими двигается рот стены; субтитры с временем)"""
import json, os, subprocess, wave
import numpy as np
R = os.path.dirname(os.path.abspath(__file__)) + '/../../'; B = R + 'build/promo/'
SR, LEN, FPS = 48000, 42.8, 30; N = int(SR * LEN); rng = np.random.default_rng(3)
def load(f, a=0, b=None, tempo=1, ch=1, af=''):
    fl = ','.join(x for x in ([f'atempo={tempo}'] if tempo != 1 else []) + ([af] if af else []))
    c = ['ffmpeg', '-v', 'error', '-ss', str(a)] + (['-t', str(b - a)] if b else []) + ['-i', f] + (['-af', fl] if fl else []) + ['-ac', str(ch), '-ar', str(SR), '-f', 'f32le', '-']
    x = np.frombuffer(subprocess.run(c, capture_output=True, check=True).stdout, np.float32).copy(); return x.reshape(-1, 2) if ch == 2 else x
# когда, реплика, от, до, темп, субтитр
V = [(.25, 1, 0, .64, 1.1, 'Hi.'), (.90, 1, 1.03, 2.62, 1.2, "I'm a wall."),
     (2.35, 2, 0, 2.22, 1.25, "I've got one job."), (4.25, 2, 2.6, 4.34, 1.25, 'Keep people apart.'),
     (5.80, 3, 0, .74, 1.15, "It's…"), (6.50, 3, .9, 2.94, 1.25, 'a lonely job.'),
     (8.60, 4, 0, .44, 1.1, 'Wait.'), (9.05, 4, .98, 1.77, 1.15, "What's that?"),
     (9.95, 5, 0, .34, 1, 'Hey!'), (10.30, 5, .75, 1.6, 1.15, 'Hey-hey-hey!'), (11.05, 5, 1.9, 2.8, 1.1, 'Ohoho…'), (11.92, 5, 3.2, 4.46, 1.15, 'that tickles!'),
     (13.35, 6, 0, 3.26, 1.3, 'Then another stranger came!'), (15.92, 6, 3.42, 4.72, 1.28, 'And another!'), (16.98, 6, 4.95, 6.42, 1.35, 'And another!'),
     (18.10, 7, 0, .88, 1.3, 'Pink!'), (18.80, 7, 1.12, 2.3, 1.3, 'Gold!'), (19.72, 7, 2.6, 4.97, 1.42, 'A whole bucket of blue!'),
     (21.85, 8, 0, 2.52, 1.25, 'Now the whole world'), (23.90, 8, 2.66, 3.66, 1.2, 'paints me.'), (24.78, 8, 4.25, 5.32, 1.25, 'Same wall.'), (25.68, 8, 5.78, 6.96, 1.25, 'Same time.'),
     (26.95, 9, 0, 1.48, 1.2, 'You draw it there…'), (28.28, 9, 2.03, 3.94, 1.25, '…it shows up here.'), (29.88, 9, 4.46, 5.44, 1.2, 'Live.'),
     (30.72, 10, 0, .72, 1.15, 'No app.'), (31.40, 10, 1.22, 2.4, 1.2, 'No sign-up.'), (32.42, 10, 2.98, 4.68, 1.3, 'Just grab a can.'),
     (33.95, 11, 0, 1.77, 1.25, 'Keep people apart?'), (35.42, 11, 2.24, 5.17, 1.3, "I'm terrible at it now."),
     (37.80, 12, .14, 1.07, 1.2, 'Come on.'), (38.58, 12, 1.25, 2.96, 1.25, 'I saved you a spot.'),
     (40.66, 13, 0, .61, 1.1, 'Just…'), (41.25, 13, .87, 2.53, 1.25, 'not on the eyes.')]
say, fx, spoken = np.zeros((N, 2)), np.zeros((N, 2)), np.zeros(N); cap = []; last = 0
def put(buf, at, x, g=1, pan=0):
    i = int(at * SR); x = x[:max(0, N - i)]
    if x.ndim == 1: x = np.stack([x * min(1, 1 - pan), x * min(1, 1 + pan)], 1)
    buf[i:i + len(x)] += x * g
def band(x, lo, hi): f = np.fft.rfft(x); k = np.fft.rfftfreq(len(x), 1 / SR); return np.fft.irfft(f / (1 + (k / hi) ** 6) * (1 - 1 / (1 + (k / max(lo, 1)) ** 6)), len(x))
for at, i, a, b, tempo, text in V:
    x = load(f'{B}src/v-{i}.wav', a, b, tempo); n = len(x); r = np.minimum(1, np.minimum(np.arange(n), np.arange(n)[::-1]) / (.01 * SR)); x *= r
    x *= {7: .19, 11: .178, 13: .15}.get(i, .15) / np.sqrt((x[np.abs(x) > .02] ** 2).mean())
    if at < last - .02: print('наезжает', text, round(last - at, 2))
    last = at + n / SR; cap.append([at, round(last, 2), text, i]); k = int(at * SR); spoken[k:k + n] += x[:N - k]
    y = np.zeros(n + SR // 2); x = band(x, 85, 20000) - band(x, 190, 340) * .22; y[:n] = x + band(x, 85, 180) * .15                      # стена большая: чуть низов и камня вокруг
    for d, g, hz in ((.021, .22, 1500), (.047, .15, 1100), (.083, .10, 800)): z = band(x, 120, hz); q = int(d * SR); y[q:q + n] += z * g
    put(say, at, y)
env = []
for f in range(int(LEN * FPS)):
    w = spoken[int(f * SR / FPS):int((f + 1.6) * SR / FPS)]; s = np.abs(np.fft.rfft(w * np.hanning(len(w)))) ** 2 if len(w) > 99 else np.ones(9); k = np.linspace(0, SR / 2, len(s))
    env.append([round(float(np.sqrt((w ** 2).mean())) if len(w) else 0, 4), round(float((s * k).sum() / max(s.sum(), 1e-9) / 1000), 3)])
json.dump({'fps': FPS, 'len': LEN, 'env': env, 'cap': cap}, open(B + 'voice.json', 'w'), ensure_ascii=False)
# ---------- шорохи ----------
S = lambda n, a=0, b=None: load(f'{R}assets/sfx/src/{n}.mp3', a, b)
t = lambda d: np.arange(int(d * SR)) / SR
def noise(d, lo, hi): x = band(rng.normal(size=int(d * SR)), lo, hi); return x / np.abs(x).max()
def whoosh(d=.5, lo=250, hi=5000, p=.7): x = t(d); return noise(d, lo, hi)[:len(x)] * np.sin(np.pi * (x / d) ** p) ** 2
def boom(f=46): x = t(1.1); return np.sin(2 * np.pi * (f * x + 6 * (1 - np.exp(-x * 14)))) * np.exp(-x * 4.5)
def stone(d=.5): x = t(d); return noise(d, 90, 900) * np.exp(-x * 7) + .5 * noise(d, 1500, 5000) * np.exp(-x * 30)
def fit(x, d, fade=.05): x = np.resize(x, int(d * SR)).copy(); r = np.minimum(1, np.minimum(np.arange(len(x)), np.arange(len(x))[::-1]) / (fade * SR)); return x * r
norm = lambda x: x / (np.abs(x).max() + 1e-9)
def spray(at, d, g=.28, pan=0): put(fx, at, fit(norm(S('spray')), d), g, pan)
put(fx, 0, fit(norm(S('street')), 13.1, .6), .05); put(fx, .02, stone(.7), .5); put(fx, .05, boom(38), .35)
for at in (1.95, 5.55, 8.55): put(fx, at, stone(.22), .12)                                   # веки
put(fx, 7.9, norm(S('shake')), .38, .75)
for at, d, p in ((9.72, .95, .3), (10.9, 1.0, -.3)): spray(at, d, .34, p)
put(fx, 12.55, whoosh(.58, 300, 7000, 2.2), .30); put(fx, 13.12, boom(), .55); put(fx, 13.12, stone(.5), .4)
put(fx, 13.15, fit(norm(S('brush')), 1.7), .5, -.2); put(fx, 15.0, fit(norm(S('roller')), 1.45), .95, .2)
for k, p in enumerate((-.5, .5, -.3, .4)): put(fx, 16.62 + k * .25, norm(S('palm')), .55, p)
spray(18.1, .62, .30, -.4); spray(18.85, .7, .30, .4); put(fx, 20.45, whoosh(.65, 200, 3500), .35); put(fx, 20.98, norm(S('splash')), .8); put(fx, 21.1, boom(40), .6)
for k in range(9): put(fx, 21.5 + k * .5, whoosh(.55, 200, 2600), .12 + .01 * k, (-1) ** k * .7)
put(fx, 25.75, whoosh(1.3, 120, 6000, 1.6), .45); put(fx, 26.95, boom(44), .45)
spray(27.5, 2.2, .20, .1)
for at in (30.62, 31.62, 32.62): put(fx, at, boom(52), .5); put(fx, at, stone(.3), .6); put(fx, at, norm(S('palm')), .75)

bell = lambda f, d=1.1: (lambda x: (np.sin(2 * np.pi * f * x) + .35 * np.sin(2 * np.pi * f * 2.76 * x) * np.exp(-x * 9)) * np.exp(-x * 5))(t(d))
for k, f in enumerate((880, 1108.7, 1318.5)): put(fx, 29.72 + k * .07, bell(f), .16, (k - 1) * .4)
put(fx, 27.5, bell(880), .10); put(fx, 32.75, norm(S('shake'))[:int(.9 * SR)], .25, .3)
put(fx, 33.55, whoosh(.6), .22); spray(39.0, .62, .26, -.2); spray(39.65, .78, .28, .2); put(fx, 36.6, fit(norm(S('chalk')) if os.path.exists(f'{R}assets/sfx/src/chalk.mp3') else stone(.3), .8), .22); put(fx, 41.9, stone(.2), .14)
# ---------- музыка ----------
m = load(B + 'src/m1.mp3', ch=2); c0, c1, w = int(30.12 * SR), int(32.12 * SR), int(.03 * SR); r = np.linspace(0, 1, w)[:, None]   # минус один такт в тихой части
m = np.concatenate([m[:c0], m[c0:c0 + w] * (1 - r) + m[c1:c1 + w] * r, m[c1 + w:]]); m = np.pad(m, ((0, max(0, N - len(m))), (0, 0)))[:N]
e = np.sqrt(np.convolve(spoken ** 2, np.ones(int(.12 * SR)) / int(.12 * SR), 'same')); e = np.minimum(1, e / .05); e = np.convolve(e, np.hanning(int(.25 * SR)) / np.hanning(int(.25 * SR)).sum(), 'same')
deep = .58 + .14 * ((np.arange(N) > 18 * SR) & (np.arange(N) < 21.2 * SR)); deep = np.convolve(deep, np.ones(4800) / 4800, 'same'); mix = m * (.62 * (1 - deep * e))[:, None] + say * 1.25 + fx * .5
mix = np.tanh(mix * 1.15) / 1.02; mix[-int(.25 * SR):] *= np.linspace(1, 0, int(.25 * SR))[:, None]
with wave.open(B + 'sound.wav', 'wb') as o: o.setnchannels(2); o.setsampwidth(2); o.setframerate(SR); o.writeframes((np.clip(mix, -1, 1) * 32767).astype('<i2').tobytes())
for c in cap: print(c)

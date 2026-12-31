"""Звуки: python assets/sfx/make.py (из корня). Исходники src/ -> client/web/sfx/*.mp3.
Петли записаны с запасом по краям (0.15 с повтора), поэтому шва нет при любой набивке mp3: sound.js крутит их от 0.1 с."""
import subprocess, numpy as np, os
from scipy.signal import butter, sosfilt, sosfiltfilt
R = 44100; PAD = int(.15 * R)
#        петля, срез снизу, громкость (rms петли или пик удара), кбит, каналы, выровнять
S = {"spray": (1, 300, -24, 64, 1, 0), "marker": (1, 220, -25, 56, 1, 1), "chalk": (1, 200, -24, 56, 1, 1), "brush": (1, 220, -25, 56, 1, 1), "roller": (1, 160, -25, 56, 1, 1),
     "street": (1, 60, -27, 64, 2, 0), "shake": (0, 200, -3, 64, 1, 0), "splash": (0, 50, -2, 64, 1, 0), "palm": (0, 120, -3, 64, 1, 0), "pick": (0, 60, -4, 64, 1, 0), "lid": (0, 150, -4, 64, 1, 0), "card": (0, 150, -4, 64, 1, 0)}
for n, (loop, hp, lev, br, ch, flat) in S.items():
    x = np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", f"assets/sfx/src/{n}.mp3", "-ac", str(ch), "-ar", str(R), "-f", "f32le", "-"], capture_output=True).stdout, "<f4").reshape(-1, ch).astype(float)
    x = sosfiltfilt(butter(2, hp, "hp", fs=R, output="sos"), x, axis=0)
    if flat:   # ровнее: громкость ходит вместе с движением руки, а не сама по себе
        e = np.sqrt(sosfiltfilt(butter(2, 5, fs=R, output="sos"), (x ** 2).mean(1)).clip(1e-9)); x = x * ((np.median(e) / e.clip(np.median(e) * .15)) ** .8)[:, None]
    if loop:
        f = int(.25 * R); k = np.sqrt(np.linspace(0, 1, f))[:, None]; body = x[f:].copy(); body[-f:] = body[-f:] * k[::-1] + x[:f] * k   # конец перетекает в начало
        body *= 10 ** (lev / 20) / np.sqrt((body ** 2).mean()); body = np.tanh(body / .6) * .6; x = np.concatenate([body[-PAD:], body, body[:PAD]])
    else:
        a = np.abs(x).max(1); i0 = max(np.argmax(a > a.max() * .02) - 200, 0); i1 = len(a) - np.argmax(a[::-1] > a.max() * .004); x = x[i0:i1].copy()
        q = min(len(x) // 4, 2000); x[-q:] *= np.linspace(1, 0, q)[:, None]; x *= 10 ** (lev / 20) / np.abs(x).max()
    o = f"client/web/sfx/{n}.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(R), "-ac", str(ch), "-i", "-", "-b:a", f"{br}k", "-map_metadata", "-1", o], input=x.astype("<f4").tobytes(), check=True)
    print(f"{n:7s} {len(x) / R:6.3f} с  петля {(len(x) - 2 * PAD) / R if loop else 0:7.4f}  {os.path.getsize(o) // 1024} КБ")

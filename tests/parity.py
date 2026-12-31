import sys, numpy as np
from PIL import Image
d = sys.argv[1]; rows = []; bad = False
for ch, name in (("c", "цвет"), ("m", "материал")):
    q = {}
    for w, n in (("server", 256), ("client", 264)):
        t = [np.fromfile(f"{d}/{w}_{k}_{ch}.rgba", np.uint8).reshape(n, n, 4).astype(int) for k in range(4)]
        if w == "client":
            # поля плитки обязаны совпасть с соседом, иначе будут швы
            g = max(abs(t[0][:, 256:264] - t[1][:, 0:8]).max(), abs(t[0][256:264] - t[2][0:8]).max(), abs(t[1][256:264] - t[3][0:8]).max())
            bad |= g > 0; print(f"{name}: поля соседних плиток расходятся на {g}")
            t = [x[4:260, 4:260] for x in t]
        q[w] = np.vstack([np.hstack(t[:2]), np.hstack(t[2:])])
    a, b = q["server"], q["client"]; e = abs(a - b).max(-1); bad |= e.max() > 8 and (e > 8).mean() > 1e-4
    print(f"{name}: среднее {e.mean():.3f}, макс {e.max()}, >8: {(e > 8).sum()} px, >2: {(e > 2).mean()*100:.2f} %  (из 255)")
    f = lambda x: (x[..., :3] + 166 * (1 - x[..., 3:] / 255.)) if ch == "c" else x[..., :3]
    rows.append(np.hstack([f(a), f(b), np.dstack([np.clip(e * 16, 0, 255)] * 3)]))
Image.fromarray(np.vstack(rows).clip(0, 255).astype(np.uint8)).save(f"{d}/parity.png")
sys.exit(int(bad))

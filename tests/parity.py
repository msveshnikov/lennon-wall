import sys, numpy as np
from PIL import Image
d = sys.argv[1]; rows = []
for ch, name in (("c", "цвет"), ("m", "материал")):
    a, b = (np.fromfile(f"{d}/{w}_{ch}.rgba", np.uint8).reshape(256, 256, 4).astype(int) for w in ("server", "client"))
    e = abs(a - b).max(-1)
    print(f"{name}: среднее {e.mean():.3f}, макс {e.max()}, >8: {(e > 8).mean()*100:.2f} %, >2: {(e > 2).mean()*100:.2f} %  (из 255)")
    f = lambda x: (x[..., :3] + 166 * (1 - x[..., 3:] / 255.)) if ch == "c" else x[..., :3]
    rows.append(np.hstack([f(a), f(b), np.dstack([np.clip(e * 16, 0, 255)] * 3)]))
Image.fromarray(np.vstack(rows).clip(0, 255).astype(np.uint8)).resize((1536, 1024), Image.LANCZOS).save(f"{d}/parity.png")

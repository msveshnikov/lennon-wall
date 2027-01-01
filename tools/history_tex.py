#!/usr/bin/env python3
"""Таблицы для history/: tools/history_tex.py <папка>. Бетон по масштабам и крупная карта, штампы без сжатия, числа кистей."""
import json, struct, sys
from pathlib import Path
import numpy as np
from PIL import Image
R = Path(__file__).resolve().parent.parent
out = Path(sys.argv[1]); out.mkdir(parents=True, exist_ok=True)
c = np.asarray(Image.open(R / 'client/assets/concrete.png').convert('RGBA'), np.float32)
b = b''
for _ in range(4):
    c = (c[::2, ::2] + c[1::2, ::2] + c[::2, 1::2] + c[1::2, 1::2]) / 4
    b += np.round(c).astype(np.uint8).tobytes()
m = Image.open(R / 'client/assets/macro.png').convert('RGBA'); assert m.size == (2048, 512)
(out / 'light.bin').write_bytes(b + m.tobytes())
s = Image.open(R / 'client/shared/stamps.png'); assert s.mode == 'L'
(out / 'stamps.raw').write_bytes(s.tobytes())
k = json.loads((R / 'client/shared/brush_config.json').read_text())
(out / 'config.bin').write_bytes(b''.join(struct.pack('<d', k[n]) for n in k['order']))

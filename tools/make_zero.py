"""Нулевой снимок: build/base/0 (плитки 264x264, как их видит клиент) -> build/zero/{x}_{y}.raw, 256x256 цвет и материал подряд.
Дальше tools/make_zero.sh сжимает их. Снимок обязан совпасть с тем, что показывает клиент, поэтому берём именно эти файлы."""
import glob, os, sys, numpy as np
from PIL import Image
O = os.path.expanduser('~/wall/build/'); os.makedirs(O + 'zero', exist_ok=True)
for f in glob.glob(O + 'zero/*'): os.remove(f)
for f in sorted(glob.glob(O + 'base/0/*_c.webp')):
    n = os.path.basename(f)[:-7]; out = b''
    for ch in 'cm':
        a = np.asarray(Image.open(f'{O}base/0/{n}_{ch}.webp').convert('RGBA'))[4:260, 4:260].copy()
        a[..., :3] = np.minimum(a[..., :3], a[..., 3:])  # как client/shaders/blit.gdshader
        out += a.tobytes()
    open(f'{O}zero/{n}.raw', 'wb').write(out)

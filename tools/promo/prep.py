"""Текстуры для wallcam: бетон, крупная карта, полотно стены (premultiplied) -> build/promo/t/"""
import numpy as np, os
from PIL import Image
Image.MAX_IMAGE_PIXELS = None; R = os.path.dirname(os.path.abspath(__file__)) + '/../../'; O = R + 'build/promo/t/'; os.makedirs(O, exist_ok=True)
np.asarray(Image.open(R + 'client/assets/concrete.png').convert('RGBA')).tofile(O + 'concrete.raw'); np.asarray(Image.open(R + 'client/assets/macro.png').convert('RGBA')).tofile(O + 'macro.raw')
c = np.asarray(Image.open(R + 'build/canvas/canvas_c.png')).astype(np.float32); c[..., :3] *= c[..., 3:] / 255; c = (c + .5).astype(np.uint8); m = np.asarray(Image.open(R + 'build/canvas/canvas_m.png')); m = np.dstack([m[..., 2], m[..., 1], m[..., 1] * 0, m[..., 0]])
np.save(O + 'wall_c.npy', c); np.save(O + 'wall_m.npy', m); print(c.shape, m.shape)

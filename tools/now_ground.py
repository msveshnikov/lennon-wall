"""Бетон под картинку «вся стена» для дашборда: server/now_ground.gz, 1280x320 RGB. $P tools/now_ground.py"""
import gzip
from PIL import Image
im = Image.open('client/assets/minimap.png').convert('RGB').resize((1280, 320), Image.LANCZOS)
open('server/now_ground.gz', 'wb').write(gzip.compress(im.tobytes(), 9, mtime=0))

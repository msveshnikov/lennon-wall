"""tests/sheet.py выход.png шаг файлы...: снимки в ряд"""
import sys
from PIL import Image
a=[Image.open(f).convert('RGB') for f in sys.argv[3:]]; k=float(sys.argv[2]); a=[x.resize((int(x.width*k),int(x.height*k))) for x in a]
im=Image.new('RGB',(sum(x.width+4 for x in a),max(x.height for x in a))); x0=0
for x in a: im.paste(x,(x0,0)); x0+=x.width+4
im.save(sys.argv[1])

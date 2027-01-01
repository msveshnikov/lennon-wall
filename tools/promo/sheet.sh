# sheet.sh <сцена> <с> <по> <шаг> <картинка> [доля] [отсчётов] : лист проб
. "$(dirname "$0")/../../build/env.sh"; D="$(cd "$(dirname "$0")/../../build/promo" && pwd)"; O=$S/sheet_$1_$2; rm -rf $O; mkdir -p $O; "$(dirname "$0")"/wallcam/target/release/wallcam $D/t/scene_$1.txt $2 $3 $4 $O ${7:-3} ${6:-.3} > /dev/null
$P - $O $5 <<'P'
import sys,glob
from PIL import Image,ImageDraw
f=sorted(glob.glob(sys.argv[1]+'/*.ppm')); a=[Image.open(x) for x in f]; w,h=a[0].size; n=min(8,len(a)); o=Image.new('RGB',(n*w,-(-len(a)//n)*h))
for i,x in enumerate(a): ImageDraw.Draw(x).text((6,4),f"{int(f[i][-9:-4])/30:.2f}",fill=(255,255,0)); o.paste(x,(i%n*w,i//n*h))
o.save(sys.argv[2]); print(o.size)
P

# few.sh <картинка> <доля> <кадр>... : отдельные кадры рядом
. "$(dirname "$0")/../../build/env.sh"; D="$(cd "$(dirname "$0")/../../build/promo" && pwd)"; O=$S/few; rm -rf $O; mkdir -p $O; png=$1; k=$2; shift 2
for f in "$@"; do s=a; [ $f -ge 634 ] && s=b; [ $f -ge 1011 ] && s=c; "$(dirname "$0")"/wallcam/target/release/wallcam $D/t/scene_$s.txt $f $f 1 $O 4 $k > /dev/null; done
$P -c "
import sys,glob
from PIL import Image
a=[Image.open(x) for x in sorted(glob.glob(sys.argv[1]+'/*.ppm'))]; w,h=a[0].size; o=Image.new('RGB',(w*len(a),h)); [o.paste(x,(i*w,0)) for i,x in enumerate(a)]; o.save(sys.argv[2]); print(o.size)" $O $png

# render.sh <доля> <отсчётов стены> <отсчётов предметов> [доля предметов]: весь ролик. Кадры в build/promo/fr
. "$(dirname "$0")/../../build/env.sh"; H="$(cd "$(dirname "$0")" && pwd)"; D="$(cd "$H/../../build/promo" && pwd)"; set -e; K=$1; W=$2; G=$3; KP=${4:-$1}
B3() { nice blender -b --factory-startup -P $H/things.py -- $H/../../build/props $1 $2 1 $3 $4 >> $D/things.log 2>&1; }
$P $H/film.py; rm -rf $D/t/ov; mkdir -p $D/fr; rm -f $D/fr/* $D/things.log
B3 0 633 $KP $G; B3 634 960 $K $((G * 2 / 3)); B3 961 1283 $KP $G
for s in "a 0 633" "b 634 1010" "c 1011 1283"; do set -- $s; nice $H/wallcam/target/release/wallcam $D/t/scene_$1.txt $2 $3 1 $D/fr $W $K > /dev/null; done
$P $H/final.py "" "" ${CRF:-20}; echo ВСЁ

#!/bin/bash
# Сверка шейдера клиента с эталоном сервера на одних и тех же мазках, полей соседних плиток и пересборки плитки
cd "$(dirname "$0")/.."; mkdir -p build/parity; rm -f build/parity/*.rgba
(cd renderer && ~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown 2>&1 | grep -E "^error|warning: unused|Finished")
node tests/render_server.js build/parity || exit 1
(cd client && godot --headless --import >/dev/null 2>&1; timeout 160 xvfb-run -a -s "-screen 0 1280x720x24" godot --path . --rendering-driver opengl3 --audio-driver Dummy res://tests/parity.tscn -- "$PWD/../build/parity" 2>&1 | grep -E "SHADER|SCRIPT|Parse|shader|at:" | grep -v vsync || true)
$HOME/wall/build/py/bin/python tests/parity.py build/parity; R=$?
for f in build/parity/client_*; do cmp "$f" "${f/client_/rebuilt_}" || R=1; done
[ $R = 0 ] && echo "ИТОГ: совпадает" || echo "ИТОГ: РАСХОЖДЕНИЕ"; exit $R

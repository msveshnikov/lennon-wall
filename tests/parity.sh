#!/bin/bash
# Сверка шейдера клиента с эталоном сервера на одних и тех же мазках
set -e
cd "$(dirname "$0")/.."; mkdir -p build/parity
(cd renderer && ~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown 2>&1 | grep -E "error|warning: unused|Finished")
node tests/render_server.js build/parity
(cd client && godot --headless --import >/dev/null 2>&1; timeout 100 xvfb-run -a -s "-screen 0 1280x720x24" godot --path . --rendering-driver opengl3 res://tests/parity.tscn -- "$PWD/../build/parity" 2>&1 | grep -E "SHADER|SCRIPT|Parse|shader" || true)
~/.venvs/moonrifle/bin/python tests/parity.py build/parity

#!/bin/bash
# Снимки сцены без браузера: tests/view.sh <папка>
cd "$(dirname "$0")/.."; python3 -I tests/serve_base.py 8299 build/base & P=$!
timeout 280 xvfb-run -a -s "-screen 0 1280x720x24" godot --path client --rendering-driver opengl3 --audio-driver Dummy --resolution ${RES:-1280x720} res://tests/${SCENE:-view}.tscn -- "$1" http://127.0.0.1:8299 2>&1 | grep -E "SCRIPT|SHADER|ERROR|error|at:|\[t\]" | head -${N:-30}
kill $P

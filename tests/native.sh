#!/bin/bash
# Игра целиком без браузера, сценарий autotest: tests/native.sh <папка снимков> [ШxВ]
cd "$(dirname "$0")/.."; python3 -I tests/serve_base.py 8299 build & P=$!
timeout 400 xvfb-run -a -s "-screen 0 ${2:-1280x720}x24" godot --path client --rendering-driver opengl3 --audio-driver Dummy --resolution ${2:-1280x720} -- --autotest --base=http://127.0.0.1:8299 --shots="$1" 2>&1 | grep -E "SCRIPT|SHADER|ERROR|Parse|at:|\[t\]" | grep -v vsync | head -40
kill $P

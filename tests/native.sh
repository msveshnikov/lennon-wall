#!/bin/bash
# Игра целиком без браузера, сценарий autotest, со своим сервером: tests/native.sh <папка снимков> [ШxВ]
cd "$(dirname "$0")/.."; . tests/local.sh "$1"
timeout 400 xvfb-run -a -s "-screen 0 ${2:-1280x720}x24" godot --path client --rendering-driver opengl3 --audio-driver Dummy --resolution ${2:-1280x720} -- --autotest --base=http://127.0.0.1:8198/wall --shots="$1" 2>&1 | grep -E "SCRIPT|SHADER|ERROR|WARN|Parse|at:|\[t\]" | grep -v vsync | head -40
stop; cat "$1/server.log"

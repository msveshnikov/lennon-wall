#!/bin/bash
# tests/run_e2e.sh <папка для снимков> <phone|wide> [строка запроса]: сервер, статика и браузер, всё локально
cd "$(dirname "$0")/.."; mkdir -p "$1"
PORT=8197 node server/server.js > "$1/server.log" 2>&1 & A=$!
WALL_PORT=8197 node tests/serve.js 8198 & B=$!
sleep 1.5
timeout 400 node tests/e2e.js "http://127.0.0.1:8198/wall/$3" "$1" "$2"
kill $A $B; cat "$1/server.log"

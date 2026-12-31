#!/bin/bash
# tests/run_e2e.sh <папка для снимков> <phone|low|wide|flow> [строка запроса]: сервер, статика и браузер, всё локально
cd "$(dirname "$0")/.."; mkdir -p "$1"
PORT=8197 node server/server.js > "$1/server.log" 2>&1 & A=$!
WALL_PORT=8197 node tests/serve.js 8198 & B=$!
sleep 1.5
if [ "$2" = flow ] || [ "$2" = scroll ]; then timeout 400 node tests/$2.js "http://127.0.0.1:8198/wall/$3" "$1"
else timeout 400 node tests/e2e.js "http://127.0.0.1:8198/wall/$3" "$1" "$2"; fi
kill $A $B; cat "$1/server.log"

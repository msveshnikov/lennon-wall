#!/bin/bash
# tests/run_e2e.sh <папка для снимков> <phone|low|wide|flow|scroll|two|mod|first|enter|sound|crowd|line> [строка запроса]: сервер, статика и браузер, всё локально
cd "$(dirname "$0")/.."; . tests/local.sh "$1"
case "$2" in flow|scroll|two|mod|first|enter|sound|crowd|line) timeout 1400 node tests/$2.js "http://127.0.0.1:8198/wall/$3" "$1";; *) timeout 400 node tests/e2e.js "http://127.0.0.1:8198/wall/$3" "$1" "$2";; esac; R=$?
stop; cat "$1/server.log"; exit $R

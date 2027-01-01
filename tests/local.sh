# Подключается через «.»: сервер стены на пустой временной базе и раздача клиента. local.sh <папка для журнала>
# Файл kill в этой папке: убить сервер и через 2 секунды поднять снова
mkdir -p "$1"; D=$(mktemp -d); ln -s "$PWD/build/zero" $D/zero; O="$1"; rm -f "$O/kill" "$O/stop"
( while [ ! -f "$O/stop" ]; do
    COUNT_LOCAL=1 DATA=$D PORT=8197 node --no-warnings server/server.js & W=$!
    while [ ! -f "$O/kill" ] && [ ! -f "$O/stop" ] && kill -0 $W 2>/dev/null; do sleep 0.2; done
    if [ -f "$O/kill" ]; then kill -9 $W; rm "$O/kill"; sleep 2; else kill $W; fi; wait $W 2>/dev/null
  done ) > "$O/server.log" 2>&1 & A=$!
export WALL_DATA="$D"
WALL_PORT=8197 node tests/serve.js 8198 & B=$!
stop() { touch "$O/stop"; wait $A; kill $B; wait $B 2>/dev/null; rm -rf "$D" "$O/stop"; }
for i in $(seq 40); do curl -s -o /dev/null http://127.0.0.1:8197/wall/health && break; sleep 0.25; done

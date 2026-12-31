#!/bin/bash
# Стена из копии: tools/restore.sh <wall-N.tar> <новая пустая папка>. Плитки сервер нарисует сам при запуске с DATA=<папка>.
# Чтобы вернуть живую стену: остановить wall-server, старую ~/wall-data переименовать, восстановить на её место, admin.json взять из старой или задать пароль заново, запустить.
set -euo pipefail
[ -f "$1" ]; mkdir -p "$2"; [ -z "$(ls -A "$2")" ] || { echo "папка не пустая"; exit 1; }
tar -xf "$1" -C "$2"; mkdir -p "$2/snap"
node --no-warnings -e '
const { DatabaseSync } = require("node:sqlite"), fs = require("fs"), dir = process.argv[1], db = new DatabaseSync(dir + "/wall.db");
let gone = 0; const drop = db.prepare("DELETE FROM checkpoints WHERE tile = ? AND seq = ?"); db.exec("BEGIN");
for (const c of db.prepare("SELECT tile, seq FROM checkpoints").all()) { const k = c.tile % 2 ** 24; if (!fs.existsSync(`${dir}/snap/${k & 255}_${(k >> 8) & 255}_${c.seq}.z`)) { drop.run(c.tile, c.seq); gone++; } }
db.exec("UPDATE tiles SET a = 0; COMMIT"); // файлов плиток в копии нет: все нарисованные опубликовать заново
console.log("мазков", db.prepare("SELECT count(*) n FROM strokes").get().n, "снимков без файла", gone);' "$2"

#!/bin/bash
# Сборка и выкладка в /var/www/maxims/wall. tools/deploy.sh: только клиент; tools/deploy.sh server: ещё и служба wall-server
# Код службы в ~/wall-server, стена (журнал, снимки, плитки) в ~/wall-data, её выкладка не трогает.
set -euo pipefail
cd "$(dirname "$0")/.."
W=/var/www/maxims/wall; mkdir -p $W/base
[ -f build/base/manifest.json ]
if [ "${1:-}" = server ]; then
  (cd renderer && ~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown)
  (cd encoder && ~/.cargo/bin/cargo build --release)
  mkdir -p ~/wall-server/shared ~/wall-data
  # Начальный рисунок сменить нельзя: на нём стоит весь журнал
  [ -d ~/wall-data/zero ] || cp -r build/zero ~/wall-data/zero
  cp -r server/{server,store,painter,geometry,renderer,admin,desk,visits,backup}.js server/admin server/package.json server/node_modules ~/wall-server/
  cp renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm ~/wall-server/
  cp --remove-destination encoder/target/release/wall-encoder ~/wall-server/
  cp client/shared/{stamps.png,brush_config.json} ~/wall-server/shared/
  if ! cmp -s server/wall-server.service /etc/systemd/system/wall-server.service; then sudo cp server/wall-server.service /etc/systemd/system/ && sudo systemctl daemon-reload; fi
fi
tools/build_web.sh
rsync -a --delete --exclude manifest.json build/base/ $W/base/ && cp build/base/manifest.json $W/base/
[ "${1:-}" = server ] && sudo systemctl restart wall-server
rsync -a --delete build/web/sfx/ $W/sfx/
# Движок большой: сжатый заранее отдаёт nginx (gzip_static), иначе он сжимал бы его заново для каждого пришедшего, секунда процессора
gzip -9 -c build/web/index.wasm > $W/index.wasm.gz.tmp && mv $W/index.wasm.gz.tmp $W/index.wasm.gz
cp build/web/{load.js,sound.js,decode.js,decode.wasm,index.*,cover.jpg} $W/; rm -f $W/index.png

#!/bin/bash
# Сборка и выкладка клиента с начальным рисунком в /var/www/maxims/wall.
# Сервер (служба wall-server, ~/wall-server) на этапе 1 принимает только замеры и остаётся версии этапа 0. Обновить его: tools/deploy.sh server
set -euo pipefail
cd "$(dirname "$0")/.."
W=/var/www/maxims/wall; mkdir -p $W/base
tools/build_web.sh
[ -f build/base/manifest.json ]
rsync -a --delete --exclude manifest.json build/base/ $W/base/ && cp build/base/manifest.json $W/base/
cp build/web/index.* $W/
if [ "${1:-}" = server ]; then
  (cd renderer && ~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown)
  mkdir -p ~/wall-server/shared
  cp -r server/{server,worker,renderer}.js server/package.json server/node_modules ~/wall-server/
  cp renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm ~/wall-server/
  cp client/shared/{stamps.png,brush_config.json} ~/wall-server/shared/
  sudo systemctl restart wall-server
fi

#!/bin/bash
# Сборка и выкладка: клиент в /var/www/maxims/wall, сервер в ~/wall-server (служба wall-server)
set -euo pipefail
cd "$(dirname "$0")/.."
(cd renderer && ~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown)
mkdir -p build/web ~/wall-server/shared /var/www/maxims/wall
godot --headless --path client --import >/dev/null 2>&1 || true
godot --headless --path client --export-release Web ../build/web/index.html 2>&1 | grep -E "ERROR" && exit 1
cp -r server/{server,worker,renderer}.js server/package.json server/node_modules ~/wall-server/
cp renderer/target/wasm32-unknown-unknown/release/wall_renderer.wasm ~/wall-server/
cp client/shared/{stamps.png,brush_config.json} ~/wall-server/shared/
cp build/web/index.* /var/www/maxims/wall/
sudo systemctl restart wall-server

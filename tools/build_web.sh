#!/bin/bash
# Сборка клиента в build/web
cd "$(dirname "$0")/.."; mkdir -p build/web
godot --headless --path client --import >/dev/null 2>&1
godot --headless --path client --export-release Web ../build/web/index.html 2>&1 | grep -E "ERROR|Parse" && exit 1
ls -la build/web | awk '{print $5,$9}' | grep -E "pck|wasm"

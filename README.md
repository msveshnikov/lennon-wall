# Стена Леннона
Общая стена для граффити в вебе. Диздок: `docs/Wall_GDD.md`. Сделан **этап 0**: одна плитка, баллончик и кисть, рисуют клиент и сервер.
Адрес: https://maxims.top/wall/

- `client/` Godot 4.8, Compatibility, веб без потоков
- `renderer/` эталон на Rust → WASM (`~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown`)
- `server/` Node: WebSocket + плитки WebP. На этапе 0 у каждого подключения своя плитка в памяти, ничего не хранится
- `tests/parity.sh` сверка шейдера с эталоном; `tests/run_e2e.sh` проверка в браузере
- `tools/deploy.sh` сборка и выкладка; `tools/make_textures.py` текстуры

Замеры с устройств (кадры, отличие слоёв): `journalctl -u wall-server -o cat | grep client`

# Стена Леннона
Общая стена для граффити в вебе. Диздок: `docs/Wall_GDD.md`. Адрес: https://maxims.top/wall/

Сделаны **этап 0** (сверка клиента и сервера) и **этап 1** (вся стена для одного: рисунок, камера, 8 инструментов, трафареты, черновой интерфейс).
На этапе 1 рисование целиком в браузере: после перезагрузки страницы краска пропадает, другие её не видят. Это задача этапа 2.

## Где что
- `client/` Godot 4.8, Compatibility, веб без потоков
  - `scripts/main.gd` ввод и инструменты, `ui.gd` интерфейс, `wall_view.gd` улица и камера, `stencil_card.gd` трафарет
  - `scripts/wall_canvas.gd` плитки: загрузка, живые плитки, мелкие уровни, отмена, вытеснение; `tile_surface.gd` одна живая плитка
  - `scripts/stroke_path.gd` + `shaders/dab.gdshader` формула мазка, пара к `renderer/src/lib.rs` (см. `BRUSH_SPEC.md`)
- `renderer/` эталон на Rust → WASM (`~/.cargo/bin/cargo build --release --target wasm32-unknown-unknown`)
- `server/` Node. Код рассчитан на одну плитку этапа 0, для этапа 2 переписать под стену. Сейчас служба принимает только замеры
- `assets/source_photos/` фотографии с прохожими, не в git и не публиковать

## Начальный рисунок
`tools/align_a.py`, `rectify.py` → `make_canvas.py` (полотно 10240×2560 из фото) → `cut_tiles.py` (плитки 264×264, `build/base`, меняя рисунок, поднять `v` в манифесте).
Текстуры: `make_textures.py` (брызги, щетина), `make_textures2.py` (остальное; нужны PNG трафаретов: `assets/svg/stencils.py build/sten`, потом `tools/raster.js`). Предметы: `assets/svg/icons.py client/assets/ui`.

## Проверки
- `tests/parity.sh` шейдер против эталона, поля плиток, пересборка
- `SCENE=keep tests/view.sh <папка>` краска не теряется при вытеснении и запекании; `tests/view.sh <папка>` снимки улицы
- `tests/native.sh <папка> [ШxВ]` весь сценарий без браузера; `tests/run_e2e.sh <папка> phone|low|wide|flow '?noscale'` браузер с касаниями
- На сайте: `?autotest=1` сам рисует всем подряд, `?noscale` не снижает чёткость на слабой видеокарте
- Выкладка: `tools/deploy.sh`. Замеры с устройств: `journalctl -u wall-server -o cat | grep '"stage":1'`

## Ловушки
- `HTTPRequest.accept_gzip = false`: в вебе ответ уже распакован браузером
- Неосвещаемый материал в Compatibility выводится без перевода в sRGB, переводим в шейдере сами
- WebP с прозрачностью: `exact=True` и `min(rgb, a)`, иначе светлая кайма по краям краски
- MultiMesh без `use_colors` даёт чёрный цвет

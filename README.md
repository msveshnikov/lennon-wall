<div align="center">

<img src="assets/cover.jpg" alt="The Lennon Wall in Prague, covered with graffiti, in a street with plane trees" width="100%">

# 🎨 Lennon Wall · Стена Леннона

**One graffiti wall. The whole world paints it, live.**

Grab a spray can, draw on the same 20-metre wall as everybody else, and come back tomorrow: your paint is still there.

[![Play in browser](https://img.shields.io/badge/▶_paint-in_browser-ff2d86?style=for-the-badge)](https://maxims.top/wall/)
[![Trailer](https://img.shields.io/badge/▶_trailer-YouTube-ff0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/shorts/5T712Rr1pj8)
[![Timelapse](https://img.shields.io/badge/▶_timelapse-every_stroke-ffd21f?style=for-the-badge)](https://maxims.top/wall/history/)
![Godot 4.8](https://img.shields.io/badge/Godot-4.8-478cbf?style=for-the-badge&logo=godotengine&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-WASM-dea584?style=for-the-badge&logo=rust&logoColor=black)
![No sign-up](https://img.shields.io/badge/free-no%20app%2C%20no%20sign--up-6c5ce7?style=for-the-badge)

</div>

## What you can do

- Eight tools: spray can, marker, chalk, brush, roller, roller on a pole, bucket of paint and your own palm
- Cardboard stencils: heart, dove, peace sign, star, flower, guitar, hand
- Real paint: layers, gloss, relief and drips in the light of the street
- See other people's strokes appear while they paint
- Works on phones and computers, in English and Russian

## How it works

- **The client** is Godot 4.8 for the web. Strokes are drawn by a shader.
- **The server** is Node. It draws every stroke again with a reference renderer in Rust (WebAssembly) that follows the same formula as the shader, so everybody sees the same wall.
- **The journal** of strokes in SQLite is the source of truth: the wall can be rebuilt from it, and all the work of one vandal can be rolled back without touching the strokes of others.
- **The wall** is 10240 × 2560 px, cut into tiles with seven levels of detail. The server writes them as WebP, nginx serves them.
- **Load:** 100 people painting and 500 watching on one 4-core server; 95% of other people's strokes arrive within about 90 ms.

| Folder | What is inside |
|---|---|
| `client/` | Godot project, page loader, sound |
| `renderer/` | Reference brush renderer, Rust → WASM |
| `encoder/`, `decoder/` | WebP tiles: writing on the server, reading in the browser |
| `server/` | Network, journal, painter thread, moderator page |
| `assets/` | Blender scripts for the tools and the trees, icons, sound sources |
| `tests/` | Parity, multiplayer, rollback, load and browser tests |
| `tools/` | Build, deploy, textures, promo film |

The initial painting was made from the author's own photos of the real wall in Prague. The raw photos show passers-by, so they are not in the repository, and neither are the finished base tiles built from them: a fresh clone needs its own starting picture (`tools/make_canvas.py`, `tools/cut_tiles.py`).

Developer notes, in Russian: [docs/DEV.md](docs/DEV.md), the brush formula: [BRUSH_SPEC.md](BRUSH_SPEC.md), the design document: [docs/Wall_GDD.md](docs/Wall_GDD.md).

## The talking wall

The 43-second [promo film](https://www.youtube.com/shorts/5T712Rr1pj8), where the wall speaks for itself, is made by code too: a small Rust renderer for the wall, Blender for the tools, and the real game on the phone screen. See [tools/promo](tools/promo/README.md).

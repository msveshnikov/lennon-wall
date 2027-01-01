# Ролик «Hi. I'm a wall.»

Вертикальный, 1080×1920, 42,8 с, по-английски. Всё считается на сервере, результат в `build/promo/lennon-wall.mp4`.

1. `keys.sh`, `gemini.mjs voice | music | ask`: голос (gemini TTS, Algenib) и музыка (Lyria) в `build/promo/src`, разбор готового ролика.
2. `sound.py`: реплики по местам, шорохи, музыка → `sound.wav`, `voice.json` (мимика и подписи).
3. `prep.py`, `marks.py`, `paint.js`, `layers.py`: бетон, мазки движком игры, старая роспись, надписи → слои `t/*.lay`.
4. `phone.js`, `touch.py`, `heart.py`: снимки настоящей игры для экрана телефона и то же сердце на стене.
5. `film.py`: режиссёр (камеры, свет, мимика, предметы). `things.py`: предметы в Blender. `wallcam/`: свой рендер стены (Rust).
6. `render.sh 1 7 16 .667`: весь ролик, около двух часов; черновик `render.sh .334 2 4`, 10 минут. `sheet.sh`, `few.sh`: пробы отдельных кадров. `final.py`: подписи и сборка.

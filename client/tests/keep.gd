extends Node
# Краска не теряется: вытеснение из видеопамяти и возврат, запекание старых мазков, отмена после запекания
var cv := WallCanvas.new()
var bad := 0

func _ready() -> void:
	StrokePath.cfg = JSON.parse_string(FileAccess.get_file_as_string("res://shared/brush_config.json"))
	add_child(cv)
	cv.start(OS.get_cmdline_user_args()[1])
	while not cv.started():
		await get_tree().process_frame
	cv.max_live = 12
	look(Vector2(2, 2))
	await steps(20)
	for i in 6:
		await line(Vector2(600, 600), 40)
	await steps(60)
	var a := snap(2, 2)
	var top := await far()
	# Уходим далеко и рисуем там больше 20 действий: первые мазки уже не отменить, их плитки можно вытеснить
	look(Vector2(30, 6))
	for i in 24:
		await line(Vector2(7800 + i * 20, 1700), 3)
	await steps(400)
	var t: WallCanvas.Tile = cv.tile(0, 2, 2)
	check("плитка ушла из видеопамяти", t.surf == null and not t.packed.is_empty())
	print("[t] живых ", cv.live_count())
	look(Vector2(2, 2))
	await steps(60)
	check("вернулась та же картинка", t.c != null and t.c.get_image().get_data() == a)
	await line(Vector2(600, 600), 2)
	await steps(10)
	check("по ней снова рисуют", snap(2, 2) != a)
	cv.undo()
	await steps(10)
	check("отмена вернула прежнее", snap(2, 2) == a)
	check("издалека краска на месте", top.size() > 0 and diff(top, await far()) <= 3)
	# Запекание: много отпечатков в одной плитке
	look(Vector2(10, 5))
	for i in 24:
		await line(Vector2(2700, 1400), 30)
	await steps(30)
	var b: WallCanvas.Tile = cv.tile(0, 10, 5)
	check("старое запечено, мазков осталось %d" % b.strokes.size(), b.ck != null and b.strokes.size() <= 21)
	var c := snap(10, 5)
	await line(Vector2(2700, 1400), 5)
	cv.undo()
	await steps(10)
	check("отмена после запекания точна", snap(10, 5) == c)
	print("[t] ИТОГ: ", "ОШИБОК %d" % bad if bad else "всё на месте")
	get_tree().quit()

func check(n: String, ok: bool) -> void:
	bad += int(not ok)
	print("[t] ", "да   " if ok else "НЕТ  ", n)

func look(tile: Vector2) -> void:
	cv.set_view(Rect2(tile * 256.0, Vector2(500, 500)), 0)

func far() -> PackedByteArray:
	cv.set_view(Rect2(0, 0, 900, 900), 2)
	await steps(60)
	return snap_lod(2, 0, 0)

func steps(n: int) -> void:
	for i in n:
		cv.update()
		await RenderingServer.frame_post_draw

func line(at: Vector2, n: int) -> void:
	var p := StrokePath.new()
	p.tool = randi() % 5
	p.paint = 1
	p.r = 32 if p.tool == 4 else 12
	p.color = Color(randf(), randf(), randf())
	p.rng_seed = randi()
	var s := cv.begin(p)
	for i in n:
		var d := PackedFloat32Array()
		p.point(at.x + sin(i * 0.9) * 90, at.y + cos(i * 0.7) * 90, d)
		cv.paint(s, d)
		if i % 5 == 0:
			await steps(1)
	var e := PackedFloat32Array()
	p.end(e)
	cv.paint(s, e)
	cv.finish(s)
	await steps(1)

func snap(x: int, y: int) -> PackedByteArray:
	return snap_lod(0, x, y)

func snap_lod(l: int, x: int, y: int) -> PackedByteArray:
	var t := cv.tile(l, x, y)
	var im := (t.surf.tex(0) if t.surf else t.c).get_image()
	im.convert(Image.FORMAT_RGBA8)
	return im.get_data()

func diff(p: PackedByteArray, q: PackedByteArray) -> int:
	var m := 0
	for i in p.size():
		m = maxi(m, absi(p[i] - q[i]))
	return m

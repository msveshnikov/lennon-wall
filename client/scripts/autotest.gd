extends Node
## ?autotest=1: сам рисует всеми инструментами и двигает стену. Нужен для проверки сборки и замеров
var main: Node
var running := true
var cpu := PackedFloat32Array()

func _process(_dt: float) -> void:
	if running:
		cpu.append(main.cpu_ms)

func _ready() -> void:
	while not main.canvas.started() or not main.canvas.settled():
		await get_tree().process_frame
	await get_tree().create_timer(1.0).timeout
	_run()

func _line(a: Vector2, b: Vector2, sec: float, wave := 0.0) -> void:
	# точки в метрах стены от левого верхнего угла
	var t := 0.0
	while t < 1.0:
		var m := a.lerp(b, t) + Vector2(0, sin(t * TAU * 2.0) * wave)
		var p: Vector2 = main.view.to_screen(m * WallView.PXM)
		if t == 0.0:
			main.press_age = 0.0
			main._press(p)
		else:
			main._drag(p, main.pointer)
		await get_tree().process_frame
		t += get_process_delta_time() / sec
	main._release(main.view.to_screen(b * WallView.PXM))
	for i in 25:
		await get_tree().process_frame

func _tool(i: int, c: String, size := -1.0) -> void:
	main._select_tool(i)
	main.ui._set_color(Color(c))
	if size >= 0.0:
		main.ui.set_size_value(size)

func _run() -> void:
	var v: WallView = main.view
	v.ppm = clampf(330.0, v.ppm_min, v.ppm_max)
	v.look_at_x(Vector2(16.3, 2.6))
	await get_tree().create_timer(1.2).timeout
	var x := 15.95
	await _tool(4, "18a6c4", 0.3)
	await _line(Vector2(x, 1.75), Vector2(x + 0.75, 1.80), 0.7)
	await _tool(3, "f2c51d", 0.4)
	await _line(Vector2(x, 2.05), Vector2(x + 0.75, 2.05), 0.9, 0.05)
	main._on_option("oil", 1)
	await _tool(3, "d8232f", 0.2)
	await _line(Vector2(x, 2.25), Vector2(x + 0.75, 2.2), 0.9, 0.04)
	await _tool(0, "e0379a", 0.25)
	await _line(Vector2(x, 2.45), Vector2(x + 0.75, 2.45), 1.0, 0.05)
	main._on_option("nozzle", 1)
	await _tool(0, "17141f", 0.3)
	await _line(Vector2(x, 2.6), Vector2(x + 0.75, 2.6), 1.0, 0.04)
	await _tool(1, "17141f", 0.4)
	await _line(Vector2(x, 2.72), Vector2(x + 0.75, 2.72), 0.8, 0.03)
	await _tool(2, "ffffff", 0.5)
	await _line(Vector2(x, 1.75), Vector2(x + 0.75, 1.80), 0.8, 0.03)
	await _tool(2, "d8232f", 0.7)
	await _line(Vector2(x, 2.85), Vector2(x + 0.75, 2.87), 0.8, 0.03)
	await _tool(7, "1b3f9e")
	await _line(Vector2(x + 0.15, 3.1), Vector2(x + 0.16, 3.1), 0.2)
	main.hand_angle = 0.3
	main._on_option("child", 1)
	await _line(Vector2(x + 0.4, 3.12), Vector2(x + 0.41, 3.12), 0.2)
	main.card.put(1, Vector2(x + 0.62, 3.1) * WallView.PXM, 190.0)
	main._on_option("pin", 0)
	await _tool(0, "d8232f", 0.8)
	await _line(Vector2(x + 0.5, 3.02), Vector2(x + 0.75, 3.15), 0.8, 0.05)
	await get_tree().create_timer(0.6).timeout
	_shot("card")
	await get_tree().create_timer(2.5).timeout
	main._on_option("off", 0)
	await _tool(6, "2fae4a", 0.3)
	await _line(Vector2(x + 0.35, 3.75), Vector2(x + 0.36, 3.75), 0.3)
	await get_tree().create_timer(4.0).timeout
	_shot("tools")
	await get_tree().create_timer(2.5).timeout
	v.zoom_at(v.screen * 0.5, 0.0001)
	await get_tree().create_timer(1.0).timeout
	await _tool(5, "f79a1c", 0.8)
	await _line(Vector2(14.9, 1.2), Vector2(18.2, 4.0), 1.2, 0.5)
	await get_tree().create_timer(1.5).timeout
	_shot("far")
	await get_tree().create_timer(2.5).timeout
	main.undo()
	await get_tree().create_timer(1.0).timeout
	_shot("undone")
	await get_tree().create_timer(2.5).timeout
	v.ppm = v.ppm_max
	v.look_at_x(Vector2(x + 0.5, WallView.WALL.y - 2.2))
	await get_tree().create_timer(2.5).timeout
	_shot("near")
	await get_tree().create_timer(2.5).timeout
	running = false
	cpu.sort()
	print("[t] скрипты, мс: половина кадров до %.1f, 95 %% до %.1f, худший %.1f" % [cpu[cpu.size() / 2], cpu[int(cpu.size() * 0.95)], cpu[-1]])
	print("[t] done live=", main.canvas.live_count(), " failed=", main.canvas.failed)
	if not OS.has_feature("web"):
		get_tree().quit()

func _shot(n: String) -> void:
	print("[t] ", n)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shots="):
			get_viewport().get_texture().get_image().save_png(a.trim_prefix("--shots=") + "/m_" + n + ".png")

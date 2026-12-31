extends Control
## Этап 0: одна плитка, баллончик и кисть. Клиент рисует сразу, сервер рисует эталон,
## раз в несколько секунд плитка клиента плавно заменяется плиткой сервера.

const CHUNK_SEC := 0.05
const HOLD_SEC := 0.033
const FADE_SEC := 0.25
const COLORS := ["17141f", "ffffff", "d8232f", "f0641e", "f2c51d", "2fae4a", "0f6b4f", "18a6c4", "1b4fae", "6a3aa8", "e0379a", "7a4a2a"]
const TOOLS := [[0, 0], [1, 1], [1, 2]]  # инструмент, краска
const TXT := {
	"ru": {"spray": "Баллончик", "acryl": "Кисть, акрил", "oil": "Кисть, масло", "clear": "Очистить", "cmp": "Сравнить",
		"test": "Тест", "size": "Размер", "off": "нет связи", "phone": "СЛОЙ БРАУЗЕРА", "server": "СЛОЙ СЕРВЕРА", "diff": "отличие",
		"nocmp": "Сначала порисуй и подожди пару секунд", "fps": "к/с", "worst": "худший кадр", "ms": "мс", "tile": "плитка"},
	"en": {"spray": "Spray can", "acryl": "Brush, acrylic", "oil": "Brush, oil", "clear": "Clear", "cmp": "Compare",
		"test": "Test", "size": "Size", "off": "offline", "phone": "BROWSER LAYER", "server": "SERVER LAYER", "diff": "difference",
		"nocmp": "Paint something and wait a couple of seconds", "fps": "fps", "worst": "worst frame", "ms": "ms", "tile": "tile"},
}

var tr_: Dictionary
var net := WallNet.new()
var surf: Array[TileSurface] = []
var front := 0
var fade := 0.0
var fading := false
var fade_quiet := false       # во время замены никто не рисовал, слои можно сравнить
var compare_ok := false       # прошлый слой ещё годится для кнопки «Сравнить»
var blink := 0.0

var pending: Array[Dictionary] = []   # порции, которых ещё нет в плитке сервера
var incoming: Dictionary = {}
var stroke: StrokePath
var stroke_id := 0
var chunk_no := 0
var chunk_t := 0.0
var hold_t := 0.0
var points := PackedInt32Array()
var fresh := PackedFloat32Array()
var fresh_shown := 0                   # сколько чисел из fresh уже на экране
var last_pt := Vector2i.ZERO
var last_us := 0

var tool_i := 0
var color := Color("d8232f")
var radius := 16.0

var frames := PackedFloat32Array()
var last_diff := -1.0
var last_worst := 0.0
var last_fps := 0.0
var version := 0
var test_t := -1.0
var test_stroke := -1
var test_wait := false                # тест кончился, ждём плитку со всеми его мазками

var wall := ColorRect.new()
var mat := ShaderMaterial.new()
var tile_rect := Rect2()
var panel := PanelContainer.new()
var tools_box := GridContainer.new()
var colors_box := GridContainer.new()
var actions_box := HBoxContainer.new()
var col := VBoxContainer.new()
var slider := VSlider.new()
var info := Label.new()
var big := Label.new()
var ring := Control.new()
var tool_btns: Array[Button] = []
var color_btns: Array[Button] = []

func _ready() -> void:
	StrokePath.cfg = JSON.parse_string(FileAccess.get_file_as_string("res://shared/brush_config.json"))
	tr_ = TXT["ru" if OS.get_locale_language() in ["ru", "uk", "be", "kk"] else "en"]
	Input.use_accumulated_input = false
	for i in 2:
		var s := TileSurface.new()
		add_child(s)
		surf.append(s)
	mat.shader = preload("res://shaders/wall.gdshader")
	mat.set_shader_parameter("concrete", preload("res://assets/concrete.png"))
	mat.set_shader_parameter("aero_gloss", float(StrokePath.cfg.aero_gloss))
	_bind_layers()
	wall.material = mat
	wall.gui_input.connect(_on_wall_input)
	add_child(wall)
	_build_ui()
	net.welcomed.connect(_on_welcome)
	net.acked.connect(_on_ack)
	net.tile_ready.connect(func(v, c, m): incoming = {"v": v, "c": c, "m": m})
	net.rejected.connect(func(r): big.text = r)
	net.state_changed.connect(func(_o): _show_info())
	add_child(net)
	get_viewport().size_changed.connect(_layout)
	_layout()
	_select_tool(0)
	_select_color(2)
	if "--autotest" in OS.get_cmdline_user_args() or (OS.has_feature("web") and str(JavaScriptBridge.eval("location.search", true)).contains("autotest")):
		get_tree().create_timer(3.0).timeout.connect(_start_test)

func _bind_layers() -> void:
	for i in 2:
		var s := surf[(front + i) & 1]
		mat.set_shader_parameter("color_" + "ab"[i], s.views[0].get_texture())
		mat.set_shader_parameter("mat_" + "ab"[i], s.views[1].get_texture())
	mat.set_shader_parameter("fade", 0.0)

# ---------- рисование ----------

func _to_tile(p: Vector2) -> Vector2i:
	return Vector2i(((p - tile_rect.position) / tile_rect.size.x * 256.0 * 8.0).round())

func _on_wall_input(e: InputEvent) -> void:
	if test_t >= 0.0:
		return
	if e is InputEventMouseButton:
		if e.button_index == MOUSE_BUTTON_LEFT:
			if e.pressed:
				_begin(_to_tile(e.position))
			else:
				if stroke and _to_tile(e.position) != last_pt:
					_add_point(_to_tile(e.position))
				_end()
		elif e.pressed and e.button_index == MOUSE_BUTTON_WHEEL_UP:
			slider.value += 1.0
		elif e.pressed and e.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			slider.value -= 1.0
	elif e is InputEventMouseMotion:
		ring.position = e.position
		# Мыши на 1000 Гц прореживаем: чаще 250 точек в секунду не нужно, на сервере предел 400
		if stroke and Time.get_ticks_usec() - last_us >= 4000:
			var p := _to_tile(e.position)
			if p != last_pt:
				last_us = Time.get_ticks_usec()
				_add_point(p)

func _begin(p: Vector2i) -> void:
	test_wait = false
	if stroke:
		_end()
	big.text = ""
	blink = 0.0
	stroke = StrokePath.new()
	stroke.tool = TOOLS[tool_i][0]
	stroke.paint = TOOLS[tool_i][1]
	stroke.color = color
	stroke.r = roundf(radius * 8.0) / 8.0
	stroke.rng_seed = randi() & 0x7fffffff
	stroke_id = (stroke_id + 1) & 0xffff
	chunk_no = 0
	chunk_t = 0.0
	frames.clear()
	net.stroke_begin(stroke_id, stroke)
	_add_point(p)

func _add_point(p: Vector2i) -> void:
	last_pt = p
	hold_t = 0.0
	points.append(p.x)
	points.append(p.y)
	stroke.point(p.x / 8.0, p.y / 8.0, fresh)
	if points.size() >= 128:
		_flush_chunk()

func _flush_chunk() -> void:
	chunk_t = 0.0
	if points.is_empty():
		return
	net.chunk(stroke_id, chunk_no, points)
	points = PackedInt32Array()
	_commit()

## Новые отпечатки: на экран и в список ещё не подтверждённых
func _commit() -> void:
	pending.append({"s": stroke_id, "n": chunk_no, "seq": -1, "d": fresh, "shown": fresh_shown})
	fresh = PackedFloat32Array()
	fresh_shown = 0
	chunk_no += 1

func _end() -> void:
	if not stroke:
		return
	_flush_chunk()
	stroke.end(fresh)
	net.stroke_end(stroke_id, chunk_no)
	_commit()
	stroke = null
	_report_frames()

func _on_ack(s: int, n: int, seq: int) -> void:
	for p in pending:
		if p.s == s and p.n == n:
			p.seq = seq
			return

func _on_welcome() -> void:
	# Новое подключение — новая чистая плитка на сервере
	pending.clear()
	incoming = {}
	fresh = PackedFloat32Array()
	fresh_shown = 0
	points = PackedInt32Array()
	stroke = null
	test_t = -1.0
	test_wait = false
	fading = false
	compare_ok = false
	version = 0
	for s in surf:
		s.clear()
	mat.set_shader_parameter("fade", 0.0)
	net.report({"t": "device", "gpu": RenderingServer.get_video_adapter_name(), "os": OS.get_name(), "px": [size.x, size.y],
		"scale": get_window().content_scale_factor, "touch": DisplayServer.is_touchscreen_available(),
		"os2": "android" if OS.has_feature("web_android") else ("ios" if OS.has_feature("web_ios") else "pc")})

func _process(dt: float) -> void:
	if test_t >= 0.0:
		_run_test(dt)
	if stroke:
		frames.append(dt)
		chunk_t += dt
		hold_t += dt
		if hold_t >= HOLD_SEC and stroke.tool == 0:
			_add_point(last_pt)
		if chunk_t >= CHUNK_SEC:
			_flush_chunk()
	# Порция уходит раз в 50 мс, но на экране отпечатки нужны в этом же кадре
	var now: Array[PackedFloat32Array] = []
	for p in pending:
		if p.shown < p.d.size():
			now.append(p.d.slice(p.shown))
			p.shown = p.d.size()
	if fresh.size() > fresh_shown:
		now.append(fresh.slice(fresh_shown))
		fresh_shown = fresh.size()
	if fading and not now.is_empty():
		fade_quiet = false
	if not now.is_empty():
		compare_ok = false
	for d in now:
		surf[front].add_dabs(d)
		if fading:
			surf[1 - front].add_dabs(d)
	# Во время теста замену откладываем: в конце сравним слои сразу за всё рисование
	if not fading and blink <= 0.0 and test_t < 0.0 and not incoming.is_empty() and not (test_wait and incoming.v < test_seq()):
		_swap_begin(now.is_empty() and stroke == null)
	elif fading:
		fade = minf(fade + dt / FADE_SEC, 1.0)
		mat.set_shader_parameter("fade", fade)
		if fade >= 1.0:
			_swap_end()
	if blink > 0.0:
		_run_blink(dt)
	for s in surf:
		s.flush()

# ---------- замена плитки ----------

func _swap_begin(quiet: bool) -> void:
	test_wait = false
	version = incoming.v
	var keep: Array[Dictionary] = []
	for p in pending:
		if p.seq < 0 or p.seq > version:
			keep.append(p)
	pending = keep
	var back := surf[1 - front]
	back.reset(ImageTexture.create_from_image(incoming.c), ImageTexture.create_from_image(incoming.m))
	for p in pending:
		back.add_dabs(p.d)
	if fresh.size() > 0:
		back.add_dabs(fresh)
	incoming = {}
	fading = true
	fade_quiet = quiet
	fade = 0.0

func _swap_end() -> void:
	fading = false
	front = 1 - front
	_bind_layers()
	compare_ok = fade_quiet
	if fade_quiet and stroke == null:
		_measure()

## Насколько слой браузера отличался от слоя сервера: это и есть скачок, который видит глаз
func _measure() -> void:
	await get_tree().create_timer(0.4).timeout
	if stroke or not compare_ok or fading:
		return
	var a := surf[1 - front]
	var b := surf[front]
	var res := {"t": "diff", "v": version}
	for i in 2:
		var x := a.views[i].get_texture().get_image()
		var y := b.views[i].get_texture().get_image()
		if x == null or y == null:
			return
		x.convert(Image.FORMAT_RGBA8)
		y.convert(Image.FORMAT_RGBA8)
		var p := x.get_data()
		var q := y.get_data()
		var total := 0
		var worst := 0
		var big_n := 0
		var n := 0
		for o in range(0, p.size(), 12):
			var m := maxi(maxi(absi(p[o] - q[o]), absi(p[o + 1] - q[o + 1])), maxi(absi(p[o + 2] - q[o + 2]), absi(p[o + 3] - q[o + 3])))
			total += m
			worst = maxi(worst, m)
			big_n += int(m > 8)
			n += 1
		res[["color", "material"][i]] = {"mean": snappedf(float(total) / n, 0.001), "max": worst, "over8": snappedf(100.0 * big_n / n, 0.01)}
	last_diff = res.color.mean / 255.0 * 100.0
	res["decode_ms"] = snappedf(net.decode_ms, 0.1)
	net.report(res)
	_show_info()

func _compare() -> void:
	if not compare_ok or stroke or fading:
		big.text = tr_.nocmp
		get_tree().create_timer(2.0).timeout.connect(func(): big.text = "")
		return
	blink = 4.8

func _run_blink(dt: float) -> void:
	blink -= dt
	var old := int(blink / 0.8) % 2 == 1
	mat.set_shader_parameter("fade", 1.0 if old else 0.0)
	big.text = tr_.phone if old else tr_.server
	if blink <= 0.0:
		mat.set_shader_parameter("fade", 0.0)
		big.text = ""

# ---------- замеры ----------

func _report_frames() -> void:
	if frames.size() < 10:
		return
	var f := frames.duplicate()
	f.sort()
	var total := 0.0
	for x in f:
		total += x
	last_fps = f.size() / total
	last_worst = f[f.size() - 1] * 1000.0
	var slow := 0
	for x in f:
		slow += int(x > 0.034)
	net.report({"t": "frames", "n": f.size(), "fps": snappedf(last_fps, 0.1), "p95": snappedf(f[int(f.size() * 0.95)] * 1000.0, 0.1),
		"max": snappedf(last_worst, 0.1), "slow": slow, "tool": tool_i, "r": radius, "auto": test_t >= 0.0})
	_show_info()

func _show_info() -> void:
	if not net.online:
		info.text = tr_.off
		return
	var s := PackedStringArray()
	if last_fps > 0.0:
		s.append("%d %s, %s %d %s" % [roundi(last_fps), tr_.fps, tr_.worst, roundi(last_worst), tr_.ms])
	if last_diff >= 0.0:
		s.append("%s %.2f %%" % [tr_.diff, last_diff])
	info.text = "\n".join(s)

## Последний номер, который сервер дал нашим порциям; пока подтверждены не все, ждём
func test_seq() -> int:
	var m := 0
	for p in pending:
		if p.seq < 0:
			return 1 << 40
		m = maxi(m, p.seq)
	return m

## 9 одинаковых для всех мазков, по 1.6 с: крупно и мелко каждым инструментом
func _start_test() -> void:
	if test_t >= 0.0 or stroke:
		return
	net.clear()
	_clear_local()
	test_t = 0.0
	test_stroke = -1

func _run_test(dt: float) -> void:
	test_t += dt
	var i := int(test_t / 1.8)
	var t := fmod(test_t, 1.8) / 1.6
	if i != test_stroke:
		if stroke:
			_end()
		if i >= 9:
			test_t = -1.0
			test_wait = true
			return
		test_stroke = i
		_select_tool([1, 0, 2, 0, 1, 2, 0, 2, 1][i])
		_select_color([4, 7, 8, 10, 2, 1, 0, 5, 3][i])
		slider.value = [46, 40, 24, 14, 12, 6, 5, 34, 20][i]
	if t >= 1.0:
		if stroke:
			_end()
		return
	var y := 28.0 + i * 25.0
	var p := Vector2(20.0 + 216.0 * t, y + sin(t * TAU * (1.0 + i % 3)) * 22.0)
	var q := Vector2i((p * 8.0).round())
	if stroke:
		_add_point(q)
	else:
		_begin(q)

func _clear_local() -> void:
	test_wait = false
	pending.clear()
	fresh = PackedFloat32Array()
	fresh_shown = 0
	points = PackedInt32Array()
	incoming = {}
	fading = false
	compare_ok = false
	last_diff = -1.0
	mat.set_shader_parameter("fade", 0.0)
	for s in surf:
		s.clear()

# ---------- интерфейс (черновой) ----------

func _box(c: Color, border := Color.TRANSPARENT, rad := 10) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = c
	s.set_corner_radius_all(rad)
	s.set_border_width_all(3 if border.a > 0.0 else 0)
	s.border_color = border
	s.content_margin_left = 12
	s.content_margin_right = 12
	return s

func _button(text: String, cb: Callable) -> Button:
	var b := Button.new()
	b.text = text
	b.custom_minimum_size = Vector2(48, 48)
	b.focus_mode = Control.FOCUS_NONE
	b.add_theme_font_size_override("font_size", 15)
	b.add_theme_stylebox_override("normal", _box(Color("5a4330")))
	b.add_theme_stylebox_override("hover", _box(Color("6a5039")))
	b.add_theme_stylebox_override("pressed", _box(Color("463324")))
	b.pressed.connect(cb)
	return b

func _build_ui() -> void:
	panel.add_theme_stylebox_override("panel", _box(Color("3a2a1e"), Color.TRANSPARENT, 0))
	add_child(panel)
	var m := MarginContainer.new()
	for side in ["top", "bottom"]:
		m.add_theme_constant_override("margin_" + side, 10)
	panel.add_child(m)
	col.add_theme_constant_override("separation", 10)
	col.alignment = BoxContainer.ALIGNMENT_CENTER
	m.add_child(col)
	for i in 3:
		var b := _button(tr_[["spray", "acryl", "oil"][i]], _select_tool.bind(i))
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		tools_box.add_child(b)
		tool_btns.append(b)
	for i in COLORS.size():
		var b := _button("", _select_color.bind(i))
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		colors_box.add_child(b)
		color_btns.append(b)
	for a in [["clear", func(): net.clear(); _clear_local()], ["cmp", _compare], ["test", _start_test]]:
		var b := _button(tr_[a[0]], a[1])
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		actions_box.add_child(b)
	info.add_theme_font_size_override("font_size", 13)
	info.add_theme_color_override("font_color", Color("e9dcc8"))
	info.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	info.clip_text = true
	info.custom_minimum_size.y = 40
	for c in [tools_box, colors_box, actions_box, info]:
		col.add_child(c)
	for g in [tools_box, colors_box]:
		g.add_theme_constant_override("h_separation", 6)
		g.add_theme_constant_override("v_separation", 6)
	actions_box.add_theme_constant_override("separation", 6)

	slider.min_value = 4
	slider.max_value = 64
	slider.step = 1
	slider.value = radius
	slider.focus_mode = Control.FOCUS_NONE
	var track := _box(Color("00000059"), Color.TRANSPARENT, 5)
	track.content_margin_left = 5
	track.content_margin_right = 5
	slider.add_theme_stylebox_override("slider", track)
	var fill := _box(Color("ffffffb0"), Color.TRANSPARENT, 5)
	slider.add_theme_stylebox_override("grabber_area", fill)
	slider.add_theme_stylebox_override("grabber_area_highlight", fill)
	var knob := _knob()
	for k in ["grabber", "grabber_highlight", "grabber_disabled"]:
		slider.add_theme_icon_override(k, knob)
	slider.value_changed.connect(func(v): radius = v; ring.queue_redraw())
	add_child(slider)

	ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ring.draw.connect(func():
		var k := radius * tile_rect.size.x / 256.0
		ring.draw_arc(Vector2.ZERO, k, 0, TAU, 64, Color(0, 0, 0, 0.45), 3.0, true)
		ring.draw_arc(Vector2.ZERO, k, 0, TAU, 64, Color(1, 1, 1, 0.8), 1.5, true))
	add_child(ring)
	big.mouse_filter = Control.MOUSE_FILTER_IGNORE
	big.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	big.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	big.add_theme_font_size_override("font_size", 20)
	big.add_theme_constant_override("outline_size", 8)
	big.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.75))
	add_child(big)

func _knob() -> Texture2D:
	var im := Image.create_empty(36, 36, false, Image.FORMAT_RGBA8)
	for y in 36:
		for x in 36:
			var d := Vector2(x - 17.5, y - 17.5).length()
			var c := Color("fff6e6") if d < 13.5 else Color("3a2a1e")
			c.a = clampf(17.5 - d, 0.0, 1.0)
			im.set_pixel(x, y, c)
	return ImageTexture.create_from_image(im)

func _select_tool(i: int) -> void:
	tool_i = i
	for k in tool_btns.size():
		tool_btns[k].add_theme_stylebox_override("normal", _box(Color("8a6239") if k == i else Color("5a4330"), Color("ffd21f") if k == i else Color.TRANSPARENT))

func _select_color(i: int) -> void:
	color = Color(COLORS[i])
	for k in color_btns.size():
		var on := k == i
		for st in ["normal", "hover", "pressed"]:
			color_btns[k].add_theme_stylebox_override(st, _box(Color(COLORS[k]), Color("ffd21f") if on else Color("00000060"), 24 if on else 10))

func _layout() -> void:
	if OS.has_feature("web"):
		var dpr = JavaScriptBridge.eval("window.devicePixelRatio || 1", true)
		get_window().content_scale_factor = maxf(float(dpr), 0.5)
	var s := get_viewport_rect().size
	var tall := s.y > s.x
	var side := 52.0
	var low := not tall and s.y < 520.0   # телефон боком
	tools_box.columns = 3 if tall or low else 1
	colors_box.columns = 6 if tall or low else 4
	col.add_theme_constant_override("separation", 6 if low else 10)
	panel.reset_size()
	var area: Rect2
	if tall:
		var h := panel.get_combined_minimum_size().y
		panel.position = Vector2(0, s.y - h)
		panel.size = Vector2(s.x, h)
		area = Rect2(0, 0, s.x - side, s.y - h)
	else:
		var w := maxf(panel.get_combined_minimum_size().x, 270.0)
		panel.position = Vector2(s.x - w, 0)
		panel.size = Vector2(w, s.y)
		area = Rect2(side, 0, s.x - w - side, s.y)
	var k := minf(area.size.x, area.size.y) - 24.0
	wall.size = Vector2(s.x, area.size.y) if tall else Vector2(s.x - panel.size.x, s.y)
	tile_rect = Rect2(area.position + (area.size - Vector2(k, k)) * 0.5, Vector2(k, k))
	var sh := minf(k, 360.0)
	slider.size = Vector2(40, sh)
	slider.position = Vector2(s.x - side + 4 if tall else 8.0, tile_rect.get_center().y - sh * 0.5)
	big.position = Vector2(tile_rect.position.x, tile_rect.position.y + 10)
	big.size = Vector2(k, 60)
	ring.position = tile_rect.get_center()
	mat.set_shader_parameter("tile_rect", Vector4(tile_rect.position.x, tile_rect.position.y, k, 0))
	mat.set_shader_parameter("area", wall.size)
	ring.queue_redraw()
	_show_info()

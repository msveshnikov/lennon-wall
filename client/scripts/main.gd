extends Node
## Ввод, инструменты, трафарет, отмена. Мазок рисуется сразу на экране и уходит на сервер через Outbox.

const GESTURE_MS := 120        # второй палец за это время = жест, а не мазок
const HOLD_SEC := 0.033
const BUCKET_PAUSE := 2.0
const MIN_LINE := 3.0          # тоньше стольких точек экрана не рисуем
# инструмент мазка, краска, радиус в пикселях стены: от, до, сначала
const TOOLS := {
	"spray": [StrokePath.SPRAY, StrokePath.AERO, 14.0, 110.0, 34.0], "thin": [StrokePath.SPRAY, StrokePath.AERO, 3.0, 22.0, 7.0],
	"marker": [StrokePath.MARKER, StrokePath.INK, 2.5, 16.0, 6.0], "chalk": [StrokePath.CHALK, StrokePath.CHALKY, 5.0, 26.0, 11.0],
	"brush": [StrokePath.BRUSH, StrokePath.ACRYL, 5.0, 70.0, 24.0], "roller": [StrokePath.ROLLER, StrokePath.ACRYL, 30.0, 80.0, 56.0],
	"pole": [StrokePath.ROLLER, StrokePath.ACRYL, 64.0, 160.0, 112.0], "bucket": [StrokePath.SPLAT, StrokePath.ACRYL, 70.0, 256.0, 180.0],
	"palm": [StrokePath.PALM, StrokePath.ACRYL, 46.0, 46.0, 46.0],
}

var canvas := WallCanvas.new()
var view := WallView.new()
var ui := WallUI.new()
var net := WallNet.new()
var outbox := Outbox.new()
var card := StencilCard.new()
var hand_mark := MeshInstance3D.new()

var tool_i := 0
var sizes := {}
var nozzle := 0                # 0 широкая, 1 тонкая
var oil := 0
var hand_right := 1
var hand_child := 0
var hand_angle := 0.0
var mode := ""                 # "", hand, pipette, flag
var mute := 0                  # 1 бан, 2 с этого адреса новым людям пока нельзя
var flag_at := Vector2(-1, -1) # место жалобы, пиксели стены
var last_tool_mode := ""

# рисование
var stroke: PaintStroke
var path: StrokePath
var fresh := PackedFloat32Array()
var last_pt := Vector2i.ZERO
var last_us := 0
var hold_t := 0.0
var press_age := 0.0           # с начала касания, секунды; длинный кадр считаем за 50 мс
var touch_ms := -10000
var down_at := Vector2.ZERO
var moved := 0.0
var pointer := Vector2.ZERO    # где палец или мышь, точки экрана
var drawing := false
var begun_at: Array = []       # где стояла камера, когда начали мазок
var bucket_wait := false
var bucket_ready := 0.0
var pole := Vector2.ZERO
var pole_v := Vector2.ZERO
var pole_t := 0.0
var pole_stop := -1.0
var drips: Array[Dictionary] = []

# ввод
var touches := {}
var gesture := false
var g_mid := Vector2.ZERO
var g_dist := 0.0
var g_ang := 0.0
var fling := Vector2.ZERO
var mouse_pan := false
var mouse_down := false
var space := false
var picking := false
var hover := false

# замеры
var frames := PackedFloat32Array()
var slow_t := 0.0
var cpu_ms := 0.0              # сколько занял этот скрипт в прошлом кадре
var map_t := 0.0
var autotest: Node
var look_t := 0.0
var looked := []               # что сервер знает о нашем экране
var js_tiles                    # загрузчик страницы, client/web/load.js; занавес тоже его
var page                        # тот же загрузчик, остаётся после занавеса: язык и память браузера
var sound                       # client/web/sound.js
var loud := 0.0                 # громкость предмета, идёт за скоростью руки
var heard_at := Vector2.ZERO
var far_hands := {}             # чужие мазки: id -> {n, t, vol, side}
var placed := false
var curtain_t := 0.0
var curtain_n := 0
var curtain_f := 0
var curtain_ft := 0.0
var blur_n := 0                 # и сколько кадров
var blur_ms := 0.0              # сколько всего на экране было что-то размытое, для проверок
var tell_state := false        # ?state: состояние для проверок в window.wallState
var no_scale := false          # ?noscale: для снимков на сервере без видеокарты

func _ready() -> void:
	StrokePath.cfg = JSON.parse_string(FileAccess.get_file_as_string("res://shared/brush_config.json"))
	Input.use_accumulated_input = false
	Input.emulate_mouse_from_touch = true
	for k in TOOLS:
		sizes[k] = TOOLS[k][4]
	var phone := OS.has_feature("web_android") or OS.has_feature("web_ios")
	if phone:
		canvas.max_cached = 120
	add_child(net)
	add_child(canvas)
	outbox.net = net
	outbox.canvas = canvas
	net.welcomed.connect(_on_welcome)
	net.lost.connect(_on_lost)
	net.rejected.connect(func(why): if why == "reload": ui.hint(ui.t.reload, 60.0))
	net.tiles_came.connect(canvas.on_tiles)
	net.begun.connect(outbox.begun)
	net.acked.connect(outbox.acked)
	net.far_begun.connect(canvas.far_begin)
	net.far_points.connect(canvas.far_points)
	net.far_ended.connect(canvas.far_end)
	net.far_begun.connect(_far_heard)
	net.far_points.connect(_far_moved)
	net.undone.connect(canvas.undone)
	net.undo_refused.connect(canvas.refetch)
	net.flagged.connect(func(c): ui.hint(ui.t["flag%d" % c], 4.0))
	net.muted.connect(_on_mute)
	net.others.connect(func(p): ui.show_others(p, WallView.WALL * WallView.PXM))
	net.placed.connect(func(): placed = true)
	if OS.has_feature("web"):
		js_tiles = JavaScriptBridge.get_interface("wallTiles")
		page = js_tiles
		sound = JavaScriptBridge.get_interface("wallSound")
		if page:
			ui.lang = str(page.lang())
		if sound:
			ui.sound_on = bool(sound.isOn())
		canvas.use_loader(js_tiles)
		canvas.hurry = js_tiles != null
	var query := str(JavaScriptBridge.eval("location.search", true)) if OS.has_feature("web") else " ".join(OS.get_cmdline_user_args())
	no_scale = query.contains("noscale")
	view.still = no_scale
	view.canvas = canvas
	add_child(view)
	add_child(card)
	hand_mark.mesh = QuadMesh.new()
	var hm := ShaderMaterial.new()
	hm.shader = preload("res://shaders/hand.gdshader")
	hm.set_shader_parameter("stamps", preload("res://shared/stamps.png"))
	hm.render_priority = 3
	hand_mark.material_override = hm
	hand_mark.visible = false
	add_child(hand_mark)
	var layer := CanvasLayer.new()
	add_child(layer)
	layer.add_child(ui)
	ui.touch = DisplayServer.is_touchscreen_available()
	ui.map_tiles = _map_tiles
	ui.tool_picked.connect(_on_tool)
	ui.color_picked.connect(_on_color)
	ui.size_changed.connect(_on_size)
	ui.option_picked.connect(_on_option)
	ui.stencil_picked.connect(_on_stencil)
	ui.action.connect(_on_action)
	ui.flag_picked.connect(_on_flag)
	ui.go_to.connect(func(u): view.look_at_x(Vector2(u.x * WallView.WALL.x, (1.0 - u.y) * WallView.WALL.y)))
	canvas.start(net.base)
	get_viewport().size_changed.connect(_layout)
	get_viewport().msaa_3d = Viewport.MSAA_DISABLED if phone else Viewport.MSAA_4X
	_layout()
	_select_tool(0)
	canvas.warm_up()
	net.report({"t": "device", "stage": 2, "gpu": RenderingServer.get_video_adapter_name(), "px": [view.screen.x, view.screen.y], "scale": view.dpr,
		"touch": ui.touch, "os2": "android" if OS.has_feature("web_android") else ("ios" if OS.has_feature("web_ios") else "pc")})
	tell_state = query.contains("state")
	if query.contains("autotest"):
		autotest = load("res://scripts/autotest.gd").new()
		autotest.main = self
		add_child(autotest)

func _layout() -> void:
	var dpr := 1.0
	if OS.has_feature("web"):
		dpr = maxf(float(JavaScriptBridge.eval("window.devicePixelRatio || 1", true)), 0.5)
		get_window().content_scale_factor = dpr
	var s := get_viewport().get_visible_rect().size
	ui.layout(s)
	view.layout(s, ui.free, dpr)

# ---------- выбор ----------

func tool_key() -> String:
	var k: String = WallUI.TOOLS[tool_i]
	return "thin" if k == "spray" and nozzle == 1 else k

func radius() -> float:
	if tool_key() == "palm":
		return 30.0 if hand_child else 46.0
	return sizes[tool_key()]

func _on_tool(i: int) -> void:
	if i != tool_i:
		_hit("shake" if WallUI.TOOLS[i] == "spray" else "pick", 0.45, {"marker": 1.5, "chalk": 1.7, "brush": 1.3, "bucket": 0.75}.get(WallUI.TOOLS[i], 1.0))
	_select_tool(i)

var _lid_ms := 0
func _on_color(_c: Color) -> void:
	_set_mode("")
	if Time.get_ticks_msec() - _lid_ms > 400:   # в палитре палец ведут, крышка звякает один раз
		_hit("lid", 0.35)
	_lid_ms = Time.get_ticks_msec()

func _select_tool(i: int) -> void:
	_end()
	tool_i = i
	_set_mode("")
	var c: Array = TOOLS[tool_key()]
	ui.select_tool(i, c[3] > c[2], inverse_lerp(sqrt(c[2]), sqrt(c[3]), sqrt(sizes[tool_key()])) if c[3] > c[2] else 0.0)
	_refresh_options()

func _on_size(v: float) -> void:
	var c: Array = TOOLS[tool_key()]
	sizes[tool_key()] = roundf(pow(lerpf(sqrt(c[2]), sqrt(c[3]), v), 2.0) * 8.0) / 8.0

func _refresh_options() -> void:
	var o := []
	if card.id and not card.fixed:
		o = [["pin", [["pin", 0]], 0], ["off", [["off", 0]], -1]]
	else:
		match WallUI.TOOLS[tool_i]:
			"spray":
				o.append(["nozzle", [["wide", 0], ["thin", 1]], nozzle])
			"brush":
				o.append(["oil", [["acryl", 0], ["oil", 1]], oil])
			"palm":
				o.append(["side", [["left", 0], ["right", 1]], hand_right])
				o.append(["child", [["adult", 0], ["child", 1]], hand_child])
		if card.id:
			o.append(["move", [["move", 0]], -1])
			o.append(["off", [["off", 0]], -1])
	ui.set_options(o)

func _on_option(name_: String, v: int) -> void:
	match name_:
		"sound":
			if sound:
				sound.set(v == 1)
			ui.set_sound(v == 1)
			_hit("lid", 0.5)
			return
		"lang":
			var l := "ru" if v == 0 else "en"
			if page:
				page.setLang(l)
			ui.set_lang(l)
			_refresh_options()
			return
		"nozzle":
			nozzle = v
			_select_tool(tool_i)
		"oil": oil = v
		"side": hand_right = v
		"child": hand_child = v
		"pin":
			card.fixed = true
			card.place()
			_hit("card", 0.7)
			ui.hint(ui.t.sten3)
			if WallUI.TOOLS[tool_i] == "palm":
				_select_tool(0)
		"move":
			_end()
			card.fixed = false
			card.place()
		"off":
			_end()
			card.remove()
	ui.mark("stencil", card.id > 0)
	_refresh_options()

func _on_stencil(i: int) -> void:
	_end()
	_set_mode("")
	var span := minf(ui.free.size.x, ui.free.size.y) / view.ppm * WallView.PXM
	card.put(i, view.to_wall(ui.free.get_center()), clampf(span * 0.5, 120.0, 900.0))
	ui.mark("stencil", true)
	_hit("card", 0.5, 0.85)
	ui.hint(ui.t.sten1 if ui.touch else ui.t.sten2, 4.0)
	_refresh_options()

func _set_mode(m: String) -> void:
	mode = m
	ui.mark("hand", m == "hand")
	ui.mark("pipette", m == "pipette")
	ui.mark("flag", m == "flag")

func _on_action(a: String) -> void:
	match a:
		"stencil":
			ui.toggle_stencils()
		"history":
			ui.toggle_menu()
			if OS.has_feature("web"):
				# На телефоне в этой же вкладке: игра за спиной таймлапса держала бы всю свою память
				JavaScriptBridge.eval("(matchMedia('(pointer: coarse)').matches||!window.open('history/','_blank'))&&(location.href='history/')", true)
		"menu":
			_end()
			ui.toggle_menu()
		"hand", "pipette", "flag":
			_end()
			ui.close_popups()
			_set_mode("" if mode == a else a)
			if mode != "":
				ui.hint({"hand": ui.t.hand, "pipette": ui.t.pip, "flag": ui.t.flag}[a], 4.0)
		"undo":
			undo()
		"eye":
			_end()
			ui.set_hidden(not ui.hidden_ui)
			if not ui.hidden_ui:
				_select_tool(tool_i)
			_layout()

func undo() -> void:
	_end()
	if not net.online:
		ui.hint(ui.t.offline)
		return
	if canvas.actions.is_empty():
		ui.hint(ui.t.undo0, 1.5)
		return
	var list := canvas.undo()
	if list.is_empty():
		ui.hint(ui.t.undo1, 2.5)
		return
	drips = drips.filter(func(d): return not list.has(d.s))
	outbox.undo(list)

# ---------- жалоба и бан ----------

## Коснулись места: спросить причину. Палец, который ведёт, просто двигает стену
func _flag_place(p: Vector2) -> void:
	var w := view.to_wall(p)
	if not Rect2(Vector2.ZERO, WallView.WALL * WallView.PXM).has_point(w):
		return
	flag_at = w
	ui.ask_why()

func _on_flag(reason: int) -> void:
	_set_mode("")
	if reason < 0:
		return
	if net.online:
		net.flag(reason, flag_at)
	else:
		ui.hint(ui.t.offline)

func _on_mute(state: int) -> void:
	mute = state
	if mute:
		_end()
		drips.clear()
		ui.hint(ui.t["mute%d" % mute], 6.0)

# ---------- связь ----------

func _on_welcome(table: PackedByteArray) -> void:
	canvas.welcome(table)
	looked = []

## Обрыв: начатый мазок сервер не получил целиком, после входа стена придёт с сервера заново
func _on_lost() -> void:
	drawing = false
	bucket_wait = false
	stroke = null
	fresh = PackedFloat32Array()
	drips.clear()
	ui.show_others(PackedVector2Array(), Vector2.ONE)
	var had := outbox.reset()
	if js_tiles == null:       # под занавесом об этом скажет он сам
		ui.hint(ui.t.lost if had else ui.t.offline, 4.0)

func _tell_view(dt: float) -> void:
	look_t += dt
	if look_t < 0.15 or not net.online or not canvas.started():
		return
	var r := view.visible_px()
	var now := [Rect2i(r), view.lod]
	if now != looked:
		look_t = 0.0
		looked = now
		net.look(r, view.lod)

# ---------- ввод ----------

## Начатое на стене ведём до конца сами: под кнопками и мини-картой движение пальца иначе досталось бы им
func _input(e: InputEvent) -> void:
	if autotest and autotest.running:
		return
	var mine := false
	if e is InputEventScreenDrag or (e is InputEventScreenTouch and not e.pressed):
		mine = touches.has(e.index)
	elif e is InputEventMouseMotion:
		mine = mouse_down or mouse_pan or picking or not touches.is_empty()
	elif e is InputEventMouseButton and not e.pressed and e.device != InputEvent.DEVICE_ID_EMULATION:
		mine = (e.button_index == MOUSE_BUTTON_LEFT and (mouse_down or picking)) or (e.button_index in [MOUSE_BUTTON_MIDDLE, MOUSE_BUTTON_RIGHT] and mouse_pan)
	if mine:
		_unhandled_input(e)
		get_viewport().set_input_as_handled()

func _unhandled_input(e: InputEvent) -> void:
	if autotest and autotest.running:
		return
	if e is InputEventScreenTouch:
		if e.pressed:
			_touch_down(e.index, e.position)
		else:
			_touch_up(e.index, e.position)
	elif e is InputEventScreenDrag:
		_touch_move(e.index, e.position, e.velocity)
	elif e is InputEventMouse and (e.device == InputEvent.DEVICE_ID_EMULATION or not touches.is_empty() or Time.get_ticks_msec() - touch_ms < 800):
		return   # браузер дублирует касания событиями мыши
	elif e is InputEventMouseButton:
		_mouse_button(e)
	elif e is InputEventMouseMotion:
		_mouse_move(e)
	elif e is InputEventKey:
		_key(e)

func _touch_down(i: int, p: Vector2) -> void:
	if ui.close_popups():
		return
	touches[i] = p
	hover = false
	view.vel = Vector2.ZERO
	if touches.size() == 1:
		gesture = false
		press_age = 0.0
		moved = 0.0
		_press(p)
	elif touches.size() == 2:
		var age := press_age * 1000.0
		var palm: bool = WallUI.TOOLS[tool_i] == "palm"
		if drawing and not (age < GESTURE_MS or (age < 450 and moved < 10.0 and not palm)):
			if palm:
				_gesture_start()
			return
		_cancel()
		gesture = true
		_gesture_start()

func _two() -> Array:
	var v := touches.values()
	return [v[0], v[1]]

func _gesture_start() -> void:
	var v := _two()
	g_mid = (v[0] + v[1]) * 0.5
	g_dist = maxf(v[0].distance_to(v[1]), 1.0)
	g_ang = (v[1] - v[0]).angle()
	fling = Vector2.ZERO

func _touch_move(i: int, p: Vector2, vel: Vector2) -> void:
	if not touches.has(i):
		return
	var old: Vector2 = touches[i]
	touches[i] = p
	if gesture:
		if touches.size() < 2:
			return
		var v := _two()
		var mid: Vector2 = (v[0] + v[1]) * 0.5
		var d := maxf(v[0].distance_to(v[1]), 1.0)
		var a: float = (v[1] - v[0]).angle()
		if card.id and not card.fixed:
			card.pos += (mid - g_mid) / view.ppm * WallView.PXM
			card.side *= d / g_dist
			card.angle += wrapf(a - g_ang, -PI, PI)
			card.place()
			# мелкие повороты копятся, а угол картона квантован: берём опору заново только вместе с ним
		else:
			view.pan(mid - g_mid)
			view.zoom_at(mid, d / g_dist)
			fling = fling.lerp(vel, 0.35)
		g_mid = mid
		g_dist = d
		g_ang = a
	elif touches.size() == 2 and drawing and WallUI.TOOLS[tool_i] == "palm":
		var v := _two()
		var a: float = (v[1] - v[0]).angle()
		hand_angle += wrapf(a - g_ang, -PI, PI)
		g_ang = a
		_drag(v[0], v[0])
	elif i == touches.keys()[0]:
		moved += p.distance_to(old)
		_drag(p, old)
		if mode == "hand":
			fling = fling.lerp(vel, 0.35)

func _touch_up(i: int, p: Vector2) -> void:
	touch_ms = Time.get_ticks_msec()
	if not touches.has(i):
		return
	var first: bool = touches.keys()[0] == i
	touches.erase(i)
	if gesture:
		if touches.size() == 1 and fling.length() > 60.0 and not (card.id and not card.fixed):
			view.vel = fling.limit_length(4000.0)
		if touches.is_empty():
			gesture = false
		return
	if first:
		_release(p)
		if mode == "hand" and fling.length() > 60.0:
			view.vel = fling.limit_length(4000.0)
		fling = Vector2.ZERO

func _mouse_button(e: InputEventMouseButton) -> void:
	pointer = e.position
	match e.button_index:
		MOUSE_BUTTON_LEFT:
			if e.pressed:
				if ui.close_popups():
					return
				if space:
					mouse_pan = true
				elif e.alt_pressed:
					picking = true
					_pick(e.position)
				else:
					mouse_down = true
					press_age = 1.0   # у мыши второго пальца нет, ждать незачем
					_press(e.position)
			else:
				if picking:
					_pick(e.position)
					picking = false
				elif mouse_down:
					_release(e.position)
				mouse_pan = false
				mouse_down = false
		MOUSE_BUTTON_MIDDLE, MOUSE_BUTTON_RIGHT:
			mouse_pan = e.pressed and not drawing   # посреди мазка стену не двигаем
		MOUSE_BUTTON_WHEEL_UP, MOUSE_BUTTON_WHEEL_DOWN:
			if e.pressed:
				_wheel(1.0 if e.button_index == MOUSE_BUTTON_WHEEL_UP else -1.0, e)

func _wheel(k: float, e: InputEventMouseButton) -> void:
	k *= clampf(e.factor, 0.2, 2.0) if e.factor > 0.0 else 1.0
	if card.id and not card.fixed:
		if e.shift_pressed:
			card.angle += k * TAU / 64.0
		else:
			card.side *= pow(1.1, k)
		card.place()
	elif drawing and WallUI.TOOLS[tool_i] == "palm":
		hand_angle += k * TAU / 32.0
	elif e.shift_pressed:
		ui.set_size_value(ui.size_value() + k * 0.05)
	elif not drawing:   # задетое посреди мазка колесо увело бы стену из-под кисти
		view.zoom_at(e.position, pow(1.18, k))

func _mouse_move(e: InputEventMouseMotion) -> void:
	var old := pointer
	pointer = e.position
	hover = true
	if mouse_pan:
		view.pan(e.relative)
	elif picking:
		_pick(e.position)
	elif mouse_down:
		_drag(e.position, old)

func _key(e: InputEventKey) -> void:
	if e.keycode == KEY_SPACE:
		space = e.pressed
		return
	if not e.pressed:
		return
	if e.keycode == KEY_Z and e.is_command_or_control_pressed():
		undo()
	elif e.keycode >= KEY_1 and e.keycode <= KEY_8 and not e.echo:
		_select_tool(e.keycode - KEY_1)
	elif e.physical_keycode == KEY_BRACKETLEFT:
		ui.set_size_value(ui.size_value() - 0.05)
	elif e.physical_keycode == KEY_BRACKETRIGHT:
		ui.set_size_value(ui.size_value() + 0.05)
	elif e.physical_keycode == KEY_T:
		ui.toggle_stencils()
	elif e.physical_keycode == KEY_H:
		_on_action("hand")
	elif e.keycode == KEY_ESCAPE:
		if not ui.close_popups() and ui.hidden_ui:
			_on_action("eye")
	elif e.keycode == KEY_ENTER and card.id and not card.fixed:
		_on_option("pin", 0)

# ---------- палец или кнопка: нажали, ведут, отпустили ----------

func _press(p: Vector2) -> void:
	pointer = p
	down_at = p
	if mode == "hand" or mode == "flag" or (card.id and not card.fixed):
		return
	if mode == "pipette":
		_pick(p)
		return
	if not net.online:
		ui.hint(ui.t.reload if net.stopped else ui.t.offline)
		return
	if mute:
		ui.hint(ui.t["mute%d" % mute], 4.0)
		return
	var k: String = WallUI.TOOLS[tool_i]
	if k != "pole" and k != "palm" and radius() * 2.0 / WallView.PXM * view.ppm < MIN_LINE:
		ui.hint(ui.t.closer if k != "bucket" else ui.t.closer2)
		return
	if k == "palm" and card.id:
		ui.hint(ui.t.nopalm)
		return
	if k == "bucket":
		if bucket_ready > 0.0:
			ui.hint(ui.t.wait, 1.2)
			return
		bucket_wait = true
	drawing = true
	if k != "palm" and k != "bucket":
		_begin(p)

func _drag(p: Vector2, old: Vector2) -> void:
	pointer = p
	if mode == "hand" or (mode == "flag" and down_at.distance_to(p) > 10.0):
		view.pan(p - old)
	elif mode == "pipette":
		_pick(p)
	elif card.id and not card.fixed:
		card.pos += (p - old) / view.ppm * WallView.PXM
		card.place()
	elif drawing and stroke and WallUI.TOOLS[tool_i] != "pole":
		# Мыши на 1000 Гц прореживаем
		if _slipped():
			_begin(p)
		elif Time.get_ticks_usec() - last_us >= 4000:
			_add(_eighth(p))

func _release(p: Vector2) -> void:
	pointer = p
	if mode == "pipette":
		_pick(p)
		_set_mode("")
		return
	if mode == "flag":
		if down_at.distance_to(p) <= 10.0:
			_flag_place(p)
		return
	if not drawing:
		return
	match WallUI.TOOLS[tool_i]:
		"bucket":
			if bucket_wait:
				_splash()
			drawing = false
		"palm":
			_print_palm()
			drawing = false
		"pole":
			pole_stop = 0.3
		_:
			if stroke and not _slipped() and _eighth(p) != last_pt:
				_add(_eighth(p))
			_end()

## Стена сдвинулась под кистью (повернули телефон, сменилось окно): прежнюю точку с новой не соединяем, вышла бы черта через всю стену
func _slipped() -> bool:
	return view.place() != begun_at

func _eighth(p: Vector2) -> Vector2i:
	return _on_wall(view.to_wall(p))

## Точка стены в 1/8 px. За край можно вести, но недалеко: дальше сервер не примет
func _on_wall(p: Vector2) -> Vector2i:
	return Vector2i((p.clamp(Vector2(-380, -380), WallView.WALL * WallView.PXM + Vector2(380, 380)) * 8.0).round())

func _pick(p: Vector2) -> void:
	ui.color = canvas.pick(view.to_wall(p).clamp(Vector2.ZERO, WallView.WALL * WallView.PXM - Vector2.ONE), Color(0.67, 0.66, 0.64))
	ui._color_changed_quiet()

# ---------- мазок ----------

func make_path(tool: int, paint: int, r: float) -> StrokePath:
	var q := StrokePath.new()
	q.tool = tool
	q.paint = paint
	q.r = roundf(r * 8.0) / 8.0
	q.color = Color8(ui.color.r8, ui.color.g8, ui.color.b8)
	q.rng_seed = randi() & 0x7fffffff
	q.variant = q.rng_seed & 3
	card.apply(q)
	return q

func _begin(p: Vector2) -> void:
	if stroke:
		_end()
		drawing = true
	var c: Array = TOOLS[tool_key()]
	path = make_path(c[0], StrokePath.OIL if tool_key() == "brush" and oil else c[1], radius())
	if path.tool == StrokePath.SPRAY:
		path.variant = nozzle
	stroke = canvas.begin(path)
	stroke.hold = true
	outbox.add(stroke)
	frames.clear()
	begun_at = view.place()
	pole = view.to_wall(p)
	pole_v = Vector2.ZERO
	pole_t = 0.0
	pole_stop = -1.0
	_add(_eighth(p))

func _add(q: Vector2i) -> void:
	last_us = Time.get_ticks_usec()
	hold_t = 0.0
	# Издалека палец за кадр проходит метры, а в порции помещается шаг до 8 м: режем
	var far := maxi(absi(q.x - last_pt.x), absi(q.y - last_pt.y)) if not stroke.out.is_empty() or stroke.part else 0
	var n := ceili(far / 20000.0)
	for i in range(1, n):
		_point(last_pt + (q - last_pt) * i / n)
	_point(q)
	last_pt = q

func _point(q: Vector2i) -> void:
	path.point(q.x / 8.0, q.y / 8.0, fresh)
	stroke.out.append(q)

func _show(s: PaintStroke, d: PackedFloat32Array) -> void:
	var m := canvas.paint(s, d)
	if m and s.path.sten:
		card.paint(m)

func _end() -> void:
	drawing = false
	bucket_wait = false
	if not stroke:
		return
	path.end(fresh)
	_show(stroke, fresh)
	fresh = PackedFloat32Array()
	canvas.finish(stroke)
	stroke.hold = false
	stroke = null
	pole_stop = -1.0
	_report_frames()

func _cancel() -> void:
	drawing = false
	bucket_wait = false
	if stroke:
		stroke = null
		fresh = PackedFloat32Array()
		outbox.undo(canvas.undo())

func _one(q: StrokePath, at: Vector2, same := false) -> void:
	var s := canvas.begin(q, same)
	var d := PackedFloat32Array()
	var e := _on_wall(at)
	q.point(e.x / 8.0, e.y / 8.0, d)
	s.out.append(e)
	outbox.add(s)
	_show(s, d)
	canvas.finish(s)

func _print_palm() -> void:
	var q := make_path(StrokePath.PALM, StrokePath.ACRYL, radius())
	q.angle = int(roundf(fposmod(hand_angle, TAU) / TAU * 1024.0)) & 1023
	q.mirror = hand_right == 0   # у правой ладони на стене большой палец слева, так и нарисованы отпечатки
	_one(q, view.to_wall(pointer))
	_hit("palm", 0.8, 1.2 if hand_child else 1.0, pointer.x)

func _splash() -> void:
	bucket_wait = false
	bucket_ready = BUCKET_PAUSE
	var at := view.to_wall(pointer)
	var r := radius()
	_one(make_path(StrokePath.SPLAT, StrokePath.ACRYL, r), at)
	_hit("splash", 0.9, clampf(1.35 - r / 500.0, 0.8, 1.3), pointer.x)
	# Потёки: обычные мазки, их считает автор
	for i in randi_range(4, 7):
		var q := make_path(StrokePath.MARKER, StrokePath.ACRYL, randf_range(2.2, 5.5) * clampf(r / 150.0, 0.6, 1.3))
		var x := at.x + randf_range(-0.5, 0.5) * r
		var y := at.y + r * randf_range(0.15, 0.4)
		var s := canvas.begin(q, true)
		s.every = 250
		outbox.add(s)
		drips.append({"p": q, "s": s, "x": x, "y": y, "y0": y, "len": r * randf_range(0.35, 1.7), "t": -randf_range(0.0, 0.6), "dur": randf_range(1.4, 3.2), "w": randf() * TAU})

func _run_drips(dt: float) -> void:
	for d in drips.duplicate():
		d.t += dt
		if d.t < 0.0:
			continue
		var k := minf(d.t / d.dur, 1.0)
		var y: float = d.y0 + d.len * (1.0 - pow(1.0 - k, 2.2))
		var out := PackedFloat32Array()
		if y - d.y > 1.0 or k >= 1.0:
			d.y = y
			var e := _on_wall(Vector2(d.x + sin(y * 0.05 + d.w) * 0.8, y))
			d.p.point(e.x / 8.0, e.y / 8.0, out)
			d.s.out.append(e)
		if k >= 1.0:
			d.p.end(out)
		_show(d.s, out)
		if k >= 1.0:
			canvas.finish(d.s)
			drips.erase(d)

## Валик на палке: тяжёлый, отстаёт от руки и покачивается
func _run_pole(dt: float) -> void:
	if _slipped():
		if pole_stop >= 0.0:
			_end()
		else:
			_begin(pointer)
		return
	pole_t += dt
	var goal := view.to_wall(pointer)
	var n := maxi(ceili(dt / 0.008), 1)
	for i in n:
		var h := dt / n
		pole_v += ((goal - pole) * 70.0 - pole_v * 11.0) * h
		pole += pole_v * h
	var sway := Vector2(sin(pole_t * 5.3), cos(pole_t * 4.1)) * minf(pole_v.length() * 0.012, 7.0)
	var q := _on_wall(pole + sway)
	if q.distance_to(last_pt) > 8.0:
		_add(q)
	if pole_stop >= 0.0:
		pole_stop -= dt
		if pole_stop < 0.0 or pole_v.length() < 20.0:
			_end()

# ---------- звук ----------

func _side(x: float) -> float:
	return clampf(x / maxf(ui.size.x, 1.0) * 1.2 - 0.6, -0.6, 0.6)

func _hit(name_: String, vol: float, rate := 1.0, x := -1.0) -> void:
	if sound:
		sound.once(name_, vol, rate, _side(x) if x >= 0.0 else 0.0)

func _far_heard(id: int, q: StrokePath) -> void:
	if q.tool == StrokePath.MARKER and q.paint == StrokePath.ACRYL:
		return   # потёк
	var n: String = {StrokePath.SPRAY: "spray", StrokePath.MARKER: "marker", StrokePath.CHALK: "chalk", StrokePath.BRUSH: "brush", StrokePath.ROLLER: "roller",
		StrokePath.SPLAT: "!splash", StrokePath.PALM: "!palm"}.get(q.tool, "marker")
	far_hands[id] = {"n": n, "t": 0.0, "vol": 0.0, "side": 0.0, "at": Vector2(-1, -1)}

## Чужая рука слышна тем тише, чем дальше она от середины экрана и чем дальше отошли мы сами
func _far_moved(id: int, _seq: int, pts: PackedInt32Array) -> void:
	var h: Dictionary = far_hands.get(id, {})
	if h.is_empty() or sound == null:
		return
	var p := Vector2(pts[-2], pts[-1]) / 8.0
	var r := view.visible_px()
	var off := (p - r.get_center()) / (r.size * 0.5)
	var near := clampf(1.5 - off.length() * 0.6, 0.0, 1.0) * clampf(2600.0 / r.size.x, 0.25, 1.0)
	h.side = clampf(off.x * 0.8, -0.9, 0.9)
	if h.n[0] == "!":
		if near > 0.02:
			sound.once(h.n.substr(1), 0.35 * near, 1.0, h.side)
		far_hands.erase(id)
		return
	h.vol = 0.3 * near * (1.0 if h.n == "spray" or h.at.distance_to(p) > 6.0 else 0.0)
	h.at = p
	h.t = 0.4

func _run_sound(dt: float) -> void:
	var k := tool_key()
	var v := pointer.distance_to(heard_at) / maxf(dt, 0.001)
	heard_at = pointer
	if k == "pole":
		v = pole_v.length() / WallView.PXM * view.ppm
	loud = lerpf(loud, pow(clampf(v / 1100.0, 0.0, 1.0), 0.6) if stroke else 0.0, minf(dt * 12.0, 1.0))
	if stroke:
		var x := _side(pointer.x)
		var c: Array = TOOLS[k]
		var big := inverse_lerp(sqrt(c[2]), sqrt(c[3]), sqrt(radius()))
		match k:
			"spray": sound.hold("spray", 0.55 + 0.3 * big, 1.12 - 0.22 * big, x)
			"thin": sound.hold("spray", 0.3 + 0.15 * big, 1.4 - 0.15 * big, x)
			"pole": sound.hold("roller", loud, 0.85 - 0.12 * big, x)
			_: sound.hold(k, loud * (0.75 + 0.25 * big), 1.1 - 0.2 * big + 0.12 * loud, x)
	var n := 0
	for id in far_hands.keys():
		var h: Dictionary = far_hands[id]
		h.t -= dt
		if h.t < -20.0:
			far_hands.erase(id)
		elif h.t > 0.0 and h.vol > 0.01 and n < 3:
			n += 1
			sound.hold("%s@%d" % [h.n, id], h.vol, 1.0, h.side)
	sound.away(clampf(sqrt(view.visible_px().size.x / (WallView.WALL.x * WallView.PXM)) * 1.4, 0.0, 1.0))

# ---------- кадр ----------

func _process(dt: float) -> void:
	var t0 := Time.get_ticks_usec()
	card.begin_frame()
	bucket_ready = maxf(bucket_ready - dt, 0.0)
	press_age += minf(dt, 0.05)
	if bucket_wait and press_age * 1000.0 >= GESTURE_MS:
		_splash()
	if stroke:
		frames.append(dt)
		if WallUI.TOOLS[tool_i] == "pole":
			_run_pole(minf(dt, 0.1))
	if stroke and path.tool == StrokePath.SPRAY:
		hold_t += dt
		if hold_t >= HOLD_SEC:
			_add(last_pt)
	if stroke and not fresh.is_empty():
		_show(stroke, fresh)
		fresh = PackedFloat32Array()
	_run_drips(dt)
	if stroke and stroke.hold and press_age * 1000.0 >= GESTURE_MS and (moved >= 10.0 or press_age >= 0.45):
		stroke.hold = false        # второй палец уже не превратит это в жест
	if net.online:
		outbox.flush()
	canvas.update()
	view.update(dt)
	_tell_view(dt)
	_run_curtain(minf(dt, 0.25))
	_show_pointer()
	if sound:
		_run_sound(dt)
	map_t += dt
	if tell_state and js_tiles == null and canvas.blurred():
		blur_ms += dt * 1000.0
		blur_n += 1
	var r := view.visible_px()
	var w := WallView.WALL * WallView.PXM
	var mr := Rect2(r.position / w, r.size / w)
	if mr != ui.map_view:
		ui.refresh_map(mr)
	if canvas.map_stale:
		canvas.map_stale = false
		ui.refresh_map_paint()
	if map_t > 0.5:
		map_t = 0.0
		ui.refresh_map_paint()
		if tell_state:
			JavaScriptBridge.eval("window.wallState={blur:%d,blurN:%d,frames:%d,decode:%.2f,same:%s,online:%s,live:%d,failed:%d,lod:%d,kb:%d}" % [blur_ms, blur_n, canvas.frame, canvas.decode_ms / maxf(canvas.loaded, 1.0), canvas.same_as_server(), net.online, canvas.live_count(), canvas.failed, view.lod, canvas.bytes / 1000])
		if canvas.failed > 0 and not canvas.started():
			ui.hint(ui.t.net)
	_watch_speed(dt)
	cpu_ms = (Time.get_ticks_usec() - t0) / 1000.0

## Занавес: стену открываем, когда на экране всё до последнего мазка и в полной чёткости
func _run_curtain(dt: float) -> void:
	if js_tiles == null:
		return
	curtain_t += dt
	var all := placed and net.online and canvas.settled() and canvas.up_to_date()
	curtain_n = curtain_n + 1 if all else 0
	# Кто-то рисует не отрываясь: полной тишины не дождаться, хватит всего, что было к нашему приходу (уровни сходятся за LODS кадров)
	curtain_f = curtain_f + 1 if placed and net.online and canvas.first_settled() else 0
	curtain_ft = curtain_ft + dt if curtain_f else 0.0
	if curtain_n >= 3 or (curtain_f > WallCanvas.LODS + 1 and curtain_ft > 0.7) or (placed and curtain_t > 20.0 and canvas.known):
		js_tiles.show()
		js_tiles = null
		if JavaScriptBridge.eval("document.visibilityState", true) == "visible":
			net.report({"t": "load", "sec": snappedf(float(JavaScriptBridge.eval("performance.now()", true)) / 1000.0, 0.1)})   # от открытия страницы до стены
		if not no_scale and page.first("seen"):
			ui.hint(ui.t.hello1 if ui.touch else ui.t.hello0, 7.0)
		canvas.hurry = false
	elif not net.online and curtain_t > 6.0:
		js_tiles.say("offline")
	else:
		js_tiles.say("wall")

func _show_pointer() -> void:
	var k: String = WallUI.TOOLS[tool_i]
	var idle := mode == "" and not (card.id and not card.fixed) and not space and not mouse_pan
	var palm := k == "palm" and idle and (drawing or hover) and not card.id
	hand_mark.visible = palm and not ui.hidden_ui
	if palm:
		var r := radius() * 2.0 / WallView.PXM
		var p := view.to_wall(pointer) / WallView.PXM
		var b := Basis(Vector3.BACK, -hand_angle).scaled_local(Vector3(r if hand_right else -r, r, 1.0))
		hand_mark.transform = Transform3D(b, Vector3(p.x, WallView.WALL.y - p.y, 0.006))
		hand_mark.material_override.set_shader_parameter("tint", Vector3(ui.color.r, ui.color.g, ui.color.b))
	ui.show_ring(pointer, radius() * (0.6 if k == "bucket" else 1.0) / WallView.PXM * view.ppm, hover and idle and k != "palm" and not ui.hidden_ui and get_viewport().gui_get_hovered_control() == null)

func _map_tiles() -> Array:
	var out := []
	for x in WallCanvas.NX[4]:
		var t: WallCanvas.Tile = canvas.tiles.get(WallCanvas.key(4, x, 0))
		var p := canvas._look(t) if t and (t.v > 0 or t.surf) else []
		if not p.is_empty():
			out.append([p[0], Rect2(x * 0.4, 0.0, 0.4, 1.6)])
	return out

# ---------- замеры ----------

func _report_frames() -> void:
	if frames.size() < 15:
		return
	var f := frames.duplicate()
	f.sort()
	var total := 0.0
	var slow := 0
	for x in f:
		total += x
		slow += int(x > 0.034)
	net.report({"t": "frames", "stage": 2, "n": f.size(), "fps": snappedf(f.size() / total, 0.1), "p95": snappedf(f[int(f.size() * 0.95)] * 1000.0, 0.1),
		"max": snappedf(f[-1] * 1000.0, 0.1), "slow": slow, "tool": tool_key(), "r": radius(), "ppm": roundi(view.ppm), "lod": view.lod,
		"live": canvas.live_count(), "scale": get_viewport().scaling_3d_scale, "auto": autotest != null})

## Слабый телефон: чуть уменьшаем разрешение сцены, пока не станет плавно
func _watch_speed(dt: float) -> void:
	if not canvas.settled() or dt > 0.25:
		return
	slow_t = maxf(slow_t + (dt if dt > 0.027 else -dt * 0.7), 0.0)
	var vp := get_viewport()
	if slow_t > 1.5 and vp.scaling_3d_scale > 0.72 and not no_scale:
		slow_t = 0.0
		vp.scaling_3d_scale -= 0.15
		view.refresh()
		net.report({"t": "scale", "to": vp.scaling_3d_scale})

class_name WallUI
extends Control
## Ящик с предметами и банками краски, эмалевые кнопки, ползунок размера, мини-карта. Картинки делает assets/blender.
## Ничего не решает сам: шлёт сигналы, а показывает то, что скажет main.

signal tool_picked(i: int)
signal color_picked(c: Color)
signal size_changed(v: float)
signal option_picked(name: String, value: int)
signal stencil_picked(id: int)
signal action(name: String)
signal flag_picked(reason: int)
signal go_to(u: Vector2)      # место на мини-карте, 0..1

const TOOLS := ["spray", "marker", "chalk", "brush", "roller", "pole", "bucket", "palm"]
const COLORS := ["17141f", "ffffff", "d8232f", "f0641e", "f2c51d", "2fae4a", "18a6c4", "1b3f9e", "6a3aa8", "e0379a", "7a4a2a", "f6e7c8",
	"5b5f66", "b9bcc0", "8f1220", "f79a1c", "f7ec6e", "a6d13a", "0f6b4f", "7fd3e8", "2f7de0", "b05fd0", "f6a5c4", "4a2616"]
const TXT := {
	"ru": {"spray": "Баллончик", "marker": "Маркер", "chalk": "Мел", "brush": "Кисть", "roller": "Валик", "pole": "Валик на палке",
		"bucket": "Ведро", "palm": "Ладонь", "wide": "Широкая", "thin": "Тонкая", "acryl": "Акрил", "oil": "Масло", "left": "Левая",
		"right": "Правая", "adult": "Взрослая", "child": "Детская", "pin": "Закрепить", "move": "Подвинуть", "off": "Убрать",
		"closer": "Подойди ближе или возьми валик на палке", "closer2": "Подойди ближе", "wait": "Ведро ещё наполняется",
		"sten1": "Двигай трафарет одним пальцем, двумя поворачивай и меняй размер", "sten2": "Мышь двигает, колесо меняет размер, Shift + колесо поворачивает",
		"sten3": "Крась поверх картона", "hand": "Рука: один палец двигает стену", "pip": "Коснись цвета на стене", "undo0": "Отменять нечего",
		"net": "Нет связи, пробую ещё раз", "offline": "Нет связи со стеной, подключаюсь", "lost": "Связь прервалась, последний мазок не сохранился",
		"undo1": "Отменить можно только в течение минуты", "reload": "Стена обновилась, перезагрузи страницу", "nopalm": "Ладонь ставят без трафарета",
		"flag": "Коснись рисунка, на который жалуешься", "why": "Что не так с этим рисунком?", "why0": "Оскорбление или ненависть", "why1": "Непристойность",
		"why2": "Реклама или спам", "why3": "Испортили чужую работу", "why4": "Другое", "back": "Передумал",
		"flag0": "Жалоба отправлена, модератор посмотрит", "flag1": "Это начальный рисунок стены. Его можно закрасить", "flag2": "Жалоб уже достаточно, спасибо",
		"sound1": "Звук включён", "sound0": "Звук выключен", "menu": "Звук, язык и таймлапс", "history": "Таймлапс стены", "mix": "Смешать свой цвет", "size": "Размер", "stencil": "Трафареты", "pipette": "Пипетка", "undo": "Отменить", "eye": "Спрятать всё лишнее", "handb": "Рука",
		"hello1": "Рисуй одним пальцем. Двумя двигай стену и приближай", "hello0": "Рисуй мышью. Колесо приближает, правая кнопка двигает стену",
		"mute1": "Рисовать на стене тебе больше нельзя, смотреть можно", "mute2": "С этого адреса рисовать пока нельзя, попробуй через час"},
	"en": {"spray": "Spray can", "marker": "Marker", "chalk": "Chalk", "brush": "Brush", "roller": "Roller", "pole": "Pole roller",
		"bucket": "Bucket", "palm": "Handprint", "wide": "Wide", "thin": "Thin", "acryl": "Acrylic", "oil": "Oil", "left": "Left",
		"right": "Right", "adult": "Adult", "child": "Child", "pin": "Fix in place", "move": "Move", "off": "Remove",
		"closer": "Come closer or take the pole roller", "closer2": "Come closer", "wait": "The bucket is still filling up",
		"sten1": "Drag the stencil with one finger, turn and resize with two", "sten2": "Drag to move, wheel to resize, Shift + wheel to turn",
		"sten3": "Paint over the cardboard", "hand": "Hand: one finger moves the wall", "pip": "Touch a colour on the wall", "undo0": "Nothing to undo",
		"net": "No connection, trying again", "offline": "No connection to the wall, reconnecting", "lost": "Connection lost, your last stroke was not saved",
		"undo1": "You can undo only within a minute", "reload": "The wall was updated, reload the page", "nopalm": "Handprints go without a stencil",
		"flag": "Touch the painting you want to report", "why": "What is wrong with this painting?", "why0": "Insult or hate", "why1": "Obscene",
		"why2": "Ads or spam", "why3": "Ruined someone's work", "why4": "Something else", "back": "Never mind",
		"flag0": "Report sent, a moderator will look at it", "flag1": "This is the wall's original artwork. You can paint over it", "flag2": "That is enough reports for now, thank you",
		"sound1": "Sound is on", "sound0": "Sound is off", "menu": "Sound, language, timelapse", "history": "Wall timelapse", "mix": "Mix your own colour", "size": "Size", "stencil": "Stencils", "pipette": "Colour picker", "undo": "Undo", "eye": "Hide the tools", "handb": "Hand",
		"hello1": "Paint with one finger. Move and zoom the wall with two", "hello0": "Paint with the mouse. The wheel zooms, the right button moves the wall",
		"mute1": "You can no longer paint on this wall, but you can look", "mute2": "Painting from this address is paused, try again in an hour"},
}

var t: Dictionary
var lang := ""
var sound_on := true
var free := Rect2()                 # место без панелей
var color := Color(COLORS[2])
var touch := false
var _box := Panel.new()
var _lip := Control.new()
var _recess := Rect2()
var _shelf := Rect2()              # полка с банками
var _tool_max := 90.0
var _lift := PackedFloat32Array([1, 0, 0, 0, 0, 0, 0, 0])
var _tool_btn: Array[Button] = []
var _tools: Array[Control] = []
var _tool_row := HBoxContainer.new()
var _scroll := ScrollContainer.new()
var _colors := GridContainer.new()
var _swatches: Array[Control] = []
var _side := VBoxContainer.new()
var _side_btn := {}
var _slider := VSlider.new()
var _opts := HBoxContainer.new()
var _hint := Label.new()
var _menu: PanelContainer
var _menu_btn: Button
var _menu_rows := {}
var _track := Control.new()
var _mark := StyleBoxFlat.new()
var _map_frame := Panel.new()
var _hint_t := 0.0
var _hint_y := 0.0
var _map := Control.new()
var _map_live := Control.new()
var _map_held := false
var _dots := Control.new()
var _others := PackedVector2Array()   # где рисуют другие, доли стены
var _picker: PanelContainer
var _sten_row: PanelContainer
var _why: PanelContainer
var _flag: Button
var _ring := Control.new()
var _hue := 0.0
var _sat := 0.8
var _val := 0.8
var _sv := ColorRect.new()
var _hs := ColorRect.new()
var ring_r := 0.0
var ring_on := false
var map_view := Rect2(0, 0, 1, 1)
var map_tiles: Callable              # () -> [[текстура, прямоугольник 0..1], ...]
var cur_tool := 0
var hidden_ui := false
var _preview_t := 0.0

const BLUE := preload("res://assets/ui/plate_blue.png")
const YELLOW := preload("res://assets/ui/plate_yellow.png")
const CREAM := Color("fff6e6")
const INK := Color("33200f")

func _button(cb: Callable, size_ := Vector2(48, 48)) -> Button:
	var b := Button.new()
	b.custom_minimum_size = size_
	b.focus_mode = Control.FOCUS_NONE
	b.pressed.connect(cb)
	return b

## Эмалевая табличка, выбранная жёлтая
func _paint_button(b: Button, on: bool) -> void:
	var tex: Texture2D = YELLOW if on else BLUE
	b.add_theme_stylebox_override("normal", PlateBox.make(tex, 3.0, 40.0, 12.0))
	b.add_theme_stylebox_override("hover", PlateBox.make(tex, 3.0, 40.0, 12.0, Color(1.12, 1.12, 1.12)))
	b.add_theme_stylebox_override("pressed", PlateBox.make(tex, 3.0, 40.0, 12.0, Color(0.78, 0.78, 0.78)))
	for k in ["font_color", "font_hover_color", "font_pressed_color"]:
		b.add_theme_color_override(k, INK if on else CREAM)
	if b.get_child_count() and b.get_child(0) is TextureRect and b.has_meta("line"):
		b.get_child(0).modulate = INK.lightened(0.05) if on else Color.WHITE

func _icon_button(icon: String, cb: Callable) -> Button:
	var b := _button(cb)
	_paint_button(b, false)
	var r := TextureRect.new()
	r.texture = load("res://assets/ui/cards.png" if icon == "stencil" else "res://assets/ui/b_%s.svg" % icon)
	if icon != "stencil" and icon != "flag":
		b.set_meta("line", true)
	r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	r.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	r.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_MINSIZE, 2 if icon == "stencil" else 11)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.add_child(r)
	return b

func _ready() -> void:
	if lang == "":
		lang = "ru" if OS.get_locale_language() in ["ru", "uk", "be", "kk"] else "en"
	t = TXT[lang]
	theme = Theme.new()
	theme.default_font = preload("res://assets/ui/rubik.ttf")
	theme.default_font_size = 16
	theme.set_stylebox("panel", "TooltipPanel", _dark(8.0))
	texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ring.draw.connect(_draw_ring)
	add_child(_ring)
	# Ящик: доски и нутро, предметы, передняя планка поверх их низа, банки на полке
	_box.add_theme_stylebox_override("panel", StyleBoxEmpty.new())
	_box.draw.connect(_draw_box)
	add_child(_box)
	_tool_row.add_theme_constant_override("separation", 0)
	_box.add_child(_tool_row)
	for i in TOOLS.size():
		var b := Button.new()
		b.focus_mode = Control.FOCUS_NONE
		b.custom_minimum_size = Vector2(38, 48)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		for s in ["normal", "hover", "pressed"]:
			b.add_theme_stylebox_override(s, StyleBoxEmpty.new())
		b.pressed.connect(func(): tool_picked.emit(i))
		var art := Control.new()
		art.mouse_filter = Control.MOUSE_FILTER_IGNORE
		art.set_anchors_preset(Control.PRESET_FULL_RECT)
		var tex: Texture2D = load("res://assets/ui/%s_a.png" % TOOLS[i])
		art.material = _prop_material(TOOLS[i])
		art.draw.connect(func():
			var up := _lift[i]
			var k: float = {"roller": 0.86, "pole": 1.17}.get(TOOLS[i], 1.0)   # валики рядом: головы на разной высоте
			var w := minf(art.size.x * 1.42, _tool_max / 1.3125) * k * (1.0 + 0.10 * up)
			var h := w * 1.3125
			var r := Rect2((art.size.x - w) * 0.5, art.size.y - h - 11.0 * up, w, h)
			art.draw_texture_rect(tex, Rect2(r.position + Vector2(4.0, 3.0), r.size), false, Color(0, 0, 0, 0.32))
			art.draw_texture_rect(tex, r, false, Color(color, 1.0)))
		b.add_child(art)
		_tool_row.add_child(b)
		_tool_btn.append(b)
		_tools.append(art)
	_lip.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_lip.draw.connect(func():
		var tex := preload("res://assets/ui/lip.png")
		_lip.draw_rect(Rect2(0, _lip.size.y - 1.0, _lip.size.x, 4.0), Color(0, 0, 0, 0.25))
		_lip.draw_texture_rect_region(tex, Rect2(Vector2.ZERO, _lip.size), Rect2(300, 6, minf(_lip.size.x * 2.0, 2100.0), 50)))
	_box.add_child(_lip)
	_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
	_box.add_child(_scroll)
	_colors.add_theme_constant_override("h_separation", 0)
	_colors.add_theme_constant_override("v_separation", 0)
	_scroll.add_child(_colors)
	_mark.bg_color = Color("ffd21f")
	_mark.set_corner_radius_all(3)
	_mark.shadow_color = Color(1, 0.82, 0.12, 0.45)
	_mark.shadow_size = 4
	var tin_mat := _prop_material("tin")
	for i in range(-1, COLORS.size()):
		var c := Color(COLORS[i]) if i >= 0 else Color.WHITE
		var b := _button((func(): _set_color(c)) if i >= 0 else _toggle_picker)
		b.mouse_filter = Control.MOUSE_FILTER_PASS
		for s in ["normal", "hover", "pressed"]:
			b.add_theme_stylebox_override(s, StyleBoxEmpty.new())
		var tex: Texture2D = load("res://assets/ui/tin_a.png" if i >= 0 else "res://assets/ui/mixtin.png")
		var halo := Control.new()
		halo.mouse_filter = Control.MOUSE_FILTER_IGNORE
		halo.set_anchors_preset(Control.PRESET_FULL_RECT)
		var on := func() -> bool: return color.is_equal_approx(c) if i >= 0 else not _is_stock(color)
		halo.draw.connect(func():
			if on.call():
				halo.draw_style_box(_mark, Rect2(5, halo.size.y - 5.0, halo.size.x - 10.0, 5.0)))
		b.add_child(halo)
		var art := Control.new()
		art.mouse_filter = Control.MOUSE_FILTER_IGNORE
		art.set_anchors_preset(Control.PRESET_FULL_RECT)
		if i >= 0:
			art.material = tin_mat
		art.draw.connect(func():
			var w := 60.0 if on.call() else 56.0
			art.draw_texture_rect(tex, Rect2((art.size - Vector2(w, w)) * 0.5 + Vector2(0, -2.0 if on.call() else 0.5), Vector2(w, w)), false, Color(c, 1.0)))
		b.add_child(art)
		_colors.add_child(b)
		_swatches.append(halo)
		_swatches.append(art)
	# Кнопки сбоку
	_side.add_theme_constant_override("separation", 6)
	add_child(_side)
	for a in ["stencil", "hand", "pipette", "undo", "eye"]:
		var b := _icon_button(a, func(): action.emit(a))
		_side.add_child(b)
		_side_btn[a] = b
	_flag = _icon_button("flag", func(): action.emit("flag"))   # отдельно от рисования, в углу
	_side_btn.flag = _flag
	add_child(_flag)
	_menu_btn = _icon_button("menu", func(): action.emit("menu"))
	_side_btn.menu = _menu_btn
	add_child(_menu_btn)
	# Размер
	_slider.focus_mode = Control.FOCUS_NONE
	_slider.step = 0.005
	_slider.max_value = 1.0
	for k in ["slider", "grabber_area", "grabber_area_highlight"]:
		_slider.add_theme_stylebox_override(k, StyleBoxEmpty.new())
	var none := ImageTexture.create_from_image(Image.create_empty(44, 44, false, Image.FORMAT_RGBA8))
	for k in ["grabber", "grabber_highlight", "grabber_disabled"]:
		_slider.add_theme_icon_override(k, none)
	_track.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_track.set_anchors_preset(Control.PRESET_FULL_RECT)
	_track.draw.connect(_draw_slider)
	_slider.add_child(_track)
	_slider.value_changed.connect(func(v):
		_preview_t = 0.8
		_track.queue_redraw()
		size_changed.emit(v))
	add_child(_slider)
	_opts.add_theme_constant_override("separation", 6)
	add_child(_opts)
	# Мини-карта
	_map.clip_contents = true
	_map.draw.connect(func():
		_map.draw_texture_rect(preload("res://assets/minimap.png"), Rect2(Vector2.ZERO, _map.size), false))
	_map.gui_input.connect(func(e):
		if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
			_map_held = e.pressed
		# Кисть, заехавшая сюда со стены, карту не двигает: нажать надо на самой карте
		if _map_held and (e is InputEventMouseButton or (e is InputEventMouseMotion and e.button_mask & 1)):
			go_to.emit((e.position / _map.size).clamp(Vector2.ZERO, Vector2.ONE)))
	add_child(_map)
	_map_live.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var pm := CanvasItemMaterial.new()
	pm.blend_mode = CanvasItemMaterial.BLEND_MODE_PREMULT_ALPHA
	_map_live.material = pm
	_map_live.draw.connect(func():
		if map_tiles.is_valid():
			for q in map_tiles.call():
				_map_live.draw_texture_rect_region(q[0], Rect2(q[1].position * _map.size, q[1].size * _map.size), Rect2(4, 4, 256, 256)))
	_map.add_child(_map_live)
	var frame := Control.new()
	frame.name = "Frame"
	frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	frame.draw.connect(func():
		var r := Rect2(map_view.position * _map.size, map_view.size * _map.size).intersection(Rect2(Vector2.ZERO, _map.size)).grow(-1.0)
		frame.draw_rect(r, Color(0, 0, 0, 0.5), false, 4.0)
		frame.draw_rect(r, Color.WHITE, false, 2.0))
	_map.add_child(frame)
	_dots.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_dots.draw.connect(func():
		var beat := 0.5 + 0.5 * sin(Time.get_ticks_msec() * 0.008)
		for p in _others:
			_dots.draw_circle(p * _map.size, 6.5, Color(0.1, 0.07, 0.05, 0.8))
			_dots.draw_circle(p * _map.size, 3.0 + 2.0 * beat, Color(1.0, 0.83, 0.2)))
	_map.add_child(_dots)
	var fr := PlateBox.make(preload("res://assets/ui/frame.png"), 3.0, 40.0, 0.0)
	fr.centre = false
	_map_frame.add_theme_stylebox_override("panel", fr)
	_map_frame.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(_map_frame)
	# Подсказка
	_hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hint.add_theme_font_size_override("font_size", 18)
	_hint.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	_hint.add_theme_color_override("font_color", CREAM)
	_hint.add_theme_stylebox_override("normal", _dark(16.0))
	_hint.visible = false
	add_child(_hint)
	_build_stencils()
	_build_picker()
	_build_why()
	_build_menu()
	_relabel()

func _dark(pad: float) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = Color(0.13, 0.085, 0.05, 0.88)
	s.set_corner_radius_all(18 if pad > 10.0 else 8)
	s.set_content_margin_all(pad * 0.55)
	s.content_margin_left = pad
	s.content_margin_right = pad
	return s

func _prop_material(name_: String) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = preload("res://shaders/prop.gdshader")
	m.set_shader_parameter("b", load("res://assets/ui/%s_b.png" % name_))
	return m

func _is_stock(c: Color) -> bool:
	for k in COLORS:
		if c.is_equal_approx(Color(k)):
			return true
	return false

func _draw_box() -> void:
	var tex := preload("res://assets/ui/board.png")
	var s := _box.size
	# Доска рисуется двумя половинами от своих краёв: уголки всегда на месте, волокно не тянется
	var k := clampf(2400.0 / s.x, 1.0, 2.0)
	var y := 0.0 if s.y > 100.0 and _recess.size.x < s.x else 120.0
	var to := _shelf if _recess.size.x >= s.x else Rect2(Vector2.ZERO, s)
	var x := 0.0 if s.x > 1500.0 else 70.0      # на тесном экране без уголков, они спорят с банками
	k = minf(k, (2400.0 - x * 2.0) / s.x)
	for i in 2:
		var w := s.x * 0.5
		_box.draw_texture_rect_region(tex, Rect2(i * w, to.position.y, w, to.size.y), Rect2(x if i == 0 else 2400.0 - x - w * k, y, w * k, 240.0 - y))
	_box.draw_rect(Rect2(0, 0, s.x, 1.5), Color(1, 0.85, 0.6, 0.35))
	_box.draw_texture_rect_region(preload("res://assets/ui/recess.png"), _recess, Rect2(0, 0, minf(_recess.size.x * 2.0, 1200.0), 200))
	if _recess.size.x < s.x:
		_box.draw_rect(Rect2(_recess.end.x, 0, 3.0, s.y), Color(0, 0, 0, 0.35))
		_box.draw_rect(Rect2(_recess.end.x + 3.0, 0, 1.5, s.y), Color(1, 0.85, 0.6, 0.3))

## Клин: внизу тонко, наверху толсто. На ручке краска в выбранном цвете
func _draw_slider() -> void:
	var w := _track.size.x * 0.5
	var y0 := 22.0
	var y1 := _track.size.y - 22.0
	for q in [[2.5, Color("2a1c12")], [0.0, Color("efe4d2")]]:
		var a: float = 9.0 + q[0]
		var b: float = 2.0 + q[0]
		_track.draw_circle(Vector2(w, y0), a, q[1], true, -1.0, true)
		_track.draw_circle(Vector2(w, y1), b, q[1], true, -1.0, true)
		_track.draw_colored_polygon(PackedVector2Array([Vector2(w - a, y0), Vector2(w + a, y0), Vector2(w + b, y1), Vector2(w - b, y1)]), q[1])
	var p := Vector2(w, lerpf(y1, y0, _slider.value))
	var r := lerpf(12.0, 19.0, _slider.value)
	_track.draw_circle(p + Vector2(0, 2), r + 2.5, Color(0, 0, 0, 0.35), true, -1.0, true)
	_track.draw_circle(p, r + 2.0, Color("14346b"), true, -1.0, true)
	_track.draw_circle(p, r, CREAM, true, -1.0, true)
	_track.draw_circle(p, r - 3.0, color, true, -1.0, true)

func _popup() -> PanelContainer:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", PlateBox.make(preload("res://assets/ui/paper.png"), 3.0, 66.0, 20.0))
	p.visible = false
	add_child(p)
	return p

func _build_menu() -> void:
	_menu = _popup()
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 8)
	_menu.add_child(v)
	var b := _icon_button("sound", func(): option_picked.emit("sound", 0 if sound_on else 1))
	b.custom_minimum_size = Vector2(196, 50)
	b.get_child(0).set_anchors_and_offsets_preset(Control.PRESET_LEFT_WIDE, Control.PRESET_MODE_MINSIZE, 11)
	b.get_child(0).custom_minimum_size.x = 28
	b.alignment = HORIZONTAL_ALIGNMENT_RIGHT
	v.add_child(b)
	_menu_rows.sound = b
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 8)
	v.add_child(h)
	for l in [["ru", "Русский"], ["en", "English"]]:
		var q := _button(func(): option_picked.emit("lang", 0 if l[0] == "ru" else 1), Vector2(104, 50))
		q.text = l[1]
		h.add_child(q)
		_menu_rows[l[0]] = q
	var f := _icon_button("history", func(): action.emit("history"))   # как менялась стена: client/web/history
	f.custom_minimum_size = Vector2(216, 50)
	f.get_child(0).set_anchors_and_offsets_preset(Control.PRESET_LEFT_WIDE, Control.PRESET_MODE_MINSIZE, 11)
	f.get_child(0).custom_minimum_size.x = 28
	f.alignment = HORIZONTAL_ALIGNMENT_RIGHT
	v.add_child(f)
	_menu_rows.history = f

func toggle_menu() -> void:
	var on := not _menu.visible
	close_popups()
	_menu.visible = on
	layout(size)

func set_sound(on: bool) -> void:
	sound_on = on
	_relabel()

func set_lang(l: String) -> void:
	lang = l
	t = TXT[l]
	_relabel()
	layout(size)

## Все надписи, которые живут долго
func _relabel() -> void:
	for i in TOOLS.size():
		_tool_btn[i].tooltip_text = "%s (%d)" % [t[TOOLS[i]], i + 1]
	for k in _side_btn:
		_side_btn[k].tooltip_text = t["handb" if k == "hand" else k]
	_colors.get_child(0).tooltip_text = t.mix
	_why.find_child("Q", true, false).text = t.why
	var g := _why.find_child("G", true, false)
	for i in 6:
		g.get_child(i).text = t["why%d" % i] if i < 5 else t.back
	_menu_rows.sound.text = t["sound%d" % int(sound_on)]
	_menu_rows.sound.get_child(0).texture = load("res://assets/ui/b_%s.svg" % ("sound" if sound_on else "mute"))
	_menu_rows.history.text = t.history
	_paint_button(_menu_rows.ru, lang == "ru")
	_paint_button(_menu_rows.en, lang == "en")

func _build_stencils() -> void:
	_sten_row = _popup()
	var g := GridContainer.new()
	g.name = "G"
	g.columns = 4
	_sten_row.add_child(g)
	for i in range(1, 8):
		var b := _button(func():
			_sten_row.visible = false
			stencil_picked.emit(i), Vector2(64, 64))
		for k in ["normal", "hover", "pressed"]:
			b.add_theme_stylebox_override(k, StyleBoxEmpty.new())
		var r := TextureRect.new()
		r.texture = load("res://assets/ui/st%d.png" % i)
		r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		r.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_MINSIZE, 3)
		r.mouse_filter = Control.MOUSE_FILTER_IGNORE
		b.add_child(r)
		g.add_child(b)

## Причины жалобы
func _build_why() -> void:
	_why = _popup()
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 6)
	_why.add_child(v)
	var q := Label.new()
	q.name = "Q"
	q.add_theme_color_override("font_color", INK)
	q.add_theme_font_size_override("font_size", 17)
	v.add_child(q)
	var g := GridContainer.new()
	g.name = "G"
	g.add_theme_constant_override("h_separation", 6)
	g.add_theme_constant_override("v_separation", 6)
	g.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.add_child(g)
	for i in 6:
		var b := _button(func():
			_why.visible = false
			flag_picked.emit(i if i < 5 else -1), Vector2(236, 48))
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		b.add_theme_font_size_override("font_size", 16)
		_paint_button(b, false)
		g.add_child(b)

func ask_why() -> void:
	_hint_t = 0.01
	close_popups()
	_why.visible = true
	layout(size)

func _build_picker() -> void:
	_picker = _popup()
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 10)
	_picker.add_child(v)
	var sh := Shader.new()
	sh.code = "shader_type canvas_item; uniform float hue; uniform int bar = 0; vec3 h(vec3 c){vec3 p=abs(fract(c.xxx+vec3(1.,2./3.,1./3.))*6.-3.);return c.z*mix(vec3(1.),clamp(p-1.,0.,1.),c.y);} void fragment(){COLOR=vec4(bar==1?h(vec3(UV.x,1.,1.)):h(vec3(hue,UV.x,1.-UV.y)),1.);}"
	for r in [_sv, _hs]:
		var m := ShaderMaterial.new()
		m.shader = sh
		m.set_shader_parameter("bar", 1 if r == _hs else 0)
		r.material = m
		r.custom_minimum_size = Vector2(260, 170) if r == _sv else Vector2(260, 48)
		v.add_child(r)
		var dot := Control.new()
		dot.mouse_filter = Control.MOUSE_FILTER_IGNORE
		dot.name = "Dot"
		dot.draw.connect(func():
			dot.draw_arc(Vector2.ZERO, 11, 0, TAU, 32, Color.BLACK, 5.0, true)
			dot.draw_arc(Vector2.ZERO, 11, 0, TAU, 32, Color.WHITE, 2.5, true))
		r.add_child(dot)
		r.gui_input.connect(func(e):
			if (e is InputEventMouseButton and e.pressed) or (e is InputEventMouseMotion and e.button_mask & 1):
				var u: Vector2 = (e.position / r.size).clamp(Vector2.ZERO, Vector2.ONE)
				if r == _hs:
					_hue = minf(u.x, 0.999)
				else:
					_sat = u.x
					_val = 1.0 - u.y
				_place_dots()
				color = Color.from_hsv(_hue, _sat, _val)
				_color_changed())

func _place_dots() -> void:
	_sv.material.set_shader_parameter("hue", _hue)
	_sv.get_node("Dot").position = Vector2(_sat, 1.0 - _val) * _sv.size
	_hs.get_node("Dot").position = Vector2(_hue, 0.5) * _hs.size

func _toggle_picker() -> void:
	var on := not _picker.visible
	close_popups()
	_picker.visible = on
	_hue = color.h; _sat = color.s; _val = color.v
	layout(size)
	await get_tree().process_frame
	_place_dots()

func _set_color(c: Color) -> void:
	color = c
	_color_changed()

func _color_changed() -> void:
	_color_changed_quiet()
	color_picked.emit(color)

## Пипетка: цвет сменился, но режим не трогаем
func _color_changed_quiet() -> void:
	for a in _tools:
		a.queue_redraw()
	for b in _swatches:
		b.queue_redraw()
	_track.queue_redraw()

## Закрыть всплывающее; true, если было что закрывать
func close_popups() -> bool:
	var was := _picker.visible or _sten_row.visible or _why.visible or _menu.visible
	if _why.visible:
		_why.visible = false
		flag_picked.emit(-1)
	_picker.visible = false
	_sten_row.visible = false
	_menu.visible = false
	return was

func toggle_stencils() -> void:
	var on := not _sten_row.visible
	close_popups()
	_sten_row.visible = on
	layout(size)

func select_tool(i: int, has_size: bool, v: float) -> void:
	cur_tool = i
	for a in _tools:
		a.queue_redraw()
	_slider.visible = has_size and not hidden_ui
	_slider.set_value_no_signal(v)
	_track.queue_redraw()

func set_size_value(v: float) -> void:
	_slider.value = v

func size_value() -> float:
	return _slider.value

## Переключатели над ящиком: [[имя, [[подпись, значение], ...], выбранное], ...]; одиночная кнопка: [имя, [[подпись, 0]], -1]
func set_options(list: Array) -> void:
	for c in _opts.get_children():
		_opts.remove_child(c)
		c.queue_free()
	for o in list:
		for v in o[1]:
			var b := _button(func(): option_picked.emit(o[0], v[1]))
			b.text = t[v[0]]
			b.add_theme_font_size_override("font_size", 15)
			_paint_button(b, v[1] == o[2])
			_opts.add_child(b)
	layout(size)

func mark(name_: String, on: bool) -> void:
	_paint_button(_side_btn[name_], on)

func hint(text: String, sec := 2.5) -> void:
	_hint.text = text
	_hint_t = sec
	_place_hint()

func _place_hint() -> void:
	var f := _hint.get_theme_font("font")
	var most := minf(size.x - 48.0, 700.0) - 34.0
	_hint.size = Vector2(minf(f.get_string_size(_hint.text, HORIZONTAL_ALIGNMENT_LEFT, -1, 18).x + 2.0, most) + 34.0, 0)
	_hint.size.y = _hint.get_minimum_size().y
	_hint.position = Vector2((size.x - _hint.size.x) * 0.5, _hint_y)

func set_hidden(h: bool) -> void:
	hidden_ui = h
	for c in [_box, _slider, _opts, _map, _map_frame]:
		c.visible = not h
	for k in _side_btn:
		_side_btn[k].visible = not h or k == "eye"
	_side_btn.eye.modulate.a = 0.55 if h else 1.0
	close_popups()
	layout(size)

func _process(dt: float) -> void:
	for i in _lift.size():
		var goal := 1.0 if i == cur_tool else 0.0
		if _lift[i] != goal:
			_lift[i] = move_toward(lerpf(_lift[i], goal, minf(dt * 14.0, 1.0)), goal, dt)
			_tools[i].queue_redraw()
	if not _others.is_empty():
		_dots.queue_redraw()
	if _hint_t > 0.0:
		_hint_t -= dt
		_hint.modulate.a = clampf(_hint_t * 3.0, 0.0, 1.0)
		_hint.visible = _hint_t > 0.0
	if _preview_t > 0.0:
		_preview_t -= dt
		_ring.queue_redraw()

func show_ring(p: Vector2, r: float, on: bool) -> void:
	if _ring.position != p or ring_r != r or ring_on != on:
		_ring.position = p
		ring_r = r
		ring_on = on
		_ring.queue_redraw()

func _draw_ring() -> void:
	var at := []
	if ring_on:
		at.append(Vector2.ZERO)
	if _preview_t > 0.0:
		at.append(free.get_center() - _ring.position)
	for o in at:
		_ring.draw_arc(o, ring_r, 0, TAU, 64, Color(0, 0, 0, 0.45), 3.0, true)
		_ring.draw_arc(o, ring_r, 0, TAU, 64, Color(1, 1, 1, 0.85), 1.5, true)
	if _preview_t > 0.0 and not ring_on:
		_ring.draw_circle(at[-1], ring_r, Color(color, 0.35))

func refresh_map(view: Rect2) -> void:
	map_view = view
	_map.get_node("Frame").queue_redraw()

## Где сейчас рисуют другие, p в пикселях стены
func show_others(p: PackedVector2Array, wall: Vector2) -> void:
	_others.clear()
	for q in p:
		_others.append(q / wall)
	_dots.queue_redraw()

func refresh_map_paint() -> void:
	_map_live.queue_redraw()

func layout(s: Vector2) -> void:
	size = s
	var low := s.x > s.y and s.y < 520.0
	var wide := s.x >= 1150.0 and not low
	var h := 0.0
	_colors.columns = 13 if wide else 25
	if low:
		h = 60.0
		_tool_max = 82.0
		_tool_row.position = Vector2(6, -14)
		_tool_row.size = Vector2(minf(s.x * 0.5, 8 * 56.0), 72)
		_recess = Rect2(0, 0, _tool_row.size.x + 10, h)
		_shelf = Rect2(_recess.end.x + 4, 0, s.x - _recess.end.x - 4, h)
		_scroll.position = Vector2(_recess.end.x + 6, 6)
		_scroll.size = Vector2(s.x - _recess.end.x - 10, 48)
	elif wide:
		h = 108.0
		_tool_max = 136.0
		var cw := 13 * 48.0
		var tw := minf(s.x - cw - 60, 8 * 82.0)
		var x := (s.x - tw - cw - 30) * 0.5
		_tool_row.position = Vector2(x, -18)
		_tool_row.size = Vector2(tw, 123)
		_recess = Rect2(maxf(x - 14, 0.0), 0, tw + 28, h)
		_shelf = Rect2(_recess.end.x, 0, s.x - _recess.end.x, h)
		_scroll.position = Vector2(x + tw + 30, 6)
		_scroll.size = Vector2(cw, 96)
	else:
		h = 122.0
		_tool_max = 94.0
		_recess = Rect2(0, 0, s.x, 70)
		_shelf = Rect2(0, 68, s.x, h - 68)
		_scroll.size = Vector2(minf(s.x - 8, 25 * 48.0), 48)
		_scroll.position = Vector2((s.x - _scroll.size.x) * 0.5, h - 51)
		_tool_row.size = Vector2(minf(s.x - 8, 8 * 80.0), 86)
		_tool_row.position = Vector2((s.x - _tool_row.size.x) * 0.5, -17)
	_box.position = Vector2(0, s.y - h)
	_box.size = Vector2(s.x, h)
	_lip.position = Vector2(_recess.position.x, _recess.end.y - 10.0)
	_lip.size = Vector2(_recess.size.x, 10.0)
	_box.queue_redraw()
	_lip.queue_redraw()
	for a in _tools:
		a.queue_redraw()
	free = Rect2(0, 0, s.x, s.y if hidden_ui else s.y - h)
	# Мини-карта сверху по центру
	var mw := minf(s.x - 24.0, 460.0 if wide else (300.0 if low else 380.0))
	_map.size = Vector2(mw, mw / 4.0)
	_map.position = Vector2((s.x - mw) * 0.5, 8)
	_map_live.size = _map.size
	_map_frame.position = _map.position - Vector2(6, 6)
	_map_frame.size = _map.size + Vector2(12, 12)
	var top := 8.0 if low or wide else _map.position.y + _map.size.y + 12.0
	var bottom := s.y - h - 10.0
	_side.position = Vector2(8, top if low else maxf(top, bottom - 5 * 54 - 60.0))
	_side.add_theme_constant_override("separation", 2 if low else 6)
	_flag.position = Vector2(s.x - 56, 8.0 if low or wide else top)
	_menu_btn.position = _flag.position - Vector2(54, 0)
	_hint_y = _map.position.y + _map.size.y + 14.0 if low or wide else _flag.position.y + 58.0
	_place_hint()
	_menu.reset_size()
	_menu.position = Vector2(s.x - _menu.size.x - 4.0, _flag.position.y + 50.0)
	var sh := minf(bottom - maxf(top, _flag.position.y + 58.0), 340.0)
	_slider.size = Vector2(44, sh)
	if not low and not wide:
		bottom -= 80.0   # на узком экране под ползунком переключатели
		sh = minf(sh, bottom - maxf(top, _flag.position.y + 58.0))
		_slider.size.y = sh
	_slider.position = Vector2(s.x - 52, bottom - sh)
	if not low and not wide:
		bottom += 80.0
	_opts.reset_size()
	var ow := _opts.get_combined_minimum_size()
	_opts.position = Vector2((s.x - ow.x) * 0.5, bottom - ow.y - (18.0 if low else (34.0 if wide else 26.0)))
	_why.get_child(0).get_node("G").columns = 2 if s.x > 560.0 else 1
	_why.reset_size()
	_why.position = ((free.size - _why.size) * 0.5).max(Vector2(4, 4))
	_sten_row.get_node("G").columns = 7 if s.x > 560.0 else 4
	for p in [_sten_row, _picker]:
		p.reset_size()
		p.position = Vector2(clampf(66.0 if p == _sten_row else (s.x - p.size.x) * 0.5, 8.0, maxf(s.x - p.size.x - 8.0, 8.0)), maxf(bottom - p.size.y, 4.0))
	refresh_map(map_view)

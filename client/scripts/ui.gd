class_name WallUI
extends Control
## Черновой интерфейс этапа 1: деревянный ящик с предметами, цвета, ползунок размера, мини-карта.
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
		"mute1": "You can no longer paint on this wall, but you can look", "mute2": "Painting from this address is paused, try again in an hour"},
}

var t: Dictionary
var free := Rect2()                 # место без панелей
var color := Color(COLORS[2])
var touch := false
var _box := Panel.new()
var _wood := NinePatchRect.new()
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
var _hint_t := 0.0
var _map := Control.new()
var _map_live := Control.new()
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

func _style(c: Color, rad := 12, border := Color.TRANSPARENT, pad := 10) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = c
	s.set_corner_radius_all(rad)
	s.set_border_width_all(3 if border.a > 0.0 else 0)
	s.border_color = border
	s.content_margin_left = pad
	s.content_margin_right = pad
	return s

func _button(cb: Callable, size_ := Vector2(48, 48)) -> Button:
	var b := Button.new()
	b.custom_minimum_size = size_
	b.focus_mode = Control.FOCUS_NONE
	b.pressed.connect(cb)
	return b

func _paint_button(b: Button, on: bool) -> void:
	var c := Color("8a6239") if on else Color("3a2a1ee0")
	b.add_theme_stylebox_override("normal", _style(c, 12, Color("ffd21f") if on else Color.TRANSPARENT))
	b.add_theme_stylebox_override("hover", _style(c.lightened(0.08), 12, Color("ffd21f") if on else Color.TRANSPARENT))
	b.add_theme_stylebox_override("pressed", _style(c.darkened(0.15), 12, Color("ffd21f") if on else Color.TRANSPARENT))

func _icon_button(icon: String, cb: Callable) -> Button:
	var b := _button(cb)
	_paint_button(b, false)
	var r := TextureRect.new()
	r.texture = load("res://assets/ui/b_%s.svg" % icon)
	r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
	r.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_CENTERED
	r.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	r.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_MINSIZE, 9)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	b.add_child(r)
	return b

func _ready() -> void:
	t = TXT["ru" if OS.get_locale_language() in ["ru", "uk", "be", "kk"] else "en"]
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ring.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_ring.draw.connect(_draw_ring)
	add_child(_ring)
	# Ящик
	_box.add_theme_stylebox_override("panel", StyleBoxEmpty.new())
	add_child(_box)
	_wood.texture = preload("res://assets/ui/wood.png")
	_wood.axis_stretch_horizontal = NinePatchRect.AXIS_STRETCH_MODE_TILE
	_wood.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_box.add_child(_wood)
	_tool_row.add_theme_constant_override("separation", 0)
	_box.add_child(_tool_row)
	var slot := _style(Color(1, 0.84, 0.35, 0.22), 10, Color(1, 0.82, 0.13, 0.8))
	slot.set_border_width_all(2)
	for i in TOOLS.size():
		var b := Button.new()
		b.focus_mode = Control.FOCUS_NONE
		b.custom_minimum_size = Vector2(44, 48)
		b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		for s in ["normal", "hover", "pressed"]:
			b.add_theme_stylebox_override(s, StyleBoxEmpty.new())
		b.tooltip_text = "%s (%d)" % [t[TOOLS[i]], i + 1]
		b.pressed.connect(func(): tool_picked.emit(i))
		var art := Control.new()
		art.mouse_filter = Control.MOUSE_FILTER_IGNORE
		art.texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
		art.set_anchors_preset(Control.PRESET_FULL_RECT)
		var layers := [load("res://assets/ui/%s.svg" % TOOLS[i]), load("res://assets/ui/%s_c.svg" % TOOLS[i]), load("res://assets/ui/%s_t.svg" % TOOLS[i])]
		art.draw.connect(func():
			var on := cur_tool == i
			var h := art.size.y * (1.16 if on else 0.98)
			var w := h * 64.0 / 84.0
			if w > art.size.x * 1.12:
				w = art.size.x * 1.12
				h = w * 84.0 / 64.0
			var r := Rect2((art.size.x - w) * 0.5, art.size.y - h - (9.0 if on else -4.0), w, h)
			if on:
				art.draw_style_box(slot, Rect2(2, 2, art.size.x - 4, art.size.y - 2))
			art.draw_texture_rect(layers[0], r, false)
			art.draw_texture_rect(layers[1], r, false, color)
			art.draw_texture_rect(layers[2], r, false))
		b.add_child(art)
		_tool_row.add_child(b)
		_tools.append(art)
	# Цвета
	_scroll.vertical_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	_scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_SHOW_NEVER
	_box.add_child(_scroll)
	_colors.add_theme_constant_override("h_separation", 0)
	_colors.add_theme_constant_override("v_separation", 0)
	_scroll.add_child(_colors)
	var mix := _icon_button("mix", _toggle_picker)
	mix.mouse_filter = Control.MOUSE_FILTER_PASS
	_colors.add_child(mix)
	for i in COLORS.size():
		var c := Color(COLORS[i])
		var b := _button(func(): _set_color(c))
		b.mouse_filter = Control.MOUSE_FILTER_PASS
		for s in ["normal", "hover", "pressed"]:
			b.add_theme_stylebox_override(s, StyleBoxEmpty.new())
		b.draw.connect(func():
			var o := b.size * 0.5
			var on := color.is_equal_approx(c)
			b.draw_circle(o + Vector2(0, 2), 19.0, Color(0, 0, 0, 0.35), true, -1.0, true)
			b.draw_circle(o, 21.0 if on else 18.0, Color("ffd21f") if on else c.darkened(0.35), true, -1.0, true)
			b.draw_circle(o, 17.0, c, true, -1.0, true)
			b.draw_arc(o, 12.0, PI * 1.05, PI * 1.6, 12, Color(1, 1, 1, 0.45), 3.0, true))
		_colors.add_child(b)
		_swatches.append(b)
	# Кнопки сбоку
	_side.add_theme_constant_override("separation", 6)
	add_child(_side)
	for a in ["stencil", "hand", "pipette", "undo", "eye"]:
		var b := _icon_button(a, func(): action.emit(a))
		_side.add_child(b)
		_side_btn[a] = b
	_flag = _icon_button("flag", func(): action.emit("flag"))   # отдельно от рисования, в углу
	_side_btn.flag = _flag
	_flag.tooltip_text = t.flag
	add_child(_flag)
	# Размер
	_slider.focus_mode = Control.FOCUS_NONE
	_slider.step = 0.005
	_slider.max_value = 1.0
	var track := _style(Color("00000066"), 6, Color.TRANSPARENT, 6)
	_slider.add_theme_stylebox_override("slider", track)
	var fill := _style(Color("ffffffb0"), 6, Color.TRANSPARENT, 6)
	_slider.add_theme_stylebox_override("grabber_area", fill)
	_slider.add_theme_stylebox_override("grabber_area_highlight", fill)
	var knob := _knob()
	for k in ["grabber", "grabber_highlight", "grabber_disabled"]:
		_slider.add_theme_icon_override(k, knob)
	_slider.value_changed.connect(func(v):
		_preview_t = 0.8
		size_changed.emit(v))
	add_child(_slider)
	_opts.add_theme_constant_override("separation", 6)
	add_child(_opts)
	# Мини-карта
	_map.clip_contents = true
	_map.draw.connect(func():
		_map.draw_texture_rect(preload("res://assets/minimap.png"), Rect2(Vector2.ZERO, _map.size), false))
	_map.gui_input.connect(func(e):
		if (e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT) or (e is InputEventMouseMotion and e.button_mask & 1):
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
		frame.draw_rect(Rect2(Vector2.ZERO, _map.size), Color(0.23, 0.16, 0.12), false, 4.0)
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
	# Подсказка
	_hint.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	_hint.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	_hint.mouse_filter = Control.MOUSE_FILTER_IGNORE
	_hint.add_theme_font_size_override("font_size", 18)
	_hint.add_theme_constant_override("outline_size", 8)
	_hint.add_theme_color_override("font_outline_color", Color(0, 0, 0, 0.75))
	add_child(_hint)
	_build_stencils()
	_build_picker()
	_build_why()

func _knob() -> Texture2D:
	var im := Image.create_empty(40, 40, false, Image.FORMAT_RGBA8)
	for y in 40:
		for x in 40:
			var d := Vector2(x - 19.5, y - 19.5).length()
			var c := Color("fff6e6") if d < 15.0 else Color("3a2a1e")
			c.a = clampf(19.5 - d, 0.0, 1.0)
			im.set_pixel(x, y, c)
	return ImageTexture.create_from_image(im)

func _popup() -> PanelContainer:
	var p := PanelContainer.new()
	var s := _style(Color("2e2118f2"), 14, Color("6b4a2c"))
	s.set_content_margin_all(10)
	p.add_theme_stylebox_override("panel", s)
	p.visible = false
	add_child(p)
	return p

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
		_paint_button(b, false)
		var r := TextureRect.new()
		r.texture = load("res://assets/ui/st%d.png" % i)
		r.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		r.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT, Control.PRESET_MODE_MINSIZE, 5)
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
	q.text = t.why
	q.add_theme_font_size_override("font_size", 17)
	v.add_child(q)
	var g := GridContainer.new()
	g.name = "G"
	g.add_theme_constant_override("h_separation", 6)
	g.add_theme_constant_override("v_separation", 6)
	v.add_child(g)
	for i in 6:
		var b := _button(func():
			_why.visible = false
			flag_picked.emit(i if i < 5 else -1), Vector2(236, 46))
		b.text = t["why%d" % i] if i < 5 else t.back
		b.add_theme_font_size_override("font_size", 16)
		_paint_button(b, false)
		b.add_theme_stylebox_override("normal", _style(Color("5a4029"), 10))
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
	_picker.visible = not _picker.visible
	_sten_row.visible = false
	_hue = color.h; _sat = color.s; _val = color.v
	layout(size)
	await get_tree().process_frame
	_place_dots()

func _set_color(c: Color) -> void:
	color = c
	_color_changed()

func _color_changed() -> void:
	for a in _tools:
		a.queue_redraw()
	for b in _swatches:
		b.queue_redraw()
	color_picked.emit(color)

## Пипетка: цвет сменился, но режим не трогаем
func _color_changed_quiet() -> void:
	for a in _tools:
		a.queue_redraw()
	for b in _swatches:
		b.queue_redraw()

## Закрыть всплывающее; true, если было что закрывать
func close_popups() -> bool:
	var was := _picker.visible or _sten_row.visible or _why.visible
	if _why.visible:
		_why.visible = false
		flag_picked.emit(-1)
	_picker.visible = false
	_sten_row.visible = false
	return was

func toggle_stencils() -> void:
	_sten_row.visible = not _sten_row.visible
	_picker.visible = false
	layout(size)

func select_tool(i: int, has_size: bool, v: float) -> void:
	cur_tool = i
	for a in _tools:
		a.queue_redraw()
	_slider.visible = has_size and not hidden_ui
	_slider.set_value_no_signal(v)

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

func set_hidden(h: bool) -> void:
	hidden_ui = h
	for c in [_box, _slider, _opts, _map]:
		c.visible = not h
	for k in _side_btn:
		_side_btn[k].visible = not h or k == "eye"
	_side_btn.eye.modulate.a = 0.55 if h else 1.0
	close_popups()
	layout(size)

func _process(dt: float) -> void:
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
	var tool_h := 50.0 if low else (60.0 if not wide else 84.0)
	var h := 0.0
	_colors.columns = 13 if wide else 25
	if low:
		h = 60.0
		_tool_row.position = Vector2(6, 6)
		_tool_row.size = Vector2(minf(s.x * 0.5, 8 * 56.0), tool_h)
		_scroll.position = Vector2(_tool_row.size.x + 14, 6)
		_scroll.size = Vector2(s.x - _tool_row.size.x - 20, 48)
	elif wide:
		h = 108.0
		var cw := 13 * 48.0
		var tw := minf(s.x - cw - 60, 8 * 82.0)
		var x := (s.x - tw - cw - 30) * 0.5
		_tool_row.position = Vector2(x, 14)
		_tool_row.size = Vector2(tw, tool_h)
		_scroll.position = Vector2(x + tw + 30, 6)
		_scroll.size = Vector2(cw, 96)
	else:
		h = 122.0
		_scroll.size = Vector2(minf(s.x - 8, 25 * 48.0), 48)
		_scroll.position = Vector2((s.x - _scroll.size.x) * 0.5, h - 54)
		_tool_row.size = Vector2(minf(s.x - 8, 8 * 80.0), tool_h - 4)
		_tool_row.position = Vector2((s.x - _tool_row.size.x) * 0.5, 6)
	_box.position = Vector2(0, s.y - h)
	_box.size = Vector2(s.x, h)
	_wood.size = _box.size
	free = Rect2(0, 0, s.x, s.y if hidden_ui else s.y - h)
	# Мини-карта сверху по центру
	var mw := minf(s.x - 24.0, 460.0 if wide else (300.0 if low else 380.0))
	_map.size = Vector2(mw, mw / 4.0)
	_map.position = Vector2((s.x - mw) * 0.5, 8)
	_map_live.size = _map.size
	_hint.position = Vector2(70, _map.position.y + _map.size.y + 8)
	_hint.size = Vector2(s.x - 140, 60)
	var top := 8.0 if low or wide else _map.position.y + _map.size.y + 10.0
	var bottom := s.y - h - 10.0
	_side.position = Vector2(8, top if low else maxf(top, bottom - 5 * 54 - 60.0))
	_side.add_theme_constant_override("separation", 2 if low else 6)
	_flag.position = Vector2(s.x - 56, 8.0 if low or wide else top)
	var sh := minf(bottom - maxf(top, _flag.position.y + 58.0), 340.0)
	_slider.size = Vector2(44, sh)
	if not low and not wide:
		bottom -= 58.0   # на узком экране под ползунком переключатели
		sh = minf(sh, bottom - top - 58.0)
		_slider.size.y = sh
	_slider.position = Vector2(s.x - 52, bottom - sh)
	if not low and not wide:
		bottom += 58.0
	_opts.reset_size()
	var ow := _opts.get_combined_minimum_size()
	_opts.position = Vector2((s.x - ow.x) * 0.5, bottom - ow.y - (0.0 if low else 4.0))
	_why.get_child(0).get_node("G").columns = 2 if s.x > 560.0 else 1
	_why.reset_size()
	_why.position = ((free.size - _why.size) * 0.5).max(Vector2(4, 4))
	_sten_row.get_node("G").columns = 7 if s.x > 560.0 else 4
	for p in [_sten_row, _picker]:
		p.reset_size()
		p.position = Vector2(clampf(66.0 if p == _sten_row else (s.x - p.size.x) * 0.5, 8.0, maxf(s.x - p.size.x - 8.0, 8.0)), maxf(bottom - p.size.y, 4.0))
	refresh_map(map_view)

class_name TileSurface
extends Node
## Живая плитка на видеокарте: два SubViewport без очистки, цвет и материал, 256 px и поля по 4.
## Команды копятся и выполняются одним проходом в flush().

const SIZE := 264
const G := 4

static var _mats: Array[ShaderMaterial] = []

var views: Array[SubViewport] = []
var ready_to_show := false      # хоть раз отрисована
var origin := Vector2i.ZERO     # левый верхний пиксель плитки на её уровне
var _root: Array[Node2D] = []
var _temp: Array[Node] = []   # команды на ближайший кадр
var _sent: Array[Node] = []   # уже отправленные
var _dirty := false

static func dab_material(mode: int) -> ShaderMaterial:
	if _mats.is_empty():
		for i in 3:
			var m := ShaderMaterial.new()
			m.shader = preload("res://shaders/dab.gdshader")
			m.set_shader_parameter("stamps", preload("res://shared/stamps.png"))
			m.set_shader_parameter("out_mode", i)
			var c := StrokePath.cfg
			for k in c.order:
				m.set_shader_parameter(k, float(c[k]))
			var p: Array[Vector3] = []
			for n in ["aero", "acryl", "oil", "ink", "chalk"]:
				p.append(Vector3(c[n + "_height"], c[n + "_gloss"], c[n + "_cover"]))
			m.set_shader_parameter("paints", p)
			_mats.append(m)
	return _mats[mode]

func _init() -> void:
	for i in 2:
		var vp := SubViewport.new()
		vp.size = Vector2i(SIZE, SIZE)
		vp.transparent_bg = true
		vp.disable_3d = true
		vp.gui_disable_input = true
		vp.render_target_clear_mode = SubViewport.CLEAR_MODE_NEVER
		vp.render_target_update_mode = SubViewport.UPDATE_DISABLED
		var root := Node2D.new()
		vp.add_child(root)
		add_child(vp)
		views.append(vp)
		_root.append(root)

func tex(i: int) -> Texture2D:
	return views[i].get_texture()

func _drop_temp() -> void:
	for n in _temp:
		n.free()
	_temp.clear()

func _rect(i: int, shader: Shader, src: Texture2D, r: Rect2) -> ShaderMaterial:
	var q := ColorRect.new()
	q.position = r.position
	q.size = r.size
	var m := ShaderMaterial.new()
	m.shader = shader
	m.set_shader_parameter("src", src)
	q.material = m
	_root[i].add_child(q)
	_temp.append(q)
	_dirty = true
	return m

## Начать заново с картинки: своей (shift 0) или куска более мелкого уровня
func reset(color: Texture2D, mat: Texture2D, shift := 0, src_origin := Vector2i.ZERO) -> void:
	if _dirty:
		_drop_temp()
	for i in 2:
		var m := _rect(i, preload("res://shaders/blit.gdshader"), mat if i else color, Rect2(0, 0, SIZE, SIZE))
		m.set_shader_parameter("origin", Vector2(origin))
		m.set_shader_parameter("src_origin", Vector2(src_origin if shift else origin))
		m.set_shader_parameter("shift", shift)

## Четверть плитки из соседа более крупного уровня; at в пикселях этой плитки
func down(color: Texture2D, mat: Texture2D, at: Vector2i) -> void:
	for i in 2:
		_rect(i, preload("res://shaders/down.gdshader"), mat if i else color, Rect2(at + Vector2i(G, G), Vector2(128, 128)))

func dabs(mesh: ArrayMesh) -> void:
	for i in 2:
		var mi := MeshInstance2D.new()
		mi.mesh = mesh
		mi.material = dab_material(i)
		mi.position = Vector2(G, G) - Vector2(origin)
		_root[i].add_child(mi)
		_temp.append(mi)
	_dirty = true

## Отправить накопленное на отрисовку в этом кадре. Прошлые команды к этому моменту уже нарисованы
func flush() -> void:
	if not _dirty:
		return
	_dirty = false
	ready_to_show = true
	for v in views:
		v.render_target_update_mode = SubViewport.UPDATE_ONCE
	begin_frame()
	_sent = _temp
	_temp = []

## Убрать то, что уже нарисовано в прошлых кадрах
func begin_frame() -> void:
	for n in _sent:
		n.free()
	_sent.clear()

func recycle() -> void:
	begin_frame()
	_drop_temp()
	_dirty = false
	ready_to_show = false

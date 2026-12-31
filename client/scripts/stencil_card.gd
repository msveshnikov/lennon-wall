class_name StencilCard
extends Node3D
## Картонный трафарет на стене: место, поворот, размер и своя краска, которую видит только автор

const SHEET := 512

var id := 0
var pos := Vector2.ZERO       # центр, пиксели стены
var angle := 0.0              # радианы, по часовой
var side := 256.0             # сторона, пиксели стены
var fixed := false
var _vp := SubViewport.new()
var _root := Node2D.new()
var _card := MeshInstance3D.new()
var _shadow := MeshInstance3D.new()
var _sent: Array[Node] = []

func _ready() -> void:
	_vp.size = Vector2i(SHEET, SHEET)
	_vp.transparent_bg = true
	_vp.disable_3d = true
	_vp.gui_disable_input = true
	_vp.render_target_clear_mode = SubViewport.CLEAR_MODE_ONCE
	_vp.render_target_update_mode = SubViewport.UPDATE_ONCE
	add_child(_vp)
	_vp.add_child(_root)
	for m in [_shadow, _card]:
		m.mesh = QuadMesh.new()
		m.mesh.size = Vector2.ONE
		var s := ShaderMaterial.new()
		s.shader = preload("res://shaders/card.gdshader")
		s.set_shader_parameter("stamps", preload("res://shared/stamps.png"))
		s.set_shader_parameter("concrete", preload("res://assets/concrete.png"))
		s.set_shader_parameter("paint", _vp.get_texture())
		s.set_shader_parameter("shadow", 1.0 if m == _shadow else 0.0)
		s.render_priority = 1 if m == _shadow else 2
		m.material_override = s
		add_child(m)
	visible = false

func put(i: int, p: Vector2, size_px: float) -> void:
	id = i
	pos = p
	side = size_px
	angle = 0.0
	fixed = false
	visible = true
	_vp.render_target_clear_mode = SubViewport.CLEAR_MODE_ONCE
	_vp.render_target_update_mode = SubViewport.UPDATE_ONCE
	for m in [_shadow, _card]:
		m.material_override.set_shader_parameter("id", i)
	place()

func remove() -> void:
	id = 0
	visible = false

func place() -> void:
	side = clampf(side, 80.0, 1024.0)
	pos = pos.clamp(Vector2.ZERO, WallView.WALL * WallView.PXM)
	# Мазок хранит угол в 1/1024 оборота, картон показываем так же, чтобы не расходились
	angle = roundf(fposmod(angle, TAU) / TAU * 1024.0) / 1024.0 * TAU
	var m := Vector3(pos.x / WallView.PXM, WallView.WALL.y - pos.y / WallView.PXM, 0.0)
	var s := roundf(side) / WallView.PXM
	var lift := 0.010 if fixed else 0.03
	_card.transform = Transform3D(Basis(Vector3.BACK, -angle).scaled_local(Vector3(s, s, 1)), m + Vector3(0, 0, 0.004))
	_shadow.transform = Transform3D(Basis(Vector3.BACK, -angle).scaled_local(Vector3(s, s, 1)), m + Vector3(lift * 0.8, -lift, 0.002))
	_card.material_override.set_shader_parameter("opacity", 1.0 if fixed else 0.86)

func apply(p: StrokePath) -> void:
	if id == 0 or not fixed:
		return
	p.sten = id
	p.sten_pos = Vector2i((pos * 8.0).round())
	p.sten_angle = int(roundf(angle / TAU * 1024.0)) & 1023
	p.sten_size = int(roundf(side))

## Та же сетка мазка, но на листе картона
func paint(mesh: ArrayMesh) -> void:
	var mi := MeshInstance2D.new()
	mi.mesh = mesh
	mi.material = TileSurface.dab_material(2)
	var k := SHEET / side
	mi.transform = Transform2D(-angle, Vector2(k, k), 0.0, Vector2.ZERO) * Transform2D(0.0, -pos)
	mi.transform.origin += Vector2(SHEET, SHEET) * 0.5
	_root.add_child(mi)
	_sent.append(mi)
	_vp.render_target_update_mode = SubViewport.UPDATE_ONCE

func begin_frame() -> void:
	for n in _sent:
		n.free()
	_sent.clear()

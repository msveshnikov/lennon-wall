class_name TileSurface
extends Node
## Плитка на видеокарте: два SubViewport без очистки, цвет и материал.
## Рисуется только в те кадры, когда есть новые отпечатки.

const SIZE := 256
const FMT := (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) \
	| (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT) | Mesh.ARRAY_FLAG_USE_2D_VERTICES

var views: Array[SubViewport] = []
var _blits: Array[ColorRect] = []
var _mesh := ArrayMesh.new()
var _todo: Array[PackedFloat32Array] = []
var _base: Array = []       # плитка сервера, которую надо положить первой
var _clear := false
var _dirty := false

func _init() -> void:
	for mode in 2:
		var vp := SubViewport.new()
		vp.size = Vector2i(SIZE, SIZE)
		vp.transparent_bg = true
		vp.disable_3d = true
		vp.gui_disable_input = true
		vp.render_target_clear_mode = SubViewport.CLEAR_MODE_ONCE
		vp.render_target_update_mode = SubViewport.UPDATE_ONCE
		var blit := ColorRect.new()
		blit.size = Vector2(SIZE, SIZE)
		blit.material = ShaderMaterial.new()
		blit.material.shader = preload("res://shaders/blit.gdshader")
		blit.visible = false
		vp.add_child(blit)
		var mi := MeshInstance2D.new()
		mi.mesh = _mesh
		var m := ShaderMaterial.new()
		m.shader = preload("res://shaders/dab.gdshader")
		m.set_shader_parameter("stamps", preload("res://shared/stamps.png"))
		m.set_shader_parameter("out_mode", mode)
		var c := StrokePath.cfg
		for k in ["spray_extent", "spray_falloff", "spray_drop_alpha", "spray_drop_every", "spray_quant", "min_alpha", "brush_half_len", "brush_half_add",
				"brush_alpha", "brush_shade_lo", "brush_shade_amp", "brush_ridge", "brush_lag", "brush_tex_len"]:
			m.set_shader_parameter(k, float(c[k]))
		var p: Array[Vector3] = []
		for n in ["aero", "acryl", "oil"]:
			p.append(Vector3(c[n + "_height"], c[n + "_gloss"], c[n + "_cover"]))
		m.set_shader_parameter("paints", p)
		mi.material = m
		vp.add_child(mi)
		add_child(vp)
		views.append(vp)
		_blits.append(blit)

func add_dabs(d: PackedFloat32Array) -> void:
	if d.size() > 0:
		_todo.append(d)
		_dirty = true

## Начать с плитки сервера; дальше поверх лягут отпечатки из add_dabs
func reset(color_tex: Texture2D, mat_tex: Texture2D) -> void:
	_todo.clear()
	_base = [color_tex, mat_tex]
	_dirty = true

func clear() -> void:
	_todo.clear()
	_base = []
	_clear = true
	_dirty = true

func flush() -> void:
	if not _dirty:
		return
	_dirty = false
	_build()
	_todo.clear()
	for i in 2:
		_blits[i].visible = not _base.is_empty()
		if not _base.is_empty():
			_blits[i].material.set_shader_parameter("src", _base[i])
		if _clear:
			views[i].render_target_clear_mode = SubViewport.CLEAR_MODE_ONCE
		views[i].render_target_update_mode = SubViewport.UPDATE_ONCE
	_base = []
	_clear = false

func _build() -> void:
	_mesh.clear_surfaces()
	var ext_s: float = StrokePath.cfg.spray_extent
	var ha: float = StrokePath.cfg.brush_half_len
	var hb: float = StrokePath.cfg.brush_half_add
	var lag: float = StrokePath.cfg.brush_lag
	var verts := PackedVector2Array()
	var cols := PackedColorArray()
	var uvs := PackedVector2Array()
	var c0 := PackedFloat32Array()
	var c1 := PackedFloat32Array()
	var idx := PackedInt32Array()
	for d in _todo:
		for o in range(0, d.size(), StrokePath.REC):
			var x := d[o]
			var y := d[o + 1]
			var dx := d[o + 2]
			var dy := d[o + 3]
			var r := d[o + 8]
			var a := r * ext_s + 1.0
			var b := a
			var spray := (int(d[o + 9]) & 3) == 0
			if spray:
				dx = 1.0
				dy = 0.0
			else:
				a = (r * ha + hb) * (1.0 + lag) + 1.0
				b = r + 1.0
			var reach := a + b
			if x < -reach or y < -reach or x > SIZE + reach or y > SIZE + reach:
				continue
			var ux := dx * a
			var uy := dy * a
			var wx := -dy * b
			var wy := dx * b
			var base := verts.size()
			verts.append(Vector2(x - ux - wx, y - uy - wy))
			verts.append(Vector2(x + ux - wx, y + uy - wy))
			verts.append(Vector2(x + ux + wx, y + uy + wy))
			verts.append(Vector2(x - ux + wx, y - uy + wy))
			var col := Color(d[o + 10], d[o + 11], d[o + 12])
			var uv := Vector2(r, d[o + 9])
			var q0 := d.slice(o, o + 4)
			var q1 := d.slice(o + 4, o + 8)
			for i in 4:
				cols.append(col)
				uvs.append(uv)
				c0.append_array(q0)
				c1.append_array(q1)
			idx.append_array(PackedInt32Array([base, base + 1, base + 2, base, base + 2, base + 3]))
	if idx.is_empty():
		return
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = verts
	arr[Mesh.ARRAY_COLOR] = cols
	arr[Mesh.ARRAY_TEX_UV] = uvs
	arr[Mesh.ARRAY_CUSTOM0] = c0
	arr[Mesh.ARRAY_CUSTOM1] = c1
	arr[Mesh.ARRAY_INDEX] = idx
	_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, FMT)

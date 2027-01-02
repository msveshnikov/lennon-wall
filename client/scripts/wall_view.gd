class_name WallView
extends Node3D
## Улица и камера. 1 единица = 1 м, стена в плоскости z = 0, x 0..20, y 0..5.
## Стена параллельна экрану, поэтому пересчёт касания в точку стены линейный.

const PXM := 512.0
const WALL := Vector2(20.0, 5.0)
const HALF_TAN := 0.30          # половина угла обзора по меньшей стороне экрана

var canvas: WallCanvas
var cam := Camera3D.new()
var center := Vector2(16.3, 2.4) # куда смотрим, метры, y вверх
var ppm := 100.0                # точек экрана на метр
var ppm_min := 20.0
var ppm_max := 800.0
var screen := Vector2(1100, 720)
var inset := Rect2(0, 0, 1100, 720)  # часть экрана, свободная от панелей
var vel := Vector2.ZERO
var dpr := 1.0
var still := false              # листва замерла: снимки в проверках сравниваются по точкам
var lod := 3
var _cells: Array[MeshInstance3D] = []
var _state: Array = []
var _quad := QuadMesh.new()
var _shader := preload("res://shaders/wall3d.gdshader")
var _moved := true
var _started := false

func _ready() -> void:
	cam.near = 0.05
	cam.far = 200.0
	add_child(cam)
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color(0.62, 0.74, 0.88)
	add_child(env)
	_quad.size = Vector2.ONE
	_build_street()

func tan_v() -> float:
	return HALF_TAN * (screen.y / minf(screen.x, screen.y))

# ---------- камера ----------

func layout(s: Vector2, free: Rect2, ratio: float) -> void:
	var first := inset.size == Vector2(1100, 720) and screen == Vector2(1100, 720)
	screen = s
	inset = free
	dpr = ratio
	ppm_min = minf(free.size.x / 20.8, free.size.y / 6.2)
	ppm_max = minf(s.x, s.y) / 0.45
	if first:
		ppm = free.size.y / 5.9
	ppm = clampf(ppm, ppm_min, ppm_max)
	cam.fov = rad_to_deg(2.0 * atan(tan_v()))
	_clamp()

func place() -> Array:
	return [center, ppm, screen]

func to_wall(p: Vector2) -> Vector2:
	var m := _screen_to_m(p)
	return Vector2(m.x, WALL.y - m.y) * PXM

func to_screen(px: Vector2) -> Vector2:
	var m := Vector2(px.x / PXM, WALL.y - px.y / PXM)
	return Vector2(m.x - center.x, center.y - m.y) * ppm + screen * 0.5

func _screen_to_m(p: Vector2) -> Vector2:
	var q := (p - screen * 0.5) / ppm
	return center + Vector2(q.x, -q.y)

func pan(d: Vector2) -> void:
	center += Vector2(-d.x, d.y) / ppm
	_clamp()

func zoom_at(p: Vector2, k: float) -> void:
	var a := _screen_to_m(p)
	ppm = clampf(ppm * k, ppm_min, ppm_max)
	center += a - _screen_to_m(p)
	_clamp()

func look_at_x(m: Vector2) -> void:
	center = m + (screen * 0.5 - inset.get_center()) * Vector2(1, -1) / ppm
	vel = Vector2.ZERO
	_clamp()

## Если стена больше экрана, её край можно подвести к середине свободного места; если меньше, она видна целиком
func _clamp() -> void:
	var off := (screen * 0.5 - inset.get_center()) * Vector2(1, -1) / ppm
	var half := inset.size * 0.5 / ppm
	var c := center - off
	for i in 2:
		var lim := maxf(half[i] - 0.35 * half[i], 0.0)
		if WALL[i] < half[i] * 2.0:
			var slack := half[i] - WALL[i] * 0.5   # стена целиком остаётся на экране
			c[i] = clampf(c[i], WALL[i] * 0.5 - slack, WALL[i] * 0.5 + slack)
		else:
			c[i] = clampf(c[i], minf(lim, WALL[i] * 0.5), maxf(WALL[i] - lim, WALL[i] * 0.5))
	center = c + off
	# Глаза всегда выше мостовой, иначе камни закроют стену снизу. Нижний край стены при этом остаётся доступен
	center.y = maxf(center.y, clampf((inset.end.y - screen.y * 0.5) / ppm * 0.6, 0.04, 0.6))
	_moved = true

func distance() -> float:
	return screen.y / (2.0 * tan_v() * ppm)

func visible_px() -> Rect2:
	var a := to_wall(Vector2.ZERO)
	var b := to_wall(screen)
	return Rect2(a, b - a).intersection(Rect2(Vector2.ZERO, WALL * PXM))

# ---------- кадр ----------

func update(dt: float) -> void:
	if vel.length() > 4.0:
		pan(vel * dt)
		vel *= exp(-4.5 * dt)
	else:
		vel = Vector2.ZERO
	if canvas.started() and not _started:
		_started = true
		_moved = true
	if _moved:
		_moved = false
		cam.position = Vector3(center.x, center.y, distance())
		var l := log(PXM / (ppm * dpr * get_viewport().scaling_3d_scale)) / log(2.0)
		lod = clampi(ceili(l - 0.35), 0, WallCanvas.LODS - 1)
		canvas.set_view(visible_px(), lod)
	_show_cells()

func refresh() -> void:
	_moved = true

func _show_cells() -> void:
	var side := WallCanvas.T << lod
	var r := visible_px()
	var n := 0
	if r.has_area():
		var x1 := mini(int(r.end.x / side), WallCanvas.NX[lod] - 1)
		var y1 := mini(int(r.end.y / side), WallCanvas.NY[lod] - 1)
		for y in range(int(r.position.y / side), y1 + 1):
			for x in range(int(r.position.x / side), x1 + 1):
				_cell(n, x, y, side / PXM)
				n += 1
	for i in range(n, _cells.size()):
		_cells[i].visible = false

func _cell(i: int, x: int, y: int, size_m: float) -> void:
	if i >= _cells.size():
		var mi := MeshInstance3D.new()
		mi.mesh = _quad
		mi.material_override = wall_material()
		add_child(mi)
		_cells.append(mi)
		_state.append([])
	var c := _cells[i]
	c.visible = true
	var p := canvas.picture(lod, x, y)
	var st := [lod, x, y, p[0], p[1], p[2]]
	if _state[i] == st:
		return
	_state[i] = st
	var a := Vector2(x, y) * size_m
	var s := Vector2(size_m, size_m).min(WALL - a)
	c.position = Vector3(a.x + s.x * 0.5, WALL.y - a.y - s.y * 0.5, 0.0)
	c.scale = Vector3(s.x, s.y, 1.0)
	var m: ShaderMaterial = c.material_override
	var k := s / size_m
	m.set_shader_parameter("color_t", p[0])
	m.set_shader_parameter("mat_t", p[1])
	m.set_shader_parameter("cell", Vector4(a.x, a.y, s.x, s.y))
	m.set_shader_parameter("sub", Vector4(p[2].x, p[2].y, p[2].z * k.x, p[2].z * k.y))
	m.set_shader_parameter("lod", float(p[3]))
	m.set_shader_parameter("near_view", 1.0 if lod == 0 else 0.0)

# ---------- улица ----------

func _street_material(shader: Shader) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = shader
	m.set_shader_parameter("concrete", preload("res://assets/concrete.png"))
	m.set_shader_parameter("leaf_shade", preload("res://assets/shade.png"))
	m.set_shader_parameter("breeze", 0.0 if still else 1.0)
	return m

func wall_material() -> ShaderMaterial:
	var m := _street_material(_shader)
	m.set_shader_parameter("macro", preload("res://assets/macro.png"))
	m.set_shader_parameter("aero_gloss", float(StrokePath.cfg.aero_gloss))
	return m

func _mesh(st: SurfaceTool, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	mi.material_override = mat
	add_child(mi)
	return mi

static func _face(st: SurfaceTool, a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, col: Color) -> void:
	for v in [a, b, c, a, c, d]:
		st.set_normal(n)
		st.set_color(col)
		st.add_vertex(v)

static func _box(st: SurfaceTool, a: Vector3, b: Vector3, col: Color) -> void:
	_face(st, Vector3(a.x, a.y, b.z), Vector3(b.x, a.y, b.z), Vector3(b.x, b.y, b.z), Vector3(a.x, b.y, b.z), Vector3.BACK, col)
	_face(st, Vector3(a.x, b.y, a.z), Vector3(b.x, b.y, a.z), Vector3(b.x, b.y, b.z), Vector3(a.x, b.y, b.z), Vector3.UP, col)
	_face(st, Vector3(a.x, a.y, a.z), Vector3(b.x, a.y, a.z), Vector3(b.x, a.y, b.z), Vector3(a.x, a.y, b.z), Vector3.DOWN, col)
	_face(st, Vector3(a.x, a.y, a.z), Vector3(a.x, b.y, a.z), Vector3(a.x, b.y, b.z), Vector3(a.x, a.y, b.z), Vector3.LEFT, col)
	_face(st, Vector3(b.x, a.y, a.z), Vector3(b.x, b.y, a.z), Vector3(b.x, b.y, b.z), Vector3(b.x, a.y, b.z), Vector3.RIGHT, col)

func _build_street() -> void:
	var roof := _street_material(preload("res://shaders/roof.gdshader"))
	# Продолжение стены за опорами, чуть утоплено и без краски
	var blank := ImageTexture.create_from_image(Image.create_empty(8, 8, false, Image.FORMAT_RGBA8))
	for i in 2:
		var mi := MeshInstance3D.new()
		mi.mesh = _quad
		mi.position = Vector3(-10.0 if i == 0 else 30.0, 2.5, -0.10)
		mi.scale = Vector3(20, 5, 1)
		var m := wall_material()
		m.set_shader_parameter("color_t", blank)
		m.set_shader_parameter("mat_t", blank)
		m.set_shader_parameter("cell", Vector4(0, 0, 20, 5))
		m.set_shader_parameter("near_view", 0.0)
		mi.material_override = m
		add_child(mi)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var grey := Color(0.60, 0.59, 0.57)
	_box(st, Vector3(-0.42, 0, -0.2), Vector3(0, 5, 0.09), grey)
	_box(st, Vector3(20, 0, -0.2), Vector3(20.42, 5, 0.09), grey)
	_box(st, Vector3(-20, 5.0, -0.5), Vector3(40, 5.09, 0.15), Color(0.66, 0.65, 0.62))
	# Скат под черепицей
	_face(st, Vector3(-20, 5.09, 0.2), Vector3(40, 5.09, 0.2), Vector3(40, 5.36, -0.2), Vector3(-20, 5.36, -0.2), Vector3(0, 0.83, 0.56), Color(0.30, 0.13, 0.08))
	_mesh(st, roof)
	# Черепица: полуцилиндры в два ряда и конёк
	st = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var seg := 7
	for i in seg:
		var a := PI * i / seg
		var b := PI * (i + 1) / seg
		for e in 1:
			var p := Vector3(-cos(a) * 0.088, sin(a) * 0.075, 0)
			var q := Vector3(-cos(b) * 0.088, sin(b) * 0.075, 0)
			var nn := Vector3(-cos((a + b) * 0.5), sin((a + b) * 0.5), 0)
			_face(st, p + Vector3(0, 0, 0.15), q + Vector3(0, 0, 0.15), q * Vector3(0.86, 0.86, 1) + Vector3(0, 0, -0.17), p * Vector3(0.86, 0.86, 1) + Vector3(0, 0, -0.17), nn, Color(0.60, 0.31, 0.22))
			# торец: толщина черепка и тень внутри
			_face(st, p + Vector3(0, 0, 0.15), q + Vector3(0, 0, 0.15), q * 0.78 + Vector3(0, 0, 0.15), p * 0.78 + Vector3(0, 0, 0.15), Vector3.BACK, Color(0.52, 0.28, 0.20))
			_face(st, p * 0.78 + Vector3(0, 0, 0.13), q * 0.78 + Vector3(0, 0, 0.13), Vector3(0, 0, 0.13), Vector3(0, 0, 0.13), Vector3.DOWN, Color(0.10, 0.05, 0.03))
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.use_colors = true
	mm.mesh = st.commit()
	var count := 316
	mm.instance_count = count * 3
	var rng := RandomNumberGenerator.new()
	rng.seed = 5
	for i in count:
		for row in 3:
			var basis_ := Basis(Vector3.RIGHT, 0.59 + rng.randfn(0, 0.02)) * Basis(Vector3.UP, rng.randfn(0, 0.025))
			var pos := Vector3(-20.0 + i * 0.19 + rng.randfn(0, 0.004), 5.135 + 0.135 * row, 0.115 - 0.20 * row)
			if row == 2:
				basis_ = Basis(Vector3.UP, PI * 0.5 + rng.randfn(0, 0.03)) * Basis(Vector3.RIGHT, rng.randfn(0, 0.03))
				pos = Vector3(-20.0 + i * 0.19, 5.36, -0.2)
			mm.set_instance_transform(i * 3 + row, Transform3D(basis_, pos))
			mm.set_instance_color(i * 3 + row, Color.WHITE)
			mm.set_instance_custom_data(i * 3 + row, Color(rng.randf_range(0.72, 1.22), 0, 0))
	var tiles := MultiMeshInstance3D.new()
	tiles.multimesh = mm
	tiles.material_override = roof
	add_child(tiles)
	# Мостовая
	var ground := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(90, 60)
	ground.mesh = plane
	ground.position = Vector3(10, 0, 20)
	var gm := _street_material(preload("res://shaders/street.gdshader"))
	gm.set_shader_parameter("stone", preload("res://assets/cobble.png"))
	ground.material_override = gm
	add_child(ground)
	_build_leaves()
	# Небо и листва
	var back := MeshInstance3D.new()
	back.mesh = _quad
	back.scale = Vector3(160, 60, 1)
	back.position = Vector3(10, 28, -7)
	var bm := ShaderMaterial.new()
	bm.shader = preload("res://shaders/backdrop.gdshader")
	bm.set_shader_parameter("pic", preload("res://assets/backdrop.jpg"))
	back.material_override = bm
	add_child(back)

## Опавшие листья: больше всего их намело к стене
func _build_leaves() -> void:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for q in [Vector2(0, 0), Vector2(1, 0), Vector2(1, 1), Vector2(0, 0), Vector2(1, 1), Vector2(0, 1)]:
		st.set_uv(q)
		st.add_vertex(Vector3(q.x - 0.5, 0, q.y - 0.5))
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_custom_data = true
	mm.mesh = st.commit()
	mm.instance_count = 1700
	var rng := RandomNumberGenerator.new()
	rng.seed = 12
	for i in mm.instance_count:
		var z := 0.05 - log(rng.randf_range(0.02, 1.0)) * 0.38 if i % 5 < 3 else rng.randf_range(0.2, 13.0)
		var x := rng.randf_range(-9.0, 29.0)
		if i % 5 < 3 and sin(x * 1.3) + sin(x * 0.47 + 2.0) < rng.randf_range(-1.6, 1.2):   # кучками
			z += rng.randf_range(0.3, 2.0)
		var s := rng.randf_range(0.15, 0.27)
		var b := Basis(Vector3.UP, rng.randf() * TAU) * Basis(Vector3.RIGHT, rng.randfn(0, 0.22)) * Basis(Vector3.BACK, rng.randfn(0, 0.22))
		mm.set_instance_transform(i, Transform3D(b.scaled(Vector3(s, s, s)), Vector3(x, 0.012 + rng.randf() * 0.02 + 0.02 * exp(-z * 3.0), z)))
		mm.set_instance_custom_data(i, Color(rng.randi() % 4, rng.randf_range(0.65, 1.15), 0, 0))
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	mi.material_override = _street_material(preload("res://shaders/leaf.gdshader"))
	mi.material_override.set_shader_parameter("pic", preload("res://assets/leaves.png"))
	add_child(mi)

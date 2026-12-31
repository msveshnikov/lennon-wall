class_name PaintStroke
extends RefCounted
## Мазок на экране: отпечатки -> сетка из прямоугольников в координатах стены.
## Одна сетка годится для всех плиток, которых касается мазок, и для картона трафарета.
## Мазок состоит из кусков: каждый кусок соответствует порции, которой сервер даёт номер seq.

const FMT := (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) \
	| (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT) | Mesh.ARRAY_FLAG_USE_2D_VERTICES

class Batch:
	var verts := PackedVector2Array()
	var cols := PackedColorArray()
	var uvs := PackedVector2Array()
	var c0 := PackedFloat32Array()
	var c1 := PackedFloat32Array()

	func mesh() -> ArrayMesh:
		var m := ArrayMesh.new()
		if verts.is_empty():
			return m
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = verts
		arr[Mesh.ARRAY_COLOR] = cols
		arr[Mesh.ARRAY_TEX_UV] = uvs
		arr[Mesh.ARRAY_CUSTOM0] = c0
		arr[Mesh.ARRAY_CUSTOM1] = c1
		arr[Mesh.ARRAY_INDEX] = PaintStroke.indices(verts.size() / 4)
		m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, PaintStroke.FMT)
		return m

	func add(b: Batch) -> void:
		verts.append_array(b.verts)
		cols.append_array(b.cols)
		uvs.append_array(b.uvs)
		c0.append_array(b.c0)
		c1.append_array(b.c1)

static var _idx := PackedInt32Array()

static func indices(quads: int) -> PackedInt32Array:
	var have := _idx.size() / 6
	if have < quads:
		_idx.resize(quads * 2 * 6)
		for i in range(have, quads * 2):
			var b := i * 4
			var o := i * 6
			_idx[o] = b; _idx[o + 1] = b + 1; _idx[o + 2] = b + 2
			_idx[o + 3] = b; _idx[o + 4] = b + 2; _idx[o + 5] = b + 3
	return _idx.slice(0, quads * 6)

## Кусок мазка: то, что ушло на сервер одной порцией
class Piece:
	var stroke: PaintStroke
	var seq := 0               # номер от сервера, 0 пока не подтверждён
	var idx := 0               # порядок появления на этом экране
	var keys: Array[int] = []  # задетые плитки
	var dabs := 0
	var batch := Batch.new()
	var ready_mesh: ArrayMesh
	func mesh() -> ArrayMesh:
		return ready_mesh if ready_mesh else batch.mesh()
	func close() -> void:
		if batch:
			ready_mesh = batch.mesh()
			batch = null

static var _count := 0

var path: StrokePath
var action := 0            # номер действия для отмены: клякса и её потёки отменяются вместе
var piece: Piece           # куда идут новые отпечатки

# связь
var id := 0                # номер мазка на сервере
var local := -1            # номер в этом подключении, -1 пока не отправлен
var part := 0              # сколько порций отправлено
var hold := false          # ещё может оказаться жестом, на сервер не отправляем
var every := 50            # мс между порциями
var sent_ms := 0
var out: Array[Vector2i] = []   # точки, которые ещё не ушли
var over := false          # закончен
var gone := false          # отменён
var wait := {}             # номер порции -> кусок

func _init(p: StrokePath) -> void:
	path = p

func cut(seq := 0) -> Piece:
	if piece:
		piece.close()
	piece = Piece.new()
	piece.stroke = self
	piece.seq = seq
	_count += 1
	piece.idx = _count
	return piece

## Отпечатки -> вершины. В rects складывает задетые прямоугольники, по одному на отпечаток
func build(d: PackedFloat32Array, rects: Array[Rect2]) -> Batch:
	var res := Batch.new()
	var c := StrokePath.cfg
	var t := path.tool
	var pk := t | ((path.variant & 3) << 3) | (path.paint << 5) | (path.sten << 8)
	var sc := Vector2(path.sten_pos) / 8.0
	var sa := path.sten_angle * TAU / 1024.0
	var ux_ := Vector2(cos(sa), sin(sa)) / path.sten_size
	var uy_ := Vector2(-sin(sa), cos(sa)) / path.sten_size
	var half := Vector2(0.5, 0.5)
	for o in range(0, d.size(), StrokePath.REC):
		var p := Vector2(d[o], d[o + 1])
		var r := d[o + 7] / 8.0
		var a := Vector2.RIGHT
		var b := Vector2.DOWN
		if t == StrokePath.BRUSH or t == StrokePath.ROLLER:
			a = Vector2(d[o + 2], d[o + 3])
			b = Vector2(-a.y, a.x) * (r + 1.0)
			if t == StrokePath.BRUSH:
				a *= (r * c.brush_half_len + c.brush_half_add) * (1.0 + c.brush_lag) + 1.0
			else:
				a *= r * c.roller_half_len + c.roller_half_add + 1.0
		else:
			var k: float = r + 2.0
			if t == StrokePath.SPRAY:
				k = r * c.spray_extent + 1.0
			elif t == StrokePath.PALM:
				k = r * 1.42 + 1.0
			a *= k
			b *= k
		var q := PackedVector2Array([p - a - b, p + a - b, p + a + b, p - a + b])
		res.verts.append_array(q)
		var e := a.abs() + b.abs()
		rects.append(Rect2(p - e, e * 2.0))
		var c0 := d.slice(o, o + 4)
		var c1 := PackedFloat32Array([d[o + 4], d[o + 5], d[o + 6], pk + (int(d[o + 7]) << 11)])
		for i in 4:
			res.cols.append(path.color)
			res.c0.append_array(c0)
			res.c1.append_array(c1)
			if path.sten:
				var l := q[i] - sc
				res.uvs.append(Vector2(l.dot(ux_), l.dot(uy_)) + half)
			else:
				res.uvs.append(Vector2.ZERO)
	return res

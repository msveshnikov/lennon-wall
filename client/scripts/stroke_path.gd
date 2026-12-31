class_name StrokePath
extends RefCounted
## Путь мазка: точки -> отпечатки. Пара на сервере: renderer/src/lib.rs, impl Stroke.
## Менять только вместе. Координаты в пикселях плитки, шаг 1/8.

const REC := 14  # чисел на отпечаток

static var cfg: Dictionary

var tool := 0
var paint := 0
var color := Color.WHITE
var r := 16.0
var rng_seed := 0

var _n := 0
var _k := 0
var _dist := 0.0
var _need := 0.0
var _lx := 0.0
var _ly := 0.0
var _cx := 0.0
var _cy := 0.0

static func hash3(x: int, y: int, s: int) -> int:
	var h := (x * 374761393 + y * 668265263 + s * 2246822519) & 0xffffffff
	h ^= h >> 13
	h = (h * 1274126177) & 0xffffffff
	return h ^ (h >> 16)

func _amount() -> float:
	if tool == 0:
		return cfg.spray_flow * 2.0 * cfg.spray_flow_ref / (cfg.spray_flow_ref + r)
	return maxf(1.0 - _dist / (cfg.brush_load_len * r), 0.0)

func _step() -> float:
	if tool == 0:
		return maxf(r * cfg.spray_spacing, 0.75)
	return (r * cfg.brush_half_len + cfg.brush_half_add) * cfg.brush_spacing

func _emit(x: float, y: float, dx: float, dy: float, out: PackedFloat32Array) -> void:
	var rnd := hash3(_k, 77, rng_seed) & 0x7fffff
	out.append_array(PackedFloat32Array([x, y, dx, dy, _dist, _amount(), rnd, paint,
		r, tool + 4 * (rng_seed & 3), color.r, color.g, color.b, 0.0]))
	_k += 1

func _line(ax: float, ay: float, bx: float, by: float, out: PackedFloat32Array) -> void:
	var vx := bx - ax
	var vy := by - ay
	var length := sqrt(vx * vx + vy * vy)
	if length < 1e-9:
		return
	var dx := vx / length
	var dy := vy / length
	var step := _step()
	var t := 0.0
	while _need <= length - t:
		t += _need
		_dist += _need
		_need = step
		_emit(ax + dx * t, ay + dy * t, dx, dy, out)
	_need -= length - t
	_dist += length - t

func point(x: float, y: float, out: PackedFloat32Array) -> void:
	_n += 1
	if _n == 1:
		_lx = x; _ly = y; _cx = x; _cy = y
		_need = 0.0
		if tool == 0:
			_emit(x, y, 1.0, 0.0, out)
			_need = _step()
		return
	if x == _lx and y == _ly:
		if tool == 0:
			_emit(_cx, _cy, 1.0, 0.0, out)
		return
	var cx := _cx
	var cy := _cy
	var mx := (_lx + x) * 0.5
	var my := (_ly + y) * 0.5
	var approx := sqrt((_lx - cx) * (_lx - cx) + (_ly - cy) * (_ly - cy)) + sqrt((mx - _lx) * (mx - _lx) + (my - _ly) * (my - _ly))
	var n := clampf(ceilf(approx / 4.0), 1.0, 64.0)
	var px := cx
	var py := cy
	var i := 1.0
	while i <= n:
		var t := i / n
		var q := 1.0 - t
		var nx := q * q * cx + 2.0 * q * t * _lx + t * t * mx
		var ny := q * q * cy + 2.0 * q * t * _ly + t * t * my
		_line(px, py, nx, ny, out)
		px = nx
		py = ny
		i += 1.0
	_cx = mx; _cy = my
	_lx = x; _ly = y

func end(out: PackedFloat32Array) -> void:
	if _n == 0:
		return
	_line(_cx, _cy, _lx, _ly, out)
	if _k == 0:
		# Одиночное касание кистью: короткий мазок сверху вниз
		var q := r * 0.5
		_line(_lx, _ly - q, _lx, _ly + q, out)

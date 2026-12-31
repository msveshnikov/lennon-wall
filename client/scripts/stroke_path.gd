class_name StrokePath
extends RefCounted
## Путь мазка: точки -> отпечатки. Пара на сервере: renderer/src/lib.rs, impl Stroke.
## Менять только вместе. Координаты в пикселях стены, шаг 1/8.

enum {SPRAY, BRUSH, MARKER, CHALK, ROLLER, SPLAT, PALM}
enum {AERO, ACRYL, OIL, INK, CHALKY}
const REC := 8  # чисел на отпечаток: x, y, dx, dy, путь, плотность, случайное, радиус в 1/8 px

static var cfg: Dictionary

var tool := 0
var variant := 0          # щетина; у баллончика 1 = тонкая насадка
var paint := 0
var color := Color.WHITE
var r := 16.0
var rng_seed := 0
var angle := 0            # куда смотрит ладонь, 1/1024 оборота
var mirror := false
var sten := 0             # трафарет 1..7, 0 нет
var sten_pos := Vector2i.ZERO   # центр, 1/8 px
var sten_angle := 0       # 1/1024 оборота
var sten_size := 256      # сторона картона, px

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
	match tool:
		SPRAY:
			return cfg.spray_flow * (cfg.thin_flow if variant & 1 else 1.0) * 2.0 * cfg.spray_flow_ref / (cfg.spray_flow_ref + r)
		BRUSH:
			return maxf(1.0 - _dist / (cfg.brush_load_len * r), 0.0)
		ROLLER:
			return maxf(1.0 - _dist / (cfg.roller_load * r), 0.0)
		PALM:
			return -1.0 if mirror else 1.0
	return 1.0

func _step() -> float:
	match tool:
		SPRAY:
			return maxf(r * cfg.spray_spacing, 0.75)
		BRUSH:
			return (r * cfg.brush_half_len + cfg.brush_half_add) * cfg.brush_spacing
		MARKER:
			return maxf(r * cfg.marker_spacing, 0.5)
		CHALK:
			return maxf(r * cfg.chalk_spacing, 0.5)
	return (r * cfg.roller_half_len + cfg.roller_half_add) * cfg.roller_spacing

func _emit(x: float, y: float, dx: float, dy: float, rr: float, out: PackedFloat32Array) -> void:
	out.append_array(PackedFloat32Array([x, y, dx, dy, _dist, _amount(), hash3(_k, 77, rng_seed) & 0x7fffff, floorf(rr * 8.0 + 0.5)]))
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
		_emit(ax + dx * t, ay + dy * t, dx, dy, r, out)
	_need -= length - t
	_dist += length - t

## Ведро: клякса и брызги вокруг
func _splat(x: float, y: float, out: PackedFloat32Array) -> void:
	_emit(x, y, 1.0, 0.0, r, out)
	for i in 10 + hash3(1, 5, rng_seed) % 9:
		var a := hash3(i, 11, rng_seed)
		var b := hash3(i, 12, rng_seed)
		var ang := (a & 4095) * (TAU / 4096.0)
		var far := r * (0.75 + 0.75 * ((a >> 12) & 1023) / 1024.0)
		var q := (b & 1023) / 1024.0
		_emit(x + cos(ang) * far, y + sin(ang) * far, 1.0, 0.0, maxf(r * (0.03 + 0.10 * q * q), 2.0), out)

func point(x: float, y: float, out: PackedFloat32Array) -> void:
	_n += 1
	if _n == 1:
		_lx = x; _ly = y; _cx = x; _cy = y
		_need = 0.0
		match tool:
			SPRAY, MARKER, CHALK:
				_emit(x, y, 1.0, 0.0, r, out)
				_need = _step()
			SPLAT:
				_splat(x, y, out)
			PALM:
				_emit(x, y, cos(angle * TAU / 1024.0), sin(angle * TAU / 1024.0), r, out)
		return
	if tool >= SPLAT:
		return
	if x == _lx and y == _ly:
		if tool == SPRAY:
			_emit(_cx, _cy, 1.0, 0.0, r, out)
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
	if _n == 0 or tool >= SPLAT:
		return
	_line(_cx, _cy, _lx, _ly, out)
	if _k == 0:
		# Одиночное касание кистью или валиком: короткий мазок сверху вниз
		var q := r * 0.5
		_line(_lx, _ly - q, _lx, _ly + q, out)

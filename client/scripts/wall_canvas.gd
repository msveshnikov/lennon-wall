class_name WallCanvas
extends Node
## Вся стена плитками. Уровень 0 рисуется точно, мелкие уровни собираются из него усреднением.
## Плитка бывает «спящей» (картинка с сервера) и «живой» (на видеокарте, по ней рисовали).

signal progress(done: int, total: int)

const T := 256
const G := 4
const LODS := 7
const NX: Array[int] = [40, 20, 10, 5, 3, 2, 1]
const NY: Array[int] = [10, 5, 3, 2, 1, 1, 1]
const UNDO_MAX := 20
const BAKE_DABS := 2500          # столько старых отпечатков плитка держит до запекания
const COARSE := 3                # уровни от этого и мельче держим в памяти всегда

class Tile:
	var lod := 0
	var x := 0
	var y := 0
	var state := 0               # 0 не загружена, 1 грузится, 2 готова
	var c: Texture2D
	var m: Texture2D
	var packed: Array = []       # вытесненная живая плитка, сжатые [цвет, материал]
	var surf: TileSurface
	var ck: TileSurface          # запечённые старые мазки
	var strokes: Array[PaintStroke] = []
	var dirty := {}              # изменившиеся дети: ключ -> true
	var chg := Rect2i()          # что изменилось в этом кадре, пиксели уровня
	var used := 0
	var parts: Array = [null, null]
	func origin() -> Vector2i:
		return Vector2i(x, y) * T

var base_url := ""
var version := 1
var target_lod := 0              # уровень, который сейчас на экране
var max_live := 140
var max_cached := 160
var tiles := {}
var actions: Array = []          # [номер, [мазки]]
var blank: ImageTexture
var frame := 0
var visible_keys := {}
var loaded := 0
var failed := 0
var _have: Array = []            # по уровням: множество непустых плиток
var _live: Array[Tile] = []
var _pool: Array[TileSurface] = []
var _http: Array[HTTPRequest] = []
var _busy: Array = []
var _queue: Array[Tile] = []
var _arrived: Array = []         # [плитка, что, байты]
var _action := 0
var _cur: Array[PaintStroke] = []
var _retry_at := {}

func _ready() -> void:
	var im := Image.create_empty(TileSurface.SIZE, TileSurface.SIZE, false, Image.FORMAT_RGBA8)
	blank = ImageTexture.create_from_image(im)
	for i in 12:
		var h := HTTPRequest.new()
		h.timeout = 20.0
		h.accept_gzip = false
		h.request_completed.connect(_on_http.bind(i))
		add_child(h)
		_http.append(h)
		_busy.append(null)

static func key(lod: int, x: int, y: int) -> int:
	return (lod << 16) | (y << 8) | x

func start(url: String) -> void:
	base_url = url
	var h := HTTPRequest.new()
	h.accept_gzip = false   # в вебе распаковывает сам браузер, вторая распаковка ломает ответ
	add_child(h)
	h.request(url + "/manifest.json")
	var r: Array = await h.request_completed
	h.queue_free()
	var j = JSON.parse_string(r[3].get_string_from_utf8()) if r[1] == 200 else null
	if j == null:
		failed += 1
		await get_tree().create_timer(3.0).timeout
		start(url)
		return
	version = int(j.v)
	for l in j.lods:
		var s := {}
		for p in l.have:
			s[Vector2i(p[0], p[1])] = true
		_have.append(s)

func started() -> bool:
	return not _have.is_empty()

func tile(lod: int, x: int, y: int) -> Tile:
	var k := key(lod, x, y)
	var t: Tile = tiles.get(k)
	if t == null:
		t = Tile.new()
		t.lod = lod; t.x = x; t.y = y
		tiles[k] = t
	return t

static func inside(lod: int, x: int, y: int) -> bool:
	return x >= 0 and y >= 0 and x < NX[lod] and y < NY[lod]

# ---------- что показывать ----------

## Лучшая готовая картинка для места: [цвет, материал, смещение и масштаб uv]
func picture(lod: int, x: int, y: int) -> Array:
	var ox := 0.0
	var oy := 0.0
	var s := 1.0
	for l in range(lod, LODS):
		var t: Tile = tiles.get(key(l, x, y))
		if t:
			t.used = frame
			if t.surf and t.surf.ready_to_show:
				return [t.surf.tex(0), t.surf.tex(1), Vector3(ox, oy, s), l]
			if t.c:
				return [t.c, t.m, Vector3(ox, oy, s), l]
		ox = (ox + (x & 1)) * 0.5
		oy = (oy + (y & 1)) * 0.5
		s *= 0.5
		x >>= 1
		y >>= 1
	return [blank, blank, Vector3(0, 0, 1), LODS]

## Видимое место стены в пикселях; вызывать при каждом сдвиге камеры
func set_view(rect: Rect2, lod: int) -> void:
	target_lod = lod
	visible_keys.clear()
	_queue.clear()
	if not started():
		return
	for l in range(LODS - 1, COARSE - 1, -1):
		for y in NY[l]:
			for x in NX[l]:
				_want(tile(l, x, y))
	var c := rect.get_center() / (T << lod)
	var a := (rect.position / (T << lod)).floor()
	var b := (rect.end / (T << lod)).floor()
	var near: Array = []
	for y in range(maxi(int(a.y) - 1, 0), mini(int(b.y) + 2, NY[lod])):
		for x in range(maxi(int(a.x) - 1, 0), mini(int(b.x) + 2, NX[lod])):
			var t := tile(lod, x, y)
			var out := x < a.x or y < a.y or x > b.x or y > b.y
			if not out:
				visible_keys[key(lod, x, y)] = true
			near.append([Vector2(x + 0.5, y + 0.5).distance_to(c) + (100.0 if out else 0.0), t])
	near.sort_custom(func(p, q): return p[0] < q[0])
	for n in near:
		_want(n[1])

func _want(t: Tile) -> void:
	if t.state == 0 and not _queue.has(t):
		_queue.append(t)

# ---------- загрузка ----------

func _pump() -> void:
	if not started():
		return
	# Живым плиткам основа нужнее всего
	for t in _live:
		if t.state == 0 and not _queue.has(t):
			_queue.push_front(t)
	while not _queue.is_empty():
		var t: Tile = _queue[0]
		if t.state != 0:
			_queue.pop_front()
			continue
		if not t.packed.is_empty():
			_queue.pop_front()
			t.state = 1
			for i in 2:
				_arrived.append([t, i, t.packed[i], true])
			continue
		if not _have[t.lod].has(Vector2i(t.x, t.y)):
			_queue.pop_front()
			_ready_base(t, blank, blank)
			continue
		if _retry_at.get(key(t.lod, t.x, t.y), 0) > Time.get_ticks_msec():
			_queue.pop_front()
			continue
		var free: Array[int] = []
		for i in _http.size():
			if _busy[i] == null:
				free.append(i)
		if free.size() < 2:
			return
		_queue.pop_front()
		t.state = 1
		t.parts = [null, null]
		for i in 2:
			_busy[free[i]] = [t, i]
			var e := _http[free[i]].request("%s/%d/%d_%d_%s.webp?v=%d" % [base_url, t.lod, t.x, t.y, "cm"[i], version])
			if e != OK:
				_on_http(HTTPRequest.RESULT_CANT_CONNECT, 0, PackedStringArray(), PackedByteArray(), free[i])

func _on_http(result: int, code: int, _h: PackedStringArray, body: PackedByteArray, slot: int) -> void:
	var job = _busy[slot]
	_busy[slot] = null
	if job == null:
		return
	if result != HTTPRequest.RESULT_SUCCESS or code != 200:
		var t: Tile = job[0]
		t.state = 0
		t.parts = [null, null]
		_retry_at[key(t.lod, t.x, t.y)] = Time.get_ticks_msec() + 3000
		failed += 1
		return
	_arrived.append([job[0], job[1], body, false])

func _decode() -> void:
	var t0 := Time.get_ticks_usec()
	while not _arrived.is_empty() and Time.get_ticks_usec() - t0 < 5000:
		var a: Array = _arrived.pop_front()
		var t: Tile = a[0]
		if t.state != 1:
			continue
		var im: Image
		if a[3]:
			im = Image.create_from_data(TileSurface.SIZE, TileSurface.SIZE, false, Image.FORMAT_RGBA8,
				a[2].decompress(TileSurface.SIZE * TileSurface.SIZE * 4, FileAccess.COMPRESSION_ZSTD))
		else:
			im = Image.new()
			if im.load_webp_from_buffer(a[2]) != OK:
				t.state = 0
				t.parts = [null, null]
				_retry_at[key(t.lod, t.x, t.y)] = Time.get_ticks_msec() + 3000
				continue
			im.convert(Image.FORMAT_RGBA8)
		t.parts[a[1]] = ImageTexture.create_from_image(im)
		if t.parts[0] and t.parts[1]:
			_ready_base(t, t.parts[0], t.parts[1])
			t.parts = [null, null]

func _ready_base(t: Tile, c: Texture2D, m: Texture2D) -> void:
	t.state = 2
	t.c = c
	t.m = m
	t.used = frame
	loaded += 1
	if t.surf:
		_rebuild(t)

# ---------- живые плитки ----------

func _acquire(t: Tile) -> TileSurface:
	var s: TileSurface = _pool.pop_back() if not _pool.is_empty() else null
	if s == null:
		s = TileSurface.new()
		add_child(s)
	s.origin = t.origin()
	return s

func _release(s: TileSurface) -> void:
	s.recycle()
	_pool.append(s)

func _make_live(t: Tile) -> void:
	if t.surf:
		return
	t.surf = _acquire(t)
	_live.append(t)
	t.used = frame
	_put_base(t)

## Основа плитки: своя, а пока её нет, растянутый кусок мелкого уровня.
## Без сглаживания: усреднение обратно даст те же самые пиксели.
func _put_base(t: Tile) -> void:
	if t.ck:
		t.surf.reset(t.ck.tex(0), t.ck.tex(1))
		return
	if t.state == 2:
		t.surf.reset(t.c, t.m)
		return
	for l in range(t.lod + 1, LODS):
		var k := l - t.lod
		var p: Tile = tiles.get(key(l, t.x >> k, t.y >> k))
		if p == null:
			continue
		if p.surf and p.surf.ready_to_show:
			t.surf.reset(p.surf.tex(0), p.surf.tex(1), k, p.origin())
			return
		if p.c:
			t.surf.reset(p.c, p.m, k, p.origin())
			return
	t.surf.reset(blank, blank)

func _rebuild(t: Tile) -> void:
	_put_base(t)
	if t.lod == 0:
		for s in t.strokes:
			t.surf.dabs(s.mesh())
	else:
		# Живые дети лягут поверх новой основы
		for y in range(t.y * 2 - 1, t.y * 2 + 3):
			for x in range(t.x * 2 - 1, t.x * 2 + 3):
				if inside(t.lod - 1, x, y):
					var c: Tile = tiles.get(key(t.lod - 1, x, y))
					if c and c.surf:
						t.dirty[key(c.lod, x, y)] = true
	t.chg = Rect2i(t.origin(), Vector2i(T, T))

# ---------- рисование ----------

## Заранее собрать шейдеры, чтобы первый мазок не дёрнулся
func warm_up() -> void:
	var t := Tile.new()
	var s := _acquire(t)
	s.reset(blank, blank)
	s.down(blank, blank, Vector2i.ZERO)
	var p := StrokePath.new()
	var d := PackedFloat32Array()
	p.point(100, 100, d)
	var rects: Array[Rect2] = []
	s.dabs(PaintStroke.new(p).build(d, rects).mesh())
	s.flush()
	await get_tree().process_frame
	await get_tree().process_frame
	_release(s)

func begin(path: StrokePath, same_action := false) -> PaintStroke:
	if not same_action:
		_action += 1
		actions.append([_action, []])
		if actions.size() > UNDO_MAX:
			for s in actions.pop_front()[1]:
				s.expired = true
	var s := PaintStroke.new(path)
	s.action = _action
	actions[-1][1].append(s)
	_cur.append(s)
	return s

## Новые отпечатки сразу на экран. Возвращает сетку, чтобы положить её и на картон трафарета
func paint(s: PaintStroke, d: PackedFloat32Array) -> ArrayMesh:
	if d.is_empty():
		return null
	var rects: Array[Rect2] = []
	var mesh := s.build(d, rects).mesh()
	var hit := {}
	for r in rects:
		var x0 := maxi(floori((r.position.x - G) / T), 0)
		var x1 := mini(floori((r.end.x + G) / T), NX[0] - 1)
		var y0 := maxi(floori((r.position.y - G) / T), 0)
		var y1 := mini(floori((r.end.y + G) / T), NY[0] - 1)
		for y in range(y0, y1 + 1):
			for x in range(x0, x1 + 1):
				var k := key(0, x, y)
				hit[k] = hit[k].merge(r) if hit.has(k) else r
	for k in hit:
		var t := tile(0, k & 255, (k >> 8) & 255)
		_make_live(t)
		t.used = frame
		if not s.tiles.has(k):
			s.tiles[k] = true
			t.strokes.append(s)
		t.surf.dabs(mesh)
		_changed(t, Rect2i(hit[k]).grow(2))
	return mesh

func finish(s: PaintStroke) -> void:
	s.finish()
	_cur.erase(s)

func _changed(t: Tile, r: Rect2i) -> void:
	r = r.intersection(Rect2i(t.origin(), Vector2i(T, T)))
	if r.has_area():
		t.chg = t.chg.merge(r) if t.chg.has_area() else r

## Отменить последнее действие. Если оно ещё рисуется (потёки), вызывающий прекращает его сам
func undo() -> bool:
	if actions.is_empty():
		return false
	var list: Array = actions.pop_back()[1]
	for s in list:
		_cur.erase(s)
	_drop(list)
	return true

## Второй палец коснулся сразу: это был жест, а не мазок
func cancel() -> void:
	undo()

func _drop(list: Array) -> void:
	var hit := {}
	for s in list:
		for k in s.tiles:
			var t: Tile = tiles[k]
			t.strokes.erase(s)
			hit[k] = t
	for k in hit:
		if hit[k].surf:
			_rebuild(hit[k])

func can_undo() -> bool:
	return not actions.is_empty()

# ---------- кадр ----------

func update() -> void:
	frame += 1
	_decode()
	_pump()
	# Мелкие уровни: сначала самый мелкий, поэтому за кадр изменение поднимается на один уровень
	var top := target_lod
	if _cur.is_empty():
		top = LODS - 1
	for l in range(LODS - 1, 0, -1):
		for t in _live:
			if t.lod == l:
				if not t.dirty.is_empty() and l <= top:
					for k in t.dirty:
						var c: Tile = tiles[k]
						if c.surf and c.surf.ready_to_show:
							t.surf.down(c.surf.tex(0), c.surf.tex(1), Vector2i(c.x, c.y) * 128 - t.origin())
							_changed(t, Rect2i(Vector2i(c.x, c.y) * 128, Vector2i(128, 128)))
					t.dirty.clear()
	var moved: Array[Tile] = []
	for t in _live:
		if t.chg.has_area():
			moved.append(t)
	for t in moved:
		if t.lod < LODS - 1:
			_mark_parents(t)
		t.chg = Rect2i()
	for t in _live:
		t.surf.flush()
	_keep_house()

func _mark_parents(t: Tile) -> void:
	var l := t.lod + 1
	var a := t.chg.position / 2 - Vector2i.ONE * (G + 1)
	var b := t.chg.end / 2 + Vector2i.ONE * (G + 1)
	for y in range(maxi(floori(float(a.y) / T), 0), mini(floori(float(b.y) / T), NY[l] - 1) + 1):
		for x in range(maxi(floori(float(a.x) / T), 0), mini(floori(float(b.x) / T), NX[l] - 1) + 1):
			var p := tile(l, x, y)
			_make_live(p)
			p.dirty[key(t.lod, t.x, t.y)] = true

func _keep_house() -> void:
	if not _cur.is_empty():
		return
	# Запечь мазки, которые уже не отменить
	for t in _live:
		if t.lod == 0 and t.state == 2 and not t.strokes.is_empty() and t.strokes[0].expired:
			var n := 0
			for s in t.strokes:
				if not s.expired:
					break
				n += s.dabs
			if n > BAKE_DABS:
				if t.ck == null:
					t.ck = _acquire(t)
					t.ck.reset(t.c, t.m)
				while not t.strokes.is_empty() and t.strokes[0].expired:
					t.ck.dabs(t.strokes.pop_front().mesh())
				t.ck.flush()
				break
	if frame % 10:
		return
	if _live.size() > max_live:
		_evict()
	var n := 0
	var old: Tile = null
	for k in tiles:
		var t: Tile = tiles[k]
		if t.state == 2 and t.lod < COARSE and t.c != blank and t.surf == null:
			n += 1
			if not visible_keys.has(k) and (old == null or t.used < old.used):
				old = t
	if n > max_cached and old:
		old.c = null
		old.m = null
		old.state = 0

## Давно не видимую живую плитку убрать с видеокарты в память
func _evict() -> void:
	var best: Tile = null
	for t in _live:
		if t.state != 2 or not t.dirty.is_empty() or visible_keys.has(key(t.lod, t.x, t.y)) or t.lod >= COARSE:
			continue
		if best and t.used >= best.used:
			continue
		var ok := true
		for s in t.strokes:
			ok = ok and s.expired
		if ok and not _waited(t):
			best = t
	if best == null:
		return
	best.packed = []
	for i in 2:
		var im := best.surf.tex(i).get_image()
		im.convert(Image.FORMAT_RGBA8)
		best.packed.append(im.get_data().compress(FileAccess.COMPRESSION_ZSTD))
	_release(best.surf)
	best.surf = null
	if best.ck:
		_release(best.ck)
		best.ck = null
	best.strokes.clear()
	best.c = null
	best.m = null
	best.state = 0
	_live.erase(best)

func _waited(t: Tile) -> bool:
	if t.lod == LODS - 1:
		return false
	var k := key(t.lod, t.x, t.y)
	for p in _live:
		if p.lod == t.lod + 1 and (p.dirty.has(k) or (p.state != 2 and absi(p.x * 2 - t.x) < 3 and absi(p.y * 2 - t.y) < 3)):
			return true
	return false

## Цвет краски в точке стены (пиксели уровня 0), с бетоном под ней
func pick(p: Vector2, concrete: Color) -> Color:
	var l := target_lod
	var q := Vector2i(p) / (1 << l)
	var t: Tile = tiles.get(key(l, q.x / T, q.y / T))
	while t and not (t.surf or t.c) and l < LODS - 1:
		l += 1
		q /= 2
		t = tiles.get(key(l, q.x / T, q.y / T))
	if t == null or not (t.surf or t.c):
		return concrete
	var im: Image = (t.surf.tex(0) if t.surf and t.surf.ready_to_show else t.c).get_image()
	if im == null:
		return concrete
	var o := q - t.origin() + Vector2i(G, G)
	var c := im.get_pixel(clampi(o.x, 0, 263), clampi(o.y, 0, 263))
	return Color(minf(c.r + concrete.r * (1.0 - c.a), 1.0), minf(c.g + concrete.g * (1.0 - c.a), 1.0), minf(c.b + concrete.b * (1.0 - c.a), 1.0))

func live_count() -> int:
	return _live.size()

## Всё ли, что на экране, загружено и собрано
func settled() -> bool:
	if not started() or not _arrived.is_empty():
		return false
	for k in visible_keys:
		if tiles[k].state != 2:
			return false
	for t in _live:
		if t.state != 2 or not t.dirty.is_empty():
			return false
	return true

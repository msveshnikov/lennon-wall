class_name WallCanvas
extends Node
## Вся стена плитками. Уровень 0 рисуется точно, мелкие уровни собираются из него усреднением.
## Плитка бывает «спящей» (картинка с сервера) и «живой» (на видеокарте, поверх картинки лежат свежие мазки).
## Эталон рисует сервер. У его плитки два номера: v последняя порция, которая её задела, a все порции до этого seq учтены.
## Когда приходит новая картинка, учтённые куски мазков убираем, более новые кладём поверх; не осталось свежих, плитка засыпает.

const T := 256
const G := 4
const LODS := 7
const NX: Array[int] = [40, 20, 10, 5, 3, 2, 1]
const NY: Array[int] = [10, 5, 3, 2, 1, 1, 1]
const UNDO_MAX := 20
const LENT_MAX := 40
const UNDO_MS := 60000
const COARSE := 3                # уровни от этого и мельче держим в памяти всегда
const QUIET_MS := 2500           # картинку места, где ещё рисуют у нас на глазах, не перекачиваем
const REST_MS := 10000           # мелкие уровни не на экране обновляем не чаще
const CALM_MS := 8000            # то, что мы и так видим верно, качаем, когда там перестали рисовать,
const BUSY_MS := 30000           # а в людном месте, где плитки меняются без конца, не чаще этого
const MANY_DABS := 2500          # но и бесконечно копить отпечатки не даём

class Tile:
	var lod := 0
	var x := 0
	var y := 0
	var k := 0
	var ready := false           # картинка скачана
	var busy := false            # качается
	var c: Texture2D
	var m: Texture2D
	var v := 0                   # версия скачанной картинки
	var a := 0                   # порции до этого seq в ней учтены
	var want_v := 0              # что сейчас есть на сервере
	var want_a := 0
	var want_ms := -100000
	var got_ms := -100000        # когда пришла последняя картинка
	var lazy := false            # всё новое в ней мы уже видели и нарисовали сами
	var req_v := 0               # что качаем
	var req_a := 0
	var soft := 0                # с какого уровня растянута основа, пока своей нет
	var surf: TileSurface
	var pieces: Array[PaintStroke.Piece] = []
	var unsure := 0              # сколько кусков ещё без номера
	var top := 0                 # самый новый номер, который здесь нарисован, и на мелких уровнях тоже
	var dabs := 0
	var dirty := {}              # изменившиеся дети: ключ -> true
	var chg := Rect2i()          # что изменилось в этом кадре, пиксели уровня
	var used := 0
	var parts: Array = [null, null]
	func origin() -> Vector2i:
		return Vector2i(x, y) * T
	func newer(seq: int) -> bool:
		return unsure > 0 or (top > seq and not pieces.is_empty())

var root_url := ""
var version := 1
var known := false               # версии плиток получены от сервера
var target_lod := 0              # уровень, который сейчас на экране
var max_cached := 210
var tiles := {}
var actions: Array = []          # [номер, [мазки], время]
var blank: ImageTexture
var frame := 0
var map_stale := false          # мини-карта ещё рисует холст, который мы только что отдали: без перерисовки там белое пятно
var visible_keys := {}
var loaded := 0
var failed := 0
var bytes := 0
var _have: Array = []            # по уровням: множество непустых плиток начального рисунка
var _srv := {}                   # ключ -> [v, a]
var _live: Array[Tile] = []
var _pool: Array[TileSurface] = []
var _http: Array[HTTPRequest] = []
var _busy: Array = []
var _near: Array[Tile] = []
var _queue: Array[Tile] = []
var _arrived: Array = []         # [плитка, что, байты]
var _action := 0
var _open := 0                   # сколько своих мазков идёт
var _far := {}                   # чужие начатые мазки: номер -> мазок
var _lent := {}                  # подробные плитки, которые качаем ради мелких, см. _borrow
var _drawn := {}                 # номера порций, которые нарисованы здесь
var decode_ms := 0.0             # для проверок: сколько всего ушло на приём картинок
var _last_us := 0
var _frame_us := 0               # сколько длился прошлый кадр
var _retry_at := {}
var _js                          # загрузчик страницы: качает и распаковывает вне нашего потока
var _js_cb
var _asked := 0                  # сколько плиток у него в работе
var _ahead: Array[Tile] = []     # понадобятся, если приблизить или отдалить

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
	root_url = url
	var h := HTTPRequest.new()
	h.accept_gzip = false   # в вебе распаковывает сам браузер, вторая распаковка ломает ответ
	add_child(h)
	h.request(url + "/base/manifest.json")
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
		t.lod = lod; t.x = x; t.y = y; t.k = k
		if _srv.has(k):
			t.want_v = _srv[k][0]
			t.want_a = _srv[k][1]
		tiles[k] = t
	return t

static func inside(lod: int, x: int, y: int) -> bool:
	return x >= 0 and y >= 0 and x < NX[lod] and y < NY[lod]

# ---------- что показывать ----------

## Лучшая готовая картинка для места: [цвет, материал, смещение и масштаб uv, уровень]
func picture(lod: int, x: int, y: int) -> Array:
	var ox := 0.0
	var oy := 0.0
	var s := 1.0
	for l in range(lod, LODS):
		var t: Tile = tiles.get(key(l, x, y))
		if t:
			t.used = frame
			var p := _look(t)
			if not p.is_empty():
				return [p[0], p[1], Vector3(ox, oy, s), l]
		ox = (ox + (x & 1)) * 0.5
		oy = (oy + (y & 1)) * 0.5
		s *= 0.5
		x >>= 1
		y >>= 1
	return [blank, blank, Vector3(0, 0, 1), LODS]

## Что сейчас на плитке: [цвет, материал] или пусто
func _look(t: Tile) -> Array:
	if t.surf and t.surf.ready_to_show:
		return [t.surf.tex(0), t.surf.tex(1)]
	return [t.c, t.m] if t.c else []

## Видимое место стены в пикселях; вызывать при каждом сдвиге камеры
func set_view(rect: Rect2, lod: int) -> void:
	target_lod = lod
	visible_keys.clear()
	_near.clear()
	if not started():
		return
	var c := rect.get_center() / (T << lod)
	var a := (rect.position / (T << lod)).floor()
	var b := (rect.end / (T << lod)).floor()
	var near: Array = []
	for y in range(maxi(int(a.y) - 1, 0), mini(int(b.y) + 2, NY[lod])):
		for x in range(maxi(int(a.x) - 1, 0), mini(int(b.x) + 2, NX[lod])):
			var t := tile(lod, x, y)
			var out := x < a.x or y < a.y or x > b.x or y > b.y
			if not out:
				visible_keys[t.k] = true
			near.append([Vector2(x + 0.5, y + 0.5).distance_to(c) + (100.0 if out else 0.0), t])
	near.sort_custom(func(p, q): return p[0] < q[0])
	for n in near:
		_near.append(n[1])
	# Наперёд: на уровень ближе то, что в середине экрана, и на уровень дальше вокруг него
	_ahead.clear()
	for l in [lod - 1, lod + 1]:
		if l < 0 or l >= COARSE:
			continue
		var side := float(T << l)
		var half := rect.size * (0.27 if l < lod else 0.75)
		var mid := rect.get_center()
		var p := ((mid - half) / side).floor().max(Vector2.ZERO)
		var q := ((mid + half) / side).floor().min(Vector2(NX[l] - 1, NY[l] - 1))
		var some: Array[Tile] = []
		for y in range(int(p.y), int(q.y) + 1):
			for x in range(int(p.x), int(q.x) + 1):
				some.append(tile(l, x, y))
		some.sort_custom(func(m, n): return Vector2(m.x + 0.5, m.y + 0.5).distance_squared_to(mid / side) < Vector2(n.x + 0.5, n.y + 0.5).distance_squared_to(mid / side))
		_ahead.append_array(some.slice(0, maxi(max_cached - _near.size(), 20) / 2))
	_line_up()

func _shown(t: Tile) -> bool:
	return t.lod >= COARSE or visible_keys.has(t.k)

# ---------- загрузка ----------

## Нужна ли плитке картинка с сервера прямо сейчас
func _needs(t: Tile) -> bool:
	if t.busy:
		return false
	if not t.ready:
		return true
	if t.v == t.want_v:
		return false
	var now := Time.get_ticks_msec()
	if t.lod >= COARSE and not hurry and not visible_keys.has(t.k) and now - t.got_ms < REST_MS:   # под занавесом качаем всё: мини-карта тоже не должна отставать
		return false
	if not (t.surf and t.lazy and t.dabs < MANY_DABS):
		return true
	return now - t.want_ms >= (QUIET_MS if now - t.got_ms >= BUSY_MS else CALM_MS)

## Очередь: сначала основа живых плиток, потом мелкие уровни, потом то, что на экране
func _line_up() -> void:
	_queue.clear()
	if not started():
		return
	for t in _live:
		if not t.ready and not t.busy:
			_queue.append(t)
	for l in range(LODS - 1, COARSE - 1, -1):
		for y in NY[l]:
			for x in NX[l]:
				var t := tile(l, x, y)
				if _needs(t):
					_queue.append(t)
	for t in _near:
		if t.lod < COARSE and _needs(t):
			_queue.append(t)
	if _open <= 0:
		for t in _ahead:
			t.used = frame
			if _needs(t):
				_queue.append(t)

func _pump() -> void:
	if not started() or not known:   # без номеров с сервера показали бы стену, какой она была до людей
		return
	if frame % 8 == 0:
		_line_up()
	while not _queue.is_empty():
		var t: Tile = _queue[0]
		if not _needs(t) or _retry_at.get(t.k, 0) > Time.get_ticks_msec():
			_queue.pop_front()
			continue
		if _js:
			# Загрузка наперёд не должна стоять на пути у того, что нужно сейчас
			if _asked >= (12 if not hurry and t.lod < COARSE and not visible_keys.has(t.k) else 48):
				return
			_queue.pop_front()
			t.busy = true
			t.req_v = t.want_v
			t.req_a = t.want_a
			if t.req_v == 0 and not _have[t.lod].has(Vector2i(t.x, t.y)):
				_arrive(t, blank, blank)
			else:
				_asked += 1
				_js.want(t.lod, t.x, t.y, t.req_v)
			continue
		var free: Array[int] = []
		for i in _http.size():
			if _busy[i] == null:
				free.append(i)
		if free.size() < 2:
			return
		_queue.pop_front()
		t.busy = true
		t.req_v = t.want_v
		t.req_a = t.want_a
		if t.req_v == 0 and not _have[t.lod].has(Vector2i(t.x, t.y)):
			_arrive(t, blank, blank)
			continue
		t.parts = [null, null]
		for i in 2:
			_busy[free[i]] = [t, i]
			var url := "%s/base/%d/%d_%d_%s.webp?v=%d" % [root_url, t.lod, t.x, t.y, "cm"[i], version] if t.req_v == 0 \
				else "%s/tiles/1/%d/%d_%d_%d_%s.webp" % [root_url, t.lod, t.x, t.y, t.req_v, "cm"[i]]
			if _http[free[i]].request(url) != OK:
				_on_http(HTTPRequest.RESULT_CANT_CONNECT, 0, PackedStringArray(), PackedByteArray(), free[i])

## Плитки берёт загрузчик страницы, если он есть
func use_loader(js) -> void:
	_js = js
	if _js:
		_js_cb = JavaScriptBridge.create_callback(_on_js)
		_js.onTile = _js_cb

func _on_js(a: Array) -> void:
	_asked -= 1
	var t: Tile = tiles.get(key(int(a[0]), int(a[1]), int(a[2])))
	if t == null or not t.busy or t.req_v != int(a[3]):
		return
	if a[4] == null:
		_fail(t)
		return
	var b := JavaScriptBridge.js_buffer_to_packed_byte_array(a[4])
	bytes += b.size()
	_arrived.append([t, 2, b])

func _on_http(result: int, code: int, _h: PackedStringArray, body: PackedByteArray, slot: int) -> void:
	var job = _busy[slot]
	_busy[slot] = null
	if job == null:
		return
	if result != HTTPRequest.RESULT_SUCCESS or code != 200:
		_fail(job[0])
		return
	bytes += body.size()
	_arrived.append([job[0], job[1], body])

func _fail(t: Tile) -> void:
	# вторая половина могла ещё не прийти, её ответ тоже надо отбросить
	for i in _busy.size():
		if _busy[i] and _busy[i][0] == t:
			_http[i].cancel_request()
			_busy[i] = null
	t.busy = false
	t.parts = [null, null]
	_retry_at[t.k] = Time.get_ticks_msec() + 3000
	failed += 1

func _decode() -> void:
	var t0 := Time.get_ticks_usec()
	_frame_us = mini(t0 - _last_us, 200000)
	_last_us = t0
	var limit := (maxi(8000, _frame_us / 4) if blurred() else 5000) if _open <= 0 else 1000   # под пальцем плавность важнее свежих картинок
	if hurry:
		limit = 100000
	while not _arrived.is_empty() and Time.get_ticks_usec() - t0 < limit:
		var a: Array = _arrived.pop_front()
		var t: Tile = a[0]
		if not t.busy:
			continue
		if a[1] == 2:
			var half: int = a[2].size() / 2
			_arrive(t, _texture(a[2].slice(0, half)), _texture(a[2].slice(half)))
			continue
		var im := Image.new()
		if im.load_webp_from_buffer(a[2]) != OK:
			_fail(t)
			continue
		im.convert(Image.FORMAT_RGBA8)
		t.parts[a[1]] = ImageTexture.create_from_image(im)
		if t.parts[0] and t.parts[1]:
			_arrive(t, t.parts[0], t.parts[1])
			t.parts = [null, null]
	decode_ms += (Time.get_ticks_usec() - t0) / 1000.0

static func _texture(rgba: PackedByteArray) -> Texture2D:
	return ImageTexture.create_from_image(Image.create_from_data(TileSurface.SIZE, TileSurface.SIZE, false, Image.FORMAT_RGBA8, rgba))

func _arrive(t: Tile, c: Texture2D, m: Texture2D) -> void:
	_lent.erase(t.k)
	var first := not t.ready and t.surf   # мазки уже легли на пустую или размытую основу
	t.busy = false
	t.ready = true
	t.c = c
	t.m = m
	t.v = t.req_v
	t.a = t.want_a if t.want_v == t.v else t.req_a
	t.used = frame
	t.got_ms = Time.get_ticks_msec()
	loaded += 1
	_settle(t, true)
	if first:
		t.chg = Rect2i(t.origin(), Vector2i(T, T))
		if t.surf == null:                # уже уснула, но мелкие уровни взяли с неё пустоту
			_mark_parents(t, true)
			t.chg = Rect2i()

# ---------- живые плитки ----------

func _acquire(origin: Vector2i) -> TileSurface:
	var s: TileSurface = _pool.pop_back() if not _pool.is_empty() else null
	if s == null:
		s = TileSurface.new()
		add_child(s)
	s.origin = origin
	return s

func _release(s: TileSurface) -> void:
	s.recycle()
	if _pool.size() > 40:
		s.queue_free()
	else:
		_pool.append(s)

func _make_live(t: Tile) -> void:
	if t.surf:
		return
	t.surf = _acquire(t.origin())
	_live.append(t)
	t.used = frame
	_put_base(t)

func _sleep(t: Tile) -> void:
	_forget_pieces(t)
	t.dirty.clear()
	t.chg = Rect2i()
	if t.surf:
		_release(t.surf)
		t.surf = null
		map_stale = map_stale or t.lod == 4
		_live.erase(t)

func _forget_pieces(t: Tile) -> void:
	for p in t.pieces:
		p.keys.erase(t.k)
	t.pieces.clear()
	t.unsure = 0
	t.dabs = 0

## Основа плитки: своя, а пока её нет, растянутый кусок мелкого уровня.
## Без сглаживания: усреднение обратно даст те же самые пиксели.
func _put_base(t: Tile) -> void:
	if t.ready:
		t.surf.reset(t.c, t.m)
		return
	for l in range(t.lod + 1, LODS):
		var k := l - t.lod
		var p: Tile = tiles.get(key(l, t.x >> k, t.y >> k))
		var q := _look(p) if p else []
		if not q.is_empty():
			t.surf.reset(q[0], q[1], k, p.origin())
			t.soft = l
			return
	t.surf.reset(blank, blank)
	t.soft = LODS

func _rebuild(t: Tile) -> void:
	_put_base(t)
	if t.lod == 0:
		# Порядок краски общий для всех: по номерам сервера, неподтверждённое сверху
		t.pieces.sort_custom(func(p, q):
			if (p.seq == 0) != (q.seq == 0):
				return q.seq == 0
			return p.idx < q.idx if p.seq == q.seq else p.seq < q.seq)
		for p in t.pieces:
			t.surf.dabs(p.mesh())
		return
	# Дети, в которых есть что-то новее этой картинки, лягут поверх
	for y in range(t.y * 2 - 1, t.y * 2 + 3):
		for x in range(t.x * 2 - 1, t.x * 2 + 3):
			if inside(t.lod - 1, x, y):
				var c: Tile = tiles.get(key(t.lod - 1, x, y))
				if c and (c.surf or (c.ready and c.v > t.a)):
					t.dirty[c.k] = true

## Картинка или её номер обновились: убрать учтённые куски, остальное положить поверх
func _settle(t: Tile, rebase: bool) -> void:
	if t.surf == null:
		return
	if t.lod == 0:
		var left: Array[PaintStroke.Piece] = []
		var dabs := 0
		for p in t.pieces:
			if p.seq == 0 or p.seq > t.a:
				left.append(p)
				dabs += p.dabs
			else:
				p.keys.erase(t.k)
		t.pieces = left
		t.dabs = dabs
	if _fresh(t, t.a):
		if rebase:
			_rebuild(t)
	elif t.v == t.want_v:
		_sleep(t)
	elif rebase:
		_rebuild(t)

## Есть ли на плитке или под ней краска новее seq
func _fresh(t: Tile, seq: int) -> bool:
	if t.lod == 0:
		return t.newer(seq)
	if t.top > seq:
		return true
	var x0 := (t.x << t.lod) - 1
	var x1 := (t.x + 1) << t.lod
	var y0 := (t.y << t.lod) - 1
	var y1 := (t.y + 1) << t.lod
	for q in _live:
		if q.lod == 0 and q.x >= x0 and q.x <= x1 and q.y >= y0 and q.y <= y1 and q.unsure > 0:
			return true
	return false

# ---------- новости с сервера ----------

## После входа: какие версии у всех плиток. Всё своё неподтверждённое к этому моменту уже отброшено
func welcome(table: PackedByteArray) -> void:
	_srv.clear()
	_far.clear()
	_drawn.clear()
	_lent.clear()
	_open = 0
	var o := 0
	for l in LODS:
		for y in NY[l]:
			for x in NX[l]:
				var v := table.decode_u32(o)
				var a := table.decode_u32(o + 4)
				o += 8
				var k := key(l, x, y)
				if v or a:
					_srv[k] = [v, a]
				var t: Tile = tiles.get(k)
				if t:
					t.want_v = v
					t.want_a = a
					t.lazy = false
					t.got_ms = -100000
					t.top = 0
					if t.v == v:
						t.a = a
	for t in _live.duplicate():
		_sleep(t)
	for q in actions:
		q[1] = q[1].filter(func(s): return s.id > 0)
	actions = actions.filter(func(q): return not q[1].is_empty())
	known = true
	_retry_at.clear()

func on_tiles(list: Array) -> void:
	var now := Time.get_ticks_msec()
	for q in list:
		var k := key(q[0], q[1], q[2])
		_srv[k] = [q[3], q[4]]
		var t: Tile = tiles.get(k)
		if t == null:
			continue
		t.want_a = q[4]
		if q[3] != t.want_v:
			t.want_v = q[3]
			t.want_ms = now
			t.lazy = _drawn.has(q[3])
		if t.ready and t.v == t.want_v:
			t.a = t.want_a
			_settle(t, false)

func _mark_drawn(seq: int) -> void:
	_drawn[seq] = true
	if _drawn.size() > 8000:
		for k in _drawn.keys().slice(0, 4000):
			_drawn.erase(k)

## Сервер дал номер нашей порции
func confirm(p: PaintStroke.Piece, seq: int) -> void:
	p.seq = seq
	_mark_drawn(seq)
	for k in p.keys:
		var t: Tile = tiles[k]
		t.unsure -= 1
		_raise(t, seq)

## Порция seq видна на плитке и на всех мелких над ней, с учётом полей
func _raise(t: Tile, seq: int) -> void:
	t.top = maxi(t.top, seq)
	for l in range(1, LODS):
		for y in range(maxi(t.y - 1, 0) >> l, mini((t.y + 1) >> l, NY[l] - 1) + 1):
			for x in range(maxi(t.x - 1, 0) >> l, mini((t.x + 1) >> l, NX[l] - 1) + 1):
				var p := tile(l, x, y)
				p.top = maxi(p.top, seq)

func far_begin(id: int, path: StrokePath) -> void:
	var s := PaintStroke.new(path)
	s.id = id
	_far[id] = s

func far_points(id: int, seq: int, pts: PackedInt32Array) -> void:
	var s: PaintStroke = _far.get(id)
	if s == null:
		return
	var d := PackedFloat32Array()
	for i in range(0, pts.size(), 2):
		s.path.point(pts[i] / 8.0, pts[i + 1] / 8.0, d)
	_far_paint(s, seq, d)

func far_end(id: int, seq: int) -> void:
	var s: PaintStroke = _far.get(id)
	if s == null:
		return
	var d := PackedFloat32Array()
	s.path.end(d)
	_far_paint(s, seq, d)
	_far.erase(id)

func _far_paint(s: PaintStroke, seq: int, d: PackedFloat32Array) -> void:
	s.cut(seq)
	paint(s, d)
	s.piece.close()
	s.piece = null
	_mark_drawn(seq)

## Кто-то отменил мазок, может быть и мы
func undone(id: int) -> void:
	_far.erase(id)
	for t in _live.duplicate():
		if t.lod == 0 and t.pieces.any(func(p): return p.stroke.id == id):
			_drop_from(t, func(p): return p.stroke.id == id)

# ---------- рисование ----------

## Заранее собрать шейдеры, чтобы первый мазок не дёрнулся
func warm_up() -> void:
	var s := _acquire(Vector2i.ZERO)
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
		actions.append([_action, [], Time.get_ticks_msec()])
		if actions.size() > UNDO_MAX:
			actions.pop_front()
	var s := PaintStroke.new(path)
	s.action = _action
	s.cut()
	if not actions.is_empty():
		actions[-1][1].append(s)
	_open += 1
	return s

## Новые отпечатки сразу на экран. Возвращает сетку, чтобы положить её и на картон трафарета
func paint(s: PaintStroke, d: PackedFloat32Array) -> ArrayMesh:
	if d.is_empty():
		return null
	var rects: Array[Rect2] = []
	var b := s.build(d, rects)
	var mesh := b.mesh()
	var p := s.piece
	p.batch.add(b)
	p.dabs += rects.size()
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
		if p.seq and p.seq <= t.want_a:   # эта порция уже есть в картинке сервера
			_borrow(t, p.seq)
			continue
		_make_live(t)
		t.used = frame
		if not p.keys.has(k):
			p.keys.append(k)
			t.pieces.append(p)
			if p.seq:
				_raise(t, p.seq)
			else:
				t.unsure += 1
		t.dabs += rects.size()
		t.surf.dabs(mesh)
		_changed(t, Rect2i(hit[k]).grow(2))
	return mesh

## Порция есть в подробной плитке, а мелкая, которая сейчас на экране, обновится позже: без этого мазок появился бы на глазах
## через несколько секунд после входа. Берём подробную картинку и опускаем её на уровни выше, как живую
func _borrow(t: Tile, seq: int) -> void:
	if target_lod == 0:
		return
	var up := tile(target_lod, t.x >> target_lod, t.y >> target_lod)
	if up.want_a >= seq or not visible_keys.has(up.k) or _lent.size() >= LENT_MAX or _lent.has(t.k):
		return
	_raise(t, seq)
	for l in range(1, target_lod + 1):
		_make_live(tile(l, t.x >> l, t.y >> l))
	if t.ready and t.a >= seq:
		t.chg = Rect2i(t.origin(), Vector2i(T, T))
		_mark_parents(t)
		t.chg = Rect2i()
		return
	if t.ready and t.surf == null:
		_unload(t)
	if not t.ready:
		_lent[t.k] = true
		_make_live(t)         # живую без картинки качаем первой, а придёт, _arrive передаст её выше

func finish(s: PaintStroke) -> void:
	if not s.over:
		s.over = true
		_open -= 1
		for a in actions:
			if a[0] == s.action:
				a[2] = Time.get_ticks_msec()

func _changed(t: Tile, r: Rect2i) -> void:
	r = r.intersection(Rect2i(t.origin(), Vector2i(T, T)))
	if r.has_area():
		t.chg = t.chg.merge(r) if t.chg.has_area() else r

## Убрать с экрана последнее действие. Возвращает его мазки, дальше их отменяет сервер. Пусто: отменять нечего или поздно
func undo() -> Array:
	if actions.is_empty() or Time.get_ticks_msec() - actions[-1][2] > UNDO_MS:
		return []
	var list: Array = actions.pop_back()[1]
	for s in list:
		if not s.over:
			s.over = true
			_open -= 1
	for t in _live.duplicate():
		if t.lod == 0 and t.pieces.any(func(p): return list.has(p.stroke)):
			_drop_from(t, func(p): return list.has(p.stroke))
	return list

func _drop_from(t: Tile, is_gone: Callable) -> void:
	var left: Array[PaintStroke.Piece] = []
	for p in t.pieces:
		if is_gone.call(p):
			p.keys.erase(t.k)
			t.unsure -= int(p.seq == 0)
			t.dabs -= p.dabs
		else:
			left.append(p)
	t.pieces = left
	_rebuild(t)
	t.chg = Rect2i(t.origin(), Vector2i(T, T))

## Отмену не приняли: наш экран мог разойтись с сервером, скачать всё заново
func refetch() -> void:
	for k in tiles:
		var t: Tile = tiles[k]
		if t.want_v:
			t.v = -1
			t.lazy = false

# ---------- кадр ----------

func update() -> void:
	frame += 1
	_decode()
	_pump()
	# Мелкие уровни: сначала самый мелкий, поэтому за кадр изменение поднимается на один уровень
	var top := target_lod
	if _open <= 0 and (_far.is_empty() or frame % 12 == 0):
		top = LODS - 1
	for l in range(LODS - 1, 0, -1):
		for t in _live:
			if t.lod == l and not t.dirty.is_empty() and l <= top:
				for k in t.dirty:
					var c: Tile = tiles[k]
					var p := _look(c)
					if not p.is_empty():
						t.surf.down(p[0], p[1], Vector2i(c.x, c.y) * 128 - t.origin())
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
	if frame % 10 == 0:
		_keep_house()

func _mark_parents(t: Tile, only_live := false) -> void:
	var l := t.lod + 1
	var a := t.chg.position / 2 - Vector2i.ONE * (G + 1)
	var b := t.chg.end / 2 + Vector2i.ONE * (G + 1)
	for y in range(maxi(floori(float(a.y) / T), 0), mini(floori(float(b.y) / T), NY[l] - 1) + 1):
		for x in range(maxi(floori(float(a.x) / T), 0), mini(floori(float(b.x) / T), NX[l] - 1) + 1):
			var p := tile(l, x, y)
			if only_live and p.surf == null:
				continue
			_make_live(p)
			p.dirty[t.k] = true

func _keep_house() -> void:
	# Живые плитки, всё содержимое которых сервер уже нарисовал, отпускаем
	for t in _live.duplicate():
		if t.unsure > 0 or not t.dirty.is_empty() or t.busy or _fresh(t, t.want_a):
			continue
		if t.ready and t.v == t.want_v:
			t.a = t.want_a
			_sleep(t)
		elif not _shown(t) and not _waited(t):
			_sleep(t)      # не на экране: качать новую картинку сейчас незачем
			_unload(t)
	# Давно не видимые картинки
	var n := 0
	var old: Tile = null
	for k in tiles:
		var t: Tile = tiles[k]
		if t.ready and t.lod < COARSE and t.c != blank and t.surf == null and not t.busy:
			n += 1
			if not visible_keys.has(k) and (old == null or t.used < old.used):
				old = t
	if n > max_cached and old:
		_unload(old)

func _unload(t: Tile) -> void:
	_lent.erase(t.k)
	t.ready = false
	t.c = null
	t.m = null

## Мелкие плитки над этой ещё показывают её мазки, а своей новой картинки не получили
func _waited(t: Tile) -> bool:
	for l in range(t.lod + 1, LODS):
		var k := l - t.lod
		var p: Tile = tiles.get(key(l, t.x >> k, t.y >> k))
		if p and p.surf and _shown(p) and p.a < t.top:
			return true
	return false

## Цвет краски в точке стены (пиксели уровня 0), с бетоном под ней
func pick(p: Vector2, concrete: Color) -> Color:
	var l := target_lod
	var q := Vector2i(p) / (1 << l)
	var look := []
	var t: Tile
	while l < LODS:
		t = tiles.get(key(l, q.x / T, q.y / T))
		look = _look(t) if t else []
		if not look.is_empty():
			break
		l += 1
		q /= 2
	if look.is_empty():
		return concrete
	var im: Image = look[0].get_image()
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
		if not tiles[k].ready:
			return false
	for t in _live:
		if not t.ready or not t.dirty.is_empty():
			return false
	return true

## То же, но только про нарисованное к первому вызову: кто рисует прямо сейчас, тот ждать не заставляет
var hurry := false                # занавес закрыт: плавность не важна
var _first = null                 # {ключ: версия на экране}
func first_settled() -> bool:
	if not started() or not known or not _lent.is_empty():
		return false
	if _first == null:
		_first = {}
		for k in visible_keys:
			_first[k] = tiles[k].want_v
	# Мазок лёг на плитку, которой ещё нет: на экран с неё поднимутся дыра или размытое пятно
	for t in _live:
		var up := target_lod - t.lod
		if not t.ready and t.soft > target_lod and up >= 0 and visible_keys.has(key(target_lod, t.x >> up, t.y >> up)):
			return false
	for k in visible_keys:
		var t: Tile = tiles[k]
		if not t.ready or (t.surf == null and t.v < _first.get(k, 0)):
			return false
	return not visible_keys.is_empty()

## Всё, что на экране, самой свежей версии
func up_to_date() -> bool:
	for k in visible_keys:
		if tiles[k].v != tiles[k].want_v and not tiles[k].surf:
			return false
	return not visible_keys.is_empty()

## На экране есть место, где вместо нужного уровня растянут мелкий
func blurred() -> bool:
	for k in visible_keys:
		if _look(tiles[k]).is_empty():
			return true
	return false

## На экране ровно то, что нарисовал сервер
func same_as_server() -> bool:
	if not settled() or not _live.is_empty():
		return false
	for k in visible_keys:
		if tiles[k].v != tiles[k].want_v:
			return false
	return true

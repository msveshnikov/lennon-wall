class_name WallNet
extends Node
## Связь со стеной. Протокол описан в server/server.js. Сообщения разбираются строго по порядку прихода.

signal welcomed(table: PackedByteArray)           # u32 v, u32 a на каждую плитку, по уровням, строкам и столбцам
signal lost()
signal rejected(why: String)
signal tiles_came(list: Array)                    # [уровень, x, y, v, a]
signal begun(local: int, id: int)
signal acked(local: int, part: int, seq: int)
signal far_begun(id: int, path: StrokePath)
signal far_points(id: int, seq: int, pts: PackedInt32Array)
signal far_ended(id: int, seq: int)
signal undone(id: int)
signal undo_refused()
signal flagged(code: int)                         # 0 принята, 1 здесь только начальный рисунок, 2 хватит на сегодня
signal muted(state: int)                          # 0 рисовать можно, 1 бан, 2 с этого адреса новым людям пока нельзя
signal placed()                                  # сервер прислал всё, что уже нарисовано там, куда мы смотрим
signal others(points: PackedVector2Array)         # где рисуют другие, пиксели стены

const PROTO := 2
const POINTS := 64
const KEY := "wall_key"

var online := false
var base := "http://127.0.0.1:8097/wall"
var stopped := false          # сервер отказал насовсем: старая версия страницы
var _ws: WebSocketPeer
var _retry := 0.0
var _pause := 1.0
var _hello := false
var _wait: Array[Dictionary] = []
var _seen_ms := 0
var _local := 0
var _key := PackedByteArray()

func _ready() -> void:
	if OS.has_feature("web"):
		var origin = JavaScriptBridge.eval("location.origin + location.pathname.replace(/\\/[^\\/]*$/, '')", true)
		if origin is String:
			base = origin
		var k = JavaScriptBridge.eval("(()=>{try{return localStorage.getItem('%s')||''}catch(e){return ''}})()" % KEY, true)
		if k is String and k.length() == 32 and k.is_valid_hex_number():
			_key = k.hex_decode()
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--base="):
			base = a.trim_prefix("--base=")
	if _key.size() != 16:
		_key.resize(16)
	_connect()

func _connect() -> void:
	_hello = false
	_ws = WebSocketPeer.new()
	_ws.inbound_buffer_size = 1 << 21
	_ws.outbound_buffer_size = 1 << 18
	_ws.max_queued_packets = 16384
	_ws.connect_to_url(base.replace("http", "ws") + "/ws")

func _process(dt: float) -> void:
	var now := Time.get_ticks_msec()
	if online and now - _seen_ms > 8000:
		_ws.close()           # вкладка спала, часть сообщений могла пропасть: войти заново надёжнее
	_seen_ms = now
	_ws.poll()
	match _ws.get_ready_state():
		WebSocketPeer.STATE_OPEN:
			if not _hello:
				_hello = true
				_ws.send(PackedByteArray([1, PROTO]) + _key)
			while _ws.get_ready_state() == WebSocketPeer.STATE_OPEN and _ws.get_available_packet_count() > 0:
				_read(_ws.get_packet())
		WebSocketPeer.STATE_CLOSED:
			if online:
				online = false
				lost.emit()
			_retry += dt
			if _retry > _pause and not stopped:
				_retry = 0.0
				_pause = minf(_pause * 1.7, 10.0)
				_connect()

func _read(b: PackedByteArray) -> void:
	match b[0]:
		101:
			_key = b.slice(1, 17)
			if OS.has_feature("web"):
				JavaScriptBridge.eval("try{localStorage.setItem('%s','%s')}catch(e){}" % [KEY, _key.hex_encode()], true)
			online = true
			_retry = 0.0
			_pause = 1.0
			welcomed.emit(b.slice(23))
			for d in _wait:
				report(d)
			_wait.clear()
		102:
			acked.emit(b.decode_u16(1), b.decode_u16(3), b.decode_u32(5))
		103:
			var list := []
			for i in b.decode_u16(1):
				var o := 3 + i * 11
				list.append([b[o], b[o + 1], b[o + 2], b.decode_u32(o + 3), b.decode_u32(o + 7)])
			tiles_came.emit(list)
		104:
			var why := b.slice(1).get_string_from_utf8()
			stopped = why == "reload"   # с баном смотреть можно: войдём заново, сервер пришлёт muted
			_pause = 10.0
			push_warning("стена отказала: " + why)
			rejected.emit(why)
		105:
			far_begun.emit(b.decode_u32(1), _path(b, 5))
		106:
			var n := b[9]
			var pts := PackedInt32Array()
			var x := b.decode_s32(10)
			var y := b.decode_s32(14)
			pts.append(x)
			pts.append(y)
			for i in range(1, n):
				x += b.decode_s16(14 + i * 4)
				y += b.decode_s16(16 + i * 4)
				pts.append(x)
				pts.append(y)
			far_points.emit(b.decode_u32(1), b.decode_u32(5), pts)
		107:
			far_ended.emit(b.decode_u32(1), b.decode_u32(5))
		108:
			begun.emit(b.decode_u16(1), b.decode_u32(3))
		109:
			undone.emit(b.decode_u32(1))
		110:
			var p := PackedVector2Array()
			for i in b[1]:
				p.append(Vector2(b.decode_u16(2 + i * 4), b.decode_u16(4 + i * 4)))
			others.emit(p)
		111:
			undo_refused.emit()
		112:
			flagged.emit(b[1])
		113:
			muted.emit(b[1])
		114:
			placed.emit()

static func _path(b: PackedByteArray, o: int) -> StrokePath:
	var q := StrokePath.new()
	q.tool = b[o]
	q.variant = b[o + 1]
	q.paint = b[o + 2]
	q.color = Color8(b[o + 3], b[o + 4], b[o + 5])
	q.r = b.decode_u16(o + 6) / 8.0
	q.rng_seed = b.decode_u32(o + 8)
	q.angle = b.decode_u16(o + 12)
	q.mirror = b[o + 14] != 0
	q.sten = b[o + 15]
	q.sten_pos = Vector2i(b.decode_s32(o + 16), b.decode_s32(o + 20))
	q.sten_angle = b.decode_u16(o + 24)
	q.sten_size = maxi(b.decode_u16(o + 26), 1)
	return q

# ---------- отправка ----------

## Сообщить о новом мазке. Возвращает его номер в этом подключении
func begin(q: StrokePath) -> int:
	_local = (_local + 1) & 0xffff
	var b := PackedByteArray()
	b.resize(31)
	b[0] = 2
	b.encode_u16(1, _local)
	b[3] = q.tool
	b[4] = q.variant
	b[5] = q.paint
	b[6] = q.color.r8
	b[7] = q.color.g8
	b[8] = q.color.b8
	b.encode_u16(9, roundi(q.r * 8.0))
	b.encode_u32(11, q.rng_seed)
	b.encode_u16(15, q.angle)
	b[17] = int(q.mirror)
	if q.sten:
		b[18] = q.sten
		b.encode_s32(19, q.sten_pos.x)
		b.encode_s32(23, q.sten_pos.y)
		b.encode_u16(27, q.sten_angle)
		b.encode_u16(29, q.sten_size)
	_ws.send(b)
	return _local

func chunk(local: int, part: int, pts: Array[Vector2i]) -> void:
	var b := PackedByteArray()
	b.resize(14 + (pts.size() - 1) * 4)
	b[0] = 3
	b.encode_u16(1, local)
	b.encode_u16(3, part)
	b[5] = pts.size()
	b.encode_s32(6, pts[0].x)
	b.encode_s32(10, pts[0].y)
	for i in range(1, pts.size()):
		b.encode_s16(10 + i * 4, pts[i].x - pts[i - 1].x)
		b.encode_s16(12 + i * 4, pts[i].y - pts[i - 1].y)
	_ws.send(b)

func end(local: int, part: int) -> void:
	var b := PackedByteArray([4, 0, 0, 0, 0])
	b.encode_u16(1, local)
	b.encode_u16(3, part)
	_ws.send(b)

func undo(ids: Array[int]) -> void:
	var b := PackedByteArray()
	b.resize(2 + ids.size() * 4)
	b[0] = 7
	b[1] = ids.size()
	for i in ids.size():
		b.encode_u32(2 + i * 4, ids[i])
	_ws.send(b)

## Пожаловаться на краску в точке стены
func flag(reason: int, p: Vector2) -> void:
	var b := PackedByteArray()
	b.resize(10)
	b[0] = 8
	b[1] = reason
	b.encode_s32(2, int(p.x * 8.0))
	b.encode_s32(6, int(p.y * 8.0))
	_ws.send(b)

func look(r: Rect2, lod: int) -> void:
	var b := PackedByteArray()
	b.resize(10)
	b[0] = 6
	b.encode_u16(1, int(r.position.x))
	b.encode_u16(3, int(r.position.y))
	b.encode_u16(5, ceili(r.end.x))
	b.encode_u16(7, ceili(r.end.y))
	b[9] = lod
	_ws.send(b)

func report(d: Dictionary) -> void:
	if not online:
		if _wait.size() < 20:
			_wait.append(d)
		return
	var b := PackedByteArray([5])
	b.append_array(JSON.stringify(d).to_utf8_buffer())
	_ws.send(b)

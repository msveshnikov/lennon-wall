class_name WallNet
extends Node
## Связь с сервером: WebSocket для мазков, HTTP для плиток. Протокол описан в server/server.js

signal welcomed
signal acked(stroke: int, chunk: int, seq: int)
signal tile_ready(version: int, color: Image, material: Image)
signal rejected(reason: String)
signal state_changed(online: bool)

const PROTO := 1

var online := false
var session := ""
var base := "http://127.0.0.1:8097/wall"
var decode_ms := 0.0
var _ws: WebSocketPeer
var _retry := 0.0
var _http: Array[HTTPRequest] = []
var _got: Array = [null, null]
var _loading := 0      # версия, которая качается
var _wanted := 0       # самая свежая из объявленных

func _ready() -> void:
	if OS.has_feature("web"):
		var origin = JavaScriptBridge.eval("location.origin + location.pathname.replace(/\\/[^\\/]*$/, '')", true)
		if origin is String:
			base = origin
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--base="):
			base = a.trim_prefix("--base=")
	for i in 2:
		var h := HTTPRequest.new()
		h.timeout = 15.0
		h.request_completed.connect(_on_http.bind(i))
		add_child(h)
		_http.append(h)
	_connect()

func _connect() -> void:
	_ws = WebSocketPeer.new()
	_ws.inbound_buffer_size = 1 << 18
	_ws.connect_to_url(base.replace("http", "ws") + "/ws")

func _process(dt: float) -> void:
	_ws.poll()
	match _ws.get_ready_state():
		WebSocketPeer.STATE_OPEN:
			if _retry >= 0.0:
				_retry = -1.0
				_send(PackedByteArray([1, PROTO]))
			while _ws.get_available_packet_count() > 0:
				_on_packet(_ws.get_packet())
		WebSocketPeer.STATE_CLOSED:
			if online:
				online = false
				state_changed.emit(false)
			if _retry < 0.0:
				_retry = 0.0
			_retry += dt
			if _retry > 2.0:
				_retry = 0.0
				_connect()

func _send(b: PackedByteArray) -> void:
	if _ws.get_ready_state() == WebSocketPeer.STATE_OPEN:
		_ws.send(b)

func _on_packet(b: PackedByteArray) -> void:
	match b[0]:
		101:
			session = b.slice(1).get_string_from_ascii()
			_loading = 0
			_wanted = 0
			for h in _http:
				h.cancel_request()
			online = true
			welcomed.emit()
			state_changed.emit(true)
		102:
			acked.emit(b.decode_u16(1), b.decode_u16(3), b.decode_u32(5))
		103:
			_wanted = b.decode_u32(1)
			_load_next()
		104:
			rejected.emit(b.slice(1).get_string_from_utf8())

func _load_next() -> void:
	if _loading != 0 or _wanted == 0:
		return
	_loading = _wanted
	_wanted = 0
	_got = [null, null]
	for i in 2:
		_http[i].request("%s/tiles/%s/0/0_0_%d_%s.webp" % [base, session, _loading, "cm"[i]])

func _on_http(result: int, code: int, _headers: PackedStringArray, body: PackedByteArray, i: int) -> void:
	if result != HTTPRequest.RESULT_SUCCESS or code != 200:
		for h in _http:
			h.cancel_request()
		_loading = 0
		_load_next()
		return
	var t := Time.get_ticks_usec()
	var img := Image.new()
	if img.load_webp_from_buffer(body) != OK:
		_loading = 0
		return
	img.convert(Image.FORMAT_RGBA8)
	decode_ms = maxf(decode_ms * 0.8, (Time.get_ticks_usec() - t) / 1000.0)
	_got[i] = img
	if _got[0] != null and _got[1] != null:
		var v := _loading
		_loading = 0
		tile_ready.emit(v, _got[0], _got[1])
		_load_next()

func stroke_begin(id: int, p: StrokePath) -> void:
	var b := PackedByteArray()
	b.resize(14)
	b[0] = 2
	b.encode_u16(1, id)
	b[3] = p.tool
	b[4] = p.paint
	b[5] = p.color.r8
	b[6] = p.color.g8
	b[7] = p.color.b8
	b.encode_u16(8, int(p.r * 8.0))
	b.encode_u32(10, p.rng_seed)
	_send(b)

## pts: x, y подряд, целые в 1/8 px. Первая точка целиком, дальше разности
func chunk(id: int, no: int, pts: PackedInt32Array) -> void:
	var n := pts.size() >> 1
	var b := PackedByteArray()
	b.resize(6 + 8 + (n - 1) * 4)
	b[0] = 3
	b.encode_u16(1, id)
	b.encode_u16(3, no)
	b[5] = n
	b.encode_s32(6, pts[0])
	b.encode_s32(10, pts[1])
	for i in range(1, n):
		b.encode_s16(10 + i * 4, pts[i * 2] - pts[i * 2 - 2])
		b.encode_s16(12 + i * 4, pts[i * 2 + 1] - pts[i * 2 - 1])
	_send(b)

func stroke_end(id: int, no: int) -> void:
	var b := PackedByteArray([4, 0, 0, 0, 0])
	b.encode_u16(1, id)
	b.encode_u16(3, no)
	_send(b)

func clear() -> void:
	_send(PackedByteArray([6]))

func report(d: Dictionary) -> void:
	var b := PackedByteArray([5])
	b.append_array(JSON.stringify(d).to_utf8_buffer())
	_send(b)

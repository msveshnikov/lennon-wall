class_name WallNet
extends Node
## Этап 1: связь только для замеров, рисование пока целиком в браузере. Протокол описан в server/server.js

const PROTO := 1

var online := false
var base := "http://127.0.0.1:8097/wall"
var _ws: WebSocketPeer
var _retry := 0.0
var _wait: Array[Dictionary] = []

func _ready() -> void:
	if OS.has_feature("web"):
		var origin = JavaScriptBridge.eval("location.origin + location.pathname.replace(/\\/[^\\/]*$/, '')", true)
		if origin is String:
			base = origin
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--base="):
			base = a.trim_prefix("--base=")
	_connect()

func _connect() -> void:
	_ws = WebSocketPeer.new()
	_ws.connect_to_url(base.replace("http", "ws") + "/ws")

func _process(dt: float) -> void:
	_ws.poll()
	match _ws.get_ready_state():
		WebSocketPeer.STATE_OPEN:
			if _retry >= 0.0:
				_retry = -1.0
				_ws.send(PackedByteArray([1, PROTO]))
			while _ws.get_available_packet_count() > 0:
				if _ws.get_packet()[0] == 101:
					online = true
					for d in _wait:
						report(d)
					_wait.clear()
		WebSocketPeer.STATE_CLOSED:
			online = false
			_retry = maxf(_retry, 0.0) + dt
			if _retry > 10.0:
				_retry = 0.0
				_connect()

func report(d: Dictionary) -> void:
	if not online:
		if _wait.size() < 20:
			_wait.append(d)
		return
	var b := PackedByteArray([5])
	b.append_array(JSON.stringify(d).to_utf8_buffer())
	_ws.send(b)

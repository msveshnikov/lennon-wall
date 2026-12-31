class_name Outbox
extends RefCounted
## Свои мазки на пути к серверу: режет точки на порции и помнит, какой кусок на экране какой порции соответствует

var net: WallNet
var canvas: WallCanvas
var _list: Array[PaintStroke] = []
var _sent := {}      # номер мазка в подключении -> мазок, пока ждём ответы

func add(s: PaintStroke) -> void:
	_list.append(s)

func flush() -> void:
	var now := Time.get_ticks_msec()
	for s in _list.duplicate():
		if s.hold:
			continue
		if s.local < 0:
			s.local = net.begin(s.path)
			_sent[s.local] = s
		if not s.out.is_empty() and (s.over or now - s.sent_ms >= s.every):
			s.sent_ms = now
			var i := 0
			while i < s.out.size():
				net.chunk(s.local, s.part, s.out.slice(i, i + WallNet.POINTS))
				s.part += 1
				i += WallNet.POINTS
			s.out.clear()
			if not s.over:
				s.wait[s.part - 1] = s.piece
				s.cut()
		if s.over:
			net.end(s.local, s.part)
			s.wait[s.part] = s.piece
			s.piece.close()
			s.piece = null   # иначе мазок и кусок держат друг друга в памяти
			_list.erase(s)

func acked(local: int, part: int, seq: int) -> void:
	var s: PaintStroke = _sent.get(local)
	if s == null:
		return
	if s.wait.has(part):
		canvas.confirm(s.wait[part], seq)
		s.wait.erase(part)
	if s.piece == null and s.wait.is_empty():
		_sent.erase(local)

func begun(local: int, id: int) -> void:
	var s: PaintStroke = _sent.get(local)
	if s:
		s.id = id
		if s.gone:
			net.undo([id])

## Отменённые мазки: что не отправлено, забыть; остальное убрать у всех
func undo(list: Array) -> void:
	for s in list:
		s.gone = true
		if s.local < 0:
			_list.erase(s)
		else:
			s.over = true
	flush()
	var ids: Array[int] = []
	for s in list:
		if s.id:
			ids.append(s.id)
	if not ids.is_empty():
		net.undo(ids)

## Связь пропала: всё неподтверждённое отброшено. true, если что-то потеряно
func reset() -> bool:
	var had := not _list.is_empty() or not _sent.is_empty()
	for s in _list + _sent.values():
		s.wait.clear()
		s.piece = null
	_list.clear()
	_sent.clear()
	return had

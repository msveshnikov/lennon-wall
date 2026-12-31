extends Node
# Те же образцовые мазки рисует шейдер клиента через WallCanvas. Пишет сырые RGBA рядом с серверными.
const TX := 37
const TY := 7
func _ready() -> void:
	StrokePath.cfg = JSON.parse_string(FileAccess.get_file_as_string("res://shared/brush_config.json"))
	var dir := OS.get_cmdline_user_args()[0]
	var cv := WallCanvas.new()
	add_child(cv)
	for l in WallCanvas.LODS:
		cv._have.append({})
	cv.max_live = 1000
	for q in JSON.parse_string(FileAccess.get_file_as_string(dir + "/strokes.json")):
		var p := StrokePath.new()
		p.tool = int(q.tool); p.paint = int(q.paint); p.r = q.radius / 8.0; p.rng_seed = int(q.seed); p.variant = int(q.variant)
		p.angle = int(q.angle); p.mirror = q.mirror != 0
		p.color = Color.hex((int(q.rgb) << 8) | 255)
		if q.sten:
			p.sten = int(q.sten.id); p.sten_pos = Vector2i(int(q.sten.x), int(q.sten.y)); p.sten_angle = int(q.sten.angle); p.sten_size = int(q.sten.size)
		var s := cv.begin(p)
		var i := 0
		while i < q.pts.size():
			var out := PackedFloat32Array()
			for k in range(i, mini(i + 6, q.pts.size()), 2):
				p.point(q.pts[k] / 8.0, q.pts[k + 1] / 8.0, out)
			i += 6
			cv.paint(s, out)
			cv.update()
			await RenderingServer.frame_post_draw
		var e := PackedFloat32Array()
		p.end(e)
		cv.paint(s, e)
		cv.finish(s)
		cv.update()
		await RenderingServer.frame_post_draw
	_save(cv, dir + "/client_")
	# Отмена двух последних мазков и повтор через пересборку не должны менять остальное: сверяем с собой
	for i in 8:
		cv.update()
		await RenderingServer.frame_post_draw
	for k in cv.tiles:
		var t: WallCanvas.Tile = cv.tiles[k]
		if t.lod == 0 and t.surf:
			cv._rebuild(t)
	cv.update()
	await RenderingServer.frame_post_draw
	_save(cv, dir + "/rebuilt_")
	get_tree().quit()

func _save(cv: WallCanvas, pre: String) -> void:
	for k in 4:
		var t := cv.tile(0, TX + (k & 1), TY + (k >> 1))
		for i in 2:
			var im := t.surf.tex(i).get_image()
			im.convert(Image.FORMAT_RGBA8)
			var f := FileAccess.open(pre + "%d_%s.rgba" % [k, "cm"[i]], FileAccess.WRITE)
			f.store_buffer(im.get_data())
			f.close()

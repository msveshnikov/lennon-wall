extends Node
# Те же образцовые мазки рисует шейдер клиента. Пишет сырые RGBA рядом с серверными.
func _ready() -> void:
	StrokePath.cfg = JSON.parse_string(FileAccess.get_file_as_string("res://shared/brush_config.json"))
	var dir := OS.get_cmdline_user_args()[0]
	var s := TileSurface.new()
	add_child(s)
	await get_tree().process_frame
	await get_tree().process_frame
	for q in JSON.parse_string(FileAccess.get_file_as_string(dir + "/strokes.json")):
		var p := StrokePath.new()
		p.tool = int(q.tool); p.paint = int(q.paint); p.r = q.radius / 8.0; p.rng_seed = int(q.seed)
		p.color = Color.hex((int(q.rgb) << 8) | 255)
		var i := 0
		while i < q.pts.size():
			var out := PackedFloat32Array()
			for k in range(i, mini(i + 6, q.pts.size()), 2):
				p.point(q.pts[k] / 8.0, q.pts[k + 1] / 8.0, out)
			i += 6
			s.add_dabs(out)
			s.flush()
			await RenderingServer.frame_post_draw
		var e := PackedFloat32Array()
		p.end(e)
		s.add_dabs(e)
		s.flush()
		await RenderingServer.frame_post_draw
	await get_tree().process_frame
	for i in 2:
		var im := s.views[i].get_texture().get_image()
		im.convert(Image.FORMAT_RGBA8)
		var f := FileAccess.open(dir + "/client_" + "cm"[i] + ".rgba", FileAccess.WRITE)
		f.store_buffer(im.get_data())
		f.close()
	get_tree().quit()

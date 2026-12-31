extends Node
# Снимки сцены без браузера: godot --path client res://tests/view.tscn -- <папка> <url плиток>
func _ready() -> void:
	StrokePath.cfg = JSON.parse_string(FileAccess.get_file_as_string("res://shared/brush_config.json"))
	var a := OS.get_cmdline_user_args()
	var cv := WallCanvas.new()
	add_child(cv)
	var v := WallView.new()
	v.canvas = cv
	add_child(v)
	cv.known = true
	cv.start(a[1])
	while not cv.started():
		await get_tree().process_frame
	var s := get_viewport().get_visible_rect().size
	v.layout(s, Rect2(Vector2.ZERO, s), 1.0)
	for shot in [[1.0, 10.0, 2.5, "all"], [120.0, 16.3, 2.6, "mid"], [420.0, 12.4, 4.6, "top"], [1300.0, 5.9, 3.0, "near"], [1300.0, 16.35, 2.6, "bare"]]:
		v.ppm = clampf(shot[0], v.ppm_min, v.ppm_max)
		v.look_at_x(Vector2(shot[1], shot[2]))
		for i in 400:
			cv.update()
			v.update(0.016)
			await get_tree().process_frame
			if i > 5 and cv.settled():
				break
		for i in 3:
			await get_tree().process_frame
		get_viewport().get_texture().get_image().save_png(a[0] + "/v_" + shot[3] + ".png")
	get_tree().quit()

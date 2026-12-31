extends Node
# Картинка для соцсетей: godot --path client --resolution 1200x630 res://tests/cover.tscn -- <файл png> <url>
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
	get_viewport().msaa_3d = Viewport.MSAA_8X
	v.layout(s, Rect2(Vector2.ZERO, s), 1.0)
	v.ppm = 98.0
	v.look_at_x(Vector2(14.45, 2.62))
	for i in 600:
		cv.update()
		v.update(0.016)
		await get_tree().process_frame
		if i > 30 and cv.settled():
			break
	for i in 5:
		await get_tree().process_frame
	get_viewport().get_texture().get_image().save_png(a[0])
	get_tree().quit()

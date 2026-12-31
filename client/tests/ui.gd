extends Node
## Один интерфейс без стены, во всех видах: tests/view.sh с SCENE=ui. Вместо стены backdrop
func _ready() -> void:
	var out: String = OS.get_cmdline_user_args()[0]
	for q in [["phone", Vector2i(390, 780), 2.0], ["small", Vector2i(360, 640), 2.0], ["low", Vector2i(800, 360), 2.0], ["wide", Vector2i(1280, 720), 1.0], ["full", Vector2i(1920, 1000), 1.0]]:
		var vp := SubViewport.new()
		vp.size = Vector2i(Vector2(q[1]) * q[2])
		vp.size_2d_override = q[1]
		vp.size_2d_override_stretch = true
		vp.render_target_update_mode = SubViewport.UPDATE_ALWAYS
		add_child(vp)
		var bg := TextureRect.new()
		bg.texture = load("res://assets/minimap.png")
		bg.stretch_mode = TextureRect.STRETCH_KEEP_ASPECT_COVERED
		bg.expand_mode = TextureRect.EXPAND_IGNORE_SIZE
		bg.size = q[1]
		vp.add_child(bg)
		var ui := WallUI.new()
		ui.lang = "ru"
		ui.touch = true
		vp.add_child(ui)
		ui.layout(q[1])
		ui.select_tool(0, true, 0.4)
		ui.set_options([["nozzle", [["wide", 0], ["thin", 1]], 0]])
		ui.refresh_map(Rect2(0.4, 0.1, 0.1, 0.6))
		ui.hint(ui.t.hello1, 60.0)
		await _shot(vp, out, q[0], 1)
		ui.select_tool(3, true, 0.9)
		ui._set_color(Color(WallUI.COLORS[4]))
		ui.mark("hand", true)
		ui.toggle_stencils()
		await _shot(vp, out, q[0], 2)
		ui._toggle_picker()
		ui.select_tool(6, true, 0.0)
		await _shot(vp, out, q[0], 3)
		ui.set_lang("en")
		ui.ask_why()
		await _shot(vp, out, q[0], 4)
		ui.close_popups()
		ui.toggle_menu()
		await _shot(vp, out, q[0], 5)
		vp.queue_free()
	get_tree().quit()

func _shot(vp: SubViewport, out: String, a: String, n: int) -> void:
	for i in 40:
		await get_tree().process_frame
	vp.get_texture().get_image().save_png("%s/%s%d.png" % [out, a, n])

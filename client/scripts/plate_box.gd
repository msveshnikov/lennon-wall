class_name PlateBox
extends StyleBox
## Растяжимая картинка с запасом точек: поля заданы в точках картинки, на экране они в k раз мельче.
## Обычный StyleBoxTexture кладёт точку в точку и на телефоне выглядит мыльным.

var tex: Texture2D
var k := 3.0
var margin := 36.0
var tint := Color.WHITE
var centre := true
var grow := 0.0

static func make(t: Texture2D, k_: float, margin_: float, pad: float, tint_ := Color.WHITE) -> PlateBox:
	var b := PlateBox.new()
	b.tex = t
	b.k = k_
	b.margin = margin_
	b.tint = tint_
	b.set_content_margin_all(pad)
	return b

func _draw(ci: RID, r: Rect2) -> void:
	r = r.grow(grow)
	# В низкой строке углы ужимаются, чтобы не налезли друг на друга
	var q := maxf(k, margin * 2.0 / maxf(minf(r.size.x, r.size.y), 1.0))
	RenderingServer.canvas_item_add_set_transform(ci, Transform2D(0.0, Vector2.ONE / q, 0.0, r.position))
	RenderingServer.canvas_item_add_nine_patch(ci, Rect2(Vector2.ZERO, r.size * q), Rect2(Vector2.ZERO, tex.get_size()), tex.get_rid(), Vector2(margin, margin), Vector2(margin, margin),
		RenderingServer.NINE_PATCH_STRETCH, RenderingServer.NINE_PATCH_STRETCH, centre, tint)
	RenderingServer.canvas_item_add_set_transform(ci, Transform2D.IDENTITY)

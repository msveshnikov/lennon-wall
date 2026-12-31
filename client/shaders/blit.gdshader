shader_type canvas_item;
render_mode blend_disabled;
// Копирует плитку сервера в слой байт в байт
uniform sampler2D src : filter_nearest, repeat_disable;
void fragment() {
	COLOR = texelFetch(src, ivec2(floor(UV * 256.0)), 0);
}

shader_type canvas_item;
render_mode blend_disabled;
// Плитка уровня L в четверть плитки уровня L+1: среднее 2x2
uniform sampler2D src : filter_nearest, repeat_disable;
void fragment() {
	ivec2 p = ivec2(floor(UV * 128.0)) * 2 + 4;
	COLOR = (texelFetch(src, p, 0) + texelFetch(src, p + ivec2(1, 0), 0) + texelFetch(src, p + ivec2(0, 1), 0) + texelFetch(src, p + ivec2(1, 1), 0)) * 0.25;
}

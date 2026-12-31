shader_type canvas_item;
render_mode blend_disabled;
// Основа плитки 264x264: своя картинка байт в байт (shift 0) или кусок более мелкого уровня, растянутый без сглаживания
uniform sampler2D src : filter_nearest, repeat_disable;
uniform vec2 origin;      // левый верхний пиксель плитки на её уровне
uniform vec2 src_origin;  // то же у источника на его уровне
uniform int shift = 0;
void fragment() {
	ivec2 g = ivec2(floor(UV * 264.0)) - 4 + ivec2(origin);
	vec4 c = texelFetch(src, clamp((g >> ivec2(shift)) - ivec2(src_origin) + 4, ivec2(0), ivec2(263)), 0);
	// Сжатие с потерями может дать цвет ярче плотности, тогда на краях появляется кайма
	COLOR = vec4(min(c.rgb, c.aaa), c.a);
}

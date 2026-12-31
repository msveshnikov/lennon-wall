shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled, blend_mix;
// Картонный трафарет: прорези по SDF, своя краска поверх картона, тень на стене (shadow = 1)
#include "light.gdshaderinc"
uniform sampler2D stamps : filter_linear, repeat_disable;
uniform sampler2D paint : filter_linear, repeat_disable;
uniform int id = 1;
uniform float shadow = 0.0;
uniform float opacity = 1.0;
void fragment() {
	vec2 cellp = vec2(float(1536 + ((id - 1) & 1) * 256), float(((id - 1) >> 1) * 256));
	float s = textureLod(stamps, (cellp + clamp(UV * 256.0, vec2(0.6), vec2(255.4))) / vec2(2048.0, 1536.0), 0.0).r;
	float d = (s - 0.5) * 0.25;
	float fw = max(length(fwidth(UV)) * 0.7, 0.0005);
	float body = smoothstep(-fw, fw, -d);
	vec2 q = min(UV, 1.0 - UV);
	float side = min(q.x, q.y);
	body *= smoothstep(0.0, fw * 1.5, side);
	if (shadow > 0.5) {
		ALBEDO = vec3(0.0);
		ALPHA = body * 0.38 * opacity;
	} else {
		vec4 c = texture(concrete, UV * 0.7);
		float fib = texture(concrete, vec2(UV.x * 0.22, UV.y * 3.1)).r - 0.655;
		vec3 base = vec3(0.66, 0.51, 0.34) * (0.93 + (c.r - 0.655) * 0.8 + fib * 0.7);
		base *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.007, min(-d, side)));
		vec4 p = textureLod(paint, UV, 0.0);
		base = base * (1.0 - p.a) + p.rgb;
		ALBEDO = base;
		ALPHA = body * opacity;
	}
}

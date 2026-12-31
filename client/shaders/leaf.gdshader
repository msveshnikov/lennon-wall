shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled;
// Опавший лист: одна из четырёх картинок, свет по наклону, у стены темнее
#include "light.gdshaderinc"
uniform sampler2D pic : source_color, filter_linear_mipmap, repeat_disable;
varying vec3 w;
varying vec2 uv;
varying float tone;
void vertex() {
	w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 n = normalize((MODEL_MATRIX * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
	uv = vec2((UV.x * 0.96 + 0.02 + floor(INSTANCE_CUSTOM.x + 0.5)) * 0.25, UV.y);
	tone = INSTANCE_CUSTOM.y * (0.62 * max(dot(n, normalize(vec3(-0.62, 0.55, 0.56))), 0.0) + 0.42);
}
void fragment() {
	vec4 c = texture(pic, uv);
	if (c.a < 0.45) {
		discard;
	}
	float wall = 0.5 + 0.5 * smoothstep(0.0, 0.7, w.z);
	ALBEDO = srgb(pow(c.rgb, vec3(1.25)) * vec3(0.95, 0.72, 0.50) * SUN * tone * wall * (1.0 - 0.4 * leaf_shadow(w.xz + vec2(1.7, 0.0))) * (1.0 - 0.45 * smoothstep(3.0, 26.0, w.z)));
}

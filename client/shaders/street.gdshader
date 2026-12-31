shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled;
// Мостовая: камень с рельефом, у стены темнее
#include "light.gdshaderinc"
uniform sampler2D stone : filter_linear_mipmap_anisotropic, repeat_enable;
varying vec3 w;
void vertex() {
	w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	vec2 uv = w.xz / 2.0;
	vec4 c = texture(stone, uv);
	float e = 1.0 / 512.0;
	vec2 d = vec2(texture(stone, uv + vec2(e, 0.0)).a, texture(stone, uv + vec2(0.0, e)).a) - c.a;
	vec3 n = normalize(vec3(-d.x * 2.2, 1.0, -d.y * 2.2));
	vec3 l = normalize(vec3(-0.62, 0.55, 0.56));
	float nl = max(dot(n, l), 0.0);
	float v = texture(concrete, w.xz * 0.07).r - 0.655;
	float wall = 0.45 + 0.55 * smoothstep(0.0, 0.9, w.z);
	float sun = 1.0 - 0.5 * leaf_shadow(w.xz + vec2(1.7, 0.0));
	float far = 1.0 - 0.45 * smoothstep(3.0, 26.0, w.z);
	vec3 hv = normalize(l + normalize((INV_VIEW_MATRIX * vec4(VIEW, 0.0)).xyz));
	float sp = pow(max(dot(n, hv), 0.0), 24.0) * 0.10 * c.a;
	ALBEDO = srgb((lin(c.rgb * (1.32 + v * 2.0)) * (SUN * nl * 1.25 * sun + SKY * 0.8) + SUN * sp * sun) * wall * far);
}

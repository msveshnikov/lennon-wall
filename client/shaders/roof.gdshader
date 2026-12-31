shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled;
// Черепица и плита под ней: цвет из COLOR, пятна из текстуры бетона, свет по нормали
#include "light.gdshaderinc"
varying vec3 w;
varying vec3 nw;
varying vec3 tint;
void vertex() {
	w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	nw = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
	tint = COLOR.rgb * (INSTANCE_CUSTOM.x > 0.0 ? INSTANCE_CUSTOM.x : 1.0);
}
void fragment() {
	vec3 n = normalize(nw);
	vec4 c = texture(concrete, vec2(w.x * 1.7, w.y * 1.7 + w.z * 1.3));
	vec4 q = texture(concrete, vec2(w.x * 0.31, w.z * 0.9 + 0.3));
	vec3 l = normalize(vec3(-0.62, 0.62, 0.48));
	float nl = max(dot(n, l), 0.0);
	float moss = smoothstep(0.66, 0.70, q.r) * 0.5;
	vec3 base = mix(tint * (0.55 + 0.7 * c.r), vec3(0.24, 0.25, 0.12), moss * step(0.3, tint.r - tint.b));
	ALBEDO = srgb(lin(base) * (SUN * nl * 1.15 + SKY * (0.75 + 0.35 * n.y)));
}

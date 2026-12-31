shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled, blend_mix;
// Полупрозрачная ладонь до того, как палец отпущен
uniform sampler2D stamps : filter_linear, repeat_disable;
uniform vec3 tint = vec3(1.0);
uniform int variant = 0;
void fragment() {
	float s = textureLod(stamps, (vec2(float(512 + variant * 128), 1280.0) + clamp(UV * 128.0, vec2(0.6), vec2(127.4))) / vec2(2048.0, 1536.0), 0.0).r;
	float d = (s - 0.5) * 0.25;
	float fw = max(length(fwidth(UV)) * 0.7, 0.0005);
	float inside = smoothstep(-fw, fw, d);
	float rim = 1.0 - smoothstep(0.004, 0.012, abs(d));
	ALBEDO = mix(tint, vec3(1.0), rim * 0.6);
	ALPHA = max(inside * 0.6, rim * 0.85);
}

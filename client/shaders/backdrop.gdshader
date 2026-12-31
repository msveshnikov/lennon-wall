shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled;
uniform sampler2D pic : filter_linear_mipmap, repeat_enable;
varying vec3 w;
void vertex() {
	w = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}
void fragment() {
	float y = clamp(1.0 - (w.y - 1.0) / 13.0, 0.002, 0.998);
	vec3 c = textureLod(pic, vec2(w.x / 26.0, y), 0.0).rgb;
	c = mix(c, vec3(0.62, 0.74, 0.88), smoothstep(11.0, 15.0, w.y));
	ALBEDO = c;
}

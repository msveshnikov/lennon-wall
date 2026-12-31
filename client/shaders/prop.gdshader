shader_type canvas_item;
// Предмет из Blender: TEXTURE = снят с чёрной краской, b = добавка от белой. Краска приходит цветом рисования, alpha < 1 = тень
uniform sampler2D b : filter_linear_mipmap;
varying vec4 tint;
vec3 lin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 srgb(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void vertex() { tint = COLOR; }
void fragment() {
	vec4 a = texture(TEXTURE, UV);
	if (tint.a < 0.95) {
		COLOR = vec4(0.0, 0.0, 0.0, a.a * tint.a);
	} else {
		COLOR = vec4(srgb(lin(a.rgb) + lin(texture(b, UV).rgb) * lin(tint.rgb)), a.a);
	}
}

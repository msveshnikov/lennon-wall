// Общий свет улицы: низкое боковое солнце слева сверху и небо
uniform sampler2D concrete : filter_linear_mipmap, repeat_enable;
uniform sampler2D macro : filter_linear_mipmap, repeat_disable;
uniform sampler2D leaf_shade : filter_linear_mipmap, repeat_enable;
uniform float breeze = 1.0;          // 0 = листва не качается, для проверок
const vec3 L_DIR = vec3(-0.62, -0.55, 0.56); // x вправо, y вниз, z к зрителю
const vec3 SUN = vec3(1.10, 1.02, 0.90);
const vec3 SKY = vec3(0.40, 0.44, 0.50);

// Тень платана: 0 солнце, 1 тень. Две ветки качаются каждая по-своему
float leaf_shadow(vec2 p) {
	float t = TIME * breeze;
	vec2 a = p / 6.0 + vec2(sin(t * 0.61 + p.x * 0.5), sin(t * 0.83 + p.y * 0.7)) * 0.006;
	vec2 b = p.yx / 9.1 + 0.31 + vec2(sin(t * 0.47 + p.y * 0.4), sin(t * 0.37 + p.x * 0.3)) * 0.010;
	return texture(leaf_shade, a).r * smoothstep(0.15, 0.65, texture(leaf_shade, b).r);
}

// Неосвещаемый материал в Compatibility выводится как есть, без перевода в sRGB
vec3 srgb(vec3 c) {
	return pow(clamp(c, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
}

vec3 lin(vec3 c) {
	return pow(max(c, vec3(0.0)), vec3(2.2));
}

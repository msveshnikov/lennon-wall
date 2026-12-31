// Общий свет улицы: низкое боковое солнце слева сверху и небо
uniform sampler2D concrete : filter_linear_mipmap, repeat_enable;
uniform sampler2D macro : filter_linear_mipmap, repeat_disable;
const vec3 L_DIR = vec3(-0.62, -0.55, 0.56); // x вправо, y вниз, z к зрителю
const vec3 SUN = vec3(1.10, 1.02, 0.90);
const vec3 SKY = vec3(0.40, 0.44, 0.50);

// Неосвещаемый материал в Compatibility выводится как есть, без перевода в sRGB
vec3 srgb(vec3 c) {
	return pow(clamp(c, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));
}

vec3 lin(vec3 c) {
	return pow(max(c, vec3(0.0)), vec3(2.2));
}

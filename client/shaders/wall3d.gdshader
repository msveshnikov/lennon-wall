shader_type spatial;
render_mode unshaded, cull_disabled, shadows_disabled, fog_disabled;
// Стена: бетон + краска, нормали из высоты, блеск, один направленный свет. Начато в wall.gdshader этапа 0.
#include "light.gdshaderinc"
uniform sampler2D color_t : filter_linear, repeat_disable;
uniform sampler2D mat_t : filter_linear, repeat_disable;
uniform vec4 cell;                   // место на стене в метрах: x, y, ширина, высота
uniform vec4 sub = vec4(0.0, 0.0, 1.0, 1.0); // часть плитки, которую показывает клетка: начало и размер
uniform float lod = 0.0;             // уровень картинки
uniform float near_view = 1.0;       // 1 вблизи: гладкая выборка, 0 издалека: простая
uniform float relief = 5.0;          // высота краски при 1.0, пиксели уровня 0
uniform float concrete_relief = 6.0;
uniform float aero_gloss = 0.25;

const float N = 264.0;

varying vec2 m; // метры, y вниз

void vertex() {
	m = cell.xy + UV * cell.zw;
}

vec4 spline(sampler2D t, vec2 uv) {
	vec2 p = uv * N - 0.5;
	vec2 i = floor(p);
	vec2 f = p - i;
	vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
	vec2 w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
	vec2 w3 = f * f * f / 6.0;
	vec2 w2 = 1.0 - w0 - w1 - w3;
	vec2 g0 = w0 + w1;
	vec2 g1 = w2 + w3;
	vec2 a = (i - 0.5 + w1 / g0) / N;
	vec2 b = (i + 1.5 + w3 / g1) / N;
	return (textureLod(t, a, 0.0) * g0.x + textureLod(t, vec2(b.x, a.y), 0.0) * g1.x) * g0.y
		+ (textureLod(t, vec2(a.x, b.y), 0.0) * g0.x + textureLod(t, b, 0.0) * g1.x) * g1.y;
}

vec4 mat_at(vec2 uv) {
	return near_view > 0.5 ? spline(mat_t, uv) : textureLod(mat_t, uv, 0.0);
}

void fragment() {
	vec2 uv = ((sub.xy + UV * sub.zw) * 256.0 + 4.0) / N;
	vec4 col = textureLod(color_t, uv, 0.0);
	if (near_view > 0.5) {
		// немного резкости поверх сплайна, чтобы края не мылились
		col = clamp(mix(spline(color_t, uv), col, 0.65), 0.0, 1.0);
	}
	col.rgb = min(col.rgb, col.aaa);
	float e = 0.75 / N;
	vec4 mt = mat_at(uv);
	vec2 dh = (vec2(mat_at(uv + vec2(e, 0.0)).r, mat_at(uv + vec2(0.0, e)).r) - mt.r) / 0.75 * relief / pow(2.0, lod * 0.7);

	// Бетон: метровая текстура и крупная карта стены
	vec4 c = texture(concrete, m);
	float ce = 1.0 / 1024.0;
	vec2 dc = vec2(texture(concrete, m + vec2(ce, 0.0)).a, texture(concrete, m + vec2(0.0, ce)).a) - c.a;
	float cover = clamp(col.a, 0.0, 1.0);
	float body = 1.0 - 0.55 * mt.a - 0.2 * cover;
	dh += dc * 0.5 * concrete_relief * 4.0 * 0.5 * body;
	if (near_view > 0.5) {
		// мелкое зерно вплотную
		vec2 q = m * 4.3 + 0.37;
		float g = texture(concrete, q).a;
		dh += (vec2(texture(concrete, q + vec2(ce, 0.0)).a, texture(concrete, q + vec2(0.0, ce)).a) - g) * 2.2 * body;
	}
	vec4 mc = texture(macro, m / vec2(20.0, 5.0));
	float fw = max(fwidth(m.x), 0.0004);
	// Швы опалубки: щиты 2,5 x 1,25 м, отверстия стяжек
	vec2 pn = vec2(2.5, 1.25);
	vec2 sd = (fract(m / pn + 0.5) - 0.5) * pn;
	float jw = 0.006;
	vec2 seam = 1.0 - smoothstep(vec2(jw * 0.4), vec2(jw + fw), abs(sd));
	seam.y *= step(0.1, m.y) * step(m.y, 4.9);
	seam *= clamp(0.008 / fw, 0.0, 1.0) * (0.45 + 0.55 * smoothstep(0.35, 0.6, mc.a)) * (1.0 - 0.75 * cover);
	dh += -sign(sd) * seam * 0.55 * (1.0 - 0.5 * mt.a);
	vec2 hd = (fract(m / vec2(1.25, 1.25) + vec2(0.0, 0.0)) - 0.5) * 1.25;
	float hr = length(hd);
	float hole = 1.0 - smoothstep(0.013, 0.015 + fw, hr);
	dh += hd / max(hr, 0.001) * (smoothstep(0.009, 0.013, hr) - smoothstep(0.014, 0.018, hr)) * -1.1;
	// Трещины
	float cd = mc.b * 0.08;
	float crack = (1.0 - smoothstep(0.0012, 0.0035 + fw * 0.8, cd)) * clamp(0.005 / fw, 0.25, 1.0) * (1.0 - 0.5 * cover);

	vec3 n = normalize(vec3(-dh, 1.0));
	float stain = 0.72 + 0.56 * mc.r;
	vec3 bare = c.rgb * stain * mix(vec3(0.97, 1.0, 1.03), vec3(1.05, 1.0, 0.93), mc.g);
	vec3 base = bare * (1.0 - cover) + col.rgb * mix(1.0, stain, 0.25);
	base *= 1.0 - 0.38 * max(seam.x, seam.y);
	base *= 1.0 - 0.5 * hole * clamp(0.02 / fw, 0.0, 1.0);
	base *= 1.0 - 0.75 * crack;
	base = lin(base);

	// Тень козырька сверху, грязь и темнота у мостовой
	float shade = mix(0.42, 1.0, smoothstep(0.10, 0.30, m.y + 0.02 * mc.a));
	float ao = (0.55 + 0.45 * smoothstep(0.0, 0.45, m.y)) * (0.62 + 0.38 * smoothstep(0.0, 0.35, 5.0 - m.y));

	// Тень листвы: издалека заметная, вплотную едва, чтобы не мешала видеть цвет
	float sun = 1.0 - leaf_shadow(m) * mix(0.10, 0.42, smoothstep(0.0008, 0.0045, fw));

	float gloss = clamp(mt.g + (1.0 - mt.a) * aero_gloss * cover, 0.0, 1.0);
	vec3 l = normalize(L_DIR);
	vec3 v = normalize(vec3(VIEW.x, -VIEW.y, VIEW.z));
	vec3 hv = normalize(l + v);
	float nl = max(dot(n, l), 0.0) / l.z;
	float shin = mix(10.0, 160.0, gloss * gloss);
	float spec = pow(max(dot(n, hv), 0.0), shin) * (shin + 8.0) / 25.0 * mix(0.004, 0.09, gloss);
	float up = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
	ALBEDO = srgb(base * (SUN * nl * 0.72 * shade * sun + SKY * (0.55 + 0.3 * up) * ao) + SUN * spec * shade * sun + SKY * gloss * 0.05 * up * ao);
}

shader_type canvas_item;
// Стена: бетон + краска, нормали из высоты, блеск, один направленный свет.
uniform sampler2D concrete : filter_linear_mipmap, repeat_enable;
uniform sampler2D color_a : filter_linear, repeat_disable;
uniform sampler2D mat_a : filter_linear, repeat_disable;
uniform sampler2D color_b : filter_linear, repeat_disable;
uniform sampler2D mat_b : filter_linear, repeat_disable;
uniform float fade = 0.0;            // 0 слой A, 1 слой B
uniform vec4 tile_rect;              // плитка в пикселях: x, y, сторона
uniform vec2 area;                   // размер элемента в пикселях
uniform float relief = 5.0;          // высота краски при 1.0, в пикселях плитки
uniform float concrete_relief = 9.0; // то же для бетона
uniform vec3 light_dir = vec3(-0.62, -0.55, 0.56);
uniform vec3 sun = vec3(1.10, 1.02, 0.90);
uniform vec3 sky = vec3(0.40, 0.44, 0.50);
uniform float aero_gloss = 0.25;

const float N = 256.0;

// Гладкая B-сплайн выборка четырьмя билинейными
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

vec4 paint_color(vec2 uv) {
	// немного резкости поверх сплайна, чтобы края не мылились
	vec4 a = clamp(mix(spline(color_a, uv), textureLod(color_a, uv, 0.0), 0.65), 0.0, 1.0);
	if (fade > 0.0) {
		a = mix(a, clamp(mix(spline(color_b, uv), textureLod(color_b, uv, 0.0), 0.65), 0.0, 1.0), fade);
	}
	return a;
}

vec4 paint_mat(vec2 uv) {
	vec4 a = spline(mat_a, uv);
	if (fade > 0.0) {
		a = mix(a, spline(mat_b, uv), fade);
	}
	return a;
}

void fragment() {
	vec2 uv = (UV * area - tile_rect.xy) / tile_rect.z;
	float e = 0.75 / N;
	vec4 col = vec4(0.0);
	vec4 m = vec4(0.0);
	vec2 dh = vec2(0.0);
	vec2 q = abs(uv - 0.5);
	bool inside = max(q.x, q.y) < 0.5;
	if (inside) {
		col = paint_color(uv);
		m = paint_mat(uv);
		dh = (vec2(paint_mat(uv + vec2(e, 0.0)).r, paint_mat(uv + vec2(0.0, e)).r) - m.r) / 0.75 * relief;
	}
	// Краска заполняет поры, но крупный рельеф бетона сквозь неё виден
	vec4 c = texture(concrete, uv);
	float ce = 1.0 / 1024.0;
	vec2 dc = vec2(texture(concrete, uv + vec2(ce, 0.0)).a, texture(concrete, uv + vec2(0.0, ce)).a) - c.a;
	float cover = clamp(col.a, 0.0, 1.0);
	dh += dc * 4.0 * concrete_relief * 0.25 * (1.0 - 0.55 * m.a - 0.2 * cover);
	vec3 n = normalize(vec3(-dh, 1.0));

	vec3 base = c.rgb * (1.0 - cover) + col.rgb;
	base = pow(max(base, vec3(0.0)), vec3(2.2));
	float gloss = clamp(m.g + (1.0 - m.a) * aero_gloss * cover, 0.0, 1.0);
	vec3 l = normalize(light_dir);
	vec3 view = normalize(vec3((0.5 - uv) * 0.5, 1.2));
	vec3 hv = normalize(l + view);
	float nl = max(dot(n, l), 0.0) / l.z;
	float shin = mix(10.0, 160.0, gloss * gloss);
	float spec = pow(max(dot(n, hv), 0.0), shin) * (shin + 8.0) / 25.0 * mix(0.004, 0.09, gloss);
	// небо отражается в глянце сверху
	float up = clamp(-n.y * 0.5 + 0.5, 0.0, 1.0);
	vec3 lit = base * (sun * nl * 0.72 + sky * (0.55 + 0.3 * up)) + sun * spec + sky * gloss * 0.05 * up;
	lit = pow(clamp(lit, vec3(0.0), vec3(1.0)), vec3(1.0 / 2.2));

	if (!inside) {
		lit *= 0.80;
	}
	// уголки малярной ленты вокруг плитки
	vec2 dpx = (q - 0.5) * tile_rect.z;
	float dm = max(dpx.x, dpx.y);
	if (dm > 3.0 && dm < 9.0 && min(q.x, q.y) > 0.40) {
		lit = mix(lit, vec3(0.86, 0.79, 0.60) * (0.92 + 0.08 * c.a), 0.92);
	}
	COLOR = vec4(lit, 1.0);
}

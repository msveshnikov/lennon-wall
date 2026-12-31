shader_type canvas_item;
render_mode blend_premul_alpha;
// Отпечаток инструмента. Формулы: BRUSH_SPEC.md. Пара на сервере: renderer/src/lib.rs, draw_dab().
// Менять только вместе. Все координаты в пикселях стены.

uniform sampler2D stamps : filter_nearest, repeat_disable;
uniform int out_mode = 0; // 0 цвет, 1 материал, 2 цвет на картоне трафарета (без маски)
uniform float spray_extent;
uniform float spray_falloff;
uniform float thin_falloff;
uniform float spray_drop_alpha;
uniform float spray_drop_every;
uniform float spray_quant;
uniform float min_alpha;
uniform float brush_half_len;
uniform float brush_half_add;
uniform float brush_alpha;
uniform float brush_shade_lo;
uniform float brush_shade_amp;
uniform float brush_ridge;
uniform float brush_lag;
uniform float brush_tex_len;
uniform float marker_alpha;
uniform float chalk_alpha;
uniform float chalk_th;
uniform float roller_half_len;
uniform float roller_half_add;
uniform float roller_alpha;
uniform float roller_pore;
uniform float roller_height;
uniform float roller_ridge;
uniform float splat_alpha;
uniform float palm_alpha;
uniform vec3 paints[5]; // высота, блеск, сколько старого рельефа закрывает

varying vec2 v_pos;
varying vec2 v_st;         // место на трафарете, 0..1
varying flat vec4 v_place; // центр, направление
varying flat vec4 v_dab;   // путь, плотность, случайное, упакованное
varying flat vec3 v_rgb;

void vertex() {
	v_pos = VERTEX;
	v_st = UV;
	v_place = CUSTOM0;
	v_dab = CUSTOM1;
	v_rgb = COLOR.rgb;
}

uint hash3(uint x, uint y, uint s) {
	uint h = x * 374761393u + y * 668265263u + s * 2246822519u;
	h ^= h >> 13u;
	h *= 1274126177u;
	return h ^ (h >> 16u);
}

float sstep(float a, float b, float x) {
	float t = clamp((x - a) / (b - a), 0.0, 1.0);
	return t * t * (3.0 - 2.0 * t);
}

int lod_for(float t) {
	int l = 0;
	for (int i = 0; i < 4; i++) {
		if (t > 1.5) {
			t *= 0.5;
			l++;
		}
	}
	return l;
}

float tx(int x, int y) {
	return texelFetch(stamps, ivec2(x, y), 0).r;
}

float stamp(int x0, int w, int h, int variant, int lod, vec2 uv, bool wrap) {
	int ox = x0;
	for (int i = 0; i < lod; i++) {
		ox += w;
		w >>= 1;
		h >>= 1;
	}
	vec2 p = uv * vec2(float(w), float(h)) - 0.5;
	vec2 f = floor(p);
	vec2 t = p - f;
	ivec2 i = ivec2(f);
	int xa = wrap ? (i.x & (w - 1)) : clamp(i.x, 0, w - 1);
	int xb = wrap ? ((i.x + 1) & (w - 1)) : clamp(i.x + 1, 0, w - 1);
	int ya = clamp(i.y, 0, h - 1) + variant * 256;
	int yb = clamp(i.y + 1, 0, h - 1) + variant * 256;
	return mix(mix(tx(ox + xa, ya), tx(ox + xb, ya), t.x), mix(tx(ox + xa, yb), tx(ox + xb, yb), t.x), t.y);
}

// Квадратный участок n x n, p в текселях; wrap: повтор в обе стороны
float patch(int x0, int y0, int n, vec2 p, bool wrap) {
	p -= 0.5;
	vec2 f = floor(p);
	vec2 t = p - f;
	ivec2 a = ivec2(f);
	ivec2 b = a + 1;
	if (wrap) {
		a &= ivec2(n - 1);
		b &= ivec2(n - 1);
	} else {
		a = clamp(a, ivec2(0), ivec2(n - 1));
		b = clamp(b, ivec2(0), ivec2(n - 1));
	}
	return mix(mix(tx(x0 + a.x, y0 + a.y), tx(x0 + b.x, y0 + a.y), t.x), mix(tx(x0 + a.x, y0 + b.y), tx(x0 + b.x, y0 + b.y), t.x), t.y);
}

void fragment() {
	int pk = int(v_dab.w + 0.5);
	int tool = pk & 7;
	int stroke_variant = (pk >> 3) & 3;
	vec3 paint = paints[(pk >> 5) & 7];
	int sten = (pk >> 8) & 7;
	float r = float(pk >> 11) / 8.0;
	uint rnd = uint(v_dab.z + 0.5);
	float amount = v_dab.y;
	vec2 d = v_place.zw;
	vec2 px = floor(v_pos);
	ivec2 ip = ivec2(px);
	vec2 o = px + 0.5 - v_place.xy;
	float st_px = length(dFdx(v_st)); // долей трафарета на пиксель
	vec3 rgb = v_rgb;
	float a = 0.0;
	float shade = 1.0;
	float height = paint.x;
	float cover_old = paint.z;

	// Трафарет: k прорезь, d_st расстояние до края прорези в пикселях
	float mask = 1.0;
	if (sten > 0 && out_mode != 2 && all(greaterThanEqual(v_st, vec2(0.0))) && all(lessThanEqual(v_st, vec2(1.0)))) {
		float s = patch(1536 + ((sten - 1) & 1) * 256, ((sten - 1) >> 1) * 256, 256, v_st * 256.0, false);
		float ds = (s - 0.5) * 0.25 / st_px;
		if (tool == 0) {
			mask = max(sstep(-1.5, 1.5, ds), 0.3 * exp(min(ds, 0.0) / 5.0));
		} else {
			mask = sstep(-0.8, 0.8, ds);
		}
	}
	float tooth = tx(ip.x & 511, 1024 + (ip.y & 511));

	if (tool == 0) {
		float q = length(o) / r;
		if (q < spray_extent) {
			uint hs = hash3(uint(ip.x), uint(ip.y), rnd);
			float n = float(hs >> 16u) / 65536.0;
			float fall = (stroke_variant & 1) == 1 ? thin_falloff : spray_falloff;
			float mist = amount * exp(-fall * q * q) * (1.0 - sstep(spray_extent * 0.7, spray_extent, q)) * mask;
			// Случайное округление: в пиксель попадает либо заметная порция, либо ничего
			mist = floor(mist / spray_quant + n) * spray_quant;
			float drop = 0.0;
			if ((rnd >> 12u) % uint(spray_drop_every + 0.5) == 0u) {
				float ang = float((rnd >> 2u) & 1023u) * (6.2831853 / 1024.0);
				float sa = sin(ang);
				float ca = cos(ang);
				float k = 0.5 / (r * spray_extent);
				vec2 uv = vec2(o.x * ca - o.y * sa, o.x * sa + o.y * ca) * k + 0.5;
				drop = stamp(0, 256, 256, int(rnd & 3u), lod_for(256.0 / (2.0 * spray_extent * r)), uv, false) * spray_drop_alpha * mask;
			}
			a = 1.0 - (1.0 - min(mist, 1.0)) * (1.0 - drop);
			cover_old = float(hs & 65535u) / 65536.0 < paint.z ? 1.0 : 0.0;
		}
	} else if (tool == 1 || tool == 4) {
		float hl = tool == 1 ? r * brush_half_len + brush_half_add : r * roller_half_len + roller_half_add;
		float u = dot(o, d);
		float vp = o.y * d.x - o.x * d.y;
		float v = vp / r;
		float av = abs(v);
		if (av < 1.0) {
			float q = 1.0 - amount;
			float th = 1.1 * q * q;
			if (tool == 1) {
				float vv = v * 0.5 + 0.5;
				int lod = lod_for(128.0 / r);
				float tip = stamp(512, 512, 256, (stroke_variant + 1) & 3, lod, vec2(0.5, vv), true);
				float along = abs(u + (tip - 0.5) * 2.0 * brush_lag * hl) / hl;
				if (along < 1.0) {
					float bb = stamp(512, 512, 256, stroke_variant, lod, vec2((v_dab.x + u) / (r * brush_tex_len), vv), true);
					float cover = sstep(th - 0.1, th + 0.1, bb);
					float edge = 1.0 - sstep(0.86 - 1.5 / r, 1.0, av + 0.1 * (1.0 - bb));
					a = brush_alpha * cover * edge * (1.0 - sstep(0.5, 1.0, along)) * mask;
					shade = brush_shade_lo + brush_shade_amp * bb;
					height = min(paint.x * (0.25 + 0.75 * bb + brush_ridge * sstep(0.55, 0.85, av)), 1.0);
				}
			} else {
				float along = abs(u) / hl;
				if (along < 1.0) {
					float nap = patch(1280, 1024, 128, vec2(v_dab.x + u, vp), true);
					float cover = sstep(th - 0.15, th + 0.15, nap * 0.6 + tooth * 0.4);
					float pore = sstep(roller_pore - 0.06, roller_pore + 0.06, tooth);
					float edge = 1.0 - sstep(0.97 - 2.0 / r, 1.0, av + 0.05 * nap);
					a = roller_alpha * cover * pore * edge * (1.0 - sstep(0.5, 1.0, along)) * mask;
					shade = 0.95 + 0.08 * nap;
					height = min(paint.x * roller_height * (0.45 + 0.75 * nap + roller_ridge * sstep(0.92, 0.97, av)), 1.0);
				}
			}
		}
	} else if (tool == 2) {
		float q = length(o);
		if (q < r + 1.0) {
			a = marker_alpha * (1.0 - sstep(r - 1.0, r + 0.6, q)) * mask;
			float v = (o.y * d.x - o.x * d.y) / r;
			float bb = stamp(512, 512, 256, stroke_variant, 2, vec2((v_dab.x + dot(o, d)) / 256.0, clamp(v * 0.5 + 0.5, 0.0, 1.0)), true);
			shade = 0.94 + 0.08 * bb;
			height = paint.x * (1.0 - 0.4 * q * q / (r * r + 2.0));
		}
	} else if (tool == 3) {
		float q = length(o) / r;
		if (q < 1.0) {
			uint hs = hash3(uint(ip.x), uint(ip.y), rnd);
			float n = float(hs >> 16u) / 65536.0;
			float g = tooth + (n - 0.5) * 0.4 + (sstep(0.0, 0.5, 1.0 - q) - 1.0) * 0.55;
			a = chalk_alpha * sstep(chalk_th - 0.1, chalk_th + 0.1, g) * mask;
			rgb = rgb * 0.88 + 0.12;
		}
	} else if (tool == 5) {
		float ang = float((rnd >> 2u) & 1023u) * (6.2831853 / 1024.0);
		float sa = sin(ang);
		float ca = cos(ang);
		vec2 uv = vec2(o.x * ca - o.y * sa, o.x * sa + o.y * ca) / (2.0 * r) + 0.5;
		if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
			float s = patch(512 + int((rnd & 3u) % 3u) * 256, 1024, 256, uv * 256.0, false);
			float ds = (s - 0.5) * 0.5 * r;
			a = splat_alpha * sstep(-0.8, 0.8, ds) * mask;
			float e = (ds - 3.5) / 4.0;
			height = min(paint.x * (0.7 + 0.9 * exp(-e * e)), 1.0);
			paint.y += 0.25;
		}
	} else if (tool == 6) {
		vec2 uv = vec2(dot(o, d), o.y * d.x - o.x * d.y);
		if (amount < 0.0) {
			uv.x = -uv.x;
		}
		uv = uv / (2.0 * r) + 0.5;
		if (all(greaterThan(uv, vec2(0.0))) && all(lessThan(uv, vec2(1.0)))) {
			float s = patch(512 + int(rnd % 6u) * 128, 1280, 128, uv * 128.0, false);
			float ds = (s - 0.5) * 0.5 * r;
			vec2 off = vec2(float((rnd >> 4u) & 255u), float((rnd >> 12u) & 255u)) * 2.0;
			float b = tooth * 0.4 + patch(0, 1024, 512, px * 0.22 + off, true) * 0.6;
			float th = 0.14 + 0.02 * float((rnd >> 9u) & 7u);
			a = palm_alpha * sstep(-0.7, 0.9, ds) * sstep(th - 0.12, th + 0.12, b);
			float e = (ds - 1.5) / 2.0;
			height = min(paint.x * (0.4 + 0.8 * exp(-e * e) + 0.2 * b), 1.0);
			shade = 0.93 + 0.1 * b;
			paint.y += 0.15;
		}
	}
	if (a < min_alpha) {
		COLOR = vec4(0.0);
	} else if (out_mode != 1) {
		COLOR = vec4(min(rgb * shade, vec3(1.0)) * a, a);
	} else {
		float m = a * cover_old;
		COLOR = vec4(height * m, paint.y * m, 0.0, m);
	}
}

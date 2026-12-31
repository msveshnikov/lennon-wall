shader_type canvas_item;
render_mode blend_premul_alpha;
// Отпечаток инструмента. Формулы: BRUSH_SPEC.md. Пара на сервере: renderer/src/lib.rs, draw_dab().
// Менять только вместе.

uniform sampler2D stamps : filter_nearest, repeat_disable;
uniform int out_mode = 0; // 0 цвет, 1 материал
uniform float spray_extent;
uniform float spray_falloff;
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
uniform vec3 paints[3]; // высота, блеск, сколько старого рельефа закрывает

varying vec2 v_pos;
varying flat vec4 v_place; // центр, направление
varying flat vec4 v_dab;   // путь, плотность, случайное, краска
varying flat vec3 v_rgb;
varying flat vec2 v_kind;  // радиус, инструмент + 4 * вариант щетины

void vertex() {
	v_pos = VERTEX;
	v_place = CUSTOM0;
	v_dab = CUSTOM1;
	v_rgb = COLOR.rgb;
	v_kind = UV;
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
	float a = mix(texelFetch(stamps, ivec2(ox + xa, ya), 0).r, texelFetch(stamps, ivec2(ox + xb, ya), 0).r, t.x);
	float b = mix(texelFetch(stamps, ivec2(ox + xa, yb), 0).r, texelFetch(stamps, ivec2(ox + xb, yb), 0).r, t.x);
	return mix(a, b, t.y);
}

void fragment() {
	float r = v_kind.x;
	int kind = int(v_kind.y + 0.5);
	int tool = kind & 3;
	int stroke_variant = kind >> 2;
	uint rnd = uint(v_dab.z + 0.5);
	vec3 paint = paints[int(v_dab.w + 0.5)];
	vec2 px = floor(v_pos);
	vec2 o = px + 0.5 - v_place.xy;
	float a = 0.0;
	float shade = 1.0;
	float height = paint.x;
	float cover_old = paint.z;
	if (tool == 0) {
		float q = length(o) / r;
		if (q < spray_extent) {
			uint hs = hash3(uint(int(px.x)), uint(int(px.y)), rnd);
			float n = float(hs >> 16u) / 65536.0;
			float mist = v_dab.y * exp(-spray_falloff * q * q) * (1.0 - sstep(spray_extent * 0.7, spray_extent, q));
			// Случайное округление: в пиксель попадает либо заметная порция, либо ничего
			mist = floor(mist / spray_quant + n) * spray_quant;
			float drop = 0.0;
			if ((rnd >> 12u) % uint(spray_drop_every + 0.5) == 0u) {
				float ang = float((rnd >> 2u) & 1023u) * (6.2831853 / 1024.0);
				float sa = sin(ang);
				float ca = cos(ang);
				float k = 0.5 / (r * spray_extent);
				vec2 uv = vec2(o.x * ca - o.y * sa, o.x * sa + o.y * ca) * k + 0.5;
				drop = stamp(0, 256, 256, int(rnd & 3u), lod_for(256.0 / (2.0 * spray_extent * r)), uv, false) * spray_drop_alpha;
			}
			a = 1.0 - (1.0 - mist) * (1.0 - drop);
			cover_old = float(hs & 65535u) / 65536.0 < paint.z ? 1.0 : 0.0;
		}
	} else {
		vec2 d = v_place.zw;
		float hl = r * brush_half_len + brush_half_add;
		float u = dot(o, d);
		float v = (o.y * d.x - o.x * d.y) / r;
		float av = abs(v);
		if (av < 1.0) {
			float vv = v * 0.5 + 0.5;
			int lod = lod_for(128.0 / r);
			float tip = stamp(512, 512, 256, (stroke_variant + 1) & 3, lod, vec2(0.5, vv), true);
			float along = abs(u + (tip - 0.5) * 2.0 * brush_lag * hl) / hl;
			if (along < 1.0) {
				float bb = stamp(512, 512, 256, stroke_variant, lod, vec2((v_dab.x + u) / (r * brush_tex_len), vv), true);
				float q = 1.0 - v_dab.y;
				float th = 1.1 * q * q;
				float cover = sstep(th - 0.1, th + 0.1, bb);
				float edge = 1.0 - sstep(0.86 - 1.5 / r, 1.0, av + 0.1 * (1.0 - bb));
				a = brush_alpha * cover * edge * (1.0 - sstep(0.5, 1.0, along));
				shade = brush_shade_lo + brush_shade_amp * bb;
				height = min(paint.x * (0.25 + 0.75 * bb + brush_ridge * sstep(0.55, 0.85, av)), 1.0);
			}
		}
	}
	if (a < min_alpha) {
		COLOR = vec4(0.0);
	} else if (out_mode == 0) {
		COLOR = vec4(min(v_rgb * shade, vec3(1.0)) * a, a);
	} else {
		float m = a * cover_old;
		COLOR = vec4(height * m, paint.y * m, 0.0, m);
	}
}

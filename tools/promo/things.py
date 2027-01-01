"""Предметы ролика поверх стены: те же модели, что в игре. blender -b --factory-startup -P things.py -- <build/props> <с> <по> <шаг> [доля размера] [отсчётов]
Читает build/promo/t/props.json, пишет build/promo/t/ov/NNNNN.raw (RGBA 8 бит, sRGB, непредумноженный). Экран телефона: build/promo/phone/NNN.png"""
import bpy, json, math, os, random, sys
import numpy as np
from mathutils import Vector, Matrix, Euler
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE + '/../../assets/blender'); A = sys.argv[sys.argv.index('--') + 1:]; import props as G
D = bpy.data; B = os.path.abspath(HERE + '/../../build/promo') + '/'; OV = B + 't/ov/'; os.makedirs(OV, exist_ok=True); PR = {int(k): v for k, v in json.load(open(B + 't/props.json')).items()}
F0, F1, ST = int(A[1]), int(A[2]), int(A[3]); SC = float(A[4]) if len(A) > 4 else 1.; SPP = int(A[5]) if len(A) > 5 else 24; only = [i for i in sorted(PR) if F0 <= i <= F1 and (i - F0) % ST == 0]
bl = lambda p: Vector((p[0], -p[2], -p[1])); lin = lambda c: (c / 255 / 12.92 if c / 255 <= .04045 else ((c / 255 + .055) / 1.055) ** 2.4)
G.clear(); S = bpy.context.scene
for o in list(D.objects): D.objects.remove(o)
S.render.engine = 'CYCLES'; cy = S.cycles; cy.samples = SPP; cy.use_adaptive_sampling = False; cy.use_denoising = False; cy.max_bounces = 5; cy.sample_clamp_indirect = 3; cy.sample_clamp_direct = 12; cy.seed = 3; S.render.film_transparent = True; S.view_settings.view_transform = 'Raw'
S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_mode = 'RGBA'; S.render.image_settings.color_depth = '16'; S.render.threads_mode = 'FIXED'; S.render.threads = 4; S.render.use_persistent_data = True
W, H = round(1080 * SC), round(1920 * SC); S.render.resolution_x, S.render.resolution_y, S.render.resolution_percentage = W, H, 100; S.render.use_motion_blur = True; S.render.motion_blur_shutter = .45
w = D.worlds.new('W'); S.world = w; w.use_nodes = True; BG = w.node_tree.nodes['Background']
def wall():
    me = D.meshes.new('w'); me.from_pydata([(-5, .0, -5), (25, .0, -5), (25, .0, 5), (-5, .0, 5)], [], [(0, 1, 2, 3)]); o = D.objects.new('wall', me); S.collection.objects.link(o); o.is_shadow_catcher = True; return o
wall()
L1 = D.lights.new('k', 'POINT'); L1.shadow_soft_size = .10; LO = D.objects.new('k', L1); S.collection.objects.link(LO)
# отражения: большие мягкие панели видны только в бликах
R = []
for loc, e, sz, col in (((-1.6, -2.4, 1.6), 30, 1.6, (1, .95, .88)), ((2.0, -1.6, .2), 14, 1.6, (.8, .88, 1))): d = D.lights.new('r', 'AREA'); d.size = sz; d.energy = e; d.color = col; o = D.objects.new('r', d); S.collection.objects.link(o); o.visible_shadow = True; d.use_shadow = True; R.append((o, Vector(loc), e))
CD = D.cameras.new('C'); CO = D.objects.new('C', CD); S.collection.objects.link(CO); S.camera = CO; CD.sensor_fit = 'VERTICAL'; CD.sensor_height = 24; CO.rotation_mode = 'QUATERNION'
def phone_():
    """Высота 1, центр в нуле, экран смотрит на -Y"""
    def plate(w, h, r, y0, y1, m, bevel):
        out = []
        for cx, cz, a0 in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)): out += [(cx + r * math.cos(math.radians(a0 + 90 * i / 10)), cz + r * math.sin(math.radians(a0 + 90 * i / 10))) for i in range(11)]
        n = len(out); v = [(x, y0, z) for x, z in out] + [(x, y1, z) for x, z in out]; me = D.meshes.new('p'); me.from_pydata(v, [], [tuple(range(n)), tuple(range(2 * n - 1, n - 1, -1))] + [(i + n, (i + 1) % n + n, (i + 1) % n, i) for i in range(n)]); uv = me.uv_layers.new()
        for q in me.loops: c = v[q.vertex_index]; uv.data[q.index].uv = (c[0] / w + .5, c[2] / h + .5)
        me.validate(); import bmesh; bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return G.add(me, m, smooth=False, bevel=bevel)
    rim = G.mat('rim', (.86, .86, .84), .22, 0., coat=1.); sh = 1 - .030; sw = sh * 390 / 844; m = D.materials.new('scr'); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; b = n['Principled BSDF']; b.inputs['Base Color'].default_value = (0, 0, 0, 1); b.inputs['Roughness'].default_value = .09; b.inputs['Specular IOR Level'].default_value = .25
    t = n.new('ShaderNodeTexImage'); t.label = 'SHOT'; l.new(t.outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = .92
    o = [plate(sw + .030, 1., .072, .0, .042, rim, .009), plate(sw + .012, 1 - .018, .064, -.0012, .01, G.mat('blk', (.004, .004, .005), .1), .0), plate(sw, sh, .056, -.0024, .005, m, 0)]; G.group(o)
def splash_(t, it, cam, old):
    """Синяя волна из ведра в объектив"""
    for o in old: D.objects.remove(o, do_unlink=True)
    if t <= 0 or t > .42: return []
    me = D.metaballs.new('mb'); me.resolution = me.render_resolution = .022; me.threshold = .35; rg = random.Random(4); m = Matrix.Translation(bl(it['pos'])) @ Euler([math.radians(a) for a in it['rot']]).to_matrix().to_4x4(); a = m @ Vector((0, 0, 5.0 * it['k'])); c = Vector(bl(cam[0])) - a
    for i in range(230):
        lag = rg.random() ** 1.5 * .30; q = t * 2.9 - lag * 1.0
        if q <= 0: continue
        sx, sz = rg.gauss(0, .16), rg.gauss(.02, .20); p = a + c * min(q, .93) + Vector((sx, 0, sz)) * (.25 + q * 1.25) + Vector((0, 0, .16 * q * (1 - q) * 4 * .4)); e = me.elements.new(); e.co = p; e.radius = (.125 if i < 70 else .065) * (1 - .35 * q) * rg.uniform(.6, 1.2)
    o = D.objects.new('mb', me); S.collection.objects.link(o); k = G.mat('sp', tuple(lin(x) for x in (0x1f, 0x5f, 0xe0)), rough=.10, coat=1.); me.materials.append(k); return [o]
MK = dict(spray=G.spray, brush=G.brush, roller=G.roller, bucket=G.bucket, phone=phone_); shots = {}
def make(it):
    before, mats = set(D.objects), set(D.materials); MK[it['kind']](); new = set(D.objects) - before; g = next(o for o in new if o.type == 'EMPTY'); g.location = (0, 0, 0); g.rotation_mode = 'QUATERNION'; rgb = [lin(it.get('rgb', 0) >> s & 255) for s in (16, 8, 0)]
    for m in set(D.materials) - mats:
        for n in m.node_tree.nodes:
            if n.label == 'PAINT': n.outputs[0].default_value = (*rgb, 1)
    fur = [o for o in new if any(x.type == 'DISPLACE' for x in o.modifiers)]; return g, [o for o in new if o is not g], fur[0] if fur and it['kind'] == 'roller' else None
# отрезки без склеек: каждый со своими номерами кадров, чтобы смаз не шёл через склейку
segs, cur = [], []
for i in sorted(PR):
    if cur and (i != cur[-1] + 1 or PR[cur[-1]]['cut'] or [x['kind'] for x in PR[i]['items']] != [x['kind'] for x in PR[cur[-1]]['items']] or [x.get('rgb') for x in PR[i]['items']] != [x.get('rgb') for x in PR[cur[-1]]['items']]): segs.append(cur); cur = []
    cur.append(i)
segs.append(cur)
def key(o, f, *ch):
    for c in ch: o.keyframe_insert(c, frame=f)
for si, seg in enumerate(segs):
    todo = [i for i in seg if i in only and not (os.environ.get('SKIP') and os.path.exists(f'{OV}{i:05}.raw'))]
    if not todo: continue
    obs = [make(it) for it in PR[seg[0]]['items']]; off = (si + 1) * 2000; sp = []; lq = {}
    for i in seg:
        d = PR[i]; pos, r, u, fw = (Vector(v) for v in d['cam']); m = Matrix((Vector((r.x, -r.z, -r.y)), Vector((u.x, -u.z, -u.y)), -Vector((fw.x, -fw.z, -fw.y)))).transposed(); CO.location = bl(pos); q = m.to_quaternion(); q = q if 'c' not in lq or q.dot(lq['c']) >= 0 else -q; lq['c'] = q.copy(); CO.rotation_quaternion = q; key(CO, i + off, 'location', 'rotation_quaternion')
        for (g, parts, fur), it in zip(obs, d['items']):
            g.location = bl(it['pos']); q = Euler([math.radians(a) for a in it['rot']]).to_quaternion(); q = q if g.name not in lq or q.dot(lq[g.name]) >= 0 else -q; lq[g.name] = q.copy(); g.rotation_quaternion = q; g.scale = (it['k'],) * 3; key(g, i + off, 'location', 'rotation_quaternion', 'scale')
            if fur: fur.rotation_mode = 'QUATERNION'; q = Matrix.Rotation(math.pi / 2, 3, 'Y') @ Matrix.Rotation(-it.get('spin', 0), 3, 'Z'); q = q.to_quaternion(); q = q if 'f' not in lq or q.dot(lq['f']) >= 0 else -q; lq['f'] = q.copy(); fur.rotation_quaternion = q; key(fur, i + off, 'rotation_quaternion')
    for i in todo:
        d = PR[i]; S.frame_set(i + off); at = bl(d['items'][0]['pos']); LO.location = bl(d['light'][:3]); lc = d['light'][3:]; mx = max(lc); L1.color = [c / mx for c in lc]; L1.energy = mx * 4 * math.pi ** 2; BG.inputs[0].default_value = (*d['amb'], 1); BG.inputs[1].default_value = 1.15; CD.lens = 12 / d['tan']; ph = d['items'][0]['kind'] == 'phone'; dist = (at - CO.location).length
        for o, l, e in R: o.location = at + l * (1 if not ph else 1.4); o.rotation_euler = (-l).to_track_quat('-Z', 'Y').to_euler(); o.data.energy = e * min(1, mx / 10) * (.5 if ph else 1)
        CD.dof.use_dof = not ph; CD.dof.focus_distance = d['focus']; CD.dof.aperture_fstop = CD.lens / 1000 / (2 * max(d['ap'] * .6, 1e-4))
        for (g, parts, fur), it in zip(obs, d['items']):
            if 'shot' in it:
                n = max(0, min(68, it['shot'])); p = f'{B}phone/{n:03}.png'
                for q in parts:
                    for s in q.material_slots:
                        for nd in s.material.node_tree.nodes:
                            if nd.label == 'SHOT': nd.image = shots.setdefault(p, D.images.load(p, check_existing=True)); nd.image.colorspace_settings.name = 'sRGB'
            if 'splash' in it: sp = splash_(it['splash'], it, d['cam'], sp)
        # только нужная часть кадра: предмет и его тень на стене
        bpy.context.view_layer.update(); xs, ys = [], []
        from bpy_extras.object_utils import world_to_camera_view as W2
        for g, parts, fur in obs:
            for o in parts + sp:
                for c in o.bound_box:
                    v = o.matrix_world @ Vector(c); k = v - LO.location; sh = LO.location + k * min(4, (0 - LO.location.y) / max(k.y, 1e-3))
                    for z in (v, sh): q = W2(S, CO, z); xs.append(q.x if q.z > .05 else .5); ys.append(q.y if q.z > .05 else .5)
        pad = .05; S.render.use_border = not sp; S.render.border_min_x, S.render.border_max_x, S.render.border_min_y, S.render.border_max_y = max(0, min(xs) - pad), min(1, max(xs) + pad), max(0, min(ys) - pad), min(1, max(ys) + pad); S.render.use_crop_to_border = False
        out = np.zeros((H, W, 4), np.uint8)
        if max(xs) > 0 and min(xs) < 1 and max(ys) > 0 and min(ys) < 1:
            S.render.filepath = f'{B}t/_ov{F0}.exr'; bpy.ops.render.render(write_still=True); im = D.images.load(S.render.filepath, check_existing=False); a = np.empty(W * H * 4, np.float32); im.pixels.foreach_get(a); D.images.remove(im); a = a.reshape(H, W, 4)[::-1]; al = np.clip(a[..., 3:], 0, 1); c = np.clip(a[..., :3] / np.maximum(al, 1e-4), 0, 1); c = np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 1e-8) ** (1 / 2.4) - .055); out = (np.concatenate([c, al], -1) * 255 + .5).astype(np.uint8)
        open(f'{OV}{i:05}.raw', 'wb').write(out.tobytes()); print('кадр', i, flush=True)
    for o in sp: D.objects.remove(o, do_unlink=True)
    for g, parts, fur in obs:
        for o in parts + [g]: D.objects.remove(o, do_unlink=True)

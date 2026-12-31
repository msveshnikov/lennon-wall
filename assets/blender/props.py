"""Предметы ящика. blender -b --factory-startup -P props.py -- <папка> [имена]
Каждый предмет снимается дважды: краска чёрная (A) и белая (B - A). В игре цвет = A + (B - A) * краска, в линейном свете.
Кадр 6.4 x 8.4 единицы у инструментов, 4 x 4 у банок с краской."""
import bpy, math, os, random, struct, sys, zlib
import numpy as np
from mathutils import Vector
ARG = sys.argv[sys.argv.index("--") + 1:]
O = ARG[0]; WHO = ARG[1:]; SPP = int(os.environ.get("SPP", 160))
D = bpy.data

def clear():
    for c in (D.objects, D.meshes, D.curves, D.materials, D.lights, D.images, D.cameras):
        for x in list(c): c.remove(x)

# ---------- материалы ----------
def mat(name, col=(.5, .5, .5), rough=.5, metal=0., coat=0., bump=0., scale=20., paint=False, mask=None, base=None, spec=.5):
    """paint: цвет краски. mask: картинка, 1 = основа base, 0 = краска (или наоборот при base=None)"""
    m = D.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links
    b = n["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat; b.inputs["Coat Roughness"].default_value = .08
    b.inputs["Specular IOR Level"].default_value = spec
    p = n.new("ShaderNodeRGB"); p.label = "PAINT" if paint else "x"; p.outputs[0].default_value = (*col, 1)
    out = p.outputs[0]
    if mask:
        t = n.new("ShaderNodeTexImage"); t.image = D.images.load(f"{O}/{mask}"); t.image.colorspace_settings.name = "Non-Color"; t.extension = "EXTEND"
        x = n.new("ShaderNodeMix"); x.data_type = "RGBA"; q = n.new("ShaderNodeRGB"); q.outputs[0].default_value = (*base, 1)
        l.new(t.outputs[0], x.inputs[0]); l.new(p.outputs[0], x.inputs[6]); l.new(q.outputs[0], x.inputs[7]); out = x.outputs[2]
    l.new(out, b.inputs["Base Color"])
    if bump:
        t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = scale; t.inputs["Detail"].default_value = 6
        u = n.new("ShaderNodeBump"); u.inputs["Strength"].default_value = bump; u.inputs["Distance"].default_value = .05
        g = n.new("ShaderNodeTexCoord"); l.new(g.outputs["Object"], t.inputs["Vector"])
        l.new(t.outputs[0], u.inputs["Height"]); l.new(u.outputs[0], b.inputs["Normal"])
    return m
def wood(name, a=(.44, .22, .085), b_=(.17, .072, .025), rough=.45, axis="Z", scale=1.):
    m = D.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; b = n["Principled BSDF"]
    g = n.new("ShaderNodeTexCoord"); mp = n.new("ShaderNodeMapping"); s = [9 * scale] * 3; s["XYZ".index(axis)] = .55 * scale; mp.inputs["Scale"].default_value = s
    t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = 1.; t.inputs["Detail"].default_value = 8; t.inputs["Distortion"].default_value = .7
    r = n.new("ShaderNodeValToRGB"); r.color_ramp.elements[0].position = .33; r.color_ramp.elements[1].position = .68
    r.color_ramp.elements[0].color = (*b_, 1); r.color_ramp.elements[1].color = (*a, 1)
    u = n.new("ShaderNodeBump"); u.inputs["Strength"].default_value = .25; u.inputs["Distance"].default_value = .03
    l.new(g.outputs["Object"], mp.inputs[0]); l.new(mp.outputs[0], t.inputs["Vector"]); l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], b.inputs["Base Color"])
    l.new(t.outputs[0], u.inputs["Height"]); l.new(u.outputs[0], b.inputs["Normal"]); b.inputs["Roughness"].default_value = rough; b.inputs["Coat Weight"].default_value = .25
    return m
def std():
    return dict(steel=mat("steel", (.62, .63, .65), .28, 1., bump=.05, scale=6), dark=mat("dark", (.03, .032, .036), .35), white=mat("white", (.80, .78, .73), .38, coat=.3),
        paint=mat("paint", rough=.32, coat=.5, paint=True), wet=mat("wet", rough=.12, coat=1., paint=True, bump=.12, scale=1.2), wood=wood("wood"))

# ---------- формы ----------
def add(me, m, name="o", smooth=True, bevel=0.):
    o = D.objects.new(name, me); bpy.context.collection.objects.link(o); o.data.materials.append(m)
    if smooth:
        for p in me.polygons: p.use_smooth = True
    if bevel:
        b = o.modifiers.new("b", "BEVEL"); b.width = bevel; b.segments = 4; b.limit_method = "ANGLE"
    return o
def lathe(prof, m, seg=96, face=0.):
    """prof: [(r, z)], развёртка u по окружности (лицо -Y посередине), v по высоте"""
    v, f, uv = [], [], []; zs = [p[1] for p in prof]; lo, hi = min(zs), max(zs)
    for r, z in prof:
        for i in range(seg + 1):
            a = 2 * math.pi * i / seg + math.pi / 2 + face
            v.append((r * math.cos(a), r * math.sin(a), z)); uv.append((i / seg, (z - lo) / max(hi - lo, 1e-6)))
    k = seg + 1
    for j in range(len(prof) - 1):
        for i in range(seg): f.append((j * k + i, j * k + i + 1, (j + 1) * k + i + 1, (j + 1) * k + i))
    me = D.meshes.new("l"); me.from_pydata(v, [], f); u = me.uv_layers.new()
    for q in me.loops: u.data[q.index].uv = uv[q.vertex_index]
    o = add(me, m); s = o.modifiers.new("w", "WELD"); s.merge_threshold = 1e-4
    e = o.modifiers.new("e", "EDGE_SPLIT"); e.split_angle = math.radians(38)
    return o
def rnd(r, z0, z1, b=.06, n=5):
    """Профиль цилиндра со скруглёнными краями"""
    p = [(0, z0)]
    for i in range(n + 1): a = math.pi / 2 * i / n; p.append((r - b + b * math.sin(a), z0 + b - b * math.cos(a)))
    for i in range(n + 1): a = math.pi / 2 * i / n; p.append((r - b + b * math.cos(a), z1 - b + b * math.sin(a)))
    return p + [(0, z1)]
def tube(pts, r, m, radii=None, cyc=False, kind="NURBS"):
    c = D.curves.new("c", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 8; c.use_fill_caps = True; c.resolution_u = 16
    s = c.splines.new("POLY" if kind == "POLY" else "NURBS"); s.points.add(len(pts) - 1)
    for i, p in enumerate(pts): s.points[i].co = (*p, 1); s.points[i].radius = radii[i] if radii else 1
    if kind != "POLY": s.order_u = 3; s.use_endpoint_u = True
    s.use_smooth = True; o = D.objects.new("t", c); bpy.context.collection.objects.link(o); c.materials.append(m); return o
def box(x, y, z, sx, sy, sz, m, bevel=.05):
    v = [(a * sx / 2, b * sy / 2, c * sz / 2) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)]
    me = D.meshes.new("b"); me.from_pydata(v, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)])
    o = add(me, m, smooth=False, bevel=bevel); o.location = (x, y, z); return o
def group(objs, loc=(0, 0, 0), rot=(0, 0, 0), k=1.):
    e = D.objects.new("g", None); bpy.context.collection.objects.link(e)
    for o in objs: o.parent = e
    e.location = loc; e.rotation_euler = [math.radians(a) for a in rot]; e.scale = (k, k, k); return e

# ---------- предметы ----------
def spray():
    s = std(); lab = mat("lab", rough=.25, coat=.6, paint=True, mask="can.png", base=(.82, .80, .75))
    o = [lathe([(1.42, .55), (1.42, 5.35)], lab), lathe([(0, .3), (1.30, .3), (1.47, .34), (1.50, .44), (1.47, .55), (1.42, .57)], s["steel"])]
    o.append(lathe([(1.42, 5.33), (1.48, 5.38), (1.50, 5.46), (1.45, 5.54), (1.36, 5.60), (1.22, 5.84), (.98, 6.05), (.72, 6.16), (.70, 6.22), (.76, 6.28), (.74, 6.40), (.55, 6.44), (0, 6.44)], s["steel"]))
    o.append(lathe(rnd(.50, 6.42, 7.02, .07), s["white"])); o.append(lathe(rnd(.43, 7.02, 7.62, .10), s["paint"]))
    n = lathe(rnd(.10, 0, .12, .02), s["dark"]); n.rotation_euler = (math.pi / 2, 0, 0); n.location = (.10, -.40, 7.33); o.append(n)
    group(o, rot=(0, 0, 0))
def marker():
    s = std(); o = [lathe([(0, .2), (.62, .2), (.72, .3), (.74, .5), (.74, 4.7), (.70, 4.86), (.52, 4.95)], s["white"]), lathe([(.755, 1.9), (.755, 4.05)], s["paint"])]
    o += [lathe([(.52, 4.9), (.52, 5.35), (.44, 5.45), (.36, 6.0), (.30, 6.05)], s["dark"])]
    felt = mat("felt", rough=.8, paint=True, bump=.3, scale=30)
    v = [(-.25, -.17, 0), (.25, -.17, 0), (.25, .17, 0), (-.25, .17, 0), (-.25, -.17, .35), (.25, -.17, .95), (.25, .17, .95), (-.25, .17, .35)]
    me = D.meshes.new("n"); me.from_pydata(v, [], [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]); q = add(me, felt, smooth=False, bevel=.05); q.location = (0, 0, 5.98); o.append(q)
    o.append(box(.0, -.74, 2.95, .10, .03, 1.5, s["white"], .01))
    group(o, rot=(0, 7, -20), loc=(-.35, 0, 0), k=1.05)
def chalk():
    c = mat("ch", rough=.95, paint=True, bump=.55, scale=9, spec=.15)
    def stick(h, r, x, y, a, t):
        o = lathe([(0, 0), (r * .82, 0), (r * .92, .06), (r, h * .6), (r * .99, h - .22), (r * .93, h - .08), (r * .74, h), (0, h - .02)], c, 48); w = o.modifiers.new("d", "SUBSURF"); w.levels = w.render_levels = 1
        o.location = (x, y, .3); o.rotation_euler = (math.radians(t), math.radians(a), 0)
    stick(6.2, .62, -.75, 0, -5, 0); stick(4.6, .62, .75, -.2, 9, 0); stick(5.4, .60, .15, .9, 3, 0)
def brush():
    s = std(); o = []
    o.append(tube([(0, 0, .1), (0, 0, .5), (0, 0, 1.5), (0, 0, 2.7), (0, 0, 3.6), (0, 0, 4.0)], .44, s["wood"], [.55, .85, .80, 1.0, 1.35, 1.7])); o[-1].scale = (1.25, .62, 1)
    fer = box(0, 0, 4.55, 2.5, .72, 1.1, s["steel"], .10); o.append(fer)
    for z in (4.2, 4.9): o.append(box(0, 0, z, 2.56, .78, .10, s["steel"], .04))
    random.seed(4); hair = [mat(f"h{i}", c, .5) for i, c in enumerate([(.10, .055, .025), (.17, .10, .05)])]; wet = mat("hp", rough=.22, coat=.6, paint=True)
    for m, z0, z1, n, r in ((hair[0], 5.0, 6.1, 420, .034), (hair[1], 5.0, 6.2, 260, .034), (wet, 5.75, 0, 900, .040)):
        c = D.curves.new("h", "CURVE"); c.dimensions = "3D"; c.bevel_depth = r; c.bevel_resolution = 1; c.materials.append(m)
        for i in range(n):
            u, w = random.uniform(-1, 1), random.uniform(-1, 1); x, y = u * 1.18, w * .28
            top = z1 or 7.75 - .35 * abs(u) ** 2.5 - random.random() * .30 - .1 * abs(w); st = z0 + (random.random() * .35 if not z1 else 0)
            f = lambda z: 1 + .10 * math.sin((z - 5) / 2.8 * math.pi) - .10 * max(z - 6.6, 0) ** 1.5
            p = c.splines.new("POLY"); p.points.add(5)
            jx = random.uniform(-.05, .05)
            for k in range(6): z = st + (top - st) * k / 5; p.points[k].co = (x * f(z) + jx * k / 5, y * f(z), z, 1); p.points[k].radius = 1 - .55 * (k == 5)
        q = D.objects.new("h", c); bpy.context.collection.objects.link(q); o.append(q)
    group(o, rot=(0, 5, -16))
def _roll(L, R, z, s, nap=.16):
    fur = mat("fur", rough=.6, coat=.15, paint=True, bump=1., scale=16)
    r = lathe([(0, -L), (R * .55, -L), (R * .9, -L + .02), (R, -L + .14)] + [(R, -L + .14 + (2 * L - .28) * i / 60) for i in range(1, 60)] + [(R, L - .14), (R * .9, L - .02), (R * .55, L), (0, L)], fur, 160)
    t = D.textures.new("f", "CLOUDS"); t.noise_scale = .16; t.noise_depth = 3; d = r.modifiers.new("d", "DISPLACE"); d.texture = t; d.strength = nap; d.mid_level = .5; d.texture_coords = "LOCAL"
    r.rotation_euler = (0, math.pi / 2, 0); r.location = (0, 0, z)
    c = lathe(rnd(R * .5, -.05, .10, .04), s["dark"]); c.rotation_euler = (0, math.pi / 2, 0); c.location = (L, 0, z); return [r, c]
def roller():
    s = std(); L, R, z = 2.0, .82, 6.7; o = _roll(L, R, z, s); red = mat("grip", (.055, .057, .062), .45, coat=.2, bump=.1, scale=8)
    o.append(tube([(L + .1, 0, z), (L + .42, 0, z), (L + .52, 0, z), (L + .52, 0, z - .1), (L + .52, 0, z - .5), (L + .52, 0, 5.35), (L + .52, 0, 5.2), (L + .4, 0, 5.15), (.2, 0, 4.75), (0, 0, 4.7), (0, 0, 4.55), (0, 0, 3.2)], .10, s["steel"]))
    o.append(tube([(0, 0, .1), (0, 0, .4), (0, 0, 1.4), (0, 0, 2.4), (0, 0, 3.4), (0, 0, 3.9)], .40, red, [.9, 1.05, .92, 1.1, .85, .62])); o.append(lathe(rnd(.27, 3.7, 4.1, .05), s["steel"]))
    group(o, loc=(-.20, 0, 0), rot=(0, 0, -12), k=1.0)
def pole():
    s = std(); L, R, z = 2.45, .60, 7.3; o = _roll(L, R, z, s, .13)
    o.append(tube([(L + .1, 0, z), (L + .30, 0, z), (L + .38, 0, z), (L + .38, 0, z - .1), (L + .38, 0, z - .4), (L + .38, 0, 6.35), (L + .38, 0, 6.2), (L + .2, 0, 6.15), (.2, 0, 5.85), (0, 0, 5.8), (0, 0, 5.6), (0, 0, 4.7)], .085, s["steel"]))
    o.append(tube([(0, 0, -1), (0, 0, 5.0)], .235, s["wood"], kind="POLY")); o.append(lathe(rnd(.30, 4.75, 5.35, .05), s["steel"]))
    group(o, loc=(-.10, 0, 0), rot=(0, 3, -10))
def bucket():
    s = std(); o = [lathe([(0, .3), (1.85, .3), (1.92, .36), (2.42, 5.0), (2.52, 5.06), (2.54, 5.14), (2.48, 5.2), (2.38, 5.16), (2.33, 5.0), (2.2, 3.6)], s["steel"])]
    for z in (1.5, 4.2): r = 1.92 + (z - .36) / 4.64 * .5; o.append(lathe([(r, z - .07), (r + .05, z), (r, z + .07)], s["steel"]))
    o.append(lathe([(0, 4.72), (2.1, 4.72), (2.33, 4.78)], s["wet"]))
    random.seed(7)
    for a, ln in ((-1.05, 1.6), (-.72, 2.9), (-.45, .9), (-.12, 2.1), (.10, 3.3), (.38, 1.2), (.85, 2.0)):  # потёки
        p = []; rr = []
        for k in range(9):
            t = k / 8; z = 5.2 - ln * t; r = (1.92 + (z - .36) / 4.64 * .5) + .02 if k else 2.42
            p.append((r * math.sin(a), -r * math.cos(a), z)); rr.append((.9 if k < 2 else .62) + (.55 if k >= 7 else 0))
        o.append(tube(p, .19, s["paint"], rr))
    o.append(lathe([(2.36, 5.02), (2.50, 5.10), (2.56, 5.16), (2.50, 5.235), (2.38, 5.20)], s["paint"]))
    for x in (-1, 1): e = lathe(rnd(.24, 0, .12, .04), s["steel"]); e.rotation_euler = (0, x * math.pi / 2, 0); e.location = (x * 2.40, 0, 4.72); o.append(e)
    o.append(tube([(2.55 * math.cos(math.pi * i / 12), .35 * math.sin(math.pi * i / 12), 4.72 + 3.0 * math.sin(math.pi * i / 12)) for i in range(13)], .07, s["steel"]))
    group(o, rot=(0, 0, 14))
def palm():
    s = std(); lab = mat("lab", (.80, .77, .70), .4, mask=None); m = mat("hand", (.80, .77, .70), .42, coat=.2)
    # этикетка: 1 = краска
    n = m.node_tree.nodes; l = m.node_tree.links; t = n.new("ShaderNodeTexImage"); t.image = D.images.load(f"{O}/hand.png"); t.image.colorspace_settings.name = "Non-Color"
    x = n.new("ShaderNodeMix"); x.data_type = "RGBA"; p = n.new("ShaderNodeRGB"); p.label = "PAINT"; q = n.new("ShaderNodeRGB"); q.outputs[0].default_value = (.80, .77, .70, 1)
    l.new(t.outputs[0], x.inputs[0]); l.new(q.outputs[0], x.inputs[6]); l.new(p.outputs[0], x.inputs[7]); l.new(x.outputs[2], n["Principled BSDF"].inputs["Base Color"])
    o = [lathe([(2.0, 1.9), (2.0, 6.0)], m), lathe([(0, .3), (1.95, .3), (2.08, .38), (2.02, .5), (2.0, .6), (2.0, 1.92)], s["steel"]),
         lathe([(2.0, 5.98), (2.08, 6.04), (2.10, 6.14), (2.04, 6.22), (1.80, 6.20), (1.74, 6.10), (1.74, 5.4)], s["steel"]), lathe([(0, 5.86), (1.6, 5.86), (1.75, 5.92)], s["wet"])]
    group(o, rot=(0, 0, 0))
def tin(mix=False):
    s = std(); s["wet"] = mat("wet2", rough=.18, coat=.25, spec=.25, paint=True, bump=.1, scale=1.2); s["paint"] = mat("paint2", rough=.45, spec=.2, paint=True); o = [lathe([(0, 0), (1.45, 0), (1.53, .08), (1.50, .18), (1.50, 1.42), (1.56, 1.48), (1.60, 1.58), (1.55, 1.66), (1.38, 1.66), (1.33, 1.58), (1.33, .9)], s["steel"]), lathe([(1.515, .30), (1.515, 1.30)], s["paint"] if not mix else s["white"])]
    if not mix: o.append(lathe([(0, 1.44), (1.2, 1.44), (1.34, 1.48)], s["wet"]))
    else:
        m = mat("rain", rough=.12, coat=1.); n = m.node_tree.nodes; l = m.node_tree.links; g = n.new("ShaderNodeTexCoord"); sx = n.new("ShaderNodeSeparateXYZ"); a = n.new("ShaderNodeMath"); a.operation = "ARCTAN2"
        r = n.new("ShaderNodeMath"); r.operation = "MULTIPLY_ADD"; r.inputs[1].default_value = 1 / (2 * math.pi); r.inputs[2].default_value = .5
        ns = n.new("ShaderNodeTexNoise"); ns.inputs["Scale"].default_value = 1.1; mx = n.new("ShaderNodeMix"); mx.data_type = "VECTOR"; mx.inputs[0].default_value = .35
        h = n.new("ShaderNodeCombineColor"); h.mode = "HSV"; h.inputs[1].default_value = .93; h.inputs[2].default_value = .85
        l.new(g.outputs["Object"], ns.inputs["Vector"]); l.new(g.outputs["Object"], mx.inputs[4]); l.new(ns.outputs["Color"], mx.inputs[5]); l.new(mx.outputs[1], sx.inputs[0])
        l.new(sx.outputs[1], a.inputs[0]); l.new(sx.outputs[0], a.inputs[1]); l.new(a.outputs[0], r.inputs[0]); l.new(r.outputs[0], h.inputs[0]); l.new(h.outputs[0], n["Principled BSDF"].inputs["Base Color"])
        o.append(lathe([(0, 1.44), (1.2, 1.44), (1.34, 1.48)], m))
    group(o)
def mixtin(): tin(True)
def cards():
    """Стопка картонных трафаретов"""
    random.seed(3); im = D.images.load(f"{O}/heart.png"); im.colorspace_settings.name = "Non-Color"
    for i in range(5):
        c = wood(f"card{i}", (.50, .31, .15), (.40, .235, .105), .9, "X", .8); n = c.node_tree.nodes; n["Principled BSDF"].inputs["Coat Weight"].default_value = 0
        o = box(random.uniform(-.12, .12), .0, 0, 3.1, 3.1, .10, c, .02); e = o; e.location = (random.uniform(-.14, .14), random.uniform(-.14, .14), .1 + i * .13); e.rotation_euler = (0, 0, math.radians(random.uniform(-9, 9) if i < 4 else -5))
        if i == 4:
            t = n.new("ShaderNodeTexImage"); t.image = im; t.extension = "CLIP"; g = n.new("ShaderNodeTexCoord"); mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1 / 3.1,) * 3; mp.inputs["Location"].default_value = (.5, .5, 0)
            l = c.node_tree.links; l.new(g.outputs["Object"], mp.inputs[0]); l.new(mp.outputs[0], t.inputs[0]); tr = n.new("ShaderNodeBsdfTransparent"); mx = n.new("ShaderNodeMixShader"); l.new(t.outputs[0], mx.inputs[0]); l.new(n["Principled BSDF"].outputs[0], mx.inputs[1]); l.new(tr.outputs[0], mx.inputs[2]); l.new(mx.outputs[0], n["Material Output"].inputs[0])
        if i == 3:
            for q in n:
                if q.type == "VALTORGB":
                    for el in q.color_ramp.elements: el.color = (.045, .028, .018, 1)

# ---------- съёмка ----------
def light(kind, loc, at, e, size=3., col=(1, 1, 1)):
    d = D.lights.new("L", kind); d.energy = e; d.color = col
    if kind == "AREA": d.size = size
    o = D.objects.new("L", d); bpy.context.collection.objects.link(o); o.location = loc; o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
def camera(w, h, pitch, mid, px):
    s = bpy.context.scene; c = D.cameras.new("C"); c.type = "ORTHO"; c.ortho_scale = max(w, h); o = D.objects.new("C", c); bpy.context.collection.objects.link(o); s.camera = o
    a = math.radians(pitch); f = Vector((0, math.cos(a), -math.sin(a))); o.location = Vector(mid) - f * 40; o.rotation_euler = f.to_track_quat("-Z", "Y").to_euler()
    s.render.resolution_x = int(w * px); s.render.resolution_y = int(h * px); s.render.resolution_percentage = 100
def setup():
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = SPP; s.cycles.use_adaptive_sampling = False; s.cycles.max_bounces = 6; s.render.film_transparent = True
    s.cycles.use_denoising = False; s.view_settings.view_transform = "Raw"; s.render.image_settings.file_format = "OPEN_EXR"; s.render.image_settings.color_mode = "RGBA"; s.render.image_settings.color_depth = "32"
    s.cycles.sample_clamp_indirect = 4; s.render.threads_mode = "FIXED"; s.render.threads = 4
    w = D.worlds[0] if D.worlds else D.worlds.new("W"); s.world = w; w.use_nodes = True; b = w.node_tree.nodes["Background"]; b.inputs[0].default_value = (.55, .62, .74, 1); b.inputs[1].default_value = .55
def shoot():
    s = bpy.context.scene; s.render.filepath = f"{O}/_tmp.exr"; bpy.ops.render.render(write_still=True)
    im = D.images.load(s.render.filepath, check_existing=False); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); D.images.remove(im); return a.reshape(h, w, 4)[::-1]
def paint(v):
    for m in D.materials:
        if m.node_tree:
            for n in m.node_tree.nodes:
                if n.label == "PAINT": n.outputs[0].default_value = (v, v, v, 1)
def png(path, a):
    a = np.clip(a * 255 + .5, 0, 255).astype(np.uint8); h, w, k = a.shape; raw = b"".join(b"\0" + a[y].tobytes() for y in range(h)); c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    open(path, "wb").write(b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if k == 4 else 2, 0, 0, 0)) + c(b"IDAT", zlib.compress(raw, 9)) + c(b"IEND", b""))
def spread(rgb, a):
    """Цвет за край, чтобы при уменьшении не было тёмной каймы"""
    c = rgb * (a > .02)[..., None]; k = (a > .02).astype(np.float32)
    for _ in range(12):
        s = np.zeros_like(c); n = np.zeros_like(k)
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1): s += np.roll(c, (dy, dx), (0, 1)); n += np.roll(k, (dy, dx), (0, 1))
        new = (k == 0) & (n > 0); c[new] = s[new] / n[new][:, None]; k[new] = 1
    return c
def save(name, two=True):
    srgb = lambda x: np.where(x <= .0031308, x * 12.92, 1.055 * np.clip(x, 1e-8, None) ** (1 / 2.4) - .055); EXP = 1.
    paint(0.); A = shoot(); a = np.clip(A[..., 3], 0, 1); un = lambda q: spread(q[..., :3] / np.maximum(a, .02)[..., None], a) * EXP
    png(f"{O}/{name}_a.png", np.dstack([srgb(np.clip(un(A), 0, 1)), a]))
    if two:
        paint(.9); B = shoot(); png(f"{O}/{name}_b.png", srgb(np.clip(np.clip(un(B) - un(A), 0, None) / .9, 0, 1)))
def studio(z, k=1.):
    light("AREA", (-7 * k, -9 * k, z + 8 * k), (0, 0, z), 1500 * k * k, 4 * k, (1., .95, .86)); light("AREA", (8 * k, -6 * k, z + 1 * k), (0, 0, z), 260 * k * k, 5 * k, (.8, .88, 1.)); light("AREA", (5 * k, 8 * k, z + 6 * k), (0, 0, z), 700 * k * k, 3 * k)
TOOLS = dict(spray=spray, marker=marker, chalk=chalk, brush=brush, roller=roller, pole=pole, bucket=bucket, palm=palm)
SMALL = dict(tin=tin, mixtin=mixtin, cards=cards)
if __name__ == "__main__":
    for n, f in {**TOOLS, **SMALL}.items():
        if WHO and n not in WHO: continue
        clear(); setup(); f()
        if n in TOOLS: studio(4); camera(6.4, 8.4, 9, (0, 0, 4.1), 50)
        else: studio(1, .6); camera(4, 4, 38 if n != "cards" else 62, (0, 0, .75 if n != "cards" else .3), 48)
        save(n, n not in ("mixtin", "cards")); print("готово", n, flush=True)

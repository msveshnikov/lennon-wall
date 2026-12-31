"""Платаны и дома за стеной, опавшие листья. blender -b --factory-startup -P trees.py -- <папка> [back|leaves]
back: 26 x 13 м, повторяется по горизонтали. leaves: 4 листа в ряд, вид сверху."""
import bpy, math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as p, crate
from mathutils import Vector, Matrix
W = 26.
def leaf_mesh(name, curl=.12, seed=0):
    """Лист платана: пять острых лопастей, сгиб по жилкам"""
    r = random.Random(seed); pts = []
    for a, d in ((-150, .44), (-118, .74), (-95, .60), (-80, .74), (-62, .98), (-48, .74), (-32, .62), (-14, .86), (0, 1.12), (14, .86), (32, .62), (48, .74), (62, .98), (80, .74), (95, .60), (118, .74), (150, .44), (180, .16)):
        a += r.uniform(-5, 5); d *= r.uniform(.92, 1.08); pts.append((d * math.sin(math.radians(a)), d * math.cos(math.radians(a))))
    v = [(0, 0, 0)] + [(x, y, curl * (x * x + y * y) * r.uniform(.5, 1.6) * (1 if i % 2 else .4)) for i, (x, y) in enumerate(pts)]
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], [(0, i + 1, (i + 1) % len(pts) + 1) for i in range(len(pts))]); return me
def leaf_mat(name, c, trans=.55):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes; l = m.node_tree.links; b = n["Principled BSDF"]; b.inputs["Base Color"].default_value = (*c, 1); b.inputs["Roughness"].default_value = .55
    t = n.new("ShaderNodeBsdfTranslucent"); t.inputs[0].default_value = (min(c[0] * 1.5, 1), min(c[1] * 1.5, 1), c[2], 1); x = n.new("ShaderNodeMixShader"); x.inputs[0].default_value = trans
    l.new(b.outputs[0], x.inputs[1]); l.new(t.outputs[0], x.inputs[2]); l.new(x.outputs[0], n["Material Output"].inputs[0]); return m
def bark():
    m = p.mat("bark", (.30, .25, .17), .85, bump=.4, scale=3); n = m.node_tree.nodes; l = m.node_tree.links; g = n.new("ShaderNodeTexCoord"); t = n.new("ShaderNodeTexNoise"); t.inputs["Scale"].default_value = 3.2; t.inputs["Detail"].default_value = 3
    r = n.new("ShaderNodeValToRGB"); r.color_ramp.interpolation = "CONSTANT"; e = r.color_ramp.elements; e[0].color = (.17, .14, .09, 1); e[1].position = .47; e[1].color = (.33, .29, .19, 1); q = e.new(.56); q.color = (.55, .50, .36, 1)
    l.new(g.outputs["Object"], t.inputs["Vector"]); l.new(t.outputs[0], r.inputs[0]); l.new(r.outputs[0], n["Principled BSDF"].inputs["Base Color"]); return m
def tree(x, y, seed, h, rad, tips, segs):
    r = random.Random(seed)
    def grow(a, d, rad, ln, depth):
        pts = [a]; rr = [rad]; b = a.copy()
        for k in range(4):
            d = (d + Vector((r.uniform(-.16, .16), r.uniform(-.12, .12), r.uniform(-.02, .10)))).normalized(); b = b + d * ln / 4; pts.append(b.copy()); rr.append(rad * (1 - .32 * (k + 1) / 4))
        segs.append((pts, rr))
        if depth >= 2: tips.extend(pts[1:])
        if depth == 5: return
        for i in range(3 if depth < 3 else 2):
            s = Vector((r.uniform(-1, 1), r.uniform(-.8, .8), r.uniform(-.25, .55))); grow(pts[-1] if i else pts[-1 - r.randint(0, 1)], (d * .9 + s * (1.05 if depth else .95)).normalized(), rad * r.uniform(.55, .72), ln * r.uniform(.66, .84), depth + 1)
    grow(Vector((x, y, 0)), Vector((r.uniform(-.1, .1), 0, 1)), rad, h, 0)
def back():
    r = random.Random(3); tips, segs = [], []
    tree(6.2, 0, 11, 5.6, .52, tips, segs); tree(19.4, 1.5, 4, 5.0, .42, tips, segs); tree(13.0, 9, 8, 4.6, .36, tips, segs)
    c = bpy.data.curves.new("br", "CURVE"); c.dimensions = "3D"; c.bevel_depth = 1; c.bevel_resolution = 3; c.materials.append(bark())
    for pts, rr in segs:
        s = c.splines.new("POLY"); s.points.add(len(pts) - 1)
        for i, q in enumerate(pts): s.points[i].co = (*q, 1); s.points[i].radius = rr[i]
        s.use_smooth = True
    objs = [bpy.data.objects.new("br", c)]
    cols = [(.16, .20, .035), (.23, .24, .04), (.40, .30, .04), (.55, .34, .04), (.10, .14, .03), (.48, .22, .03)]; wt = [5, 5, 4, 3, 4, 1.4]
    src = [leaf_mesh(f"lf{i}", .2, i) for i in range(3)]; mats = [leaf_mat(f"lm{i}", c_) for i, c_ in enumerate(cols)]
    # все листья одного цвета в одной сетке
    for mi, m in enumerate(mats):
        V, F = [], []; n = int(52000 * wt[mi] / sum(wt))
        for _ in range(n):
            t = r.choice(tips); q = t + Vector((r.gauss(0, .62), r.gauss(0, .6), r.gauss(-.12, .5))); s = r.uniform(.11, .20); M = Matrix.Translation(q) @ Matrix.Rotation(r.uniform(0, 6.28), 4, "Z") @ Matrix.Rotation(r.gauss(.9, .6), 4, "X") @ Matrix.Rotation(r.uniform(0, 6.28), 4, "Z") @ Matrix.Scale(s, 4)
            me = r.choice(src); o = len(V); V += [tuple(M @ v.co) for v in me.vertices]; F += [tuple(o + k for k in f.vertices) for f in me.polygons]
        me = bpy.data.meshes.new("lv"); me.from_pydata(V, [], F); me.materials.append(m); objs.append(bpy.data.objects.new("lv", me))
    # дома в глубине: охра, белые наличники, черепица
    wallm = [p.mat("w1", (.66, .47, .22), .9, bump=.1), p.mat("w2", (.62, .55, .43), .9, bump=.1)]; roofm = p.mat("rf", (.34, .11, .05), .8, bump=.6, scale=9); white = p.mat("wh", (.72, .69, .62), .8); glass = p.mat("gl", (.05, .06, .08), .1)
    def house(x, w, h, m, y=16):
        objs.append(p.box(x, y, h / 2, w, 4, h, m, .02)); objs.append(p.box(x, y - 2, h, w + .4, .5, .22, white, .03))
        v = [(x - w / 2 - .3, y - 2.4, h), (x + w / 2 + .3, y - 2.4, h), (x + w / 2 - .5, y, h + 2.4), (x - w / 2 + .5, y, h + 2.4)]; me = bpy.data.meshes.new("r"); me.from_pydata(v, [], [(0, 1, 2, 3)]); me.materials.append(roofm); objs.append(bpy.data.objects.new("r", me))
        for k in range(int(w / 1.6)):
            u = x - w / 2 + 1 + k * 1.6
            for z in (h - 1.5, h - 4.2): objs.append(p.box(u, y - 2.03, z, 1.0, .08, 1.6, white, .02)); objs.append(p.box(u, y - 2.08, z, .74, .06, 1.34, glass, .01)); objs.append(p.box(u, y - 2.12, z, .06, .05, 1.34, white, .005))
        objs.append(p.box(x + w * .2, y - .6, h + 2.2, .6, .6, 1.4, wallm[0], .03))
    house(12.4, 9.5, 7.6, wallm[0]); house(24.0, 8.0, 6.7, wallm[1], 19)
    col = bpy.data.collections.new("per")
    for o in objs:
        for c_ in list(o.users_collection): c_.objects.unlink(o)
        col.objects.link(o)
    for k in (-1, 0, 1):
        e = bpy.data.objects.new("i", None); e.instance_type = "COLLECTION"; e.instance_collection = col; e.location = (k * W, 0, 0); bpy.context.collection.objects.link(e)
    for d, e, a in (((-.62, -.62, .62), 5.2, 1.5),):
        l = bpy.data.lights.new("S", "SUN"); l.energy = e; l.angle = math.radians(a); l.color = (1., .90, .74); o = bpy.data.objects.new("S", l); bpy.context.collection.objects.link(o); o.rotation_euler = (-Vector(d)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.world.node_tree.nodes["Background"].inputs[1].default_value = .75
    crate.look(W, 13, float(os.environ.get("PX", 60))); bpy.context.scene.camera.location = (13, -40, 7.5); bpy.context.scene.camera.data.clip_end = 200
def leaves():
    r = random.Random(9); cols = [(.42, .19, .045), (.55, .34, .06), (.30, .13, .04), (.48, .25, .07)]
    for i, c in enumerate(cols):
        o = p.add(leaf_mesh(f"g{i}", .10, 20 + i), p.mat(f"gm{i}", c, .7, bump=.5, scale=6), smooth=False); o.modifiers.new("s", "SUBSURF").subdivision_type = "SIMPLE"; o.location = (i * 2.5 - 3.75, 0, .02); o.rotation_euler = (0, 0, r.uniform(0, 6))
        vein = p.mat(f"gv{i}", tuple(min(k * 1.5, 1) for k in c), .7)
        for a, d in ((-118, .5), (-62, .8), (0, 1.0), (62, .8), (118, .5), (180, .75)): t = p.tube([(0, 0, .03), (.5 * d * math.sin(math.radians(a)), .5 * d * math.cos(math.radians(a)), .05), (d * math.sin(math.radians(a)), d * math.cos(math.radians(a)), .10)], .022, vein, [1, .7, .3]); t.location = o.location; t.rotation_euler = o.rotation_euler
    p.light("SUN", (-5, 4, 8), (0, 0, 0), 3.2); p.camera(10, 2.5, 90, (0, 0, 0), 64); bpy.context.scene.camera.rotation_euler = (0, 0, 0); bpy.context.scene.camera.location = (0, 0, 20)
if __name__ == "__main__":
    for n, f in dict(back=back, leaves=leaves).items():
        if p.WHO and n not in p.WHO: continue
        p.clear(); p.setup(); f(); p.save(n, False); print("готово", n, flush=True)

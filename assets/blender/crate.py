"""Доски ящика, рамка карты, эмалевая табличка. blender -b --factory-startup -P crate.py -- <папка> [имена]"""
import bpy, math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import props as p
from mathutils import Vector
def look(w, h, px):
    s = bpy.context.scene; c = bpy.data.cameras.new("C"); c.type = "ORTHO"; c.ortho_scale = max(w, h); o = bpy.data.objects.new("C", c); bpy.context.collection.objects.link(o); s.camera = o
    o.location = (0, -30, 0); o.rotation_euler = (math.pi / 2, 0, 0); s.render.resolution_x = int(w * px); s.render.resolution_y = int(h * px); s.render.resolution_percentage = 100
def suns(k=1.):
    for d, e, a in (((-.55, -.75, .9), 2.6 * k, 6), ((.8, -.7, .1), .5 * k, 40)):
        l = bpy.data.lights.new("S", "SUN"); l.energy = e; l.angle = math.radians(a); l.color = (1., .95, .87) if e > 1 else (.8, .88, 1.); o = bpy.data.objects.new("S", l); bpy.context.collection.objects.link(o); o.rotation_euler = (-Vector(d)).to_track_quat("-Z", "Y").to_euler()
def plank(x, z, sx, sz, m, y=0., sy=.5, b=.07):
    return p.box(x, y, z, sx, sy, sz, m, b)
def screw(x, y, z, r, s):
    o = p.lathe([(0, .5 * r), (r * .7, .42 * r), (r, 0)], s["steel"], 32); o.rotation_euler = (math.pi / 2, 0, 0); o.location = (x, y, z)
    k = p.box(x, y - .46 * r, z, r * 1.5, .1 * r, r * .26, s["dark"], .001); k.rotation_euler = (0, random.random() * 3, 0)
def board():
    """24 x 2.4: лицо ящика, по краям жестяные уголки"""
    s = p.std(); random.seed(5)
    for i, (z, h, c) in enumerate(((.62, 1.17, ((.36, .175, .07), (.15, .062, .022))), (-.60, 1.21, ((.32, .155, .06), (.13, .055, .02))))):
        o = plank(random.random() * .1, z, 24.6, h, p.wood(f"b{i}", *c, axis="X", scale=.8 + .15 * i)); o.data.transform(__import__("mathutils").Matrix.Translation((0, 0, 0)))
    tinm = p.mat("tinm", (.36, .34, .31), .42, 1., bump=.25, scale=5)
    for x in (-1, 1):
        p.box(x * 11.72, -.27, 0, .62, .06, 2.40, tinm, .03)
        for z in (-.85, -.3, .3, .85): screw(x * 11.72, -.30, z, .085, s)
    suns(); look(24, 2.4, 100); return False
def recess():
    """12 x 2: тёмное нутро ящика"""
    m = p.wood("in", (.11, .055, .024), (.035, .016, .007), .7, "X", .7); r = p.wood("rim", (.42, .21, .085), (.19, .08, .03), .45, "X", .9)
    plank(0, 0, 12.4, 2.4, m, .75, .1, .01)
    for z, y, a in ((1.0, .0, r),): plank(0, z + .02, 12.4, .20, a, y + .1, .5, .05)
    plank(0, -1.05, 12.4, .1, m, .6, 1.4, .01); suns(); look(12, 2, 100); return False
def lip():
    """24 x .62: передняя планка, закрывает низ предметов"""
    plank(0, .04, 24.6, .46, p.wood("lip", (.46, .235, .095), (.21, .09, .033), .42, "X", .95), 0, .3, .06); suns(); look(24, .62, 100); return False
def frame():
    """4 x 4, планка .34: рамка карты"""
    a, b = .30, 4.; m = [p.wood(f"f{i}", (.44, .22, .09), (.20, .085, .032), .42, "XZ"[i], .9) for i in (0, 1)]
    for s in (-1, 1): plank(0, s * (b - a) / 2 * .985, b * .985, a, m[0], 0, .3, .025); plank(s * (b - a) / 2 * .985, 0, a, b * .985 - 2 * a, m[1], 0, .3, .025)
    st = p.std()
    for x in (-1, 1):
        for z in (-1, 1): screw(x * (b - a) / 2 * .985, -.15, z * (b - a) / 2 * .985, .06, st)
    suns(); look(4, 4, 60); return False
def plate():
    """2 x 2: эмалевая табличка, краска = эмаль"""
    e = p.mat("enamel", rough=.16, coat=1., paint=True); w = p.mat("rimw", (.80, .76, .66), .2, coat=.8)
    def pill(s, r, y, m, puff):
        v, f = [], []; n = 12; ring = lambda k: [(cx * (s / 2 - r) + r * k * math.cos(a) + 0, cz * (s / 2 - r) + r * k * math.sin(a)) for cx, cz, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)) for a in [math.radians(a0 + 90 * i / n) for i in range(n + 1)]]
        prof = [(1., .0), (1., .06), (.97, .10), (.90, .13), (.75, .145), (.5, .15)]; q = None
        for k, d in prof: v += [(x, y - d * puff, z) for x, z in ring(k)]
        N = 4 * (n + 1)
        for j in range(len(prof) - 1): f += [(j * N + i, (j + 1) * N + i, (j + 1) * N + (i + 1) % N, j * N + (i + 1) % N) for i in range(N)]
        f.append([(len(prof) - 1) * N + i for i in reversed(range(N))]); me = bpy.data.meshes.new("p"); me.from_pydata(v, [], f); return p.add(me, m)
    pill(1.90, .42, 0, e, 1.); pill(1.70, .33, -.10, w, .45); pill(1.60, .28, -.115, e, .5)
    suns(); look(2, 2, 72); return True
if __name__ == "__main__":
    for n, f in dict(board=board, recess=recess, lip=lip, frame=frame, plate=plate).items():
        if p.WHO and n not in p.WHO: continue
        p.clear(); p.setup(); two = f(); p.save(n, two); print("готово", n, flush=True)

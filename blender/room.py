"""The place where it all happens: an evening living room with the projector unit. Floor is z = 0.

The play area is 3.2 x 2.0 m, centred on the origin. The unit stands at +Y and faces the player.
"""
import math
import random
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from kit import *  # noqa

DRAFT = "--draft" in sys.argv
UNIT_Y, LENS_Z, ZED_Z = 1.85, 1.56, 1.70


def cushion(w, h, t, seed):
    off = Vector((seed * 3.3, 0, 0))
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=26, y_segments=26, size=0.5)
    top = {}
    for v in list(bm.verts):
        x, y = v.co.x * 2, v.co.y * 2
        e = max(0.0, (1 - abs(x) ** 3.2) * (1 - abs(y) ** 3.2)) ** 0.45
        pinch = 1 - 0.07 * (abs(x) * abs(y)) ** 2 * -1 - 0.05 * (1 - abs(x) ** 2) * (abs(y) > 0.98) - 0.05 * (1 - abs(y) ** 2) * (abs(x) > 0.98)
        v.co = Vector((x * w / 2 * pinch, y * h / 2 * pinch, t / 2 * e + 0.006 * noise.noise(Vector((x * 2.6, y * 2.6, 0)) + off) * e))
    geo = bmesh.ops.duplicate(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:])["geom"]
    for v in [g for g in geo if isinstance(g, bmesh.types.BMVert)]:
        v.co.z *= -0.9
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    return from_bm("cushion", bm)


def fabric(name, a, b, scale=420):
    m = Mat(name, 0.95, spec=0.15)
    m.pos = m.n("ShaderNodeTexCoord").outputs["Object"]
    f, g = m.noise(scale, 2, 0.5, (1, 0.25, 1)), m.noise(3, 4)
    m.color(m.mix(m.ramp(f, [(0.35, a), (0.65, b)]), m.ramp(g, [(0.3, (0.78, 0.78, 0.78)), (0.7, (1, 1, 1))]), 1.0, "MULTIPLY")).bump(f, 0.25, 0.002)
    return m.m


def unit(white, graphite, alu, glass, led, rubber):
    """The projector unit: weighted base, slim column, tilting head, lens, camera bracket."""
    P = []
    a = lambda n, me, m, loc=(0, 0, 0), rot=(0, 0, 0), smooth=True: P.append(add(n, me, m, loc, rot, smooth=smooth)) or P[-1]
    y = UNIT_Y
    a("foot", lathe("foot", [(0.19, 0), (0.2, 0.004), (0.2, 0.014), (0.196, 0.02), (0.06, 0.03), (0.03, 0.031)], 96), graphite, (0, y, 0))
    a("footpad", lathe("footpad", [(0.185, -0.001), (0.185, 0.003)], 64), rubber, (0, y, 0))
    a("column", rbox("column", (0.075, 0.042, 1.46), 0.018, 5), alu, (0, y, 0.75))
    a("channel", rbox("channel", (0.02, 0.004, 1.34), 0.0015), graphite, (0, y - 0.0215, 0.74))
    a("collar", lathe("collar", [(0.062, 0.028), (0.062, 0.05), (0.056, 0.056)], 64), alu, (0, y, 0))
    tilt = math.atan2(LENS_Z, UNIT_Y - 0.06)  # aims at the middle of the play area
    R = Matrix.Translation((0, y - 0.05, LENS_Z)) @ Matrix.Rotation(tilt, 4, "X")

    def head(n, me, m, loc, rot=(0, 0, 0), smooth=True):
        o = a(n, me, m, smooth=smooth)
        o.matrix_world = R @ Matrix.Translation(loc) @ Matrix.Rotation(rot[0], 4, "X") @ Matrix.Rotation(rot[1], 4, "Y") @ Matrix.Rotation(rot[2], 4, "Z")
        return o

    # In the head's frame -Y is forwards
    head("shell", rbox("shell", (0.27, 0.215, 0.118), 0.03, 8), white, (0, 0, 0))
    head("face", rbox("face", (0.236, 0.012, 0.088), 0.02, 6), graphite, (0, -0.1055, 0))
    head("seam", rbox("seam", (0.2712, 0.0016, 0.1192), 0.03, 8), graphite, (0, 0.034, 0))
    fw = math.pi / 2  # turn lathe parts to face forwards
    head("ring", lathe("ring", [(0.034, 0), (0.0375, 0.003), (0.0375, 0.012), (0.034, 0.015), (0.0295, 0.0135)], 72, caps=False), alu, (-0.052, -0.110, 0), (fw, 0, 0))
    head("barrel", lathe("barrel", [(0.0295, 0), (0.0295, 0.012), (0.027, 0.012), (0.024, 0.004)], 72, caps=False), graphite, (-0.052, -0.110, 0), (fw, 0, 0))
    head("lens", lathe("lens", [(0.0275, 0.003), (0.022, 0.0078), (0.013, 0.0104), (0.001, 0.0114)], 72), glass, (-0.052, -0.110, 0), (fw, 0, 0))
    for k in range(9):
        head("vent", rbox("vent", (0.05, 0.004, 0.0032), 0.0012, 2), rubber, (0.066, -0.1115, -0.026 + k * 0.0065))
        for sx in (-1, 1):
            head("sidevent", rbox("sidevent", (0.003, 0.085, 0.0034), 0.0012, 2), graphite, (sx * 0.1348, 0.05, -0.028 + k * 0.007))
    head("led", rbox("led", (0.044, 0.002, 0.003), 0.0009, 2), led, (0.066, -0.1118, 0.036))
    head("yokeL", rbox("yokeL", (0.012, 0.05, 0.15), 0.005, 4), alu, (-0.142, 0.01, -0.02))
    head("yokeR", rbox("yokeR", (0.012, 0.05, 0.15), 0.005, 4), alu, (0.142, 0.01, -0.02))
    head("knobL", lathe("knob", [(0.02, 0), (0.021, 0.003), (0.021, 0.013), (0.018, 0.016)], 40), graphite, (-0.148, 0.01, 0), (0, -fw, 0))
    head("knobR", lathe("knob", [(0.02, 0), (0.021, 0.003), (0.021, 0.013), (0.018, 0.016)], 40), graphite, (0.148, 0.01, 0), (0, fw, 0))
    # Camera arm; the ZED 2i sits on it (a stand-in body here, Stereolabs' own model in Isaac Sim)
    a("arm", rbox("arm", (0.034, 0.02, ZED_Z - 1.44), 0.006, 4), alu, (0, y, (ZED_Z + 1.44) / 2 - 0.02))
    a("plate", rbox("plate", (0.11, 0.05, 0.008), 0.003, 3), alu, (0, y - 0.03, ZED_Z - 0.021))
    z = [add("zedbody", rbox("zedbody", (0.175, 0.043, 0.030), 0.0135, 7), graphite)]
    for sx in (-1, 1):
        z.append(add("zedring", lathe("zedring", [(0.0115, 0), (0.0122, 0.0015), (0.0122, 0.003), (0.0095, 0.0035)], 48, caps=False), alu, (sx * 0.06, -0.0212, 0), (fw, 0, 0)))
        z.append(add("zedlens", lathe("zedlens", [(0.0095, 0.0012), (0.006, 0.0028), (0.0008, 0.0034)], 40), glass, (sx * 0.06, -0.0212, 0), (fw, 0, 0)))
    M = Matrix.Translation((0, y - 0.03, ZED_Z)) @ Matrix.Rotation(math.radians(28), 4, "X")
    bpy.context.view_layer.update()
    for o in z:
        o.matrix_world = M @ o.matrix_world
    # Cable down the back
    c = D.curves.new("cable", "CURVE")
    c.dimensions, c.bevel_depth, c.bevel_resolution = "3D", 0.0036, 4
    sp = c.splines.new("BEZIER")
    pts = [(0.02, y + 0.03, 1.5), (0.0, y + 0.034, 1.0), (0.012, y + 0.034, 0.3), (0.05, y + 0.22, 0.004), (0.5, y + 0.72, 0.004), (1.3, y + 0.94, 0.004)]
    sp.bezier_points.add(len(pts) - 1)
    for b, q in zip(sp.bezier_points, pts):
        b.co, b.handle_left_type, b.handle_right_type = q, "AUTO", "AUTO"
    o = D.objects.new("cable", c)
    c.materials.append(rubber)
    bpy.context.collection.objects.link(o)
    P.append(o)
    return P, z


def main():
    reset(3)
    sky((0.16, 0.24, 0.45), 0.55, 0)
    rnd = random.Random(8)
    wall = Mat("Plaster", 0.92, spec=0.1)
    f = wall.noise(7, 7, 0.65)
    wall.color(wall.ramp(f, [(0.3, (0.56, 0.52, 0.46)), (0.7, (0.63, 0.59, 0.53))])).bump(f, 0.05, 0.01)
    wallm, white, graphite = wall.m, plain("White", (0.78, 0.78, 0.77), 0.38, coat=0.3), plain("Graphite", (0.028, 0.03, 0.033), 0.5)
    alu, rubber = plain("Aluminium", (0.55, 0.56, 0.57), 0.32, 0.85), plain("Rubber", (0.015, 0.015, 0.016), 0.8)
    glass = plain("Glass", (0.03, 0.045, 0.09), 0.04, 0.2, 0.9, 1.0)
    led = Mat("Led").color((0.2, 1, 0.75)).glow((0.2, 1, 0.75), 6).m
    oak, walnut = [], wood("Walnut", (0.055, 0.025, 0.012), (0.2, 0.1, 0.05), axis=0, scale=1.4, rough=0.4)
    for k in range(5):
        t = 0.82 + 0.09 * k
        oak.append(wood(f"Oak{k}", (0.17 * t, 0.088 * t, 0.04 * t), (0.4 * t, 0.235 * t, 0.12 * t), axis=1, scale=1 + 0.13 * k, rough=0.42))
    room = []
    # Oak boards
    floor, y0 = [], None
    for i in range(38):
        x, y = -3.0 + (i + 0.5) * 6.0 / 38, -3.1 - rnd.random() * 1.2
        while y < 2.9:
            L = rnd.uniform(1.1, 1.9)
            a, b = max(y, -3.1), min(y + L, 2.9)
            if b - a > 0.02:
                floor.append(add("board", rbox("board", (6.0 / 38 - 0.0016, b - a - 0.0016, 0.02), 0.0014, 2), oak[rnd.randrange(5)], (x, (a + b) / 2, -0.01)))
            y += L
    # Walls, skirting, ceiling, window
    room.append(add("backwall", rbox("w", (6.2, 0.1, 2.9), 0.002), wallm, (0, 2.95, 1.45)))
    room.append(add("rightwall", rbox("w", (0.1, 6.0, 2.9), 0.002), wallm, (3.05, -0.1, 1.45)))
    for (sx, sy, sz), loc in (((0.1, 1.5, 2.9), (-3.05, 2.15, 1.45)), ((0.1, 1.9, 2.9), (-3.05, -2.15, 1.45)), ((0.1, 2.6, 0.5), (-3.05, 0.1, 0.25)), ((0.1, 2.6, 0.45), (-3.05, 0.1, 2.675))):
        room.append(add("leftwall", rbox("w", (sx, sy, sz), 0.002), wallm, loc))
    room.append(add("frontwall", rbox("w", (6.2, 0.1, 2.9), 0.002), wallm, (0, -3.15, 1.45)))
    room.append(add("ceiling", rbox("c", (6.2, 6.2, 0.1), 0.002), plain("Ceiling", (0.72, 0.71, 0.69), 0.95), (0, -0.1, 2.95)))
    for s, loc in (((6.0, 0.016, 0.09), (0, 2.892, 0.045)), ((0.016, 6.0, 0.09), (2.992, -0.1, 0.045)), ((0.016, 6.0, 0.09), (-2.992, -0.1, 0.045)), ((6.0, 0.016, 0.09), (0, -3.092, 0.045))):
        room.append(add("skirting", rbox("s", s, 0.004), white, loc))
    for k in range(4):
        room.append(add("mullion", rbox("m", (0.05, 0.04, 1.95), 0.006), graphite, (-3.04, -1.19 + k * 0.86, 1.475)))
    for z in (0.51, 2.44):
        room.append(add("rail", rbox("m", (0.07, 2.62, 0.045), 0.006), graphite, (-3.04, 0.1, z)))
    room.append(add("sill", rbox("sill", (0.2, 2.7, 0.03), 0.008), white, (-2.96, 0.1, 0.5)))
    # Curtains with folds
    cur = fabric("Linen", (0.42, 0.38, 0.32), (0.58, 0.53, 0.46), 300)
    for y in (-1.45, 1.65):
        me = sheet("curtain", 1, 1, 110, 34, lambda u, v, y=y: (-2.9 + 0.045 * math.sin(u * 44 + 0.6 * math.sin(v * 5)) * (0.65 + 0.5 * (0.5 - v)), y + u * 0.62 * (1 + 0.05 * (0.5 - v)), 1.36 + v * 2.62))
        o = add("curtain", me, cur)
        md = o.modifiers.new("s", "SOLIDIFY")
        md.thickness = 0.004
        room.append(o)
    room.append(add("pole", lathe("pole", [(0.012, 0), (0.012, 4.0)], 20), graphite, (-2.9, -1.9, 2.69), (-math.pi / 2, 0, 0)))
    # Low walnut cabinet with books and a lamp, back wall
    room.append(add("cabinet", rbox("cab", (2.0, 0.42, 0.44), 0.012), walnut, (1.75, 2.66, 0.36)))
    for k in range(4):
        room.append(add("door", rbox("door", (0.478, 0.014, 0.4), 0.004), walnut, (1.02 + k * 0.487, 2.448, 0.36)))
        room.append(add("leg", lathe("leg", [(0.011, 0), (0.018, 0.14)], 20), graphite, (0.86 + (k % 2) * 1.78, 2.52 + (k // 2) * 0.28, 0)))
    x = 1.12
    for k in range(13):
        t, h, d = rnd.uniform(0.018, 0.042), rnd.uniform(0.19, 0.27), rnd.uniform(0.13, 0.17)
        col = rnd.choice([(0.42, 0.09, 0.05), (0.06, 0.16, 0.2), (0.6, 0.52, 0.38), (0.1, 0.1, 0.11), (0.55, 0.3, 0.08), (0.22, 0.3, 0.2)])
        room.append(add("book", rbox("book", (t, d, h), 0.003), plain(f"Book{k}", col, 0.7), (x + t / 2, 2.68, 0.582 + h / 2), (0, 0.13 if k == 12 else 0, 0)))
        x += t + 0.0015
    cer = plain("Ceramic", (0.62, 0.55, 0.46), 0.35, coat=0.4)
    room.append(add("vase", lathe("vase", [(0.045, 0), (0.075, 0.05), (0.082, 0.1), (0.06, 0.17), (0.026, 0.215), (0.03, 0.245), (0.026, 0.245), (0.02, 0.2)], 56), cer, (1.98, 2.66, 0.582)))
    room.append(add("bowl", lathe("bowl", [(0.03, 0), (0.1, 0.035), (0.13, 0.075), (0.125, 0.076), (0.09, 0.04), (0.01, 0.012)], 56), graphite, (2.28, 2.64, 0.582)))
    room.append(add("lampstand", lathe("ls", [(0.07, 0), (0.07, 0.012), (0.012, 0.02), (0.012, 0.3)], 40), graphite, (2.56, 2.68, 0.582)))
    shade = Mat("Shade", 0.9).color((0.9, 0.75, 0.55)).glow((1, 0.62, 0.3), 2.6).m
    me = lathe("shade", [(0.15, 0.22), (0.105, 0.44)], 56)
    o = add("shade", me, shade, (2.56, 2.68, 0.582))
    room.append(o)
    # Framed prints: simple colour fields
    for (cx, w, h, cols) in ((-1.35, 0.72, 0.96, ((0.5, 0.2, 0.09), (0.72, 0.6, 0.44), (0.07, 0.14, 0.17))), (-0.42, 0.52, 0.7, ((0.72, 0.6, 0.44), (0.1, 0.2, 0.19), (0.6, 0.3, 0.12)))):
        room.append(add("frame", rbox("frame", (w, 0.025, h), 0.004), graphite, (cx, 2.885, 1.55)))
        room.append(add("mat", rbox("mat", (w - 0.04, 0.006, h - 0.04), 0.001), plain("Paper", (0.75, 0.72, 0.66), 0.9), (cx, 2.87, 1.55)))
        for k, c in enumerate(cols):
            hh = (h - 0.2) * (0.42, 0.24, 0.3)[k]
            zz = 1.55 - (h - 0.2) / 2 + sum((h - 0.2) * q for q in (0.42, 0.24, 0.3)[:k]) + hh / 2 + 0.01 * k
            room.append(add("field", rbox("field", (w - 0.2, 0.004, hh), 0.001), plain(f"Ink{cx}{k}", c, 0.9), (cx, 2.866, zz)))
    # Sofa behind the player
    tw, sy = fabric("Tweed", (0.115, 0.15, 0.155), (0.21, 0.255, 0.255)), -2.55
    def soft(name, size, loc, rot=(0, 0, 0), b=0.05):
        o = add(name, rbox(name, size, b, 6), tw, loc, rot)
        for v in o.data.vertices:
            v.co += v.normal * 0.007 * noise.noise(v.co * 5 + Vector(loc))
        room.append(o)
    soft("sofabase", (2.3, 0.86, 0.2), (-0.2, sy, 0.22), b=0.04)
    for sx in (-1, 1):
        soft("sofaarm", (0.17, 0.88, 0.5), (-0.2 + sx * 1.1, sy, 0.36), b=0.07)
        room.append(add("seat", cushion(1.05, 0.78, 0.2, sx), tw, (-0.2 + sx * 0.505, sy + 0.05, 0.39)))
        room.append(add("backc", cushion(1.04, 0.52, 0.22, sx + 5), tw, (-0.2 + sx * 0.5, sy - 0.26, 0.68), (math.radians(78), 0, 0)))
        for d in (-1, 1):
            room.append(add("sofaleg", lathe("sl", [(0.012, 0), (0.02, 0.13)], 16), walnut, (-0.2 + sx * 1.02, sy + d * 0.35, 0)))
    soft("sofaback", (2.3, 0.16, 0.62), (-0.2, sy - 0.4, 0.5), (math.radians(6), 0, 0), 0.06)
    room.append(add("pillow", cushion(0.46, 0.46, 0.16, 11), fabric("Rust", (0.36, 0.1, 0.035), (0.54, 0.19, 0.075)), (-0.98, sy + 0.02, 0.69), (math.radians(64), 0.1, 0.3)))
    room.append(add("pillow", cushion(0.42, 0.42, 0.15, 13), fabric("Ochre", (0.5, 0.33, 0.11), (0.66, 0.46, 0.19)), (0.62, sy + 0.02, 0.67), (math.radians(66), -0.08, -0.25)))
    # Fiddle-leaf plant in a basket
    lm = Mat("PlantLeaf", 0.4, spec=0.5)
    f = lm.noise(5, 3)
    lm.color(lm.ramp(f, [(0.3, (0.02, 0.07, 0.018)), (0.7, (0.07, 0.17, 0.04))]))
    leaf = sheet("pl", 1, 1, 8, 14, lambda u, v: (u * 0.17 * math.sin(math.pi * min(0.985, (v + 0.5) ** 0.72)) ** 0.75, (v + 0.5) * 0.27, 0.035 * abs(u) - 0.07 * (v + 0.5) ** 2 + 0.008 * math.sin(v * 24) * abs(u) * 2))
    px, py = -2.45, 2.35
    room.append(add("pot", lathe("pot", [(0.14, 0), (0.17, 0.02), (0.19, 0.3), (0.183, 0.31), (0.17, 0.28), (0.01, 0.27)], 56), cer, (px, py, 0)))
    for k in range(3):
        room.append(add("stem", lathe("stem", [(0.014, 0.2), (0.008, 1.35 + 0.18 * k)], 12), plain(f"Stem{k}", (0.12, 0.08, 0.045), 0.9), (px + 0.03 * k - 0.03, py, 0), (0.09 * (k - 1), 0.08 * (1 - k), 0)))
    for k in range(46):
        t = k / 46
        a, z = k * 2.4, 0.62 + 1.0 * t
        room.append(add("leaf", leaf, lm.m, (px + 0.04 * math.cos(a), py + 0.04 * math.sin(a), z), (rnd.uniform(0.25, 0.85), rnd.uniform(-0.2, 0.2), a), rnd.uniform(0.8, 1.25)))
    dev, zed = unit(white, graphite, alu, glass, led, rubber)

    # Evening light: cool window, warm lamp, soft ceiling fill
    area_light("Dusk", (-3.6, 0.1, 1.9), (0, 0.1, 0.4), 2.4, 85, (0.55, 0.7, 1.0), 1.9)
    area_light("Lamp", (2.56, 2.66, 0.97), (2.4, 0, 0.2), 0.2, 14, (1, 0.62, 0.32))
    area_light("Fill", (0, -0.4, 2.8), (0, 0, 0), 3.6, 34, (1, 0.86, 0.72))
    area_light("Corner", (2.2, -2.2, 2.6), (0.2, -1.8, 0.4), 0.6, 16, (1, 0.72, 0.46))
    if DRAFT:
        preview("/tmp/r1.png", (2.35, -2.35, 1.75), (-0.35, 0.75, 0.75), 21, samples=48)
        preview("/tmp/r2.png", (0.62, 0.35, 1.5), (0, UNIT_Y, 1.5), 45, 760, 620, 64)
        return
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "blender" / "room.blend"))
    out, meshes = ROOT / "assets" / "room", []
    for group, name, size, smp in ((floor, "floor", 2048, 56), (room, "room", 4096, 36), (dev + zed, "unit", 1536, 72)):
        o = join(group, name)
        unwrap(o, 0.0015 if name != "unit" else 0.003)
        meshes.append(mesh_json(o, bake(o, out / f"{name}.jpg", size, smp, 6)))
        if name == "floor":
            pass
    save_world("room", meshes, {"name": "Room", "lens": [-0.052, UNIT_Y - 0.13, LENS_Z - 0.09], "zed": [0, UNIT_Y - 0.05, ZED_Z], "zedTilt": 28})


main()

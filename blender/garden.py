"""Koi garden: a sunken pond that appears to lie below the floor. The floor surface is z = 0."""
import math
import random
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from kit import *  # noqa

W, H, DEEP = 3.2, 2.0, 0.42
DRAFT = "--draft" in sys.argv


def shore(a):
    """Distance from the centre to the bank in direction a: an organic pond outline."""
    x, y = math.cos(a), math.sin(a)
    base = 1 / ((abs(x) / 1.33) ** 2.7 + (abs(y) / 0.76) ** 2.7) ** (1 / 2.7)
    return base * (1 + 0.07 * math.sin(3 * a + 0.6) + 0.045 * math.sin(5 * a + 2.1))


def inside(x, y):
    return math.hypot(x, y) / shore(math.atan2(y, x))


def ground(x, y):
    q = inside(x, y)
    n = noise.fractal(Vector((x * 2.3, y * 2.3, 1)), 0.9, 2, 4)
    if q < 1.12:
        t = max(0.0, min(1.0, (1.12 - q) / 0.42))
        z = -DEEP * t * t * (3 - 2 * t) + 0.02 * n * t
    else:
        z = 0
    lip = math.exp(-(((q - 1.14) / 0.09) ** 2)) * 0.012
    return (x, y, z + lip + (0.012 * n if q >= 1.05 else 0) - 0.016)


def koi(i, skin):
    """One fish, swimming along +X: a lofted body, fan-shaped fins with rays, eyes and barbels."""
    bm = bmesh.new()
    L, n, m, rings = 0.34, 28, 26, []
    keys = [(0.0, 0.006, 0.006), (0.02, 0.016, 0.016), (0.07, 0.029, 0.03), (0.15, 0.043, 0.047), (0.28, 0.052, 0.059), (0.42, 0.047, 0.056), (0.58, 0.032, 0.042), (0.72, 0.018, 0.028), (0.82, 0.01, 0.021), (0.88, 0.006, 0.02)]

    def prof(t):
        for (a, r0, h0), (b, r1, h1) in zip(keys, keys[1:]):
            if t <= b:
                u = (t - a) / (b - a)
                return r0 + (r1 - r0) * (1 - math.cos(math.pi * u)) / 2, h0 + (h1 - h0) * (1 - math.cos(math.pi * u)) / 2
        return keys[-1][1:]

    x = lambda t: L * (0.5 - t)
    for j in range(m + 1):
        t = 0.88 * (j / m) ** 1.15
        rw, rh = prof(t)
        ring = []
        for k in range(n):
            a = 2 * math.pi * k / n
            up = math.cos(a)
            ring.append(bm.verts.new((x(t), rw * 0.62 * math.sin(a), rh * 0.62 * up * (1 if up > 0 else 0.85))))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)  # the closed body only: the fins stay facing up

    def fan(root, a0, a1, length, notch=0.0, droop=0.0, rows=7, rays=16, upright=False):
        """A fin that spreads from a point between two directions (radians, seen from above)."""
        grid = []
        for r in range(rows + 1):
            u, row = r / rows, []
            for k in range(rays + 1):
                w = k / rays
                a = a0 + (a1 - a0) * w
                reach = length * (0.62 + 0.38 * math.sin(math.pi * w) ** 0.6) if not notch else length * (1 - notch * math.sin(math.pi * w) ** 2) * (0.86 + 0.14 * abs(2 * w - 1))
                d = 0.1 * length + (reach - 0.1 * length) * u
                ripple = 0.0016 * math.sin(k * math.pi) + 0.0022 * math.cos(k * 1.6) * u
                p = (root[0] + d * math.cos(a), root[1] + d * math.sin(a), root[2] + ripple - droop * u * u) if not upright else (root[0] + d * math.cos(a), root[1] + ripple, root[2] + d * math.sin(a))
                row.append(bm.verts.new(p))
            grid.append(row)
        for p, q in zip(grid, grid[1:]):
            for k in range(rays):
                f = bm.faces.new((p[k], q[k], q[k + 1], p[k + 1]))
                f.normal_update()
                if (f.normal.z < 0) if not upright else (f.normal.y < 0):
                    f.normal_flip()

    pi = math.pi
    fan((x(0.85), 0, 0.002), pi - 0.52, pi + 0.52, 0.098, notch=0.42)  # tail
    for s in (1, -1):
        fan((x(0.2), s * 0.022, -0.008), s * (pi * 0.50), s * (pi * 0.86), 0.072, droop=0.012)  # side fins
        fan((x(0.53), s * 0.016, -0.014), s * (pi * 0.58), s * (pi * 0.9), 0.045, droop=0.008)
        for v in range(1):
            e = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.0048)["verts"]
            for q in e:
                q.co += Vector((x(0.075), s * 0.0162, 0.0065))
    fan((x(0.32), 0, 0.03), pi - 0.95, pi - 0.12, 0.07, upright=True)
    o = add(f"koi_{i}", from_bm("koi", bm, recalc=False), skin)
    eye = plain("Eye", (0.01, 0.01, 0.012), 0.1)
    o.data.materials.append(eye)
    for f in o.data.polygons:
        c = f.center
        if min((c - Vector((x(0.075), s * 0.0162, 0.0065))).length for s in (1, -1)) < 0.0052:
            f.material_index = 1
    return o


def koi_skin(name, base, patch, amount, seed, second=None):
    m = Mat(name, 0.3, spec=0.6)
    m.pos = m.n("ShaderNodeTexCoord").outputs["Object"]
    f = m.noise(7.5, 3, 0.5, offset=seed)
    c = m.mix(base, patch, m.ramp(f, [(amount, (0, 0, 0)), (amount + 0.03, (1, 1, 1))]))
    if second:
        c = m.mix(c, second, m.ramp(m.noise(10, 2, offset=seed + 40), [(0.6, (0, 0, 0)), (0.62, (1, 1, 1))]))
    c = m.mix(c, m.ramp(m.voronoi(130), [(0.0, (1, 1, 1)), (0.6, (0.72, 0.72, 0.72))]), 0.6, "MULTIPLY")
    m.color(c)
    return m.m


def lily(mat, r, seed):
    rnd = random.Random(seed)
    bm = bmesh.new()
    n, rings = 56, 9
    notch = 0.13
    V = []
    for j in range(rings + 1):
        t = j / rings
        row = []
        for k in range(n + 1):
            a = notch + (2 * math.pi - 2 * notch) * k / n
            rr = r * t * (1 + 0.02 * math.sin(a * 5 + seed))
            z = 0.003 * math.cos(a * 11) * t + (0.012 * max(0, t - 0.86) / 0.14) + rnd.uniform(-1, 1) * 0.0004
            row.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)))
        V.append(row)
    for a, b in zip(V, V[1:]):
        for k in range(n):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.normal_update()
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    return add(f"lily_{seed}", from_bm("lily", bm, recalc=False), mat)


def petal(length, width, cup):
    return sheet("petal", 1, 1, 8, 12, lambda u, v: (width * 2 * u * math.sin(math.pi * min(0.999, (v + 0.5) ** 0.75)) ** 0.8, length * (v + 0.5), cup * ((v + 0.5) ** 2) + 0.9 * width * (2 * u) ** 2 * math.sin(math.pi * (v + 0.5))))


def main():
    s = reset(11)
    sky((0.62, 0.74, 0.9), 0.75, 4.2, 52, 35, size=3)
    moss = Mat("Moss", 0.95, spec=0.1)
    f, g = moss.noise(55, 5, 0.7), moss.noise(5, 4)
    moss.color(moss.mix(moss.ramp(f, [(0.25, (0.022, 0.05, 0.012)), (0.75, (0.16, 0.27, 0.05))]), moss.ramp(g, [(0.35, (0.55, 0.5, 0.35)), (0.65, (1, 1, 1))]), 0.8, "MULTIPLY")).bump(f, 0.9, 0.02)
    silt = Mat("Silt", 0.95, spec=0.1)
    f = silt.noise(18, 7, 0.65)
    silt.color(silt.ramp(f, [(0.3, (0.05, 0.075, 0.05)), (0.72, (0.21, 0.23, 0.15))])).bump(f, 0.4, 0.02)
    granite = stone("Granite", (0.14, 0.145, 0.14), (0.42, 0.42, 0.39), moss=(0.13, 0.22, 0.045))
    river = stone("River", (0.1, 0.11, 0.11), (0.36, 0.34, 0.3), scale=2.2, warm=(0.33, 0.2, 0.11))
    pale = stone("Pale", (0.3, 0.3, 0.28), (0.62, 0.6, 0.55), scale=2)
    static = []

    res = (120, 76) if DRAFT else (260, 164)
    bed = add("ground", sheet("ground", W + 0.02, H + 0.02, *res, ground), silt.m)
    bed.data.materials.append(moss.m)
    for p in bed.data.polygons:
        c = p.center
        p.material_index = 1 if inside(c.x, c.y) > 1.0 + 0.05 * noise.noise(Vector((c.x * 9, c.y * 9, 3))) else 0
    static.append(bed)

    # Bank stones, two sizes, set into the edge and leaning inwards
    big = [rock(f"bank{i}", i, 4, 0.36) for i in range(9)]
    a = 0.0
    while a < 2 * math.pi:
        size = random.choice([0.075, 0.1, 0.13, 0.17])
        r = shore(a) * random.uniform(1.0, 1.06)
        static.append(add("bank", random.choice(big), granite, (r * math.cos(a), r * math.sin(a), -size * 0.52), (random.uniform(-0.3, 0.3), random.uniform(-0.3, 0.3), random.uniform(0, 6.3)), (size * random.uniform(0.9, 1.35), size * random.uniform(0.8, 1.1), size * random.uniform(0.6, 0.8))))
        a += size * 1.55 / r
    # Pebbles on the bed and along the shelf
    peb = [rock(f"peb{i}", 40 + i, 2, 0.2) for i in range(7)]
    for me in peb:
        me.materials.append(river)
    pebp = [rock(f"pebp{i}", 60 + i, 2, 0.2) for i in range(4)]
    for me in pebp:
        me.materials.append(pale)
    for _ in range(260 if DRAFT else 1300):
        x, y = random.uniform(-1.4, 1.4), random.uniform(-0.85, 0.85)
        if inside(x, y) > 0.98:
            continue
        z, k = ground(x, y)[2], random.choice([0.014, 0.018, 0.025, 0.036])
        static.append(add("pebble", random.choice(peb if random.random() < 0.78 else pebp), None, (x, y, z + k * 0.25), (random.random() * 6, random.random() * 6, random.random() * 6), (k * 1.3, k, k * 0.7)))
    for i in range(9):
        x, y = random.uniform(-1.0, 1.0), random.uniform(-0.5, 0.5)
        k = random.uniform(0.07, 0.13)
        static.append(add("sunken", random.choice(big), river, (x, y, ground(x, y)[2] + k * 0.2), (0, 0, random.random() * 6), (k * 1.3, k, k * 0.7)))

    # Grass and iris clumps on the bank
    leaf = Mat("Leaf", 0.6)
    f = leaf.noise(9, 3)
    leaf.color(leaf.ramp(f, [(0.3, (0.05, 0.13, 0.02)), (0.7, (0.24, 0.38, 0.08))]))
    blades = [blade(f"blade{i}", random.uniform(0.09, 0.2), random.uniform(0.003, 0.006), random.uniform(0.3, 1.1)) for i in range(8)]
    for cx, cy, n, sp in [(-1.42, 0.72, 90, 0.09), (1.4, 0.76, 80, 0.09), (1.45, -0.7, 70, 0.08), (-1.38, -0.78, 60, 0.07), (-0.55, 0.9, 40, 0.06), (0.72, -0.91, 46, 0.06)]:
        for _ in range(n // (3 if DRAFT else 1)):
            x, y = cx + random.gauss(0, sp), cy + random.gauss(0, sp * 0.6)
            if abs(x) > W / 2 - 0.02 or abs(y) > H / 2 - 0.02 or inside(x, y) < 1.03:
                continue
            static.append(add("grass", random.choice(blades), leaf.m, (x, y, ground(x, y)[2] - 0.005), (0, 0, random.random() * 6.3), random.uniform(0.7, 1.2)))
    # Fallen maple leaves
    mp = Mat("Maple", 0.6).color((0.5, 0.045, 0.015)).m
    bm = bmesh.new()
    pts = []
    for k in range(21):
        a = math.pi * 2 * k / 21
        r = (1 if k % 3 == 0 else 0.42 if k % 3 == 1 else 0.5) * (0.55 if 13 < k < 19 else 1)
        pts.append(bm.verts.new((0.026 * r * math.sin(a), 0.026 * r * math.cos(a), 0.003 * (r > 0.9))))
    c = bm.verts.new((0, 0, 0))
    for k in range(21):
        bm.faces.new((c, pts[k], pts[(k + 1) % 21]))
    lf = from_bm("maple", bm)
    for _ in range(46):
        x, y = random.uniform(-1.55, 1.55), random.uniform(-0.95, 0.95)
        if inside(x, y) > 1.12:
            static.append(add("maple", lf, mp, (x, y, ground(x, y)[2] + 0.008), (random.uniform(-0.4, 0.4), random.uniform(-0.4, 0.4), random.random() * 6), random.uniform(0.7, 1.3)))

    # Stone lantern in a corner: turned and carved parts
    lx, ly = -1.36, 0.56
    parts = [lathe("base", [(0.1, 0), (0.1, 0.02), (0.085, 0.035), (0.05, 0.05)], square=6), lathe("post", [(0.034, 0.04), (0.03, 0.06), (0.03, 0.16), (0.036, 0.175)], 32), lathe("tray", [(0.04, 0.17), (0.075, 0.195), (0.078, 0.21), (0.06, 0.215)], square=6), lathe("roof", [(0.112, 0.283), (0.108, 0.292), (0.07, 0.315), (0.035, 0.335), (0.018, 0.34)], square=6), lathe("jewel", [(0.012, 0.335), (0.02, 0.35), (0.018, 0.365), (0.003, 0.385)], 24)]
    for me in parts:
        o = add("lantern", me, granite, (lx, ly, 0), smooth=False)
        md = o.modifiers.new("b", "BEVEL")
        md.width, md.segments = 0.004, 3
        static.append(o)
    lamp = plain("LampGlow", (1, 0.7, 0.35), 0.5)
    lamp.node_tree.nodes  # emission below
    lb = next(q for q in lamp.node_tree.nodes if q.type == "BSDF_PRINCIPLED")
    lb.inputs["Emission Color"].default_value, lb.inputs["Emission Strength"].default_value = (1, 0.55, 0.2, 1), 5
    static.append(add("flame", lathe("flame", [(0.034, 0.215), (0.034, 0.28)], square=6), lamp, (lx, ly, 0), smooth=False))
    for k in range(6):
        a = math.pi * 2 * k / 6 + math.pi / 6
        static.append(add("bar", rbox("bar", (0.013, 0.013, 0.07), 0.002), granite, (lx + 0.052 * math.cos(a), ly + 0.052 * math.sin(a), 0.249), (0, 0, a)))

    # Movable pieces
    stones = []
    for i, (x, y, r) in enumerate([(-1.0, -0.12, 0.17), (-0.62, 0.17, 0.16), (-0.22, -0.13, 0.175), (0.2, 0.14, 0.165), (0.6, -0.12, 0.17), (1.0, 0.13, 0.16)]):
        stones.append(add(f"step_{i}", rock(f"step{i}", 200 + i, 5 if not DRAFT else 4, 0.22, flat=0.62), granite, (x, y, 0), (0, 0, i * 1.3), (r * 1.06, r, 0.13)))
        stones[-1].location.z = -max(v.co.z for v in stones[-1].data.vertices) * 0.13 + 0.004
    lm = Mat("LilyPad", 0.45)
    lm.pos = lm.n("ShaderNodeTexCoord").outputs["Object"]
    f = lm.noise(14, 5)
    sx = lm.n("ShaderNodeSeparateXYZ")
    lm.link(lm.pos, sx.inputs[0])
    ang, wave = lm.n("ShaderNodeMath", operation="ARCTAN2"), lm.n("ShaderNodeMath", operation="MULTIPLY")
    lm.link(sx.outputs["Y"], ang.inputs[0])
    lm.link(sx.outputs["X"], ang.inputs[1])
    lm.link(ang.outputs[0], wave.inputs[0])
    wave.inputs[1].default_value = 17
    vein = lm.n("ShaderNodeMath", operation="SINE")
    lm.link(wave.outputs[0], vein.inputs[0])
    dist = lm.n("ShaderNodeVectorMath", operation="LENGTH")
    lm.link(lm.pos, dist.inputs[0])
    green = lm.mix(lm.ramp(f, [(0.3, (0.07, 0.24, 0.05)), (0.7, (0.2, 0.44, 0.09))]), lm.ramp(dist.outputs["Value"], [(0.0, (1.25, 1.2, 0.9)), (0.05, (0.95, 1, 0.95)), (0.12, (0.8, 0.95, 0.75))]), 1.0, "MULTIPLY")
    lm.color(lm.mix(green, (0.42, 0.62, 0.22), lm.ramp(vein.outputs[0], [(0.965, (0, 0, 0)), (1.0, (0.6, 0.6, 0.6))]))).bump(f, 0.3, 0.003)
    pads = []
    for i, r in enumerate([0.12, 0.09, 0.105]):
        p = lily(lm.m, r, i)
        p.location = (-0.35 + i * 0.4, 0.55 if i % 2 else -0.52, -0.012)
        pads.append(p)
    pk = Mat("Petal", 0.5)
    pk.pos = pk.n("ShaderNodeTexCoord").outputs["Object"]
    sp = pk.n("ShaderNodeSeparateXYZ")
    pk.link(pk.pos, sp.inputs[0])
    pk.color(pk.ramp(sp.outputs["Y"], [(0.0, (0.95, 0.82, 0.8)), (0.085, (0.86, 0.22, 0.4))]))
    pk.b.inputs["Subsurface Weight"].default_value = 0.2
    pet = add("petal", petal(0.085, 0.017, 0.028), pk.m, (0.4, 0.62, 0.02))
    heart = add("heart", lathe("heart", [(0.004, 0), (0.012, 0.01), (0.017, 0.02), (0.018, 0.024), (0.004, 0.026)], 28), plain("Heart", (0.85, 0.55, 0.06), 0.5), (0.55, 0.62, 0.0))
    fish = [koi(0, koi_skin("Kohaku", (0.9, 0.86, 0.8), (0.82, 0.07, 0.015), 0.5, 1)), koi(1, koi_skin("Sanke", (0.88, 0.85, 0.8), (0.8, 0.09, 0.02), 0.54, 8, (0.015, 0.015, 0.02))), koi(2, koi_skin("Ogon", (0.85, 0.45, 0.05), (0.92, 0.62, 0.18), 0.5, 15))]
    for i, k in enumerate(fish):
        k.location = (-0.5 + 0.5 * i, 0.3 - 0.3 * i, -0.1)
        k.rotation_euler = (0, 0, 0.5 + i)

    if DRAFT:
        preview("/tmp/g1.png", (0.1, -2.6, 1.65), (0, -0.05, -0.12), 34)
        preview("/tmp/g2.png", (0, -0.01, 3.4), (0, 0, 0), 36, samples=32)
        return
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "blender" / "garden.blend"))
    out = ROOT / "assets" / "garden"
    # Bake movable pieces where they stand, hidden from the static bake so no ghosts are left behind
    movers, meshes = stones + pads + [pet, heart] + fish, []
    body = join(static, "garden")
    unwrap(body, 0.0012)
    for m in movers:
        m.hide_render = True
    meshes.append(mesh_json(body, bake(body, out / "garden.jpg", 4096, 80, 6)))
    for m in movers:
        m.hide_render = False
    for group, name, size in ((stones, "steps", 512), (pads, "pads", 384), (fish, "koi", 768), ([pet, heart], "lotus", 256)):
        at = {m.name: tuple(m.location) for m in group}
        for m in group:
            m.rotation_euler = (0, 0, 0) if name == "koi" else m.rotation_euler
        cp = []
        for m in group:
            cp.append((m, at[m.name]))
        for m, p in cp:
            if name != "steps":  # light these in the open, clear of the stones
                for q in movers:
                    q.hide_render = q is not m
                m.location = (0, 0, 0.3)
            bpy.context.view_layer.objects.active = m
            m.select_set(True)
            m.data = m.data.copy()
            bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
            m.select_set(False)
            unwrap(m, 0.01, 80)
            meshes.append(mesh_json(m, bake(m, out / f"{m.name}.jpg", size, 64, 6), at=[round(v, 4) for v in p]))
    save_world("garden", meshes, {"name": "Koi garden", "size": [W, H], "water": -0.03, "depth": DEEP})


main()

"""Canyon run: a three-lane stone causeway over a deep gorge. The floor surface is z = 0.

The world scrolls towards the player, so the walls and causeway are built as tiles that repeat
every TILE metres along Y without a visible seam.
"""
import math
import random
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0])
from kit import *  # noqa

W, TILE, DEEP, LANE = 3.2, 4.0, 2.6, 0.62
DRAFT = "--draft" in sys.argv


def ring(x, y, z, s, seed=0.0, octaves=5):
    """Noise that repeats every TILE along y, by walking round a circle."""
    a, r = y / TILE * 2 * math.pi, TILE / (2 * math.pi)
    return noise.fractal(Vector((x * s + seed, r * math.cos(a) * s, r * math.sin(a) * s + z * s * 1.7)), 0.85, 2.05, octaves)


def wall(side):
    def f(u, y):
        t = u / DEEP + 0.5  # 0 at the river, 1 at the rim
        z = -DEEP * (1 - t)
        strata = 0.055 * math.floor((z * 5.2 + 0.5 * ring(0, y, z, 0.9, 3)) % 3) + 0.03 * math.sin(z * 21 + 2 * ring(0, y, 0, 1.2, 8))
        x = 0.92 + 0.55 * t ** 1.4 + 0.24 * ring(side * 5, y, z, 1.1, 1) + 0.1 * ring(side * 9, y, z, 4.2, 5) + strata
        if t > 0.93:
            x += (t - 0.93) * 3.5
        return (side * x, y, z if t < 0.985 else -0.01)

    n = 1 if DRAFT else 2
    me = sheet(f"wall{side}", DEEP * 1.0, TILE, 90 * n, 130 * n, f)
    if side < 0:
        me.flip_normals()
    return me


def slab(i, j, seed):
    """A worn paving block, one lane wide."""
    rnd = random.Random(seed)
    w, d = LANE * 0.74, 0.485
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=(w, d, 0.11), verts=bm.verts)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=14, use_grid_fill=True)
    off = Vector((seed * 3.1, 0, 0))
    for v in bm.verts:
        ex, ey, ez = w / 2 - abs(v.co.x), d / 2 - abs(v.co.y), 0.055 - v.co.z
        edge = min(ex, ey)
        wear = 0.017 * math.exp(-edge / 0.02) * (1 + noise.noise(v.co * 14 + off)) if ez < 0.05 else 0
        v.co += Vector((noise.noise(v.co * 9 + off), noise.noise(v.co * 9 + off + Vector((7, 0, 0))), 0)) * 0.006
        v.co.z += noise.noise(v.co * 6 + off) * 0.004 - wear
    return from_bm("slab", bm)


def crystal(seed, h):
    rnd = random.Random(seed)
    objs = []
    for k in range(7):
        hh = h * (1 if k == 0 else rnd.uniform(0.35, 0.75))
        r = hh * 0.17
        me = lathe("shard", [(r * 0.8, 0), (r, hh * 0.15), (r * 0.92, hh * 0.72), (0.001, hh)], square=6)
        a = rnd.random() * 6.28
        tilt = 0 if k == 0 else rnd.uniform(0.25, 0.65)
        objs.append(add("shard", me, None, (0.02 * k * math.cos(a) * 0.6, 0.02 * k * math.sin(a) * 0.6, 0), (tilt * math.sin(a), -tilt * math.cos(a) * -1, a), smooth=False))
    return objs


def pine(h, bark, needles, rnd):
    out = [add("trunk", lathe("trunk", [(h * 0.03, 0), (h * 0.022, h * 0.5), (0.002, h)], 10), bark)]
    bm = bmesh.new()
    for k in range(13):
        t = k / 13
        z, r = h * (0.16 + 0.82 * t), h * 0.27 * (1 - t) ** 0.8 + 0.006
        n = 15
        for q in range(n):
            a = 2 * math.pi * (q + rnd.random() * 0.7) / n
            L = r * rnd.uniform(0.75, 1.1)
            d, s = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
            p0 = Vector((0, 0, z + 0.02 * h))
            m = p0 + d * L * 0.55 + Vector((0, 0, -0.02 * h))
            e = p0 + d * L + Vector((0, 0, -0.075 * h))
            w = L * 0.19
            v = [bm.verts.new(x) for x in (p0, m - s * w, e, m + s * w, m + Vector((0, 0, 0.012 * h)))]
            for f in ((0, 1, 4), (1, 2, 4), (2, 3, 4), (3, 0, 4)):
                bm.faces.new([v[i] for i in f])
    out.append(add("needles", from_bm("needles", bm), needles, smooth=False))
    return out


def main():
    reset(5)
    sky((0.45, 0.62, 0.95), 0.9, 5.5, 58, -28, (1, 0.86, 0.68), 2)
    rockm = Mat("Sandstone", 0.92, spec=0.15)
    band = rockm.noise(1.6, 6, 0.62, (0.16, 0.16, 5.2), 0.3)
    fine = rockm.noise(16, 8, 0.7)
    c = rockm.ramp(band, [(0.26, (0.17, 0.055, 0.03)), (0.42, (0.42, 0.16, 0.07)), (0.55, (0.58, 0.28, 0.13)), (0.72, (0.72, 0.46, 0.27))])
    c = rockm.mix(c, rockm.ramp(fine, [(0.32, (0.42, 0.42, 0.42)), (0.7, (1, 1, 1))]), 0.8, "MULTIPLY")
    grass = rockm.ramp(rockm.noise(40, 4), [(0.3, (0.05, 0.08, 0.02)), (0.7, (0.2, 0.25, 0.07))])
    c = rockm.mix(c, grass, rockm.mul(rockm.up(0.72, 0.93), rockm.ramp(rockm.noise(3, 4, offset=5), [(0.4, (0, 0, 0)), (0.58, (1, 1, 1))])))
    rockm.color(c).bump(fine, 0.6, 0.03).bump(band, 0.4, 0.03)
    pave = stone("Paving", (0.27, 0.235, 0.2), (0.62, 0.55, 0.46), moss=(0.13, 0.17, 0.04), scale=1.6, warm=(0.5, 0.33, 0.2))
    bed = stone("Riverbed", (0.07, 0.1, 0.09), (0.26, 0.29, 0.24), scale=1.5)
    tops = stone("Slabs", (0.17, 0.125, 0.09), (0.5, 0.375, 0.26), moss=(0.13, 0.17, 0.04), scale=2.1, warm=(0.46, 0.25, 0.13), moss_at=0.6)
    bark, ndl = plain("Bark", (0.09, 0.05, 0.03), 0.9), Mat("Needles", 0.8)
    ndl.color(ndl.ramp(ndl.noise(12, 3), [(0.3, (0.012, 0.05, 0.02)), (0.7, (0.06, 0.15, 0.045))]))
    rnd = random.Random(3)

    static = [add("wallL", wall(-1), rockm.m), add("wallR", wall(1), rockm.m)]
    static.append(add("riverbed", sheet("riverbed", 3.2, TILE, 60, 80, lambda x, y: (x, y, -DEEP - 0.12 + 0.12 * abs(ring(x, y, 0, 1.4, 6)) + 0.18 * (abs(x) / 1.2) ** 3)), bed))
    rocks = [rock(f"r{i}", 300 + i, 3 if DRAFT else 4, 0.4) for i in range(6)]
    for _ in range(26):
        x, y, k = rnd.uniform(-1, 1), rnd.uniform(-TILE / 2 + 0.25, TILE / 2 - 0.25), rnd.uniform(0.05, 0.19)
        static.append(add("boulder", rnd.choice(rocks), rockm.m if rnd.random() < 0.5 else bed, (x, y, -DEEP + 0.02), (rnd.random() * 6, rnd.random() * 6, 0), (k, k, k * 0.8)))
    # Causeway piers: tall weathered columns that hold up the path
    pier = []
    for y in (-1.0, 1.0):
        for x in (-0.55, 0.55):
            def body(u, v, x=x, y=y):
                a, z = u * 2 * math.pi, -DEEP * (0.5 - v)
                r = 0.2 + 0.09 * (0.5 - v) ** 2 * 4 * (v < 0) + 0.045 * noise.fractal(Vector((math.cos(a) * 1.3 + x * 9, math.sin(a) * 1.3 + y, z * 2.6)), 0.9, 2, 5) + 0.02 * (math.floor(z * 5) % 2)
                return (x + r * math.cos(a), y + r * math.sin(a), z - 0.1)
            pier.append(add("pier", sheet("pier", 1, 1, 44 if DRAFT else 72, 90 if DRAFT else 150, body), rockm.m))
    static += pier
    for y in (-1.0, 1.0):
        static.append(add("beam", rbox("beam", (3 * LANE - 0.1, 0.3, 0.17), 0.02), pave, (0, y, -0.2)))
    for x in (-LANE, 0, LANE):
        static.append(add("girder", rbox("girder", (0.17, TILE + 0.001, 0.1), 0.012), pave, (x, 0, -0.155)))
    # Trees on ledges, away from the tile seam
    for sx in (-1, 1):
        for _ in range(4):
            h, y = rnd.uniform(0.28, 0.5), rnd.uniform(-1.5, 1.5)
            for o in pine(h, bark, ndl.m, rnd):
                o.location = (sx * 1.53, y, -0.03)
                static.append(o)
    path = []
    for j in range(8):
        for i in range(3):
            path.append(add("slab", slab(i, j, i * 17 + j * 5 + 1), tops, ((i - 1) * LANE, (j + 0.5) * TILE / 8 - TILE / 2, -0.056), (0, 0, rnd.uniform(-0.006, 0.006))))
    # Things that come towards the player
    timber, iron, rope = wood("Timber", (0.12, 0.055, 0.025), (0.42, 0.24, 0.12), axis=0, scale=1.3), plain("Iron", (0.05, 0.05, 0.055), 0.45, 0.9), stone("Rope", (0.3, 0.2, 0.1), (0.62, 0.46, 0.27), scale=12)
    low = []
    L = 3 * LANE
    for k, z in enumerate((0.1, 0.2)):
        prof = [(0.043, 0), (0.05, 0.012), (0.05, L - 0.012), (0.043, L)]
        o = add("log", lathe("log", prof, 26), timber, (-L / 2, 0, z), (0, math.pi / 2, 0))
        for v in o.data.vertices:
            v.co += v.co.normalized() * 0.003 * noise.noise(Vector((v.co.x * 9, v.co.y * 9, v.co.z * 4 + k * 9)))
        low.append(o)
    for x in (-L / 2 + 0.1, 0, L / 2 - 0.1):
        low.append(add("post", rbox("post", (0.07, 0.07, 0.29), 0.012), timber, (x, 0.055, 0.145), (0, 0, 0.05)))
        for z in (0.1, 0.2):
            bm = bmesh.new()
            bm.free()
            t = bpy.ops.mesh.primitive_torus_add(major_radius=0.062, minor_radius=0.008, major_segments=28, minor_segments=8, location=(x, 0.012, z), rotation=(0, math.pi / 2, 0.25))
            o = bpy.context.object
            o.data.materials.append(rope)
            o.data.shade_smooth()
            low.append(o)
    boulder = add("boulder", rock("bigrock", 77, 5, 0.26), rockm.m, (0, 0, 0), scale=0.24)
    cm = Mat("Crystal", 0.15, spec=0.8)
    cm.pos = cm.n("ShaderNodeTexCoord").outputs["Object"]
    sp = cm.n("ShaderNodeSeparateXYZ")
    cm.link(cm.pos, sp.inputs[0])
    col = cm.ramp(sp.outputs["Z"], [(0.0, (0.02, 0.16, 0.3)), (0.1, (0.05, 0.62, 0.72)), (0.2, (0.7, 1.0, 0.95))])
    cm.color(col)
    cm.link(col, cm.b.inputs["Emission Color"])
    cm.b.inputs["Emission Strength"].default_value = 0.55
    shards = crystal(4, 0.2)
    for o in shards:
        o.data.materials.append(cm.m)
    if DRAFT:
        for o in low:
            o.location.y += 0.4
        boulder.location = (LANE, -0.75, 0.2)
        for o in shards:
            o.location.x -= LANE
            o.location.y -= 0.8
        preview("/tmp/c1.png", (0.35, -3.1, 1.7), (0, 0.1, -0.35), 32)
        preview("/tmp/c2.png", (0, -0.01, 3.9), (0, 0, 0), 36, samples=32)
        return
    for o in low + [boulder] + shards:
        o.hide_render = True
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "blender" / "canyon.blend"))
    out, meshes = ROOT / "assets" / "canyon", []
    # Neighbouring tiles must be present while baking, or the seam would show in the light
    for d in (-1, 1):
        for o in static + path:
            c = D.objects.new(o.name + "_n", o.data)
            c.matrix_world = Matrix.Translation((0, d * TILE, 0)) @ o.matrix_world
            bpy.context.collection.objects.link(c)
    for group, name, size, smp in ((static, "gorge", 4096, 40), (path, "path", 2048, 56)):
        o = join(group, name)
        unwrap(o, 0.0015)
        meshes.append(mesh_json(o, bake(o, out / f"{name}.jpg", size, smp, 6)))
    for x in bpy.context.collection.objects:
        x.hide_render = x.type == "MESH"
    pad = add("shade", sheet("shade", 6, 6, 1, 1, lambda x, y: (x, y, -0.001)), plain("Ground", (0.4, 0.33, 0.27), 0.9))
    for group, name in ((low, "hurdle"), ([boulder], "boulder"), (shards, "crystal")):
        for o in group:
            o.hide_render = False
        o = join(group, name)
        z = min(v.co.z for v in o.data.vertices)
        pad.location.z = z - 0.002
        unwrap(o, 0.006)
        meshes.append(mesh_json(o, bake(o, out / f"{name}.jpg", 768, 64, 6)))
        o.hide_render = True
    save_world("canyon", meshes, {"name": "Canyon run", "size": [W, 2.0], "tile": TILE, "lane": LANE, "depth": DEEP})


main()

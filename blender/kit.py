"""Modelling, material and light-baking helpers for the Floorlight worlds. Runs in Blender 5 (or `pip install bpy`)."""
import math
import pathlib
import sys
import random

import bpy
import bmesh
import numpy as np
from mathutils import Matrix, Vector, noise

ROOT = pathlib.Path(__file__).resolve().parent.parent
D = bpy.data


def reset(seed=7):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(seed)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "CPU"
    s.cycles.use_adaptive_sampling = True
    s.view_settings.view_transform = "Standard"
    return s


def sky(color=(0.55, 0.7, 0.9), strength=0.8, sun=4.0, elevation=50, azimuth=40, warm=(1, 0.9, 0.76), size=2.0):
    w = D.worlds.new("Sky")
    bpy.context.scene.world = w
    w.use_nodes = True
    n = w.node_tree.nodes
    bg = n.get("Background") or n.new("ShaderNodeBackground")
    out = n.get("World Output") or n.new("ShaderNodeOutputWorld")
    w.node_tree.links.new(bg.outputs[0], out.inputs[0])
    bg.inputs[0].default_value = (*color, 1)
    bg.inputs[1].default_value = strength
    if sun:
        l = D.lights.new("Sun", "SUN")
        l.energy, l.color, l.angle = sun, warm, math.radians(size)
        o = D.objects.new("Sun", l)
        o.rotation_euler = (math.radians(90 - elevation), 0, math.radians(azimuth))
        bpy.context.collection.objects.link(o)


def area_light(name, loc, target, size, power, color=(1, 1, 1), size_y=None):
    l = D.lights.new(name, "AREA")
    l.energy, l.color, l.size = power, color, size
    if size_y:
        l.shape, l.size_y = "RECTANGLE", size_y
    o = D.objects.new(name, l)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)
    return o


# ------------------------------------------------------------------ materials
class Mat:
    """A principled material built from layered noise."""

    def __init__(self, name, rough=0.7, metal=0.0, spec=0.4):
        self.m = D.materials.new(name)
        self.m.use_nodes = True
        self.t = self.m.node_tree
        self.b = next(x for x in self.t.nodes if x.type == "BSDF_PRINCIPLED")
        self.b.inputs["Roughness"].default_value = rough
        self.b.inputs["Metallic"].default_value = metal
        self.b.inputs["Specular IOR Level"].default_value = spec
        self.pos = self.n("ShaderNodeNewGeometry").outputs["Position"]
        self.normal = None

    def n(self, kind, **kw):
        x = self.t.nodes.new(kind)
        for k, v in kw.items():
            setattr(x, k, v)
        return x

    def link(self, a, b):
        self.t.links.new(a, b)

    def noise(self, scale, detail=6, rough=0.6, stretch=(1, 1, 1), distort=0.0, offset=0.0):
        mp = self.n("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = stretch
        mp.inputs["Location"].default_value = (offset, offset * 1.7, -offset)
        self.link(self.pos, mp.inputs["Vector"])
        x = self.n("ShaderNodeTexNoise")
        x.inputs["Scale"].default_value = scale
        x.inputs["Detail"].default_value = detail
        x.inputs["Roughness"].default_value = rough
        x.inputs["Distortion"].default_value = distort
        self.link(mp.outputs[0], x.inputs["Vector"])
        return x.outputs[0]

    def voronoi(self, scale, feature="F1"):
        x = self.n("ShaderNodeTexVoronoi", feature=feature)
        x.inputs["Scale"].default_value = scale
        self.link(self.pos, x.inputs["Vector"])
        return x.outputs[0]

    def ramp(self, fac, stops):
        r = self.n("ShaderNodeValToRGB")
        e = r.color_ramp.elements
        while len(e) < len(stops):
            e.new(0.5)
        for el, (p, c) in zip(e, stops):
            el.position, el.color = p, (*c, 1)
        self.link(fac, r.inputs[0])
        return r.outputs[0]

    def mix(self, a, b, fac, mode="MIX"):
        x = self.n("ShaderNodeMix", data_type="RGBA", blend_type=mode)
        ins = [i for i in x.inputs if i.enabled]
        for i, v in zip(ins, (fac, a, b)):
            if isinstance(v, (int, float)):
                i.default_value = v
            elif isinstance(v, tuple):
                i.default_value = (*v, 1)
            else:
                self.link(v, i)
        return next(o for o in x.outputs if o.enabled)

    def color(self, c):
        i = self.b.inputs["Base Color"]
        if isinstance(c, tuple):
            i.default_value = (*c, 1)
        else:
            self.link(c, i)
        return self

    def rough(self, fac, lo, hi):
        r = self.n("ShaderNodeMapRange")
        r.inputs["To Min"].default_value, r.inputs["To Max"].default_value = lo, hi
        self.link(fac, r.inputs[0])
        self.link(r.outputs[0], self.b.inputs["Roughness"])
        return self

    def bump(self, height, strength=0.4, dist=0.02):
        x = self.n("ShaderNodeBump")
        x.inputs["Strength"].default_value, x.inputs["Distance"].default_value = strength, dist
        self.link(height, x.inputs["Height"])
        if self.normal:
            self.link(self.normal, x.inputs["Normal"])
        self.normal = x.outputs[0]
        self.link(self.normal, self.b.inputs["Normal"])
        return self

    def up(self, lo=0.4, hi=0.8):
        """0 on steep faces, 1 on faces pointing up: for moss, dust and snow."""
        s = self.n("ShaderNodeSeparateXYZ")
        self.link(self.n("ShaderNodeNewGeometry").outputs["Normal"], s.inputs[0])
        r = self.n("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        r.inputs["From Min"].default_value, r.inputs["From Max"].default_value = lo, hi
        self.link(s.outputs["Z"], r.inputs[0])
        return r.outputs[0]

    def mul(self, a, b):
        x = self.n("ShaderNodeMath", operation="MULTIPLY")
        for i, v in enumerate((a, b)):
            if isinstance(v, (int, float)):
                x.inputs[i].default_value = v
            else:
                self.link(v, x.inputs[i])
        return x.outputs[0]

    def glow(self, color, strength):
        self.b.inputs["Emission Color"].default_value = (*color, 1)
        self.b.inputs["Emission Strength"].default_value = strength
        return self


def stone(name, dark, light, moss=None, scale=1.0, warm=None, moss_at=0.42):
    m = Mat(name, 0.85, spec=0.25)
    big, fine = m.noise(3.2 * scale, 8, 0.62), m.noise(26 * scale, 6, 0.7, offset=3)
    c = m.ramp(big, [(0.3, dark), (0.72, light)])
    if warm:
        c = m.mix(c, warm, m.ramp(m.noise(1.7 * scale, 4, offset=9), [(0.5, (0, 0, 0)), (0.72, (0.6, 0.6, 0.6))]))
    c = m.mix(c, m.ramp(fine, [(0.3, (0.45, 0.45, 0.45)), (0.7, (1, 1, 1))]), 0.75, "MULTIPLY")
    if moss:
        g = m.ramp(m.noise(60, 4, offset=5), [(0.3, tuple(x * 0.45 for x in moss)), (0.75, moss)])
        patch = m.ramp(m.noise(4.5 * scale, 5, offset=12), [(moss_at, (0, 0, 0)), (moss_at + 0.18, (1, 1, 1))])
        c = m.mix(c, g, m.mul(patch, m.up(0.35, 0.85)))
    m.color(c).bump(big, 0.5, 0.05).bump(fine, 0.35, 0.012)
    return m.m


def wood(name, dark, light, axis=0, scale=1.0, rough=0.55):
    m = Mat(name, rough)
    st = [22, 22, 22]
    st[axis] = 1.1
    grain = m.noise(1.6 * scale, 9, 0.68, tuple(st), 0.6)
    tone = m.noise(1.1 * scale, 2, offset=4)
    c = m.mix(m.ramp(grain, [(0.32, dark), (0.68, light)]), m.ramp(tone, [(0.35, (0.7, 0.7, 0.7)), (0.65, (1, 1, 1))]), 1.0, "MULTIPLY")
    m.color(c).bump(grain, 0.22, 0.004)
    return m.m


def plain(name, color, rough=0.5, metal=0.0, spec=0.5, coat=0.0):
    m = Mat(name, rough, metal, spec).color(color)
    m.b.inputs["Coat Weight"].default_value = coat
    m.b.inputs["Coat Roughness"].default_value = 0.08
    return m.m


# ------------------------------------------------------------------ geometry
def add(name, me, mat=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True):
    o = D.objects.new(name, me)
    o.location, o.rotation_euler = loc, rot
    o.scale = scale if hasattr(scale, "__len__") else (scale,) * 3
    bpy.context.collection.objects.link(o)
    if mat:
        if not me.materials:
            me.materials.append(mat)
    if smooth:
        me.shade_smooth()
    return o


def from_bm(name, bm, recalc=True):
    me = D.meshes.new(name)
    if recalc:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return me


def rock(name, seed=0, sub=4, rough=0.35, flat=0.0, scale=(1, 1, 1)):
    """A weathered boulder: layered ridged noise with a few flat fracture faces."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    off = Vector([rnd.uniform(-50, 50) for _ in range(3)])
    cuts = [(Vector([rnd.gauss(0, 1) for _ in range(3)]).normalized(), rnd.uniform(0.62, 0.9)) for _ in range(9)]
    for v in bm.verts:
        d = v.co.normalized()
        r = 1 + rough * noise.fractal(d * 1.1 + off, 0.9, 2.1, 4)
        p = d * r
        for nrm, k in cuts:
            e = p.dot(nrm) - k
            if e > 0:
                p -= nrm * e * 0.88
        p += d * rough * 0.16 * (1 - abs(noise.noise(d * 5 + off)) * 2) + d * rough * 0.09 * noise.fractal(d * 11 + off, 0.9, 2, 3)
        if flat and p.z > flat:
            p.z = flat + (p.z - flat) * 0.08
        v.co = Vector((p.x * scale[0], p.y * scale[1], p.z * scale[2]))
    return from_bm(name, bm)


def lathe(name, profile, seg=48, square=None, caps=True):
    """Turns (radius, height) points around Z. `square` gives n-sided forms."""
    bm = bmesh.new()
    n = square or seg
    rings = [[bm.verts.new((r * math.cos(2 * math.pi * i / n + (math.pi / n if square else 0)), r * math.sin(2 * math.pi * i / n + (math.pi / n if square else 0)), z)) for i in range(n)] for r, z in profile]
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i]))
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return from_bm(name, bm)


def rbox(name, size, bevel=0.01, seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    b = min(bevel, min(size) * 0.49)
    bmesh.ops.bevel(bm, geom=bm.edges[:], offset=b, segments=seg, profile=0.5, affect="EDGES", clamp_overlap=True)
    return from_bm(name, bm)


def sheet(name, w, h, nx, ny, fn):
    """A grid surface with positions from fn(x, y) -> (x, y, z)."""
    bm = bmesh.new()
    V = [[bm.verts.new(fn((i / nx - 0.5) * w, (j / ny - 0.5) * h)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx):
            bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]))
    me = D.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return me


def blade(name, length=0.3, width=0.012, bend=0.5, seg=7):
    bm = bmesh.new()
    prev = None
    for i in range(seg + 1):
        t = i / seg
        w = width * (1 - t ** 1.6) * (0.75 + 0.5 * math.sin(math.pi * min(1, t * 1.3)))
        a = bend * t * t
        p = Vector((0, length * t * math.sin(a), length * t * math.cos(a)))
        row = [bm.verts.new(p + Vector((-w, 0, 0))), bm.verts.new(p + Vector((0, 0.18 * w, 0))), bm.verts.new(p + Vector((w, 0, 0)))]
        if prev:
            for k in range(2):
                bm.faces.new((prev[k], prev[k + 1], row[k + 1], row[k]))
        prev = row
    return from_bm(name, bm)


def scatter(name, meshes, spots, mat=None, group=None):
    out = []
    for i, (p, rz, s, tilt) in enumerate(spots):
        o = add(f"{name}_{i}", random.choice(meshes), mat, p, (tilt[0], tilt[1], rz), s)
        out.append(o)
    return out


# ------------------------------------------------------------------ joining, baking, exporting
def join(objs, name):
    for o in bpy.context.selected_objects:
        o.select_set(False)
    dep = bpy.context.evaluated_depsgraph_get()
    fresh = []
    for o in objs:
        me = D.meshes.new_from_object(o.evaluated_get(dep))
        if not me.materials and o.data.materials:
            for m in o.data.materials:
                me.materials.append(m)
        n = D.objects.new(o.name + "_j", me)
        n.matrix_world = o.matrix_world.copy()
        bpy.context.collection.objects.link(n)
        n.select_set(True)
        fresh.append(n)
    for o in objs:
        D.objects.remove(o)
    bpy.context.view_layer.objects.active = fresh[0]
    if len(fresh) > 1:
        bpy.ops.object.join()
    r = bpy.context.view_layer.objects.active
    r.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    r.select_set(False)
    return r


def unwrap(o, margin=0.003, angle=66):
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    while o.data.uv_layers:
        o.data.uv_layers.remove(o.data.uv_layers[0])
    o.data.uv_layers.new(name="Bake")
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(angle), island_margin=margin, area_weight=0.6, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    o.select_set(False)


def bake(o, file, size=2048, samples=64, margin=8, emit_scale=1.0):
    """Bakes full lighting, without view-dependent shine, into one texture."""
    import cv2

    if "--reuse" in sys.argv and pathlib.Path(file).exists():
        return pathlib.Path(file).name
    s = bpy.context.scene
    img = D.images.new(o.name + "_bake", size, size, float_buffer=True)
    for m in o.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage")
        n.image = img
        n.name = "BAKE"
        m.node_tree.nodes.active = n
        for q in m.node_tree.nodes:
            q.select = q == n
    for x in bpy.context.selected_objects:
        x.select_set(False)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    s.cycles.samples = samples
    b = s.render.bake
    b.use_pass_direct = b.use_pass_indirect = b.use_pass_diffuse = b.use_pass_emit = b.use_pass_transmission = True
    b.use_pass_glossy = False
    b.margin = margin
    bpy.ops.object.bake(type="COMBINED")
    a = np.empty(size * size * 4, np.float32)
    img.pixels.foreach_get(a)
    a = a.reshape(size, size, 4)[::-1, :, 2::-1] * emit_scale
    # Filmic shoulder, then sRGB, then a light edge-keeping denoise.
    a = np.maximum(a, 0)
    a = np.where(a > 0.7, 0.7 + 0.3 * (1 - np.exp(-(a - 0.7) / 0.3)), a)
    a = np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(np.maximum(a, 1e-8), 1 / 2.4) - 0.055)
    a = cv2.bilateralFilter(a.astype(np.float32), 5, 0.06, 1.6)
    file = pathlib.Path(file)
    file.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(file), (np.clip(a, 0, 1) * 255).astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 88])
    for m in o.data.materials:
        for q in [q for q in m.node_tree.nodes if q.name.startswith("BAKE")]:
            m.node_tree.nodes.remove(q)
    D.images.remove(img)
    o.select_set(False)
    return file.name


def mesh_json(o, tex=None, precision=16383, **extra):
    """Compact JSON mesh: quantised positions, normals and texture coordinates, shared vertices merged."""
    me = o.data
    me.calc_loop_triangles()
    nl = len(me.loops)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    vi = np.empty(nl, np.int32)
    me.loops.foreach_get("vertex_index", vi)
    nr = np.empty(nl * 3, np.float32)
    me.corner_normals.foreach_get("vector", nr)
    nr = nr.reshape(-1, 3)
    uv = np.zeros((nl, 2), np.float32)
    if me.uv_layers:
        u = np.empty(nl * 2, np.float32)
        me.uv_layers[0].data.foreach_get("uv", u)
        uv = u.reshape(-1, 2)
    tri = np.empty(len(me.loop_triangles) * 3, np.int32)
    me.loop_triangles.foreach_get("loops", tri)
    lo, hi = co.min(0), co.max(0)
    span = np.maximum(hi - lo, 1e-6)
    q = np.hstack([np.round((co[vi] - lo) / span * precision), np.round(nr * 127), np.round(uv * precision)]).astype(np.int32)
    un, inv = np.unique(q, axis=0, return_inverse=True)
    inv = inv.reshape(-1)
    # Blender is Z-up; the app keeps the same axes: x right, y away, z up from the floor.
    return {"name": o.name, "tex": tex, "min": [round(float(x), 5) for x in lo], "size": [round(float(x), 5) for x in span], "q": precision,
            "p": un[:, :3].ravel().tolist(), "n": un[:, 3:6].ravel().tolist(), "uv": un[:, 6:].ravel().tolist(), "i": inv[tri].tolist(), **extra}


def save_world(name, meshes, info):
    import json

    f = ROOT / "assets" / name / "model.json"
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(json.dumps({"info": info, "meshes": meshes}, separators=(",", ":")))
    print(name, "model", round(f.stat().st_size / 1e6, 2), "MB", sum(len(m["i"]) // 3 for m in meshes), "triangles")


def preview(path, eye, target, lens=30, w=1100, h=620, samples=48):
    s = bpy.context.scene
    c = D.cameras.new("Cam")
    c.lens = lens
    o = D.objects.new("Cam", c)
    o.location = eye
    o.rotation_euler = (Vector(target) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)
    s.camera = o
    s.render.resolution_x, s.render.resolution_y = w, h
    s.cycles.samples = samples
    s.cycles.use_denoising = True
    s.render.filepath = str(path)
    bpy.ops.render.render(write_still=True)

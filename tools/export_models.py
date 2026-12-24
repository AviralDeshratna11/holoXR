"""Exports the finished worlds, with their light baked in, for Unity and other tools.

    python tools/export_models.py        needs `pip install bpy`, or run it with Blender itself

Writes models/<world>.fbx and .glb with the textures beside them.
"""
import json
import pathlib
import shutil

import bpy
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "unity"
for world in ("garden", "canyon", "room"):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    src, dst = ROOT / "assets" / world, OUT / world
    dst.mkdir(parents=True, exist_ok=True)
    for m in json.loads((src / "model.json").read_text())["meshes"]:
        q = m["q"]
        me = bpy.data.meshes.new(m["name"])
        p = np.array(m["min"]) + np.array(m["p"], float).reshape(-1, 3) / q * np.array(m["size"])
        tri = np.array(m["i"]).reshape(-1, 3)
        me.from_pydata(p.tolist(), [], tri.tolist())
        uv = np.array(m["uv"], float).reshape(-1, 2) / q
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv[tri.ravel()].ravel())
        me.normals_split_custom_set_from_vertices((np.array(m["n"], float).reshape(-1, 3) / 127).tolist())
        mat = bpy.data.materials.new(m["name"])
        mat.use_nodes = True
        t = mat.node_tree
        b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
        img = t.nodes.new("ShaderNodeTexImage")
        shutil.copy(src / m["tex"], dst / m["tex"])
        img.image = bpy.data.images.load(str(dst / m["tex"]))
        t.links.new(img.outputs[0], b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.8
        me.materials.append(mat)
        o = bpy.data.objects.new(m["name"], me)
        o.location = m.get("at", (0, 0, 0))
        bpy.context.collection.objects.link(o)
    bpy.ops.export_scene.gltf(filepath=str(dst / f"{world}.glb"), export_format="GLB", export_image_format="AUTO")
    bpy.ops.export_scene.fbx(filepath=str(dst / f"{world}.fbx"), path_mode="RELATIVE", axis_forward="-Z", axis_up="Y", apply_scale_options="FBX_SCALE_UNITS", mesh_smooth_type="FACE")
    print(world, *(f"{f.name} {f.stat().st_size / 1e6:.1f} MB" for f in dst.glob(f"{world}.*")))

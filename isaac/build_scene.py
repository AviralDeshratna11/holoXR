"""Builds the Isaac Sim scene from the Blender-made room: floor, furniture, projector unit, person.

    pip install usd-core numpy OpenEXR
    python isaac/build_scene.py          writes isaac/projection_room.usdc (one is already included)

Metres, Z up. The play area is 3.2 x 2.0 m, centred on the origin; the unit stands at +Y.
"""
import json
import os
import pathlib
import subprocess

import numpy as np
from pxr import Gf, Sdf, Usd, UsdGeom, UsdLux, UsdPhysics, UsdShade, Vt

HERE = pathlib.Path(__file__).resolve().parent
ROOM = HERE.parent / "assets" / "room"


def material(stage, name, color=(0.5, 0.5, 0.5), rough=0.7, texture=None, tint=1.0):
    m = UsdShade.Material.Define(stage, f"/World/Looks/{name}")
    s = UsdShade.Shader.Define(stage, f"/World/Looks/{name}/Surface")
    s.CreateIdAttr("UsdPreviewSurface")
    diffuse = s.CreateInput("diffuseColor", Sdf.ValueTypeNames.Color3f)
    diffuse.Set(Gf.Vec3f(*color))
    s.CreateInput("roughness", Sdf.ValueTypeNames.Float).Set(rough)
    if texture:
        uv = UsdShade.Shader.Define(stage, f"/World/Looks/{name}/Uv")
        uv.CreateIdAttr("UsdPrimvarReader_float2")
        uv.CreateInput("varname", Sdf.ValueTypeNames.String).Set("st")
        t = UsdShade.Shader.Define(stage, f"/World/Looks/{name}/Picture")
        t.CreateIdAttr("UsdUVTexture")
        t.CreateInput("file", Sdf.ValueTypeNames.Asset).Set(texture)
        t.CreateInput("sourceColorSpace", Sdf.ValueTypeNames.Token).Set("sRGB")
        t.CreateInput("scale", Sdf.ValueTypeNames.Float4).Set(Gf.Vec4f(tint, tint, tint, 1))
        t.CreateInput("st", Sdf.ValueTypeNames.Float2).ConnectToSource(uv.ConnectableAPI(), "result")
        uv.CreateOutput("result", Sdf.ValueTypeNames.Float2)
        diffuse.ConnectToSource(t.CreateOutput("rgb", Sdf.ValueTypeNames.Float3))
    m.CreateSurfaceOutput().ConnectToSource(s.ConnectableAPI(), "surface")
    return m


def mesh(stage, path, points, faces, mat, uv=None, solid=False):
    g = UsdGeom.Mesh.Define(stage, path)
    g.CreatePointsAttr(Vt.Vec3fArray.FromNumpy(np.asarray(points, np.float32)))
    g.CreateFaceVertexIndicesAttr(Vt.IntArray.FromNumpy(np.asarray(faces, np.int32)))
    g.CreateFaceVertexCountsAttr(Vt.IntArray(len(faces) // 3, 3))
    g.CreateSubdivisionSchemeAttr("none")
    g.CreateDoubleSidedAttr(True)
    g.CreateExtentAttr([Gf.Vec3f(*map(float, points.min(0))), Gf.Vec3f(*map(float, points.max(0)))])
    if uv is not None:
        UsdGeom.PrimvarsAPI(g).CreatePrimvar("st", Sdf.ValueTypeNames.TexCoord2fArray, UsdGeom.Tokens.vertex).Set(Vt.Vec2fArray.FromNumpy(np.asarray(uv, np.float32)))
    UsdShade.MaterialBindingAPI.Apply(g.GetPrim()).Bind(mat)
    if solid:
        UsdPhysics.CollisionAPI.Apply(g.GetPrim())
    return g


def projector_lens(path, across=92.0, aspect=1.6, size=1024):
    """The lens table for an RTX projector light: for every direction, which picture point leaves that way.

    Directions are octahedral with the light's -Z axis in the middle; R and G hold the picture position 0..1.
    """
    import OpenEXR

    a = (np.arange(size) + 0.5) / size * 2 - 1
    x, y = np.meshgrid(a, a)
    z = 1 - np.abs(x) - np.abs(y)
    front = z > 1e-6
    k = 0.5 / np.tan(np.radians(across / 2))
    zs = np.where(front, z, 1)
    r = np.where(front, x / zs * k + 0.5, 0).astype(np.float32)
    g = np.where(front, y / zs * k * aspect + 0.5, 0).astype(np.float32)
    OpenEXR.File({"compression": OpenEXR.ZIP_COMPRESSION, "type": OpenEXR.scanlineimage}, {"R": r, "G": g}).write(str(path))


def main():
    model = json.loads((ROOM / "model.json").read_text())
    info = model["info"]
    out = HERE / "projection_room.usdc"
    out.unlink(missing_ok=True)
    stage = Usd.Stage.CreateNew(str(out))
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.z)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    stage.SetTimeCodesPerSecond(60)
    stage.SetDefaultPrim(UsdGeom.Xform.Define(stage, "/World").GetPrim())
    UsdPhysics.Scene.Define(stage, "/World/PhysicsScene")
    UsdGeom.Scope.Define(stage, "/World/Looks")
    # Room, floor and unit, with Blender's soft light kept in the colours
    for m in model["meshes"]:
        q = m["q"]
        p = np.array(m["min"]) + np.array(m["p"]).reshape(-1, 3) / q * np.array(m["size"])
        tex = os.path.relpath(ROOM / m["tex"], HERE).replace(os.sep, "/")
        look = material(stage, m["name"].title(), rough={"floor": 0.55, "unit": 0.45}.get(m["name"], 0.85), texture=tex, tint={"floor": 2.2}.get(m["name"], 1.6))
        mesh(stage, f"/World/{m['name'].title()}", p, m["i"], look, np.array(m["uv"]).reshape(-1, 2) / q, solid=m["name"] == "floor")
    # The person: the studio page moves this surface while the simulation runs
    data = HERE / "person.bin"
    subprocess.run(["node", str(HERE.parent / "tools" / "export_person.mjs"), str(data)], check=True)
    raw = data.read_bytes()
    data.unlink()
    n, t = np.frombuffer(raw, "<u4", 2)
    pts = np.frombuffer(raw, "<f4", n * 3, 8).reshape(-1, 3)
    mesh(stage, "/World/Person", pts, np.frombuffer(raw, "<u4", t * 3, 8 + n * 12), material(stage, "Person", (0.42, 0.3, 0.25), 0.8))
    # The unit's fixed points
    lens = UsdGeom.Xform.Define(stage, "/World/ProjectorMount")
    eye, at = Gf.Vec3d(*info["lens"]), Gf.Vec3d(0, 0.18, 0)
    lens.AddTransformOp().Set(Gf.Matrix4d().SetLookAt(eye, at, Gf.Vec3d(0, 0, 1)).GetInverse())
    # ZED model: looks along its own +X with Z up. Turn it to face the player and tilt it down.
    zed = UsdGeom.Xform.Define(stage, "/World/ZedMount")
    zed.AddTranslateOp().Set(Gf.Vec3d(*info["zed"]))
    zed.AddRotateXYZOp().Set(Gf.Vec3f(0, info["zedTilt"], -90))
    projector_lens(HERE / "projector_lens.exr")
    # Evening light
    dome = UsdLux.DomeLight.Define(stage, "/World/Evening")
    dome.CreateIntensityAttr(90)
    dome.CreateColorAttr(Gf.Vec3f(0.75, 0.85, 1.0))
    lamp = UsdLux.SphereLight.Define(stage, "/World/Lamp")
    lamp.CreateRadiusAttr(0.09)
    lamp.CreateIntensityAttr(2600)
    lamp.CreateColorAttr(Gf.Vec3f(1.0, 0.68, 0.4))
    UsdGeom.Xformable(lamp).AddTranslateOp().Set(Gf.Vec3d(2.56, 2.66, 1.2))
    view = UsdGeom.Camera.Define(stage, "/World/View")
    view.CreateFocalLengthAttr(18)
    view.CreateClippingRangeAttr(Gf.Vec2f(0.05, 100))
    view.AddTransformOp().Set(Gf.Matrix4d().SetLookAt(Gf.Vec3d(1.9, -2.5, 1.9), Gf.Vec3d(0, 0.3, 0.35), Gf.Vec3d(0, 0, 1)).GetInverse())
    stage.GetRootLayer().Save()
    print(f"Wrote {out.name}: {out.stat().st_size / 1e6:.1f} MB")


main()

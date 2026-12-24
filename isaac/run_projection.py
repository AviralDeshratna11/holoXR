"""Runs the whole installation in Isaac Sim: the projector throws the studio's picture on the
floor, a person walks on it, and a simulated ZED 2i watches through the real ZED SDK.

Use Isaac Sim's own Python, from the Isaac Sim folder (python.bat on Windows):
    ./python.sh /path/to/studio/isaac/run_projection.py --zed-exts /path/to/zed-isaac-sim/exts

Then start bridge/zed_bridge.py --stream 127.0.0.1:30000, open the studio page, and under Set up
choose "ZED 2i, or Isaac Sim". The person can be walked with the arrow keys on the studio page.
"""
import argparse
import io
import pathlib
import struct
import sys
import threading
import time

HERE = pathlib.Path(__file__).resolve().parent
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--zed-exts", required=True, help="the exts folder of your zed-isaac-sim clone")
ap.add_argument("--port", type=int, default=30000, help="ZED stream port; must be even")
ap.add_argument("--bridge", default="ws://127.0.0.1:8765")
ap.add_argument("--resolution", default="HD720", choices=["HD1080", "HD720", "VGA"])
ap.add_argument("--light", type=float, default=150000, help="projector brightness")
ap.add_argument("--headless", action="store_true")
args = ap.parse_args()
exts = pathlib.Path(args.zed_exts).resolve()
if not (exts / "sl.sensor.camera").is_dir():
    sys.exit(f"{exts} does not contain sl.sensor.camera. Clone and build stereolabs/zed-isaac-sim first.")
if args.port % 2:
    sys.exit("--port must be an even number")

import numpy as np  # noqa: E402  (before SimulationApp, as Stereolabs' own examples do)
from isaacsim import SimulationApp  # noqa: E402

app = SimulationApp({"headless": args.headless, "width": 1600, "height": 900})

import carb.settings  # noqa: E402
import omni.graph.core as og  # noqa: E402
import omni.kit.app  # noqa: E402
import omni.timeline  # noqa: E402
import omni.ui as ui  # noqa: E402
import omni.usd  # noqa: E402
from isaacsim.core.utils.stage import is_stage_loading, open_stage  # noqa: E402
from PIL import Image  # noqa: E402
from pxr import Sdf, UsdGeom, UsdLux, Vt  # noqa: E402

try:
    from websockets.sync.client import connect  # noqa: E402
except ImportError:
    app.close()
    sys.exit("Isaac Sim's Python needs one more package: ./python.sh -m pip install websockets")

CAMERA, MAGIC, PERSON = "/World/ZedMount/ZED_2i", 0x3144455A, 3


class Link:
    """Keeps the newest projector picture and person from the studio page."""

    def __init__(self):
        self.picture = self.person = None
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while True:
            try:
                with connect(args.bridge, max_size=2**23, compression=None) as ws:
                    ws.send('{"role": "isaac"}')
                    print("Connected to the bridge")
                    for m in ws:
                        if isinstance(m, str):
                            continue
                        if m[:2] == b"\xff\xd8":
                            self.picture = m
                        elif len(m) > 40 and struct.unpack_from("<II", m) == (MAGIC, PERSON):
                            self.person = np.frombuffer(m, "<f4", offset=40).reshape(-1, 3)
            except Exception:
                time.sleep(1.5)  # the bridge is not up yet


def setup():
    carb.settings.get_settings().set("/rtx/post/aa/op", 4)  # DLAA: DLSS washes out projected pictures
    manager = omni.kit.app.get_app().get_extension_manager()
    manager.add_path(str(exts))
    manager.set_extension_enabled_immediate("sl.sensor.camera", True)
    for _ in range(20):
        app.update()
    from sl.sensor.camera.utils import get_camera_usd_path, select_lens_variant

    open_stage(str(HERE / "projection_room.usdc"))
    while is_stage_loading():
        app.update()
    stage = omni.usd.get_context().get_stage()
    model = get_camera_usd_path("ZED_2i")
    if not model:
        raise RuntimeError("This version of the ZED extension has no ZED 2i. Update zed-isaac-sim.")
    UsdGeom.Xform.Define(stage, CAMERA).GetPrim().GetReferences().AddReference(model.replace("\\", "/"))
    select_lens_variant(stage, CAMERA, "ZED_2i")  # wide, 2.1 mm
    # The projector: a rectangular light that throws a live picture
    provider = ui.DynamicTextureProvider("floorlight")
    provider.set_bytes_data([0, 0, 0, 255] * 16, [4, 4])
    light = UsdLux.RectLight.Define(stage, "/World/ProjectorMount/Projector")
    light.CreateWidthAttr(0.008)
    light.CreateHeightAttr(0.005)
    light.CreateIntensityAttr(args.light)
    light.CreateNormalizeAttr(False)
    light.CreateTextureFileAttr(Sdf.AssetPath("dynamic://floorlight"))
    light.GetPrim().CreateAttribute("isProjector", Sdf.ValueTypeNames.Bool).Set(True)
    light.GetPrim().CreateAttribute("visibleInPrimaryRay", Sdf.ValueTypeNames.Bool).Set(False)
    UsdLux.ShapingAPI.Apply(light.GetPrim())
    # The lens table sets the throw (92 degrees across, 16:10). NVIDIA's pages use both names for it.
    lens = Sdf.AssetPath((HERE / "projector_lens.exr").as_posix())
    for name in ("projector:directionTexture:file", "projection:directionTexture:file"):
        light.GetPrim().CreateAttribute(name, Sdf.ValueTypeNames.Asset).Set(lens)
    for _ in range(10):
        app.update()
    try:
        from omni.kit.viewport.utility import get_active_viewport

        get_active_viewport().camera_path = "/World/View"
    except Exception:
        pass  # headless
    keys = og.Controller.Keys
    og.Controller.edit(
        {"graph_path": "/World/ZedGraph", "evaluator_name": "execution"},
        {
            keys.CREATE_NODES: [("Tick", "omni.graph.action.OnPlaybackTick"), ("ZED", "sl.sensor.camera.ZED_Camera")],
            keys.SET_VALUES: [
                ("ZED.inputs:cameraModel", "ZED_2i"),
                ("ZED.inputs:lensType", "Wide"),
                ("ZED.inputs:resolution", args.resolution),
                ("ZED.inputs:fps", 30),
                ("ZED.inputs:streamingPort", args.port),
            ],
            keys.CONNECT: [("Tick.outputs:tick", "ZED.inputs:execIn")],
        },
    )
    stage.GetPrimAtPath("/World/ZedGraph/ZED").GetRelationship("inputs:cameraPrim").SetTargets([Sdf.Path(CAMERA)])
    return stage, provider


def main():
    stage, provider = setup()
    link, body = Link(), UsdGeom.Mesh(stage.GetPrimAtPath("/World/Person"))
    omni.timeline.get_timeline_interface().play()
    print(f"Streaming a simulated ZED 2i on port {args.port}.")
    print(f"Next, in another terminal: python bridge/zed_bridge.py --stream 127.0.0.1:{args.port}")
    while app.is_running():
        picture, link.picture = link.picture, None
        if picture:
            image = np.asarray(Image.open(io.BytesIO(picture)).convert("RGBA"))
            h, w = image.shape[:2]
            if hasattr(provider, "set_data_array"):
                provider.set_data_array(image, [w, h])
            else:
                provider.set_bytes_data(image.ravel().tolist(), [w, h])
        person, link.person = link.person, None
        if person is not None and len(person) == len(body.GetPointsAttr().Get()):
            body.GetPointsAttr().Set(Vt.Vec3fArray.FromNumpy(np.ascontiguousarray(person)))
            body.GetExtentAttr().Set(Vt.Vec3fArray.FromNumpy(np.stack([person.min(0), person.max(0)])))
        app.update()


try:
    main()
finally:
    app.close()

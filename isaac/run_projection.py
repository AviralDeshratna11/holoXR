"""Runs the whole installation in Isaac Sim: the projector throws the studio's picture on the
floor, a person walks on it, and a simulated ZED 2i watches through the real ZED SDK.

Use Isaac Sim's own Python, from the Isaac Sim folder (python.bat on Windows):
    ./python.sh /path/to/studio/isaac/run_projection.py --zed-exts /path/to/zed-isaac-sim/exts

On a headless GPU server (see cloud/README.md):
    ./python.sh .../run_projection.py --headless --livestream --capture /runs/frames --zed-exts ...

Then start bridge/zed_bridge.py --stream 127.0.0.1:30000, open the studio page, and under Set up
choose "ZED 2i, or Isaac Sim". Without --zed-exts the projector and person still run (no camera):
pair it with `zed_bridge.py --stand-in` to check the picture and the frame rate first.
"""
import argparse
import io
import pathlib
import signal
import struct
import sys
import threading
import time

HERE = pathlib.Path(__file__).resolve().parent
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--zed-exts", help="the exts folder of your zed-isaac-sim clone; leave out to run without the camera")
ap.add_argument("--port", type=int, default=30000, help="ZED stream port; must be even")
ap.add_argument("--bridge", default="ws://127.0.0.1:8765")
ap.add_argument("--resolution", default="HD720", choices=["HD1080", "HD720", "VGA"])
ap.add_argument("--light", type=float, default=150000, help="projector brightness")
ap.add_argument("--headless", action="store_true")
ap.add_argument("--livestream", action="store_true", help="stream the viewport over WebRTC (Isaac Sim WebRTC Streaming Client)")
ap.add_argument("--renderer", default="RaytracedLighting", choices=["RaytracedLighting", "PathTracing"])
ap.add_argument("--fps", type=float, default=60, help="cap on the main loop rate; the ZED runs at 30")
ap.add_argument("--capture", help="folder to save a viewport picture into every --capture-every seconds")
ap.add_argument("--capture-every", type=float, default=10)
ap.add_argument("--minutes", type=float, default=0, help="stop after this long; 0 runs until closed")
ap.add_argument("--stats-every", type=float, default=10, help="seconds between performance lines")
args = ap.parse_args()
exts = pathlib.Path(args.zed_exts).resolve() if args.zed_exts else None
if exts and not (exts / "sl.sensor.camera").is_dir():
    sys.exit(f"{exts} does not contain sl.sensor.camera. Clone and build stereolabs/zed-isaac-sim first.")
if args.port % 2:
    sys.exit("--port must be an even number")

import numpy as np  # noqa: E402  (before SimulationApp, as Stereolabs' own examples do)
from isaacsim import SimulationApp  # noqa: E402

app = SimulationApp({"headless": args.headless, "width": 1600, "height": 900, "renderer": args.renderer})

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
stop = threading.Event()
signal.signal(signal.SIGTERM, lambda *_: stop.set())  # docker stop, systemd, Ctrl+C in a container


class Link:
    """Keeps the newest projector picture and person from the studio page.

    Pictures are decoded here, off the render loop, so a big JPEG never stalls a frame."""

    def __init__(self):
        self.picture = self.person = None
        self.pictures = self.people = 0
        self.connected = False
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        while not stop.is_set():
            try:
                with connect(args.bridge, max_size=2**23, compression=None, open_timeout=5) as ws:
                    ws.send('{"role": "isaac"}')
                    self.connected = True
                    print("Connected to the bridge", flush=True)
                    for m in ws:
                        if stop.is_set():
                            break
                        if isinstance(m, str):
                            continue
                        if m[:2] == b"\xff\xd8":
                            self.picture = (np.ascontiguousarray(Image.open(io.BytesIO(m)).convert("RGBA")), time.monotonic())
                            self.pictures += 1
                        elif len(m) > 40 and struct.unpack_from("<II", m) == (MAGIC, PERSON):
                            self.person = np.frombuffer(m, "<f4", offset=40).reshape(-1, 3).copy()
                            self.people += 1
            except Exception as e:  # the bridge is not up yet, or went away
                if self.connected:
                    print(f"Bridge connection lost ({e.__class__.__name__}); retrying", flush=True)
                self.connected = False
                time.sleep(1.5)


def livestream():
    """WebRTC viewport stream. The extension name has moved between Isaac Sim releases; compare with
    standalone_examples/api/isaacsim.simulation_app/livestream.py in your install if this fails."""
    from isaacsim.core.utils.extensions import enable_extension

    app.set_setting("/app/window/drawMouse", True)
    for name in ("omni.kit.livestream.webrtc", "omni.services.streamclient.webrtc"):
        try:
            if enable_extension(name):
                print(f"Livestream on ({name}). Connect the Isaac Sim WebRTC Streaming Client to this machine.", flush=True)
                return
        except Exception as e:
            print(f"{name}: {e}", flush=True)
    print("Livestream could not start; use --capture to see frames instead.", flush=True)


def setup():
    s = carb.settings.get_settings()
    s.set("/rtx/post/aa/op", 4)  # DLAA: DLSS washes out projected pictures
    s.set("/app/runLoops/main/rateLimitEnabled", True)  # no hot loop: the GPU's spare time goes to the frame
    s.set("/app/runLoops/main/rateLimitFrequency", int(args.fps))
    if args.livestream:
        livestream()
    if exts:  # enabled before the stage opens, as in Stereolabs' examples
        manager = omni.kit.app.get_app().get_extension_manager()
        manager.add_path(str(exts))
        manager.set_extension_enabled_immediate("sl.sensor.camera", True)
        for _ in range(20):
            app.update()
    open_stage(str(HERE / "projection_room.usdc"))
    while is_stage_loading():
        app.update()
    stage = omni.usd.get_context().get_stage()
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
        pass  # headless without a viewport
    if exts:
        add_zed(stage)
    else:
        print("No --zed-exts: running the projector and person only, without the simulated camera.", flush=True)
    return stage, provider


def add_zed(stage):
    from sl.sensor.camera.utils import get_camera_usd_path, select_lens_variant

    model = get_camera_usd_path("ZED_2i")
    if not model:
        raise RuntimeError("This version of the ZED extension has no ZED 2i. Update zed-isaac-sim.")
    UsdGeom.Xform.Define(stage, CAMERA).GetPrim().GetReferences().AddReference(model.replace("\\", "/"))
    select_lens_variant(stage, CAMERA, "ZED_2i")  # wide, 2.1 mm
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


class Uploader:
    """Puts pictures into the projector's texture: the fast numpy path, or a slow fallback once warned."""

    def __init__(self, provider):
        self.p, self.fast = provider, hasattr(provider, "set_data_array")
        if not self.fast:
            print("This Isaac Sim has no DynamicTextureProvider.set_data_array; using a slower, half-size upload.", flush=True)

    def __call__(self, image):
        if self.fast:
            h, w = image.shape[:2]
            self.p.set_data_array(image, [w, h])
        else:
            small = np.ascontiguousarray(image[::2, ::2])
            h, w = small.shape[:2]
            self.p.set_bytes_data(small.ravel().tolist(), [w, h])


def capture(n):
    try:
        from omni.kit.viewport.utility import capture_viewport_to_file, get_active_viewport

        out = pathlib.Path(args.capture)
        out.mkdir(parents=True, exist_ok=True)
        capture_viewport_to_file(get_active_viewport(), str(out / f"frame_{n:05d}.png"))
    except Exception as e:
        print(f"Capture failed: {e}", flush=True)


def main():
    stage, provider = setup()
    link, body, upload = Link(), UsdGeom.Mesh(stage.GetPrimAtPath("/World/Person")), Uploader(provider)
    points = body.GetPointsAttr()
    count = len(points.Get())
    omni.timeline.get_timeline_interface().play()
    if exts:
        print(f"Streaming a simulated ZED 2i on port {args.port}.", flush=True)
        print(f"Next, in another terminal: python bridge/zed_bridge.py --stream 127.0.0.1:{args.port}", flush=True)
    start = last_stats = last_capture = time.monotonic()
    frames = shown = moved = shots = 0
    age = []
    while app.is_running() and not stop.is_set():
        now = time.monotonic()
        picture, link.picture = link.picture, None
        if picture is not None:
            upload(picture[0])
            age.append(now - picture[1])
            shown += 1
        person, link.person = link.person, None
        if person is not None and len(person) == count:
            points.Set(Vt.Vec3fArray.FromNumpy(person))
            body.GetExtentAttr().Set(Vt.Vec3fArray.FromNumpy(np.stack([person.min(0), person.max(0)])))
            moved += 1
        app.update()
        frames += 1
        if args.capture and now - last_capture >= args.capture_every:
            last_capture = now
            capture(shots)
            shots += 1
        if now - last_stats >= args.stats_every:
            span = now - last_stats
            lag = f", picture age {1000 * np.mean(age):.0f} ms" if age else ""
            print(f"[{now - start:6.0f} s] {frames / span:5.1f} fps, {shown / span:4.1f} pictures/s, {moved / span:4.1f} person updates/s{lag}, bridge {'up' if link.connected else 'down'}", flush=True)
            frames = shown = moved = 0
            age.clear()
            last_stats = now
        if args.minutes and now - start > args.minutes * 60:
            print("Time is up.", flush=True)
            break


try:
    main()
finally:
    stop.set()
    app.close()

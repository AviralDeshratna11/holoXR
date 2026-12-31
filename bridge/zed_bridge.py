"""Connects the ZED camera to Floorlight Studio.

    python bridge/zed_bridge.py                            a ZED 2i on USB
    python bridge/zed_bridge.py --stream 127.0.0.1:30000   the simulated ZED 2i in Isaac Sim
    python bridge/zed_bridge.py --stand-in                 no camera: a small stand-in, to test the whole loop

It sends depth pictures and body tracking to the studio page over ws://localhost:8765, and passes
the projector picture and the moving person from the page to Isaac Sim. Nothing leaves this PC.

Needs `pip install websockets numpy` (and `opencv-python` for --stand-in). For a camera, install the
ZED SDK and its own Python API from stereolabs.com; "pyzed" on PyPI is a different package.
"""
import argparse
import asyncio
import json
import math
import struct
import threading
import time

import numpy as np
import websockets

MAGIC, DEPTH, GREY, PERSON = 0x3144455A, 1, 2, 3
ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument("--stream", help="address:port of a ZED stream, such as the one from Isaac Sim")
ap.add_argument("--stand-in", action="store_true")
ap.add_argument("--no-bodies", action="store_true", help="skip body tracking, for slower graphics cards")
ap.add_argument("--depth-mode", default="NEURAL", choices=["NEURAL", "NEURAL_PLUS", "NEURAL_LIGHT", "ULTRA"])
ap.add_argument("--port", type=int, default=8765)
ap.add_argument("--depth-size", default="640x360", help="depth picture sent to the page; 320x180 for a slow link such as an SSH tunnel")
ap.add_argument("--stats-every", type=float, default=0, help="print frame rates every this many seconds; 0 for never")
args = ap.parse_args()
DW, DH = (int(v) for v in args.depth_size.lower().split("x"))
sent = {"depth": 0, "pictures": 0, "people": 0}

studios, watchers, loop, running, snap = set(), set(), None, True, threading.Event()
last_picture, last_person, problem, waiting = None, None, None, {}


def packet(kind, w, h, f, cx, cy, data):
    return struct.pack("<IIIIffffd", MAGIC, kind, w, h, f, cx, cy, 0.0, time.monotonic() * 1000) + data


def send(data):
    if studios and loop:
        loop.call_soon_threadsafe(lambda: websockets.broadcast(studios, data))


def send_depth(data):
    """Only to pages that have dealt with the last picture, so a slow PC never falls behind."""
    sent["depth"] += 1

    def go():
        ready = [ws for ws in studios if waiting.get(ws, 0) < 2]
        for ws in ready:
            waiting[ws] = waiting.get(ws, 0) + 1
        websockets.broadcast(ready, data)

    if studios and loop:
        loop.call_soon_threadsafe(go)


def fail(text):
    global problem
    problem = text
    print(text)
    send(json.dumps({"error": text}))


def camera():
    try:
        import pyzed.sl as sl
    except ImportError:
        return fail("The ZED SDK's Python API is not installed.")
    init = sl.InitParameters(coordinate_units=sl.UNIT.METER, coordinate_system=sl.COORDINATE_SYSTEM.IMAGE)
    init.depth_mode = getattr(sl.DEPTH_MODE, args.depth_mode)
    init.depth_minimum_distance = 0.4
    init.depth_maximum_distance = 8
    if args.stream:
        ip, port = args.stream.rsplit(":", 1)
        init.set_from_stream(ip, int(port))
    else:
        init.camera_resolution = sl.RESOLUTION.HD720
        init.camera_fps = 60
    zed = sl.Camera()
    if (e := zed.open(init)) > sl.ERROR_CODE.SUCCESS:
        return fail(f"The ZED did not open: {e}")
    size = sl.Resolution(DW, DH)
    cam = zed.get_camera_information(size).camera_configuration.calibration_parameters.left_cam
    bodies = None
    if not args.no_bodies:
        still = sl.PositionalTrackingParameters()
        still.set_as_static = True  # the camera is fixed to the projector unit
        zed.enable_positional_tracking(still)
        p = sl.BodyTrackingParameters()
        p.enable_tracking, p.enable_body_fitting = True, False
        p.body_format, p.detection_model = sl.BODY_FORMAT.BODY_38, sl.BODY_TRACKING_MODEL.HUMAN_BODY_FAST
        if (e := zed.enable_body_tracking(p)) > sl.ERROR_CODE.SUCCESS:
            print(f"Body tracking is off: {e}. Touch detection works without it.")
        else:
            bodies = sl.Bodies()
            eyes = [sl.BODY_38_PARTS.LEFT_EYE.value, sl.BODY_38_PARTS.RIGHT_EYE.value]
    depth, grey, run = sl.Mat(), sl.Mat(), sl.BodyTrackingRuntimeParameters()
    print("Camera running")
    while running:
        if zed.grab() > sl.ERROR_CODE.SUCCESS:
            time.sleep(0.002)
            continue
        zed.retrieve_measure(depth, sl.MEASURE.DEPTH, sl.MEM.CPU, size)
        if bodies is not None:
            zed.retrieve_bodies(bodies, run)
            found = []
            for b in bodies.body_list:
                pts = [b.keypoint[i] for i in eyes if not np.isnan(b.keypoint[i]).any()]
                if pts:
                    found.append({"id": int(b.id), "eye": [round(float(v), 4) for v in np.mean(pts, axis=0)]})
            send(json.dumps({"bodies": found}))
        d = depth.get_data()
        mm = np.where(np.isfinite(d), np.clip(d * 1000, 0, 65535), 0).astype("<u2")
        send_depth(packet(DEPTH, mm.shape[1], mm.shape[0], cam.fx, cam.cx, cam.cy, mm.tobytes()))
        if snap.is_set():
            snap.clear()
            zed.retrieve_image(grey, sl.VIEW.LEFT_GRAY, sl.MEM.CPU, size)
            g = np.ascontiguousarray(grey.get_data()).reshape(size.height, size.width)
            send(packet(GREY, size.width, size.height, cam.fx, cam.cx, cam.cy, g.tobytes()))
    zed.close()


class StandIn:
    """A camera, a projector and a floor made of arithmetic, for testing without any device."""

    W, H, F, HEIGHT, TILT, BACK = 640, 360, 264.9, 1.7, math.radians(28), 1.8

    def __init__(self):
        c, s = math.cos(self.TILT), math.sin(self.TILT)
        self.axes = np.array([[-1, 0, 0], [0, s, -c], [0, -c, -s]], np.float32)  # picture x, y and depth, in the floor frame
        u, v = np.meshgrid(np.arange(self.W) + 0.5 - self.W / 2, np.arange(self.H) + 0.5 - self.H / 2)
        k = -s - c * v / self.F
        with np.errstate(divide="ignore"):
            z = np.where(k < -1e-3, -self.HEIGHT / k, 0)
        self.floor = np.where((z > 0) & (z < 9), z, 0).astype(np.float32)
        self.rng = np.random.default_rng(1)

    def pixels(self, p):
        q = (np.asarray(p, np.float32) - [0, self.BACK, self.HEIGHT]) @ self.axes.T
        return q[:, 0] * self.F / q[:, 2] + self.W / 2, q[:, 1] * self.F / q[:, 2] + self.H / 2, q[:, 2]

    def depth(self):
        """The floor and the person, with the same depth error as the studio's simulated ZED (src/depthcam.js):
        smooth disparity error 0.2 px plus 0.12 px per pixel, so touch detection sees what it would on the camera."""
        import cv2

        z = self.floor.copy()
        if last_person is not None:
            u, v, d = self.pixels(last_person)
            order = np.argsort(-d)  # far first, so nearer points overwrite them
            u, v, d = u[order], v[order], d[order]
            r = int(np.clip(np.ceil(0.012 * self.F / max(0.5, float(np.median(d)))), 1, 3))  # about the body mesh's point spacing
            ui, vi = np.rint(u).astype(int), np.rint(v).astype(int)
            for i in range(-r, r + 1):
                for j in range(-r, r + 1):
                    ok = (ui + i >= 0) & (ui + i < self.W) & (vi + j >= 0) & (vi + j < self.H) & (d > 0.3)
                    a, b = vi[ok] + j, ui[ok] + i
                    z[a, b] = np.where(z[a, b] > 0, np.minimum(z[a, b], d[ok]), d[ok])
        block = self.rng.normal(0, 1, (self.H // 4 + 2, self.W // 4 + 2)).astype(np.float32)
        soft = cv2.resize(block, (self.W + 8, self.H + 8), interpolation=cv2.INTER_LINEAR)[4 : 4 + self.H, 4 : 4 + self.W]
        err = 0.2 * soft + 0.12 * self.rng.normal(0, 1, (self.H, self.W)).astype(np.float32)
        fb = 529.8 * 0.12
        with np.errstate(divide="ignore", invalid="ignore"):
            z = np.where(z > 0, fb / (fb / z + err), 0)
        return np.clip(z * 1000, 0, 65535).astype("<u2")

    def grey(self):
        """What the camera sees when the projector throws the latest picture at a crooked angle."""
        import cv2

        out = np.full((self.H, self.W), 38, np.float32)
        if last_picture is not None:
            img = cv2.imdecode(np.frombuffer(last_picture, np.uint8), cv2.IMREAD_GRAYSCALE)
            h, w = img.shape
            light = [(2.2, -1.5, 0), (-2.35, -1.42, 0), (-1.82, 1.05, 0), (1.75, 1.12, 0)]  # floor points of the picture's corners
            u, v, _ = self.pixels(light)
            H = cv2.getPerspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]), np.float32(list(zip(u, v))))
            out += 0.55 * cv2.warpPerspective(img, H, (self.W, self.H), flags=cv2.INTER_AREA).astype(np.float32)
        return np.clip(out + self.rng.normal(0, 3, out.shape), 0, 255).astype(np.uint8)

    def run(self):
        while running:
            t = time.monotonic()
            send_depth(packet(DEPTH, self.W, self.H, self.F, self.W / 2, self.H / 2, self.depth().tobytes()))
            if snap.is_set():
                snap.clear()
                send(packet(GREY, self.W, self.H, self.F, self.W / 2, self.H / 2, self.grey().tobytes()))
            time.sleep(max(0.001, 1 / 30 - (time.monotonic() - t)))


def tell_studios():
    websockets.broadcast(studios, json.dumps({"watchers": len(watchers) + (1 if args.stand_in else 0)}))


async def client(ws):
    global last_picture, last_person
    role = None
    try:
        async for m in ws:
            if isinstance(m, str):
                j = json.loads(m)
                if "role" in j:
                    role = j["role"]
                    (watchers if role == "isaac" else studios).add(ws)
                    print("Isaac Sim connected" if role == "isaac" else "Studio page connected")
                    tell_studios()
                    if problem:
                        await ws.send(json.dumps({"error": problem}))
                if j.get("got"):
                    waiting[ws] = 0
                if j.get("snap"):
                    snap.set()
            elif role == "studio":
                if m[:2] == b"\xff\xd8":
                    last_picture = m
                    sent["pictures"] += 1
                elif len(m) > 40 and struct.unpack_from("<II", m) == (MAGIC, PERSON):
                    last_person = np.frombuffer(m, "<f4", offset=40).reshape(-1, 3)
                    sent["people"] += 1
                websockets.broadcast(watchers, m)
    except websockets.ConnectionClosed:
        pass
    finally:
        studios.discard(ws)
        waiting.pop(ws, None)
        watchers.discard(ws)
        tell_studios()


def local(origin):
    """Only pages from this PC may connect."""
    return origin is None or origin.split("//")[-1].split(":")[0] in ("localhost", "127.0.0.1")


async def guard(connection, request):
    if not local(request.headers.get("Origin")):
        return connection.respond(403, "Open the studio from this PC.\n")


async def stats():
    while args.stats_every > 0:
        before = dict(sent)
        await asyncio.sleep(args.stats_every)
        rate = {k: (sent[k] - before[k]) / args.stats_every for k in sent}
        print(f"depth {rate['depth']:.1f}/s to {len(studios)} page(s); from the page {rate['pictures']:.1f} pictures/s, {rate['people']:.1f} person/s; Isaac {'connected' if watchers else 'not connected'}", flush=True)


async def main():
    global loop
    loop = asyncio.get_running_loop()
    asyncio.get_running_loop().create_task(stats())
    threading.Thread(target=StandIn().run if args.stand_in else camera, daemon=True).start()
    async with websockets.serve(client, "127.0.0.1", args.port, max_size=2**23, process_request=guard, compression=None):
        print("Bridge ready. Choose \"ZED 2i, or Isaac Sim\" under Set up in the studio. Ctrl+C stops it.")
        await asyncio.Future()


try:
    asyncio.run(main())
except KeyboardInterrupt:
    running = False

# Running the simulation on a Nebius GPU

This runs the whole loop on one GPU server: Isaac Sim renders the room and the projector, a simulated ZED 2i films it through the real ZED SDK, the studio detects the feet, and the games react. A test runner plays a full therapy session with the demonstration patient. It then writes a report on how well the camera loop found the steps.

Nothing in this folder has been run on a Nebius machine yet. The stand-in test (step 3) has been run end to end on a Windows PC with an RTX 3050 Ti. The Isaac Sim part follows NVIDIA's and Stereolabs' documentation as of December 2026.

## 1. Pick the right GPU

Choose an **NVIDIA L40S** virtual machine (Nebius presets `gpu-l40s-a` or `gpu-l40s-d`, listed in `eu-north1`).

Do not use H100, H200, B200 or A100. They have no RT cores, and Isaac Sim's RTX renderer does not support them. They will not render the projector.

| Setting | Use |
|---|---|
| GPU | 1 × L40S (48 GB) |
| CPU and memory | 16 vCPU and 64 GB or more |
| Disk | 250 GB (the Isaac Sim image and its caches are large) |
| Image | Ubuntu 22.04 or 24.04 with NVIDIA drivers (Nebius AI Marketplace) |

Stop the VM when you are done; it bills by the hour.

## 2. Get the code onto the server

```bash
ssh <user>@<server-ip>
git clone https://github.com/AviralDeshratna11/holoXR.git && cd holoXR
```

## 3. First, the stand-in test (about 10 minutes)

This checks the studio, the bridge and the test runner on the server without Isaac Sim.

```bash
bash cloud/setup.sh
MODE=standin MINUTES=5 bash cloud/run.sh
```

When it finishes, `runs/<time>/report.json` holds the numbers. The first line of `log.txt` names the WebGL renderer. If it says SwiftShader or llvmpipe, the browser is drawing on the CPU and the numbers will be low. Rerun with `GL=vulkan`.

## 4. Isaac Sim with the simulated ZED 2i

You need two links from Stereolabs:

- **`ZED_SDK_URL`**: the ZED SDK installer (`.run`) for Ubuntu with CUDA 12, from <https://www.stereolabs.com/developers/release>. Pick the Ubuntu version of the Isaac Sim image (22.04 for Isaac Sim 6.x containers unless NVIDIA's page says otherwise).
- **`ZED_IMAGE`**: a `stereolabs/zed` Docker tag with the **same SDK version**, from <https://hub.docker.com/r/stereolabs/zed/tags>.

```bash
ZED_SDK_URL='https://download.stereolabs.com/zedsdk/…' ZED_IMAGE='stereolabs/zed:…' bash cloud/setup.sh
bash cloud/run.sh                     # 15-minute soak, livestream on
MODE=isaac-only bash cloud/run.sh     # Isaac renders, but depth comes from the stand-in: isolates rendering problems
```

Isaac Sim's first start compiles shaders and can take about 10 minutes. The caches in `~/docker/isaac-sim` make later starts quick.

`ISAAC_IMAGE` defaults to `nvcr.io/nvidia/isaac-sim:6.1.0`, the release the current ZED extension is built for. To try another, set `ISAAC_IMAGE=nvcr.io/nvidia/isaac-sim:<tag>` when running `setup.sh`.

### Watching it

- **Frames on disk:** `runs/<time>/isaac-frames/` gets a viewport picture every 30 seconds.
- **Live:** install the Isaac Sim WebRTC Streaming Client on your computer and connect it to the server's IP. Open ports 49100/tcp and 47998/udp to your own IP only, in the VM's security group. NVIDIA says the stream is for trusted networks.
- **Drive it yourself:** `SOAK=0 bash cloud/run.sh`, then on your computer run `ssh -L 8000:localhost:8000 -L 8765:localhost:8765 <user>@<server-ip>` and open <http://localhost:8000/?input=zed>. Depth pictures are about 14 MB/s at full size. On a home connection, use `SOAK=0 DEPTH=320x180 bash cloud/run.sh`.

## 5. Reading the report

`runs/<time>/report.json`:

| Field | Meaning | Aim for |
|---|---|---|
| `check.detectionRate` | Share of real steps the camera loop found (shuffles under 11 cm are left out, as the tracker ignores them) | 0.9 or more |
| `check.precision` | Share of detected steps that were real | 0.9 or more |
| `check.errorMeanCm` | How far a detected step was from the real foot | under 5 cm |
| `check.latencyMeanMs` | From the foot landing in the simulation to the game knowing | under 250 ms |
| `check.depthFps` | Depth pictures the studio processed each second | about 30 |
| `pageFps` | Studio frame rate | 60 or more |
| `session` | The therapy session report the demo patient produced | |

`isaac.log` prints a line every 10 seconds with the render rate, the pictures received from the studio, and their age. `fl-bridge.log` shows the depth rate.

For comparison, 3-minute stand-in runs on the development PC found 69–77% of steps, about 80% of detections were real, positions were 4–5 cm off, and latency was about 200 ms. `soak.mjs` exits with an error below 50% (`--min-detection` changes that), which means the loop is broken, not just noisy. The stand-in renders points, not surfaces, so the real ZED SDK path should do better. If it does worse, send `report.json`, `isaac.log` and a few frames.

## If something fails

- **`sl.sensor.camera` does not load in the container.** Stereolabs recommends building Isaac Sim from source for 5.0 and later. Follow <https://docs.stereolabs.com/docs/integrations/isaac-sim/get-started-with-isaac-sim> on the VM, then run `isaac/run_projection.py` with that build's `python.sh`.
- **The livestream does not start.** The extension's name has changed between releases. Compare `standalone_examples/api/isaacsim.simulation_app/livestream.py` in the image with `livestream()` in `isaac/run_projection.py`. Frames on disk work either way.
- **`DynamicTextureProvider.set_data_array` is missing.** The runner falls back to a slower half-size upload and says so in the log.

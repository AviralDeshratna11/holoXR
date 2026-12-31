# Floorlight Studio

Rehabilitation games thrown onto the floor by an ordinary projector. A ZED 2i depth camera, or any webcam, finds the patient's feet. The picture is drawn for the patient's own eyes, so a koi pond looks sunk into the floor and a river runs deep below the stepping stones. There is no headset, no glasses and nothing to wear.

The games train stepping, balance and walking. Difficulty follows the patient. The therapist gets a report for each session.

## The games

| Game | What it trains | What is measured |
|---|---|---|
| **Lotus reach** | Stepping in every direction from a stable stance, and quiet standing. A flower rises at a set distance; the patient steps onto it with one foot and comes back to the stone. Every fifth reach is a balance hold. | Reaction time, step accuracy and reach for each side; sway during holds |
| **Canyon trail** | Side-stepping and weight shift. Rocks come down three lanes as wide as the patient can comfortably step. A knock only slows the trail. Sets are 75 seconds, with a rest between. | Rocks passed for each side, speed reached |
| **River crossing** | Walking with placed steps. Stones cross a river, one per footfall, at the step length and width being worked on. Higher levels bring longer, narrower and uneven steps on a curving path. | Stones hit, time and walking speed for each crossing, step length, cadence and left/right symmetry |

In every game:

- **Difficulty:** the level rises after three successes in a row and falls after two misses. It settles where most repetitions succeed.
- **Weaker side:** targets favour the side the therapist marks as weaker.
- **Off by default:** jumping and stepping backwards stay off unless the therapist turns them on.

## Running a session

1. Press **Session**. Enter a patient code (not a name), the weaker side, a comfortable step length, the pace, the session length and the rest interval.
2. Press **Start session**, then pick the game. You can switch games during a session.
3. The clock counts only time someone is on the floor. It pauses when the patient steps off and calls rests on schedule. The patient sees "Rest" and "Step in to continue" on the floor.
4. At the end the report appears. Download it as JSON or CSV, or download every past session for that patient for a trend.

Sessions are kept in this browser's storage on this computer only. Nothing is sent anywhere. **Forget this patient** deletes their records.

The camera does not know which foot is which. Left and right are judged from where each foot lands relative to the body. Sway is the body centre as the camera sees it, not a force plate. Treat both as estimates.

## Start it

Double-click `Start Studio.bat` (it needs Python 3), or run `python serve.py`. The studio opens in your browser with a demonstration patient already playing.

- Click the floor to walk there. Arrow keys walk, Space jumps, C crouches.
- The four views show the patient's eyes, the room, the floor from above, and what the simulated ZED sees.
- Keys 1, 2 and 3 switch games. F switches the projector picture on and off.

## When the projector arrives

1. Connect it as a second screen, set Windows to "Extend", and drag the browser window onto it.
2. Press **Project full screen**.
3. Under **Set up**, choose who is playing:
   - **ZED 2i**: start with `Start with ZED.bat` instead. Then press **Line up with camera**. Twelve dots appear one at a time, and the studio works out where the floor, the projector and the camera are.
   - **This device's camera**: press **Line up by hand** first and drag the corners onto a 3.2 × 2 m taped rectangle. Then press **Line up with camera**.

Mounting used in the simulation: ZED 2i at 1.70 m, tilted 28° down, 0.8 m beyond the far edge of the play area. With this lens, a steeper tilt cuts off the player's head; a flatter one loses the near floor.

The depth illusion is exact for one tracked player. With two or more people the picture switches to a view from above, which is flatter but fair to everyone.

## Simulate it in Isaac Sim

**On a cloud GPU** (Nebius or similar): see [cloud/README.md](cloud/README.md). It needs an L40S; H100-class cards have no RT cores and cannot run Isaac Sim's renderer. One script runs Isaac Sim, the camera, the studio and a full test session, then writes a report.

**On your own PC**: you need an NVIDIA RTX card with 16 GB or more, Isaac Sim 6.x, [zed-isaac-sim](https://github.com/stereolabs/zed-isaac-sim) built for it, and the ZED SDK.

1. In the Isaac Sim folder: `python.bat -m pip install websockets`
2. `python.bat <this folder>\isaac\run_projection.py --zed-exts <zed-isaac-sim>\exts`
3. Double-click `Start with Isaac Sim.bat`.
4. In the studio, press **Set up**, then **Line up with camera**.

The simulated projector throws the studio's real output onto the simulated floor. The simulated ZED 2i films it and streams it to the ZED SDK. The studio reads that depth, finds the feet, and changes the picture. Swapping in the real camera changes only the start file.

While Isaac Sim (or the stand-in) runs, the bar at the bottom shows a live **sim check**. The studio knows where the virtual patient's feet really landed, and compares that with what the camera loop reported: the share of steps found, how far off, and how late.

`run_projection.py` options:

| Option | Effect |
|---|---|
| `--headless --livestream` | Run on a server with a WebRTC stream |
| `--capture DIR` | Save viewport pictures |
| `--minutes N` | Stop after N minutes |
| leave out `--zed-exts` | Run the projector and person without the camera |

`python bridge/zed_bridge.py --stand-in` runs the same loop without Isaac Sim or a camera. It needs `opencv-python`, and its depth error matches the simulated ZED.

## Testing

```bash
npm install
npm test                                  # touch detection, calibration, rehab logic, packed models
python serve.py --no-open &               # then, in another terminal:
node tools/smoke.mjs                      # every game loads and runs without errors
python bridge/zed_bridge.py --stand-in &  # then:
node tools/soak.mjs --minutes 5           # the whole camera loop, with a report in runs/
```

`tools/soak.mjs` and `tools/smoke.mjs` use Playwright's Chromium. Run `npx playwright install chromium` once, or pass `--channel chrome` to use an installed Chrome. GitHub Actions runs the unit tests and the smoke test on every push.

## What is in here

| Folder | Contents |
|---|---|
| `src/` | The studio. `touch.js` finds feet in depth pictures, `projection.js` draws for the player's eyes, `calibrate.js` lines everything up, `simcheck.js` scores the camera loop |
| `src/rehab/` | Patient profile, adaptive level, gait measures, sessions and reports, the therapist's panel |
| `src/worlds/` | One file per game. Copy one to start your own |
| `assets/` | Models as `model.json` (source) and `model.bin` (packed with meshoptimizer, a sixth of the size; `npm run pack` rebuilds it) |
| `blender/` | The scripts and `.blend` files the models come from |
| `unity/` | The same models as FBX, with light baked into the textures |
| `isaac/` | Scene, projector lens table and runner for Isaac Sim |
| `bridge/` | Connects the ZED SDK to the studio |
| `cloud/` | Setup and run scripts and container files for a GPU server |
| `tools/` | Model packing, smoke and soak tests |
| `tests/` | `npm test` (Node 20 or newer) |

A game needs:

- **Interface:** `update(dt, players, events)`, a Three.js `scene`, and a fragment shader for its final look.
- **Rehab hooks:** report each repetition with `this.rehab.trial({ task, ok, ... })`, and stop starting new tasks while `this.rehab.paused` is true.
- **Units:** metres; the floor is z = 0; the play area is 3.2 × 2 m.

## Before clinical use

This is research and development software. It is not a medical device and has not been clinically validated. Measurements are estimates from a camera. A qualified therapist should choose the settings and supervise every session. Keep the floor clear and stay within reach of the patient. If you plan to use it with patients or sell it, check what your country's medical device rules require first.

## Not yet tried on real hardware

Touch detection was measured on a simulated ZED 2i with its real lens and depth error. The Isaac Sim runner, the cloud scripts and the ZED SDK connection were written against the current Stereolabs and NVIDIA documentation, but have not run on an RTX server or a real camera. The whole loop has run with the bridge's stand-in camera.

Third-party licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

# Floorlight Studio

A 3D world thrown onto the floor by an ordinary projector. The picture is drawn for the player's own eyes, so the pond looks sunk into the floor and the canyon looks deep. No headset, no glasses, no camera view. Players step on it, and it reacts to where their feet land.

Two worlds are included: **Koi garden** and **Canyon run**.

## Start it

Double-click `Start Studio.bat` (it needs Python 3), or run `python serve.py`. The studio opens in your browser with a person already playing.

- Click the floor to walk there. Arrow keys walk, Space jumps, C crouches.
- The four views show the player's eyes, the room, the floor from above, and what the simulated ZED sees.
- 1 and 2 switch worlds. F switches the projector picture on and off.

## When the projector arrives

1. Connect it as a second screen, set Windows to "Extend", and drag the browser window onto it.
2. Press **Project full screen**.
3. Under **Set up**, choose who is playing:
   - **ZED 2i**: start with `Start with ZED.bat` instead. Then press **Line up with camera**. Twelve dots appear one at a time, and the studio works out where the floor, the projector and the camera are.
   - **This device's camera**: press **Line up by hand** first and drag the corners onto a 3.2 × 2 m taped rectangle. Then press **Line up with camera**.

Mounting used in the simulation: ZED 2i at 1.70 m, tilted 28° down, 0.8 m beyond the far edge of the play area. With this lens, a steeper tilt cuts off the player's head; a flatter one loses the near floor.

The depth illusion is exact for one tracked player. With two or more people the picture switches to a view from above, which is flatter but fair to everyone.

## Simulate it in Isaac Sim

You need an NVIDIA RTX graphics card, Isaac Sim 6, [zed-isaac-sim](https://github.com/stereolabs/zed-isaac-sim) built for it, and the ZED SDK 5.6 or newer.

1. In the Isaac Sim folder: `python.bat -m pip install websockets`
2. `python.bat <this folder>\isaac\run_projection.py --zed-exts <zed-isaac-sim>\exts`
3. Double-click `Start with Isaac Sim.bat`.
4. In the studio, press **Set up**, then **Line up with camera**.

The simulated projector throws the studio's real output onto the simulated floor. The simulated ZED 2i films it and streams to the ZED SDK. The studio reads that depth, finds the feet, and changes the picture. Swapping in the real camera changes nothing but the start file.

`python bridge/zed_bridge.py --stand-in` runs the same loop without Isaac Sim or a camera, for testing (it also needs `opencv-python`).

## What is in here

| Folder | Contents |
|---|---|
| `src/` | The studio. `touch.js` finds feet in depth pictures, `projection.js` draws for the player's eyes, `calibrate.js` lines everything up |
| `src/worlds/` | One file per world. Copy one to start your own |
| `blender/` | The scripts and `.blend` files the models come from |
| `unity/` | The same models as FBX, with light baked into the textures |
| `isaac/` | Scene, projector lens table and runner for Isaac Sim |
| `bridge/` | Connects the ZED SDK to the studio |
| `tests/` | `npm test` (Node 20 or newer) |

A world needs `update(dt, players, events)`, a Three.js `scene`, and a fragment shader for its final look. Units are metres; the floor is z = 0; the play area is 3.2 × 2 m.

## Not yet tried on real hardware

Touch detection was measured on a simulated ZED 2i with its real lens and depth error. The Isaac Sim runner and the ZED SDK connection were written against the current Stereolabs and NVIDIA documentation, but have not been run on an RTX machine or a real camera.

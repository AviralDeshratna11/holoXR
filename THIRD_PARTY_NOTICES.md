# Third-party software

Included in `vendor/` and served with the studio:

| Library | Version | License | Use |
|---|---|---|---|
| [three.js](https://github.com/mrdoob/three.js) | r188 | MIT (`vendor/three-LICENSE.txt`) | Rendering |
| [MediaPipe Tasks Vision](https://github.com/google-ai-edge/mediapipe) | bundled | Apache-2.0 (`vendor/mediapipe/LICENSE.txt`) | Body tracking with an ordinary camera |
| [meshoptimizer](https://github.com/zeux/meshoptimizer) decoder | 1.3.0 | MIT (`vendor/meshoptimizer-LICENSE.md`) | Decoding the packed models (`assets/*/model.bin`) |
| [FastNoiseLite](https://github.com/Auburn/FastNoiseLite) | 1.1.1 | MIT (header of `vendor/FastNoiseLite.js`) | Riverbanks, riverbed and stones in River crossing |

Used by the tools but not shipped: the meshoptimizer encoder (`tools/pack.mjs`, `tools/simplify.mjs`) and Playwright (`tools/soak.mjs`, `tools/smoke.mjs`), both installed by `npm install`.

Needed on the machine but not included, under their own terms: NVIDIA Isaac Sim, the Stereolabs ZED SDK and the Stereolabs zed-isaac-sim extension. `models/pose_landmarker_lite.task` is Google's MediaPipe pose model, under Apache-2.0.

# Third-party notices

DotShield's own code is MIT licensed (see LICENSE). It builds on:

| Component | License | Notes |
|---|---|---|
| [Electron](https://www.electronjs.org/) | MIT | App runtime. Released builds also bundle Chromium (BSD-style, see `LICENSES.chromium.html` inside the app folder). |
| [@mediapipe/tasks-vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) | Apache-2.0 | Face landmarker runtime (WASM). |
| MediaPipe `face_landmarker.task` model | Apache-2.0 | Downloaded by `npm run fetch-model` from Google's model storage; not stored in this repository. |

## Inspiration

The idea of a webcam privacy screen that blacks out the display when you look away or someone is shoulder surfing
comes from [kv4u/safescreen](https://github.com/kv4u/safescreen) (Windows). DotShield is a separate implementation
written from scratch; no code from that project is used.

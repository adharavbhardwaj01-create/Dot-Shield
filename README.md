# DotShield

A privacy screen for Windows. It watches your webcam on-device and blacks out every display the moment you look away,
leave, or someone else looks at your screen. Nothing is saved, and the app blocks all network requests.

<p align="center">
  <img src="docs/popover.png" width="300" alt="Tray popover">
  <img src="docs/screen-sideeye.png" width="420" alt="Side eye detected screen">
</p>
<p align="center">
  <img src="docs/screen-hidden.png" width="360" alt="Screen hidden"> 
  <img src="docs/screen-fault.png" width="360" alt="Camera lost">
</p>

## Download
Grab the latest build from **[Releases](../../releases)**: the portable `.exe`, or the zip.
Windows may show a SmartScreen warning because the app is not code-signed: choose *More info, then Run anyway*.

## What it does
- **Looks away or leaves:** screen hidden instantly; looking back reveals it after a short confirmation.
- **Second viewer:** a "side eye detected" screen when another person is looking at the display.
- **Head pose plus eye gaze:** eyes can leave the screen while the head stays still; blinks are ignored.
- **Fast-turn early hide:** a quick head turn that will cross the limit hides before it gets there.
- **Lock after absence:** optionally lock Windows after 1, 3, 5 or 10 minutes with nobody in front of the camera.
- **Fails closed:** a stalled camera, detector error or crashed sensor all hide the screen. Exception: if the camera
  is denied, missing or in use, it does not shield (so you can't get stuck behind a black screen) and says why.
- **Escape hatch:** `Ctrl+Alt+Esc` pauses for 10 seconds, again to re-arm.
- **Shield messages toggle:** turn the explanatory text off for a minimal screen that tells an onlooker nothing.

## Efficiency
The engine switches between three modes: **active** 12 fps with detection every frame, **calm** 5 fps with detection
only when a tiny motion check sees movement (or every 0.5 s), and **away** 2 fps. The camera's own frame rate drops too,
the camera turns off on sleep and lock, and the popover window only exists while open.
Electron's baseline memory is higher than a native app; the savings are in CPU and camera duty cycle.

## Run from source
Needs Windows 10/11, a webcam and Node.js 20+.

    npm install
    npm run fetch-model     # one-time download of the MediaPipe face model
    npm start

If Electron does not download (some npm setups block install scripts), run `node node_modules/electron/install.js`.

Other commands: `npm run typecheck`, `npm test`, `npm run dist` (portable exe + zip in `release/`).

## How it works
    camera -> motion gate -> MediaPipe FaceLandmarker -> small Observation (angles, gaze, face count)
           -> Engine (pure TypeScript decision logic, unit-tested) -> black overlay windows

- `src/core`: decision engine and feature extraction. Pure functions, no I/O, covered by tests.
- `src/sensor`: hidden window that owns the camera and the model.
- `src/main`: tray, overlay windows, power events, IPC, hardening (no-network session, permission allow-list).
- `src/ui`: dot-matrix popover and the shield screens.

Camera frames never leave the sensor window's memory; the main process only receives a handful of numbers per frame.

## Tuning
Limits live in `SENS` in `src/core/types.ts` (head degrees, gaze units, frames to reveal). Gaze units are blendshape
scores, not degrees: open the popover and watch the live YAW / PITCH / GAZE readouts while glancing at your screen
corners, then set the gaze limit just above what you see.

## Known limits
- MediaPipe's detector is short-range: someone more than about 2 m away may not be seen.
- Windows Studio Effects (driver-level blur or auto-framing) can't be detected.
- Taskbar and Start menu coverage depends on Windows z-ordering; the overlay re-asserts topmost every second.
- A privacy convenience, not a security boundary: don't rely on it to protect secrets.

## Credits and license
MIT, see [LICENSE](LICENSE). Third-party components and the idea's origin are in [NOTICE.md](NOTICE.md).

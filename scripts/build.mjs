import * as esbuild from 'esbuild';
import { cp, mkdir, access } from 'node:fs/promises';

await mkdir('dist/models', { recursive: true });

const common = { bundle: true, minify: true, logLevel: 'info' };
await Promise.all([
  esbuild.build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', platform: 'node', target: 'node20', format: 'cjs', external: ['electron'] }),
  esbuild.build({ ...common, entryPoints: ['src/preload/preload.ts'], outfile: 'dist/preload.js', platform: 'node', target: 'node20', format: 'cjs', external: ['electron'] }),
  esbuild.build({ ...common, entryPoints: ['src/sensor/sensor.ts'], outfile: 'dist/sensor.js', platform: 'browser', target: 'es2022', format: 'iife' }),
  esbuild.build({ ...common, entryPoints: ['src/ui/ui.ts'], outfile: 'dist/ui.js', platform: 'browser', target: 'es2022', format: 'iife' }),
  esbuild.build({ ...common, entryPoints: ['src/ui/overlay.ts'], outfile: 'dist/overlay.js', platform: 'browser', target: 'es2022', format: 'iife' })
]);

await cp('src/sensor/sensor.html', 'dist/sensor.html');
await cp('src/ui/ui.html', 'dist/ui.html');
await cp('src/ui/ui.css', 'dist/ui.css');
await cp('src/ui/overlay.html', 'dist/overlay.html');
await cp('src/ui/scene.css', 'dist/scene.css');
await cp('node_modules/@mediapipe/tasks-vision/wasm', 'dist/wasm', { recursive: true });

try {
  await access('dist/models/face_landmarker.task');
} catch {
  console.warn('\n!! dist/models/face_landmarker.task is missing. Run:  npm run fetch-model\n');
}

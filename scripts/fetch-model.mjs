// Downloads Google's MediaPipe face_landmarker model once. The app itself never touches the network.
import { mkdir, writeFile } from 'node:fs/promises';

const URL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
await mkdir('dist/models', { recursive: true });
const res = await fetch(URL);
if (!res.ok) throw new Error(`download failed: ${res.status} ${res.statusText}`);
const buf = Buffer.from(await res.arrayBuffer());
if (buf.length < 1_000_000) throw new Error(`model looks truncated (${buf.length} bytes)`);
await writeFile('dist/models/face_landmarker.task', buf);
console.log(`saved dist/models/face_landmarker.task (${(buf.length / 1e6).toFixed(1)} MB)`);

// Copia el WASM de MediaPipe y descarga el modelo de pose a public/ para que la app funcione sin CDN.
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
const wasm = 'node_modules/@mediapipe/tasks-vision/wasm';
if (existsSync(wasm)) cpSync(wasm, 'public/mediapipe/wasm', { recursive: true });
const model = 'public/models/pose_landmarker_full.task';
if (!existsSync(model)) {
  mkdirSync('public/models', { recursive: true });
  const url = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task';
  const r = await fetch(url);
  if (!r.ok) throw new Error(`No se pudo descargar el modelo (${r.status}). Descárgalo a mano desde ${url}`);
  writeFileSync(model, Buffer.from(await r.arrayBuffer()));
  console.log('Modelo de pose descargado.');
}

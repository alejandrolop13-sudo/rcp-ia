import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision';
import type { Pt } from '../cpr/compressionAnalyzer';

/** Estimación de pose en el dispositivo (MediaPipe, GPU si está disponible). Modelo y WASM se sirven desde la propia app. */
export class PoseTracker {
  private lm: PoseLandmarker | null = null;
  private lastTs = -1;

  async init(): Promise<void> {
    // Versión de un solo archivo (STANDALONE): WASM y modelo se cargan de sus CDN oficiales
    const base = import.meta.env.BASE_URL;
    const standalone = import.meta.env.VITE_STANDALONE === '1';
    const wasmPath = standalone ? `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${__MEDIAPIPE_VERSION__}/wasm` : `${base}mediapipe/wasm`;
    const modelPath = standalone
      ? 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task'
      : `${base}models/pose_landmarker_full.task`;
    const fileset = await FilesetResolver.forVisionTasks(wasmPath);
    const opts = (delegate: 'GPU' | 'CPU') => ({
      baseOptions: { modelAssetPath: modelPath, delegate },
      runningMode: 'VIDEO' as const,
      numPoses: 1,
      minPoseDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5,
    });
    try {
      this.lm = await PoseLandmarker.createFromOptions(fileset, opts('GPU'));
    } catch {
      this.lm = await PoseLandmarker.createFromOptions(fileset, opts('CPU'));
    }
  }

  /** Devuelve los 33 puntos en píxeles del vídeo, o null si no hay persona. */
  detect(video: HTMLVideoElement, ts: number): Pt[] | null {
    if (!this.lm || video.readyState < 2) return null;
    const t = Math.max(ts, this.lastTs + 1);
    this.lastTs = t;
    const r = this.lm.detectForVideo(video, t);
    const pose = r.landmarks[0];
    if (!pose) return null;
    const w = video.videoWidth, h = video.videoHeight;
    return pose.map((p) => ({ x: p.x * w, y: p.y * h, v: p.visibility ?? 1 }));
  }

  close() {
    this.lm?.close();
    this.lm = null;
  }
}

/** Conexiones del esqueleto que se dibujan (tronco y brazos). */
export const DRAW_CONNECTIONS: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24],
];

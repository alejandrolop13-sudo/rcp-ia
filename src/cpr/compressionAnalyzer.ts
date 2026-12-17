import { ANALYZER, CPR_TARGETS } from '../config';

/** Punto de pose en píxeles. */
export interface Pt {
  x: number;
  y: number;
  v: number; // visibilidad 0..1
}

/** Índices de MediaPipe Pose (33 puntos). */
export const LM = {
  nose: 0,
  lShoulder: 11,
  rShoulder: 12,
  lElbow: 13,
  rElbow: 14,
  lWrist: 15,
  rWrist: 16,
  lHip: 23,
  rHip: 24,
} as const;

export interface CompressionEvent {
  t: number; // ms
  intervalMs: number | null;
  rateInst: number | null; // /min
  depthCm: number;
  handsOk: boolean | null;
  armsOk: boolean | null;
  shouldersOk: boolean | null;
  recoilOk: boolean | null;
}

export interface CprSnapshot {
  tracking: boolean; // brazos del reanimador visibles
  compressionCount: number;
  rate: number | null; // media móvil /min
  depthCm: number | null; // media móvil
  handsOk: boolean | null; // null = sin marcador de pecho
  handOffsetCm: number | null;
  armsOk: boolean | null;
  elbowAngle: number | null;
  shouldersOk: boolean | null;
  recoilOk: boolean | null;
  msSinceLastCompression: number | null;
  compressing: boolean; // hay compresiones recientes
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Ángulo en B (grados) formado por A-B-C. */
export function angleDeg(a: Pt, b: Pt, c: Pt): number {
  const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
  const cos = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) || 1);
  return (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
}

/**
 * Analiza la señal de compresiones a partir de la pose del reanimador.
 *
 * Método: el punto medio de las muñecas oscila verticalmente con cada compresión.
 * Se detectan los puntos bajos (máxima compresión) y altos (descompresión) con histéresis.
 * La profundidad se estima convirtiendo el recorrido en píxeles a cm usando la longitud
 * del antebrazo (codo-muñeca) como regla. Requiere la cámara en lateral, a la altura del suelo.
 */
export class CompressionAnalyzer {
  private forearmCm: number;
  private forearmPxHist: number[] = [];
  private smoothY: number | null = null;
  private dir: 'down' | 'up' = 'down';
  private extremeY = 0; // y extremo en la dirección actual
  private extremeT = 0;
  private lastTopY: number | null = null;
  private topHist: number[] = [];
  private lastBottomT: number | null = null;
  private events: CompressionEvent[] = [];
  private lastPosture: { handsOk: boolean | null; handOffsetCm: number | null; armsOk: boolean | null; elbowAngle: number | null; shouldersOk: boolean | null } =
    { handsOk: null, handOffsetCm: null, armsOk: null, elbowAngle: null, shouldersOk: null };
  private lastRecoilOk: boolean | null = null;
  private tracking = false;
  private lastT = 0;
  private ampPxHist: number[] = [];
  /** Centro del pecho marcado por el usuario, en píxeles. */
  chestMarker: { x: number; y: number } | null = null;
  /**
   * Escala de calibración con el maniquí (px por cm), medida en el mismo plano que el recorrido del pecho.
   * Si es null se usa el antebrazo del reanimador como regla.
   */
  pxPerCm: number | null = null;
  onCompression?: (e: CompressionEvent) => void;

  constructor(forearmCm = ANALYZER.defaultForearmCm) {
    this.forearmCm = forearmCm;
  }

  get compressions(): readonly CompressionEvent[] {
    return this.events;
  }

  /** px por cm efectivos: calibración del maniquí o, en su defecto, antebrazo. */
  scale(): number | null {
    if (this.pxPerCm) return this.pxPerCm;
    const fa = this.forearmPx();
    return fa ? fa / this.forearmCm : null;
  }

  get scaleSource(): 'manikin' | 'forearm' {
    return this.pxPerCm ? 'manikin' : 'forearm';
  }

  forearmPx(): number | null {
    const m = median(this.forearmPxHist);
    return Number.isFinite(m) ? m : null;
  }

  /** Procesa un fotograma. `pts` son los 33 puntos en píxeles, o null si no hay persona. */
  update(t: number, pts: Pt[] | null): void {
    this.lastT = t;
    if (!pts) {
      this.tracking = false;
      return;
    }
    const ok = (i: number) => pts[i] && pts[i].v >= ANALYZER.minVisibility;
    const lSide = ok(LM.lShoulder) && ok(LM.lElbow) && ok(LM.lWrist);
    const rSide = ok(LM.rShoulder) && ok(LM.rElbow) && ok(LM.rWrist);
    if (!lSide && !rSide) {
      this.tracking = false;
      return;
    }
    this.tracking = true;

    // Antebrazo como regla (lado más visible)
    const side = lSide && rSide ? (pts[LM.lWrist].v >= pts[LM.rWrist].v ? 'l' : 'r') : lSide ? 'l' : 'r';
    const S = side === 'l' ? pts[LM.lShoulder] : pts[LM.rShoulder];
    const E = side === 'l' ? pts[LM.lElbow] : pts[LM.rElbow];
    const W = side === 'l' ? pts[LM.lWrist] : pts[LM.rWrist];
    const fa = dist(E, W);
    if (fa > 5) {
      this.forearmPxHist.push(fa);
      if (this.forearmPxHist.length > 90) this.forearmPxHist.shift();
    }
    const faPx = this.forearmPx() ?? fa;

    // Postura
    const wrists = lSide && rSide ? mid(pts[LM.lWrist], pts[LM.rWrist]) : W;
    const shoulders = lSide && rSide ? mid(pts[LM.lShoulder], pts[LM.rShoulder]) : S;
    const elbowAngle = angleDeg(S, E, W);
    const armsOk = elbowAngle >= ANALYZER.minElbowAngle;
    const shoulderOffset = Math.abs(shoulders.x - wrists.x) / faPx;
    const shouldersOk = shoulderOffset <= ANALYZER.maxShoulderOffset;
    let handsOk: boolean | null = null;
    let handOffsetCm: number | null = null;
    if (this.chestMarker) {
      const off = dist(wrists, this.chestMarker) / faPx;
      handsOk = off <= ANALYZER.maxHandOffset;
      handOffsetCm = dist(wrists, this.chestMarker) / (this.scale() ?? faPx / this.forearmCm);
    }
    this.lastPosture = { handsOk, handOffsetCm, armsOk, elbowAngle, shouldersOk };

    // Señal vertical suavizada (y crece hacia abajo en la imagen)
    const y = wrists.y;
    this.smoothY = this.smoothY == null ? y : this.smoothY * 0.4 + y * 0.6;
    const sy = this.smoothY;
    const h = Math.max(2, ANALYZER.hysteresis * faPx);

    if (this.dir === 'down') {
      if (sy > this.extremeY) {
        this.extremeY = sy;
        this.extremeT = t;
      } else if (sy < this.extremeY - h) {
        // Punto bajo confirmado = una compresión
        this.registerBottom(this.extremeT, this.extremeY, faPx);
        this.dir = 'up';
        this.extremeY = sy;
        this.extremeT = t;
      }
    } else {
      if (sy < this.extremeY) {
        this.extremeY = sy;
        this.extremeT = t;
      } else if (sy > this.extremeY + h) {
        this.registerTop(this.extremeY);
        this.dir = 'down';
        this.extremeY = sy;
        this.extremeT = t;
      }
    }
  }

  private registerTop(y: number) {
    this.lastTopY = y;
    this.topHist.push(y);
    if (this.topHist.length > 10) this.topHist.shift();
    const amp = median(this.ampPxHist.slice(-ANALYZER.window));
    if (this.topHist.length >= 4 && Number.isFinite(amp)) {
      // Línea base = posición más alta habitual (y menor)
      const baseline = Math.min(...this.topHist.slice(0, -1).sort((a, b) => a - b).slice(0, 3));
      this.lastRecoilOk = y <= baseline + ANALYZER.recoilTolerance * amp;
    }
  }

  private registerBottom(t: number, y: number, faPx: number) {
    if (this.lastTopY == null) {
      // Primera bajada: aún no hay referencia superior
      this.lastBottomT = t;
      this.lastTopY = null;
      return;
    }
    const ampPx = y - this.lastTopY;
    if (ampPx < 2 * Math.max(2, ANALYZER.hysteresis * faPx)) return; // ruido
    const intervalMs = this.lastBottomT != null ? t - this.lastBottomT : null;
    if (intervalMs != null && intervalMs < ANALYZER.minIntervalMs) return;
    // Un intervalo > 2 s es una pausa: no cuenta para la frecuencia
    const validInterval = intervalMs != null && intervalMs <= CPR_TARGETS.pauseMs ? intervalMs : null;
    const ev: CompressionEvent = {
      t,
      intervalMs: validInterval,
      rateInst: validInterval ? 60000 / validInterval : null,
      depthCm: ampPx / (this.pxPerCm ?? faPx / this.forearmCm),
      handsOk: this.lastPosture.handsOk,
      armsOk: this.lastPosture.armsOk,
      shouldersOk: this.lastPosture.shouldersOk,
      recoilOk: this.lastRecoilOk,
    };
    this.lastBottomT = t;
    this.ampPxHist.push(ampPx);
    if (this.ampPxHist.length > 20) this.ampPxHist.shift();
    this.events.push(ev);
    this.onCompression?.(ev);
  }

  snapshot(now = this.lastT): CprSnapshot {
    const recent = this.events.slice(-ANALYZER.window);
    const intervals = recent.map((e) => e.intervalMs).filter((x): x is number => x != null);
    const since = this.lastBottomT != null ? now - this.lastBottomT : null;
    const compressing = since != null && since < CPR_TARGETS.pauseMs;
    return {
      tracking: this.tracking,
      compressionCount: this.events.length,
      rate: compressing && intervals.length >= 2 ? 60000 / median(intervals) : null,
      depthCm: compressing && recent.length >= 2 ? median(recent.map((e) => e.depthCm)) : null,
      ...this.lastPosture,
      recoilOk: compressing ? this.lastRecoilOk : null,
      msSinceLastCompression: since,
      compressing,
    };
  }
}

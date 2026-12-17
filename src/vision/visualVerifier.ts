import { VERIFIER } from '../config';
import type { Observation, Phase } from '../cpr/blsEngine';

/**
 * Verificador visual: envía fotogramas al servidor, que pregunta a Claude (modelo con visión)
 * si el reanimador está haciendo la valoración (estimular hombros, frente-mentón, ver-oír-sentir).
 * Solo se usa en las fases de valoración. Si el servidor no está disponible se desactiva.
 */
export class VisualVerifier {
  available: boolean | null = null; // null = sin comprobar
  private busy = false;
  private lastCall = 0;
  private frames: string[] = [];
  private canvas = document.createElement('canvas');
  lastNote = '';

  async checkAvailable(): Promise<boolean> {
    try {
      const r = await fetch('/api/health');
      const j = await r.json();
      this.available = Boolean(r.ok && j.verifier);
    } catch {
      this.available = false;
    }
    return this.available;
  }

  /** Captura un fotograma reducido en JPEG (base64 sin prefijo). */
  private grab(video: HTMLVideoElement): string | null {
    if (!video.videoWidth) return null;
    const w = VERIFIER.frameWidth;
    const h = Math.round((video.videoHeight / video.videoWidth) * w);
    this.canvas.width = w;
    this.canvas.height = h;
    this.canvas.getContext('2d')!.drawImage(video, 0, 0, w, h);
    return this.canvas.toDataURL('image/jpeg', 0.7).split(',')[1];
  }

  /** Llamar en cada fotograma; consulta como mucho cada `VERIFIER.intervalMs`. */
  async maybeCheck(video: HTMLVideoElement, phase: Phase, now: number): Promise<Observation | null> {
    if (!this.available || (phase !== 'responsiveness' && phase !== 'airway_breathing')) return null;
    // Se guardan fotogramas intermedios para dar contexto de movimiento
    if (now - this.lastCall > VERIFIER.intervalMs / 3) {
      const f = this.grab(video);
      if (f) {
        this.frames.push(f);
        if (this.frames.length > 3) this.frames.shift();
      }
    }
    if (this.busy || now - this.lastCall < VERIFIER.intervalMs || this.frames.length < 2) return null;
    this.busy = true;
    this.lastCall = now;
    try {
      const r = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phase, frames: this.frames }),
      });
      if (r.status === 503) {
        // Sin credenciales o servicio caído: se desactiva para el resto de la sesión
        this.available = false;
        return null;
      }
      if (!r.ok) return null;
      const j = await r.json();
      this.lastNote = j.note ?? '';
      return { stimulating: j.stimulating, headTilt: j.headTilt, lookListenFeel: j.lookListenFeel };
    } catch {
      return null;
    } finally {
      this.busy = false;
    }
  }
}

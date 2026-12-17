import type { Mood, Utterance } from '../cpr/blsEngine';

/**
 * Voz de la operadora virtual (síntesis de voz del navegador, español).
 * Cola sencilla: una frase urgente interrumpe; las demás esperan su turno.
 * Si la cola se llena, se descartan las correcciones antiguas (ya no son actuales).
 */
export class Voice {
  enabled = true;
  private queue: Utterance[] = [];
  private speaking = false;
  private voice: SpeechSynthesisVoice | null = null;
  onSpeakStart?: (u: Utterance) => void;
  onSpeakEnd?: () => void;
  /** Nivel de "boca" 0..1 para animar el avatar. */
  mouth = 0;

  constructor() {
    const pick = () => {
      const vs = speechSynthesis.getVoices();
      this.voice =
        vs.find((v) => v.lang === 'es-ES' && /female|mujer|monica|helena|elvira|lucia|google/i.test(v.name)) ??
        vs.find((v) => v.lang === 'es-ES') ??
        vs.find((v) => v.lang.startsWith('es')) ??
        null;
    };
    if (typeof speechSynthesis !== 'undefined') {
      pick();
      speechSynthesis.onvoiceschanged = pick;
    }
  }

  get isSpeaking() {
    return this.speaking;
  }

  say(list: Utterance[]) {
    for (const u of list) {
      if (u.urgent) {
        this.queue = [u];
        if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
        this.speaking = false;
      } else {
        // Las correcciones se sustituyen entre sí: solo vale la última
        if (u.key !== 'praise' && this.queue.length > 1) this.queue = this.queue.filter((q) => !isCorrection(q.key));
        this.queue.push(u);
      }
    }
    this.next();
  }

  private next() {
    if (this.speaking || !this.queue.length) return;
    const u = this.queue.shift()!;
    this.onSpeakStart?.(u);
    if (!this.enabled || typeof speechSynthesis === 'undefined') {
      // Sin voz: se muestra el texto el tiempo aproximado de lectura
      this.speaking = true;
      setTimeout(() => this.finish(), 600 + u.text.length * 55);
      return;
    }
    const ut = new SpeechSynthesisUtterance(u.text);
    ut.lang = 'es-ES';
    if (this.voice) ut.voice = this.voice;
    ut.rate = u.urgent ? 1.15 : 1.05;
    ut.onboundary = () => {
      this.mouth = 1;
    };
    ut.onend = () => this.finish();
    ut.onerror = () => this.finish();
    this.speaking = true;
    speechSynthesis.speak(ut);
  }

  private finish() {
    this.speaking = false;
    this.mouth = 0;
    this.onSpeakEnd?.();
    this.next();
  }

  stop() {
    this.queue = [];
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.speaking = false;
  }
}

const CORRECTION_KEYS = new Set(['hands', 'slow', 'fast', 'shallow', 'deep', 'arms', 'shoulders', 'recoil', 'noTracking']);
const isCorrection = (k: string) => CORRECTION_KEYS.has(k);

export type { Mood };

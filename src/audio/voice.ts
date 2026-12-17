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
  /** Fin de la última frase (ms, performance.now) para ignorar el eco en el reconocimiento de voz. */
  lastEnd = 0;
  private clips = new Map<string, string>(); // id → URL del audio grabado
  private audio: HTMLAudioElement | null = null;
  /** Un único reproductor reutilizado: en iPhone solo puede sonar si se "desbloqueó" con un toque. */
  private player: HTMLAudioElement | null = typeof Audio !== 'undefined' ? new Audio() : null;

  /** Llamar dentro de un toque del usuario (Safari en iPhone bloquea el audio que no empieza con un gesto). */
  unlock() {
    const p = this.player;
    if (!p) return;
    p.muted = true;
    p.src = SILENCE;
    p.play()
      .then(() => {
        if (p.src === SILENCE) p.pause();
      })
      .catch(() => {})
      .finally(() => {
        if (p.src === SILENCE) p.muted = false;
      });
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.speak(new SpeechSynthesisUtterance(''));
  }

  /** Audios de las frases: URL (voz incluida en la app) o Blob (grabación propia, tiene prioridad). */
  setClips(clips: Map<string, Blob | string>) {
    for (const url of this.clips.values()) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    this.clips = new Map([...clips].map(([id, b]) => [id, typeof b === 'string' ? b : URL.createObjectURL(b)]));
  }

  get recordedCount() {
    return this.clips.size;
  }

  constructor() {
    // Se prefieren las voces neuronales del sistema (Edge "Natural", Google, Apple mejoradas)
    const pick = () => {
      const vs = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith('es'));
      const score = (v: SpeechSynthesisVoice) =>
        (/natural|neural|online/i.test(v.name) ? 100 : 0) +
        (/premium|enhanced|mejorad/i.test(v.name) ? 60 : 0) +
        (/google/i.test(v.name) ? 40 : 0) +
        (v.lang === 'es-ES' ? 20 : 0) +
        (/elvira|ximena|helena|lucia|monica|paulina|marisol|female|mujer/i.test(v.name) ? 10 : 0) +
        (v.localService ? 0 : 5);
      this.voice = vs.sort((a, b) => score(b) - score(a))[0] ?? null;
    };
    if (typeof speechSynthesis !== 'undefined') {
      pick();
      speechSynthesis.onvoiceschanged = pick;
    }
  }

  /** Hablando o con frases pendientes en la cola. */
  get isSpeaking() {
    return this.speaking || this.queue.length > 0;
  }

  say(list: Utterance[]) {
    for (const u of list) {
      if (u.urgent) {
        this.queue = [u];
        this.cancelCurrent();
      } else {
        // Las correcciones se sustituyen entre sí: solo vale la última
        if (u.key !== 'praise' && this.queue.length > 1) this.queue = this.queue.filter((q) => !isCorrection(q.key));
        this.queue.push(u);
      }
    }
    this.next();
  }

  private cancelCurrent() {
    if (this.audio) {
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.pause();
      this.audio = null;
    }
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
    this.speaking = false;
  }

  private next() {
    if (this.speaking || !this.queue.length) return;
    const u = this.queue.shift()!;
    this.onSpeakStart?.(u);
    const clip = this.clips.get(u.key);
    if (this.enabled && clip) {
      // Grabación con voz humana
      const a = this.player ?? new Audio();
      a.muted = false;
      a.src = clip;
      this.audio = a;
      this.speaking = true;
      a.onended = () => this.finish();
      a.onerror = () => this.finish();
      a.play().catch(() => this.finish());
      return;
    }
    if (!this.enabled || typeof speechSynthesis === 'undefined') {
      // Sin voz: se muestra el texto el tiempo aproximado de lectura
      this.speaking = true;
      setTimeout(() => this.finish(), 600 + u.text.length * 55);
      return;
    }
    const ut = new SpeechSynthesisUtterance(u.text);
    ut.lang = 'es-ES';
    if (this.voice) ut.voice = this.voice;
    ut.rate = u.urgent ? 0.95 : 0.88; // ritmo pausado y tranquilo
    ut.pitch = 1.0;
    ut.onboundary = () => {
      this.mouth = 1;
    };
    ut.onend = () => this.finish();
    ut.onerror = () => this.finish();
    this.speaking = true;
    speechSynthesis.speak(ut);
  }

  private finish() {
    this.audio = null;
    this.lastEnd = performance.now();
    this.speaking = false;
    this.mouth = 0;
    this.onSpeakEnd?.();
    // Una breve pausa entre frases seguidas, como haría una persona
    if (this.queue.length) setTimeout(() => this.next(), 400);
  }

  stop() {
    this.queue = [];
    this.cancelCurrent();
  }

  /** Nombre de la voz sintética elegida (para mostrarlo en la configuración). */
  get voiceName() {
    return this.voice?.name ?? null;
  }
}

// 0,1 s de silencio en WAV para desbloquear el reproductor
const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';

const CORRECTION_KEYS = new Set(['hands', 'slow', 'fast', 'shallow', 'deep', 'arms', 'shoulders', 'recoil', 'noTracking']);

const isCorrection = (k: string) => CORRECTION_KEYS.has(k);

export type { Mood };

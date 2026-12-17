/**
 * Reconocimiento de voz en español (Web Speech API; Chrome/Edge/Safari).
 * - Resultados provisionales y finales: una respuesta corta ("no") se detecta sin esperar al final.
 * - Se reinicia solo cuando el navegador lo corta (en móviles pasa a menudo).
 * - Informa de su estado para mostrarlo en pantalla.
 */

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export type ListenerState = 'off' | 'starting' | 'listening' | 'error';

export const LISTENER_ERRORS: Record<string, string> = {
  'not-allowed': 'Micrófono bloqueado: permite el micrófono para esta página en el navegador.',
  'service-not-allowed': 'El navegador no permite el reconocimiento de voz (en iPhone, activa Siri y Dictado).',
  'audio-capture': 'No se encuentra el micrófono o lo está usando otra app.',
  network: 'El reconocimiento de voz necesita conexión a internet.',
  'language-not-supported': 'El navegador no reconoce el español.',
};

export class Listener {
  private rec: SpeechRecognitionLike | null = null;
  private wanted = false;
  private paused = false;
  private fatal = false;
  private gen = 0; // generación: descarta resultados de reconocimientos ya cancelados
  state: ListenerState = 'off';
  lastError = '';
  /** text, isFinal */
  onText?: (text: string, isFinal: boolean) => void;
  onState?: (s: ListenerState, err?: string) => void;

  static get supported() {
    const w = window as unknown as Record<string, unknown>;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  private set(s: ListenerState, err = '') {
    this.state = s;
    this.lastError = err;
    this.onState?.(s, err);
  }

  /**
   * Empieza a escuchar. La primera vez debe llamarse dentro de un toque del usuario (Safari en iPhone lo exige).
   * Funciona por turnos: cada reconocimiento es corto (una respuesta) y se reinicia solo,
   * lo que es más fiable en móviles que el modo continuo.
   */
  start() {
    this.wanted = true;
    this.fatal = false;
    this.paused = false;
    this.spawn();
  }

  /** Deja de escuchar mientras habla la operadora (evita el eco y los conflictos de audio de iOS). */
  pause() {
    if (!this.wanted || this.paused) return;
    this.paused = true;
    this.kill();
    this.set('off');
  }

  resume() {
    if (!this.wanted || !this.paused || this.fatal) return;
    this.paused = false;
    this.spawn();
  }

  /** Descarta lo que se esté reconociendo (tras aceptar una respuesta) y vuelve a escuchar. */
  flush() {
    if (!this.wanted) return;
    this.kill();
    if (!this.paused) this.spawn();
  }

  stop() {
    this.wanted = false;
    this.kill();
    this.set('off');
  }

  private kill() {
    this.gen++;
    const r = this.rec;
    this.rec = null;
    if (r) {
      r.onend = null;
      r.onresult = null;
      r.onerror = null;
      try {
        r.abort();
      } catch {
        /* nada */
      }
    }
  }

  private spawn() {
    const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor || this.rec) return;
    const gen = ++this.gen;
    const rec = new Ctor();
    rec.lang = 'es-ES';
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onstart = () => gen === this.gen && this.set('listening');
    rec.onresult = (e) => {
      if (gen !== this.gen) return;
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r[0]?.transcript?.trim();
        if (text) this.onText?.(text, r.isFinal);
        if (gen !== this.gen) return; // se aceptó una respuesta y se reinició
      }
    };
    rec.onerror = (e) => {
      if (gen !== this.gen || e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error in LISTENER_ERRORS && e.error !== 'network') this.fatal = true;
      this.set('error', LISTENER_ERRORS[e.error] ?? `Error del reconocimiento de voz: ${e.error}`);
    };
    rec.onend = () => {
      if (gen !== this.gen) return;
      this.rec = null;
      if (this.wanted && !this.paused && !this.fatal) setTimeout(() => this.wanted && !this.paused && this.spawn(), 150);
    };
    this.rec = rec;
    this.set('starting');
    try {
      rec.start();
    } catch (err) {
      this.rec = null;
      this.set('error', `No se pudo iniciar el reconocimiento de voz (${err instanceof Error ? err.message : err})`);
    }
  }
}

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

/**
 * ¿Lo oído es solo eco de la operadora? Si todas sus palabras están en la frase que acaba de decir,
 * se descarta ("¿Responde?" no debe tomarse como "responde"), pero "no" se acepta.
 */
export function isEcho(heard: string, operatorText: string): boolean {
  const h = norm(heard);
  if (!h.length) return true;
  const op = new Set(norm(operatorText));
  return h.every((w) => op.has(w));
}

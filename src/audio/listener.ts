/** Reconocimiento de voz continuo en español (Web Speech API; Chrome/Edge/Safari). */

// Tipos mínimos: la API no está en lib.dom de TypeScript en todos los navegadores
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
}

export class Listener {
  private rec: SpeechRecognitionLike | null = null;
  private active = false;
  onText?: (text: string) => void;
  onError?: (err: string) => void;

  static get supported() {
    const w = window as unknown as Record<string, unknown>;
    return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
  }

  start() {
    const w = window as unknown as Record<string, new () => SpeechRecognitionLike>;
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) return;
    this.active = true;
    const rec = new Ctor();
    rec.lang = 'es-ES';
    rec.continuous = true;
    rec.interimResults = false;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) this.onText?.(r[0].transcript);
      }
    };
    rec.onerror = (e) => {
      if (e.error !== 'no-speech' && e.error !== 'aborted') this.onError?.(e.error);
    };
    // El reconocimiento se corta solo cada cierto tiempo: se reinicia
    rec.onend = () => {
      if (this.active) setTimeout(() => this.active && rec.start(), 250);
    };
    this.rec = rec;
    try {
      rec.start();
    } catch {
      /* ya iniciado */
    }
  }

  stop() {
    this.active = false;
    this.rec?.stop();
    this.rec = null;
  }
}

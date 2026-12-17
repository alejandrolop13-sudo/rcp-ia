import { CPR_TARGETS, GUIDANCE } from '../config';
import type { CprSnapshot } from './compressionAnalyzer';

/**
 * Motor del algoritmo de Soporte Vital Básico (ERC 2025, RCP asistida por operador).
 * Es determinista: dada la misma secuencia de entradas produce las mismas instrucciones,
 * lo que permite reproducir y comparar sesiones en el estudio.
 */

export type Phase =
  | 'framing' // colocar el móvil y comprobar encuadre
  | 'responsiveness' // valorar consciencia
  | 'airway_breathing' // abrir vía aérea y valorar respiración
  | 'compressions'
  | 'ventilations' // solo modo 30:2
  | 'aed' // DEA analizando / descargando
  | 'responsive_end' // la víctima responde
  | 'breathing_end' // respira con normalidad
  | 'ended';

export type Answer =
  | 'framing_ok'
  | 'responds'
  | 'no_response'
  | 'breathing_normal'
  | 'not_breathing'
  | 'ventilations_done'
  | 'aed_arrived'
  | 'aed_done'
  | 'end';

export type Mood = 'neutral' | 'happy' | 'concerned' | 'urgent';

export interface Utterance {
  text: string;
  /** Interrumpe lo que se esté diciendo. */
  urgent?: boolean;
  mood: Mood;
  /** Clave de la corrección (para el registro y las estadísticas). */
  key: string;
}

/** Acciones observadas por el verificador visual en las fases de valoración. */
export interface Observation {
  stimulating?: boolean; // toca/sacude los hombros
  headTilt?: boolean; // frente-mentón
  lookListenFeel?: boolean; // acerca la cara a boca/pecho
}

export type Mode = 'compression_only' | 'cpr_30_2';

export interface EngineEvent {
  t: number;
  type: string;
  data?: Record<string, unknown>;
}

export const PHASE_LABEL: Record<Phase, string> = {
  framing: 'Encuadre',
  responsiveness: 'Consciencia',
  airway_breathing: 'Respiración',
  compressions: 'Compresiones',
  ventilations: 'Ventilaciones',
  aed: 'DEA',
  responsive_end: 'Responde',
  breathing_end: 'Respira',
  ended: 'Fin',
};

const SAY = {
  responsiveness:
    'Emergencias, le atiendo. Vamos a ver si está consciente. Si la zona es segura, arrodíllate a su lado, sacúdele los hombros y pregúntale en voz alta: ¿se encuentra bien? ¿Responde?',
  responsivenessDemo: 'Tócale los hombros con firmeza y háblale fuerte. Necesito ver que lo compruebas.',
  airway:
    'No responde. Ahora vamos a abrirle la vía aérea para ver si respira. Pon una mano en su frente y dos dedos de la otra mano debajo de la barbilla. Empuja suavemente la frente hacia atrás y levanta la barbilla.',
  breathingCheck:
    'Manteniendo la cabeza así, acerca tu oreja a su boca mirando hacia su pecho. Mira si el pecho sube, escucha y siente si sale aire, durante diez segundos como máximo. ¿Respira con normalidad?',
  airwayDemo: 'Recuerda: una mano en la frente, dos dedos bajo la barbilla, cabeza hacia atrás. Y acerca tu oreja a su boca mirando al pecho.',
  airwayTimeout: '¿Respira con normalidad? Si no estás seguro, o solo da bocanadas, actúa como si no respirase.',
  callAndStart:
    'No respira con normalidad: está en parada. Yo ya estoy avisando a la ambulancia. Si hay alguien más, que busque un desfibrilador. Vamos a empezar las compresiones.',
  hands: 'Pon el talón de una mano en el centro del pecho, la otra mano encima, entrelaza los dedos. Brazos rectos y hombros encima de las manos. Empuja fuerte y rápido, al ritmo que oyes.',
  ventilations: 'Ahora dale dos ventilaciones: inclina la cabeza, tapa la nariz y sopla hasta que veas subir el pecho. Luego vuelve a comprimir.',
  responsive:
    'Si responde, déjale en la posición en que está si no corre peligro, averigua qué le pasa y vuelve a valorarle con frecuencia. La ayuda está en camino.',
  breathing:
    'Si respira con normalidad, colócale de lado en posición lateral de seguridad y comprueba que sigue respirando. Si deja de respirar normal, avísame enseguida.',
  aed: 'Enciende el desfibrilador y sigue sus instrucciones. Coloca los parches en el pecho desnudo. Cuando analice o vaya a descargar, que nadie toque a la víctima.',
  aedDone: 'Continúa con las compresiones inmediatamente.',
  switch: 'Si hay otra persona, cambiad de reanimador ahora, sin dejar de comprimir más de unos segundos.',
  end: 'Fin de la simulación. Lo has hecho muy bien. Gracias.',
};

const CORRECTIONS = {
  pause: { text: '¡No pares! Sigue comprimiendo.', mood: 'urgent' as Mood, urgent: true },
  noTracking: { text: 'No te veo bien. Colócate de lado a la cámara, con los brazos visibles.', mood: 'concerned' as Mood },
  hands: { text: 'Coloca las manos en el centro del pecho.', mood: 'concerned' as Mood },
  slow: { text: 'Más rápido.', mood: 'concerned' as Mood },
  fast: { text: 'Un poco más despacio, sigue el ritmo.', mood: 'concerned' as Mood },
  shallow: { text: 'Más fuerte. Hunde el pecho unos cinco centímetros.', mood: 'concerned' as Mood },
  deep: { text: 'Un poco menos fuerte.', mood: 'concerned' as Mood },
  arms: { text: 'Brazos rectos, bloquea los codos.', mood: 'concerned' as Mood },
  shoulders: { text: 'Ponte encima, con los hombros sobre las manos.', mood: 'concerned' as Mood },
  recoil: { text: 'Deja que el pecho suba del todo entre compresiones.', mood: 'concerned' as Mood },
};
export type CorrectionKey = keyof typeof CORRECTIONS;

export const CORRECTION_LABEL: Record<CorrectionKey, string> = {
  pause: 'Pausa',
  noTracking: 'No se ve al reanimador',
  hands: 'Posición de manos',
  slow: 'Demasiado lento',
  fast: 'Demasiado rápido',
  shallow: 'Poco profundo',
  deep: 'Demasiado profundo',
  arms: 'Brazos flexionados',
  shoulders: 'Hombros no encima',
  recoil: 'Descompresión incompleta',
};

const PRAISE = ['Muy bien, sigue así.', 'Perfecto, mantén ese ritmo.', 'Lo estás haciendo muy bien, no pares.', 'Bien, buena profundidad.'];

export class BlsEngine {
  phase: Phase = 'framing';
  readonly mode: Mode;
  private phaseStart = 0;
  private lastPrompt = 0;
  private lastCorrection = 0;
  private lastByKey = new Map<string, number>();
  private lastPraise = 0;
  private praiseIdx = 0;
  private compressionsAtCycleStart = 0;
  private compressionStart = 0;
  private lastSwitch = 0;
  private observed: Required<Observation> = { stimulating: false, headTilt: false, lookListenFeel: false };
  private demoPrompted = false;
  private verifierUsed = false;
  readonly events: EngineEvent[] = [];
  /** Corrección activa (para la interfaz). */
  currentIssue: CorrectionKey | null = null;
  onEvent?: (e: EngineEvent) => void;

  constructor(mode: Mode = 'compression_only') {
    this.mode = mode;
  }

  private log(t: number, type: string, data?: Record<string, unknown>) {
    const e = { t, type, data };
    this.events.push(e);
    this.onEvent?.(e);
  }

  private enter(phase: Phase, t: number): void {
    this.log(t, 'phase', { from: this.phase, to: phase });
    this.phase = phase;
    this.phaseStart = t;
    this.lastPrompt = t;
    this.demoPrompted = false;
    this.currentIssue = null;
  }

  /** La fase de encuadre la prepara el investigador en silencio; la llamada empieza con `framing_ok`. */
  start(t: number): Utterance[] {
    this.phaseStart = t;
    this.lastPrompt = t;
    this.log(t, 'session_start', { mode: this.mode });
    return [];
  }

  /** Respuesta del reanimador (voz o botón). */
  answer(a: Answer, t: number, source: 'voice' | 'button' = 'button'): Utterance[] {
    this.log(t, 'answer', { answer: a, source, phase: this.phase });
    if (a === 'end') {
      this.enter('ended', t);
      return [{ text: SAY.end, mood: 'happy', key: 'end', urgent: true }];
    }
    if (a === 'aed_arrived' && (this.phase === 'compressions' || this.phase === 'ventilations')) {
      this.enter('aed', t);
      return [{ text: SAY.aed, mood: 'neutral', key: 'aed', urgent: true }];
    }
    switch (this.phase) {
      case 'framing':
        // La llamada empieza directamente por la consciencia y la respiración
        if (a === 'framing_ok') {
          this.log(t, 'call_start');
          this.enter('responsiveness', t);
          return [{ text: SAY.responsiveness, mood: 'neutral', key: 'responsiveness' }];
        }
        break;
      case 'responsiveness':
        if (a === 'responds') {
          this.enter('responsive_end', t);
          return [{ text: SAY.responsive, mood: 'neutral', key: 'responsive' }];
        }
        if (a === 'no_response') {
          this.log(t, 'assessment', { step: 'responsiveness', observed: this.observed.stimulating, verifierActive: this.verifierUsed });
          this.enter('airway_breathing', t);
          return [
            { text: SAY.airway, mood: 'neutral', key: 'airway' },
            { text: SAY.breathingCheck, mood: 'neutral', key: 'breathing_check' },
          ];
        }
        break;
      case 'airway_breathing':
        if (a === 'breathing_normal') {
          this.enter('breathing_end', t);
          return [{ text: SAY.breathing, mood: 'neutral', key: 'breathing' }];
        }
        if (a === 'not_breathing') return this.startCompressions(t);
        break;
      case 'ventilations':
        if (a === 'ventilations_done') return this.resumeCompressions(t);
        break;
      case 'aed':
        if (a === 'aed_done') return this.resumeCompressions(t);
        break;
      case 'breathing_end':
        if (a === 'not_breathing') return this.startCompressions(t);
        break;
    }
    return [];
  }

  private startCompressions(t: number): Utterance[] {
    this.log(t, 'assessment', {
      step: 'breathing',
      observedHeadTilt: this.observed.headTilt,
      observedLookListenFeel: this.observed.lookListenFeel,
      durationMs: t - this.phaseStart,
      verifierActive: this.verifierUsed,
    });
    this.log(t, 'call_emergency');
    this.enter('compressions', t);
    this.compressionStart = t;
    this.lastSwitch = t;
    this.lastCorrection = t; // deja tiempo para colocarse
    return [
      { text: SAY.callAndStart, mood: 'urgent', key: 'call' },
      { text: SAY.hands, mood: 'neutral', key: 'hands_intro' },
    ];
  }

  private resumeCompressions(t: number): Utterance[] {
    this.enter('compressions', t);
    this.lastCorrection = t;
    return [{ text: SAY.aedDone, mood: 'urgent', key: 'resume', urgent: true }];
  }

  /** Resultado del verificador visual. */
  observe(o: Observation, t: number): void {
    let changed = false;
    for (const k of Object.keys(o) as (keyof Observation)[]) {
      if (o[k] && !this.observed[k]) {
        this.observed[k] = true;
        changed = true;
      }
    }
    if (changed) this.log(t, 'observed', { ...this.observed, phase: this.phase });
  }

  get observations(): Readonly<Required<Observation>> {
    return this.observed;
  }

  /** Se llama en cada fotograma. Devuelve lo que hay que decir ahora. */
  tick(t: number, s: CprSnapshot | null, framingReady: boolean, verifierActive: boolean): Utterance[] {
    if (verifierActive) this.verifierUsed = true;
    const inPhase = t - this.phaseStart;
    const sincePrompt = t - this.lastPrompt;
    switch (this.phase) {
      case 'framing':
        void framingReady; // el investigador inicia la llamada cuando el encuadre está listo
        return [];
      case 'responsiveness':
      case 'airway_breathing': {
        // Compresiones antes de terminar la valoración: se registra y se avanza
        if (s?.compressing && s.compressionCount >= 3) {
          this.log(t, 'early_compressions', { phase: this.phase });
          this.enter('compressions', t);
          this.compressionStart = t;
          this.lastSwitch = t;
          return [{ text: SAY.hands, mood: 'neutral', key: 'hands_intro' }];
        }
        const isResp = this.phase === 'responsiveness';
        const done = isResp ? this.observed.stimulating : this.observed.headTilt || this.observed.lookListenFeel;
        // Margen para que la operadora termine de dar las instrucciones antes de evaluar
        const instrMs = isResp ? 6000 : 15000;
        if (verifierActive && !done && !this.demoPrompted && inPhase > instrMs + 4000) {
          this.demoPrompted = true;
          this.lastPrompt = t;
          this.log(t, 'assessment_prompt', { phase: this.phase });
          return [{ text: isResp ? SAY.responsivenessDemo : SAY.airwayDemo, mood: 'concerned', key: 'assessment_demo' }];
        }
        if (!isResp && inPhase > instrMs + CPR_TARGETS.breathingCheckMs && sincePrompt > 4000) {
          this.lastPrompt = t;
          return [{ text: SAY.airwayTimeout, mood: 'concerned', key: 'airway_timeout' }];
        }
        if (isResp && sincePrompt > GUIDANCE.repromptMs) {
          this.lastPrompt = t;
          return [{ text: '¿Responde? Dime "responde" o "no responde".', mood: 'neutral', key: 'reprompt' }];
        }
        return [];
      }
      case 'compressions':
        return this.coach(t, s);
      case 'ventilations':
        // Si retoma las compresiones sin decirlo, se continúa
        if (s?.compressing && inPhase > 3000) {
          this.enter('compressions', t);
          this.lastCorrection = t;
          return [];
        }
        if (inPhase > 10000 && sincePrompt > 6000) {
          this.lastPrompt = t;
          return [{ text: 'Vuelve a las compresiones.', mood: 'urgent', key: 'resume', urgent: true }];
        }
        return [];
      default:
        return [];
    }
  }

  /** Feedback de calidad durante las compresiones. */
  private coach(t: number, s: CprSnapshot | null): Utterance[] {
    const out: Utterance[] = [];
    if (!s) return out;

    // 30:2
    if (this.mode === 'cpr_30_2' && s.compressionCount - this.compressionsAtCycleStart >= CPR_TARGETS.compressionsPerCycle) {
      this.compressionsAtCycleStart = s.compressionCount;
      this.enter('ventilations', t);
      return [{ text: SAY.ventilations, mood: 'neutral', key: 'ventilations', urgent: true }];
    }

    if (t - this.lastSwitch > CPR_TARGETS.rescuerSwitchMs) {
      this.lastSwitch = t;
      out.push({ text: SAY.switch, mood: 'neutral', key: 'switch' });
    }

    const issue = this.detectIssue(t, s);
    this.currentIssue = issue;
    const since = t - this.lastCorrection;
    if (issue) {
      const sameSince = t - (this.lastByKey.get(issue) ?? -Infinity);
      const minGap = issue === 'pause' ? 3000 : GUIDANCE.correctionIntervalMs;
      if (since >= minGap && sameSince >= (issue === 'pause' ? 3000 : GUIDANCE.sameCorrectionIntervalMs)) {
        this.lastCorrection = t;
        this.lastByKey.set(issue, t);
        const c = CORRECTIONS[issue];
        this.log(t, 'correction', { key: issue });
        out.push({ text: c.text, mood: c.mood, urgent: 'urgent' in c ? c.urgent : false, key: issue });
      }
    } else if (s.compressing && t - this.lastPraise > GUIDANCE.praiseIntervalMs && since > GUIDANCE.correctionIntervalMs) {
      this.lastPraise = t;
      this.lastCorrection = t;
      const text = PRAISE[this.praiseIdx++ % PRAISE.length];
      this.log(t, 'praise');
      out.push({ text, mood: 'happy', key: 'praise' });
    }
    return out;
  }

  /** Prioridad: pausas > seguimiento > manos > frecuencia > profundidad > brazos > hombros > descompresión. */
  private detectIssue(t: number, s: CprSnapshot): CorrectionKey | null {
    const startedFor = t - this.compressionStart;
    if (startedFor > 8000 && (s.msSinceLastCompression == null || s.msSinceLastCompression > CPR_TARGETS.pauseMs)) return 'pause';
    if (!s.tracking) return startedFor > 4000 ? 'noTracking' : null;
    if (!s.compressing) return null;
    if (s.handsOk === false) return 'hands';
    if (s.rate != null && s.rate < CPR_TARGETS.rateMin) return 'slow';
    if (s.rate != null && s.rate > CPR_TARGETS.rateMax) return 'fast';
    if (s.depthCm != null && s.depthCm < CPR_TARGETS.depthMinCm - CPR_TARGETS.depthToleranceCm) return 'shallow';
    if (s.depthCm != null && s.depthCm > CPR_TARGETS.depthMaxCm + CPR_TARGETS.depthToleranceCm) return 'deep';
    if (s.armsOk === false) return 'arms';
    if (s.shouldersOk === false) return 'shoulders';
    if (s.recoilOk === false) return 'recoil';
    return null;
  }
}

/** Interpreta lo que dice el reanimador según la fase. */
export function parseSpeech(text: string, phase: Phase): Answer | null {
  const s = text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const has = (...w: string[]) => w.some((x) => s.includes(x));
  if (has('terminar simulacion', 'fin de la simulacion')) return 'end';
  if (has('desfibrilador') || /\bdea\b/.test(s)) return 'aed_arrived';
  switch (phase) {
    case 'framing':
      if (has('listo', 'ya esta', 'preparado')) return 'framing_ok';
      return null;
    case 'responsiveness':
      if (has('no responde', 'no contesta', 'no reacciona', 'no se mueve', 'nada', 'inconsciente')) return 'no_response';
      if (has('responde', 'contesta', 'se mueve', 'habla', 'consciente')) return 'responds';
      return null;
    case 'airway_breathing':
    case 'breathing_end':
      if (has('no respira', 'respira mal', 'boquea', 'bocanadas', 'ronca', 'no se', 'no estoy seguro')) return 'not_breathing';
      if (phase === 'airway_breathing' && has('respira')) return 'breathing_normal';
      return null;
    case 'ventilations':
      if (has('hecho', 'ya', 'listo')) return 'ventilations_done';
      return null;
    case 'aed':
      if (has('descarga', 'hecho', 'continuar', 'sigo', 'reanudar', 'comprimir')) return 'aed_done';
      return null;
    default:
      return null;
  }
}

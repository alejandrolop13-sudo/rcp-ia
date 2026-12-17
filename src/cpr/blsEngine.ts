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

// Frases cortas y directas, como un operador real. Cada pregunta se repite como mucho una vez.
const SAY = {
  responsiveness: 'Hola, soy de emergencias. Mantén la calma: estoy contigo, y vamos a hacerlo juntos. Tócale los hombros y háblale fuerte. Dime, ¿te responde?',
  responsivenessDemo: 'Sacúdele los hombros con un poco más de fuerza, sin miedo.',
  airway: 'Muy bien. Ahora vamos a abrirle la vía aérea. Pon una mano en su frente y dos dedos bajo la barbilla, e inclina suavemente la cabeza hacia atrás.',
  breathingCheck: 'Acerca tu oreja a su boca y mira su pecho unos segundos. Unas bocanadas sueltas cuentan como respiración anormal. Dime, ¿respira con normalidad?',
  airwayDemo: 'Inclina un poco más la cabeza hacia atrás. Lo estás haciendo bien.',
  airwayTimeout: 'Ante cualquier duda, mantén la calma: actuaremos como en una parada.',
  callAndStart: 'De acuerdo. Escúchame con calma. Está en parada cardiorrespiratoria. Pero yo estoy contigo, y te voy a guiar en todo momento. La ambulancia ya va de camino.',
  hands: 'Coloca el talón de una mano en el centro del pecho y la otra encima. Brazos rectos. Empuja fuerte, siguiendo el ritmo del pitido. Vamos, empieza ahora.',
  ventilations: 'Ahora dale dos ventilaciones, con calma. Después vuelve a comprimir.',
  responsive: 'Muy bien, eso es buena señal. La ayuda va de camino. Quédate a su lado, háblale y vigila que siga respondiendo.',
  breathing: 'Bien. Ponle de lado, con cuidado, y vigila que siga respirando. Si deja de respirar, dímelo enseguida.',
  aed: 'Perfecto. Enciende el desfibrilador y sigue sus instrucciones con calma. Cuando te lo diga, que nadie le toque.',
  aedDone: 'Muy bien. Sigue comprimiendo, lo estás haciendo genial.',
  backToCompressions: 'Muy bien, vuelve a las compresiones.',
  reprompt: 'Tómate tu tiempo. Dime, ¿te responde?',
  switch: 'Llevas un buen rato. Si hay alguien más, podéis turnaros sin dejar de comprimir.',
  end: 'Has terminado. Lo has hecho muy bien. Gracias por tu ayuda.',
};

const CORRECTIONS = {
  pause: { text: 'Sigue comprimiendo, no pares. Sigue el ritmo del pitido.', mood: 'urgent' as Mood, urgent: true },
  noTracking: { text: 'No consigo verte bien. Ponte de lado a la cámara, por favor.', mood: 'concerned' as Mood },
  hands: { text: 'Coloca las manos un poco más en el centro del pecho.', mood: 'concerned' as Mood },
  slow: { text: 'Un poco más rápido, al ritmo del pitido.', mood: 'concerned' as Mood },
  fast: { text: 'Un poco más despacio, sigue el pitido con calma.', mood: 'concerned' as Mood },
  shallow: { text: 'Empuja un poco más fuerte, tú puedes.', mood: 'concerned' as Mood },
  deep: { text: 'Un poco menos fuerte.', mood: 'concerned' as Mood },
  arms: { text: 'Mantén los brazos rectos.', mood: 'concerned' as Mood },
  shoulders: { text: 'Pon los hombros justo encima de las manos.', mood: 'concerned' as Mood },
  recoil: { text: 'Deja que el pecho suba del todo entre cada compresión.', mood: 'concerned' as Mood },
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

const PRAISE = ['Lo estás haciendo muy bien, sigue así.', 'Perfecto, ese es el ritmo.', 'Muy bien. Ánimo, la ayuda está en camino.'];

/** Catálogo de todas las frases de la operadora: id (= nombre del audio grabado) y texto. */
const SAY_IDS: Record<string, keyof typeof SAY> = {
  responsiveness: 'responsiveness', reprompt: 'reprompt', responsiveness_demo: 'responsivenessDemo', airway: 'airway',
  breathing_check: 'breathingCheck', airway_demo: 'airwayDemo', airway_timeout: 'airwayTimeout', call: 'callAndStart',
  hands_intro: 'hands', ventilations: 'ventilations', resume_vent: 'backToCompressions', responsive: 'responsive',
  breathing: 'breathing', aed: 'aed', resume: 'aedDone', switch: 'switch', end: 'end',
};
export const PHRASES: { id: string; text: string }[] = [
  ...Object.entries(SAY_IDS).map(([id, k]) => ({ id, text: SAY[k] })),
  ...Object.entries(CORRECTIONS).map(([id, c]) => ({ id, text: c.text })),
  ...PRAISE.map((text, i) => ({ id: `praise_${i}`, text })),
];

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
  /** Veces que se ha repetido la pregunta sin respuesta en la fase actual. */
  private noAnswerCount = 0;
  private lastLoggedEarly = 0;
  private lastCount = 0;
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
    this.noAnswerCount = 0;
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
  answer(a: Answer, t: number, source: 'voice' | 'button' | 'auto' = 'button'): Utterance[] {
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
    this.compressionsAtCycleStart = this.lastCount; // movimientos previos no cuentan para el ciclo 30:2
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
  tick(t: number, s: CprSnapshot | null, framingReady: boolean, verifierActive: boolean, speaking = false): Utterance[] {
    if (verifierActive) this.verifierUsed = true;
    if (s) this.lastCount = s.compressionCount;
    // Mientras la operadora habla no corre la espera de respuesta
    if (speaking && (this.phase === 'responsiveness' || this.phase === 'airway_breathing')) this.lastPrompt = t;
    const inPhase = t - this.phaseStart;
    const sincePrompt = t - this.lastPrompt;
    switch (this.phase) {
      case 'framing':
        void framingReady; // el investigador inicia la llamada cuando el encuadre está listo
        return [];
      case 'responsiveness':
      case 'airway_breathing': {
        // La valoración se decide SOLO con la respuesta del reanimador: el movimiento de brazos al
        // estimular los hombros no debe confundirse con compresiones. Se registra pero no cambia de fase.
        if (s?.compressing && s.compressionCount - this.lastLoggedEarly >= 5) {
          this.lastLoggedEarly = s.compressionCount;
          this.log(t, 'early_compressions', { phase: this.phase });
        }
        const isResp = this.phase === 'responsiveness';
        const done = isResp ? this.observed.stimulating : this.observed.headTilt || this.observed.lookListenFeel;
        if (speaking) return [];
        // Tras terminar de hablar, se deja tiempo para hacer la maniobra antes de recordarla
        if (verifierActive && !done && !this.demoPrompted && sincePrompt > 5000) {
          this.demoPrompted = true;
          this.lastPrompt = t;
          this.log(t, 'assessment_prompt', { phase: this.phase });
          return [isResp ? { text: SAY.responsivenessDemo, mood: 'concerned', key: 'responsiveness_demo' } : { text: SAY.airwayDemo, mood: 'concerned', key: 'airway_demo' }];
        }
        // Sin respuesta hablada: se repite la pregunta y, si sigue sin respuesta, se actúa (ERC: ante la duda, RCP)
        const wait = isResp ? GUIDANCE.repromptMs : CPR_TARGETS.breathingCheckMs + 4000;
        if (sincePrompt > wait) {
          this.lastPrompt = t;
          this.noAnswerCount++;
          if (this.noAnswerCount > 1) {
            this.log(t, 'no_answer_assumed', { phase: this.phase });
            return isResp ? this.answer('no_response', t, 'auto') : this.answer('not_breathing', t, 'auto');
          }
          return isResp
            ? [{ text: SAY.reprompt, mood: 'neutral', key: 'reprompt' }]
            : [{ text: SAY.airwayTimeout, mood: 'concerned', key: 'airway_timeout' }];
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
          return [{ text: SAY.backToCompressions, mood: 'urgent', key: 'resume_vent', urgent: true }];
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
      const sameGap = issue === 'pause' ? GUIDANCE.pauseRepeatMs : GUIDANCE.sameCorrectionIntervalMs;
      if (since >= GUIDANCE.correctionIntervalMs && sameSince >= sameGap) {
        this.lastCorrection = t;
        this.lastByKey.set(issue, t);
        const c = CORRECTIONS[issue];
        this.log(t, 'correction', { key: issue });
        out.push({ text: c.text, mood: c.mood, urgent: 'urgent' in c ? c.urgent : false, key: issue });
      }
    } else if (s.compressing && t - this.lastPraise > GUIDANCE.praiseIntervalMs && since > GUIDANCE.correctionIntervalMs) {
      this.lastPraise = t;
      this.lastCorrection = t;
      const i = this.praiseIdx++ % PRAISE.length;
      this.log(t, 'praise');
      out.push({ text: PRAISE[i], mood: 'happy', key: `praise_${i}` });
    }
    return out;
  }

  /** Prioridad: pausas > seguimiento > manos > frecuencia > profundidad > brazos > hombros > descompresión. */
  private detectIssue(t: number, s: CprSnapshot): CorrectionKey | null {
    const startedFor = t - this.compressionStart;
    // Si no se ve al reanimador no se puede saber si para: se pide que se coloque, no "no pares"
    if (!s.tracking) return startedFor > 6000 ? 'noTracking' : null;
    if (startedFor > 8000 && (s.msSinceLastCompression == null || s.msSinceLastCompression > CPR_TARGETS.pauseMs)) return 'pause';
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

/** Interpreta lo que dice el reanimador según la fase (respuestas libres o sí/no a la pregunta en curso). */
export function parseSpeech(text: string, phase: Phase): Answer | null {
  const s = ' ' + text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9ñ ]/g, ' ')
    .replace(/\s+/g, ' ') + ' ';
  const has = (...w: string[]) => w.some((x) => s.includes(` ${x} `) || s.includes(` ${x}`));
  const word = (w: string) => s.includes(` ${w} `);
  const yes = word('si') || has('vale', 'claro', 'afirmativo', 'correcto');
  const no = word('no') || has('nada', 'negativo');
  if (has('terminar simulacion', 'fin de la simulacion')) return 'end';
  if (has('desfibrilador') || word('dea')) {
    if (phase === 'compressions' || phase === 'ventilations') return 'aed_arrived';
  }
  switch (phase) {
    case 'responsiveness':
      if (has('no responde', 'no contesta', 'no reacciona', 'no se mueve', 'no habla', 'inconsciente', 'no esta consciente')) return 'no_response';
      if (has('responde', 'contesta', 'se mueve', 'habla', 'consciente', 'abre los ojos')) return 'responds';
      if (no) return 'no_response';
      if (yes) return 'responds';
      return null;
    case 'airway_breathing':
    case 'breathing_end':
      // Respiración anormal (bocanadas/gasping) = parada (ERC)
      if (
        has('no respira', 'respira mal', 'mal', 'raro', 'rara', 'anormal', 'anormalmente', 'boquea', 'bocanada', 'boqueadas', 'jadea', 'ronca', 'ronquido',
          'no se', 'no lo se', 'no estoy seguro', 'dudo', 'ha dejado de respirar', 'dejado de respirar')
      ) return 'not_breathing';
      if (no) return 'not_breathing';
      if (phase === 'airway_breathing' && (has('normal', 'normalidad', 'respira bien', 'bien', 'respira') || yes)) return 'breathing_normal';
      return null;
    case 'ventilations':
      if (has('hecho', 'ya esta', 'listo', 'ya ') || yes) return 'ventilations_done';
      return null;
    case 'aed':
      if (has('descarga', 'hecho', 'continuar', 'continue', 'sigo', 'seguir', 'reanudar', 'comprimir', 'compresiones', 'ya esta')) return 'aed_done';
      return null;
    default:
      return null;
  }
}

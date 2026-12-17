/**
 * Umbrales clínicos y técnicos del prototipo.
 * Referencia: Guías ERC 2025 de Soporte Vital Básico (adulto).
 * Todos los valores son configurables para el estudio.
 */
export const CPR_TARGETS = {
  rateMin: 100, // compresiones/min
  rateMax: 120,
  depthMinCm: 5,
  depthMaxCm: 6,
  /** Margen de tolerancia sobre la profundidad estimada por vídeo antes de corregir. */
  depthToleranceCm: 0.5,
  /** Pausa a partir de la cual se considera interrupción de las compresiones (ms). */
  pauseMs: 2000,
  /** Tiempo máximo de valoración de la respiración (ms). */
  breathingCheckMs: 10000,
  /** Compresiones por ciclo en modo 30:2. */
  compressionsPerCycle: 30,
  /** Recordatorio de relevo del reanimador (ms). */
  rescuerSwitchMs: 120000,
};

export const ANALYZER = {
  /** Longitud media codo-muñeca de un adulto, usada como regla para estimar profundidad (cm). */
  defaultForearmCm: 26,
  /** Visibilidad mínima de un punto de MediaPipe para usarlo. */
  minVisibility: 0.3, // con las manos juntas sobre el pecho las muñecas se ven peor
  /** Ángulo mínimo del codo para considerar los brazos rectos (grados). */
  minElbowAngle: 155,
  /** Distancia máxima muñecas-centro del pecho, en antebrazos (≈ 12 cm). */
  maxHandOffset: 0.45,
  /** Desplazamiento horizontal máximo hombros-manos, en antebrazos. */
  maxShoulderOffset: 0.35,
  /** Histéresis para detectar cambios de dirección, en fracción del antebrazo. */
  hysteresis: 0.06,
  /** Intervalo mínimo entre compresiones (ms) para descartar ruido (= 240/min). */
  minIntervalMs: 250,
  /** Compresiones usadas para las medias móviles. */
  window: 5,
  /** Descompresión incompleta si la posición alta queda por debajo de la línea base más este % de la amplitud. */
  recoilTolerance: 0.25,
};

export const GUIDANCE = {
  /** Tiempo mínimo entre dos correcciones habladas (ms). */
  correctionIntervalMs: 6000,
  /** Repetición mínima de la misma corrección (ms). */
  sameCorrectionIntervalMs: 15000,
  /** Refuerzo positivo cuando todo va bien (ms). */
  praiseIntervalMs: 30000,
  /** Repetición mínima del aviso de pausa (ms): avisa una vez y deja trabajar al metrónomo. */
  pauseRepeatMs: 12000,
  /** Re-pregunta si no hay respuesta en una fase de valoración (ms). */
  repromptMs: 15000,
  metronomeBpm: 110,
};

export const VERIFIER = {
  /** Intervalo entre consultas al verificador visual (ms). */
  intervalMs: 2500,
  /** Ancho de los fotogramas enviados (px). */
  frameWidth: 512,
};

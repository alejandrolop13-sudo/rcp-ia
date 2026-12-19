import { ANALYZER } from './config';
import type { Mode } from './cpr/blsEngine';

export interface Settings {
  participantId: string;
  group: string;
  mode: Mode;
  /** Altura real del torso del maniquí en vista lateral (suelo → esternón), en cm, medida con cinta. */
  manikinRefCm: number;
  /** Longitud del maniquí de lo alto de la cabeza a la base del torso (cm), referencia alternativa de escala. */
  manikinLengthCm: number;
  /** Distancia del lateral del tórax (axila) al centro del pecho/esternón (cm), tercera referencia de escala. */
  manikinHalfWidthCm: number;
  forearmCm: number;
  voice: boolean;
  /** natural = voz neuronal incluida en la app; device = voz sintética del dispositivo. Las grabaciones propias tienen prioridad. */
  voiceSource: 'natural' | 'device';
  listen: boolean;
  metronome: boolean;
  verifier: boolean;
  facing: 'environment' | 'user';
  notes: string;
}

export const DEFAULT_SETTINGS: Settings = {
  participantId: '',
  group: 'G4 - Videollamada con IA',
  mode: 'compression_only',
  manikinRefCm: 19.5, // Laerdal QCPR del estudio: 19–20 cm del suelo al esternón
  manikinLengthCm: 74, // medido en el maniquí del estudio (app Medidas)
  manikinHalfWidthCm: 20, // axila → esternón, medido en el maniquí del estudio
  forearmCm: ANALYZER.defaultForearmCm,
  voice: true,
  voiceSource: 'natural',
  listen: true,
  metronome: true,
  verifier: true,
  facing: 'environment',
  notes: '',
};

const KEY = 'rcp-ia.settings.v1';
export const loadSettings = (): Settings => {
  try {
    const s = { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), participantId: '' };
    if (!s.manikinRefCm) s.manikinRefCm = DEFAULT_SETTINGS.manikinRefCm;
    // 65 era una estimación previa; el maniquí del estudio mide 74 cm
    if (!s.manikinLengthCm || s.manikinLengthCm === 65) s.manikinLengthCm = DEFAULT_SETTINGS.manikinLengthCm;
    if (!s.manikinHalfWidthCm) s.manikinHalfWidthCm = DEFAULT_SETTINGS.manikinHalfWidthCm;
    return s;
  } catch {
    return DEFAULT_SETTINGS;
  }
};
export const saveSettings = (s: Settings) => localStorage.setItem(KEY, JSON.stringify(s));

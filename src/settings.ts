import { ANALYZER } from './config';
import type { Mode } from './cpr/blsEngine';

export interface Settings {
  participantId: string;
  group: string;
  mode: Mode;
  /** Altura real del torso del maniquí en vista lateral (suelo → esternón), en cm, medida con cinta. */
  manikinRefCm: number;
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
  manikinRefCm: 0,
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
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}'), participantId: '' };
  } catch {
    return DEFAULT_SETTINGS;
  }
};
export const saveSettings = (s: Settings) => localStorage.setItem(KEY, JSON.stringify(s));

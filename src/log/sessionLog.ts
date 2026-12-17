import { CPR_TARGETS } from '../config';
import type { CompressionEvent } from '../cpr/compressionAnalyzer';
import type { EngineEvent, Mode } from '../cpr/blsEngine';

/**
 * Registro de la sesión para la investigación.
 * Todas las marcas de tiempo se guardan en ms desde el inicio y en hora absoluta (ISO 8601),
 * para alinearlas con el registro del maniquí Laerdal QCPR.
 */

export interface SessionMeta {
  participantId: string;
  group: string; // p. ej. "G4 - Videollamada con IA"
  mode: Mode;
  forearmCm: number;
  notes: string;
  appVersion: string;
  userAgent: string;
}

export interface SessionSummary {
  durationS: number;
  timeToResponsivenessCheckS: number | null;
  timeToBreathingCheckS: number | null;
  timeToCallS: number | null;
  timeToFirstCompressionS: number | null;
  compressionCount: number;
  meanRate: number | null;
  meanDepthCm: number | null;
  pctRateInRange: number | null;
  pctDepthInRange: number | null;
  pctHandsOk: number | null;
  pctRecoilOk: number | null;
  pctArmsOk: number | null;
  /** Fracción de compresión: tiempo con compresiones / tiempo desde la primera compresión hasta el fin. */
  compressionFraction: number | null;
  pauses: number;
  longestPauseS: number | null;
  correctionsByType: Record<string, number>;
  responsivenessObserved: boolean | null;
  breathingCheckObserved: boolean | null;
  earlyCompressions: boolean;
}

export interface SessionRecord {
  id: string;
  startedAt: string; // ISO
  startEpochMs: number;
  endedAt: string | null;
  meta: SessionMeta;
  events: EngineEvent[];
  compressions: CompressionEvent[];
  summary: SessionSummary | null;
}

const pct = (xs: (boolean | null)[]) => {
  const v = xs.filter((x): x is boolean => x != null);
  return v.length ? (100 * v.filter(Boolean).length) / v.length : null;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);

export function summarize(rec: SessionRecord, endT: number): SessionSummary {
  const ev = rec.events;
  const firstPhase = (to: string) => ev.find((e) => e.type === 'phase' && e.data?.to === to)?.t ?? null;
  // Solo cuentan las compresiones desde que el algoritmo llega a la fase de compresiones
  const cStart = ev.find((e) => e.type === 'phase' && e.data?.to === 'compressions')?.t ?? Infinity;
  const c = rec.compressions.filter((x) => x.t >= cStart - 1000);
  // Los tiempos se miden desde que empieza la llamada (fin de la preparación)
  const t0 = ev.find((e) => e.type === 'call_start')?.t ?? 0;
  const s = (t: number | null) => (t == null ? null : r1((t - t0) / 1000));

  const rates = c.map((x) => x.rateInst).filter((x): x is number => x != null);
  const depths = c.map((x) => x.depthCm);

  // Pausas y fracción de compresión
  let pauseMs = 0;
  let pauses = 0;
  let longest = 0;
  const firstC = c[0]?.t ?? null;
  for (let i = 1; i < c.length; i++) {
    const gap = c[i].t - c[i - 1].t;
    if (gap > CPR_TARGETS.pauseMs) {
      pauses++;
      pauseMs += gap;
      longest = Math.max(longest, gap);
    }
  }
  if (c.length) {
    const tail = endT - c[c.length - 1].t;
    if (tail > CPR_TARGETS.pauseMs) {
      pauses++;
      pauseMs += tail;
      longest = Math.max(longest, tail);
    }
  }
  const window = firstC != null ? endT - firstC : 0;

  const corrections: Record<string, number> = {};
  for (const e of ev) if (e.type === 'correction') corrections[String(e.data?.key)] = (corrections[String(e.data?.key)] ?? 0) + 1;

  const assess = (step: string) => ev.find((e) => e.type === 'assessment' && e.data?.step === step);
  const resp = assess('responsiveness');
  const br = assess('breathing');

  return {
    durationS: r1((endT - t0) / 1000)!,
    timeToResponsivenessCheckS: s(firstPhase('responsiveness')),
    timeToBreathingCheckS: s(firstPhase('airway_breathing')),
    timeToCallS: s(ev.find((e) => e.type === 'call_emergency')?.t ?? null),
    timeToFirstCompressionS: s(firstC),
    compressionCount: c.length,
    meanRate: r1(mean(rates)),
    meanDepthCm: r1(mean(depths)),
    pctRateInRange: r1(pct(rates.map((r) => r >= CPR_TARGETS.rateMin && r <= CPR_TARGETS.rateMax))),
    pctDepthInRange: r1(pct(depths.map((d) => d >= CPR_TARGETS.depthMinCm && d <= CPR_TARGETS.depthMaxCm))),
    pctHandsOk: r1(pct(c.map((x) => x.handsOk))),
    pctRecoilOk: r1(pct(c.map((x) => x.recoilOk))),
    pctArmsOk: r1(pct(c.map((x) => x.armsOk))),
    compressionFraction: window > 0 ? r1((100 * (window - pauseMs)) / window) : null,
    pauses,
    longestPauseS: c.length ? r1(longest / 1000) : null,
    correctionsByType: corrections,
    responsivenessObserved: resp?.data?.verifierActive ? Boolean(resp.data.observed) : null,
    breathingCheckObserved: br?.data?.verifierActive ? Boolean(br.data.observedHeadTilt || br.data.observedLookListenFeel) : null,
    earlyCompressions: ev.some((e) => e.type === 'early_compressions'),
  };
}

// ---------- Exportación ----------

const csvCell = (v: unknown) => {
  if (v == null) return '';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const toCsv = (header: string[], rows: unknown[][]) => [header.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\n');
const iso = (rec: SessionRecord, t: number) => new Date(rec.startEpochMs + t).toISOString();

export function compressionsCsv(rec: SessionRecord): string {
  return toCsv(
    ['participant', 'group', 'n', 't_ms', 'timestamp_iso', 'interval_ms', 'rate_inst', 'depth_cm', 'hands_ok', 'arms_ok', 'shoulders_ok', 'recoil_ok'],
    rec.compressions.map((c, i) => [
      rec.meta.participantId,
      rec.meta.group,
      i + 1,
      Math.round(c.t),
      iso(rec, c.t),
      c.intervalMs != null ? Math.round(c.intervalMs) : null,
      c.rateInst != null ? Math.round(c.rateInst) : null,
      Math.round(c.depthCm * 10) / 10,
      c.handsOk,
      c.armsOk,
      c.shouldersOk,
      c.recoilOk,
    ]),
  );
}

export function eventsCsv(rec: SessionRecord): string {
  return toCsv(
    ['participant', 'group', 't_ms', 'timestamp_iso', 'type', 'data'],
    rec.events.map((e) => [rec.meta.participantId, rec.meta.group, Math.round(e.t), iso(rec, e.t), e.type, e.data ?? null]),
  );
}

export function summaryCsv(recs: SessionRecord[]): string {
  const keys: (keyof SessionSummary)[] = [
    'durationS', 'timeToResponsivenessCheckS', 'timeToBreathingCheckS', 'timeToCallS', 'timeToFirstCompressionS',
    'compressionCount', 'meanRate', 'meanDepthCm', 'pctRateInRange', 'pctDepthInRange', 'pctHandsOk', 'pctRecoilOk',
    'pctArmsOk', 'compressionFraction', 'pauses', 'longestPauseS', 'responsivenessObserved', 'breathingCheckObserved',
    'earlyCompressions', 'correctionsByType',
  ];
  return toCsv(
    ['session_id', 'participant', 'group', 'mode', 'started_at', ...keys],
    recs.filter((r) => r.summary).map((r) => [r.id, r.meta.participantId, r.meta.group, r.meta.mode, r.startedAt, ...keys.map((k) => r.summary![k])]),
  );
}

export function download(filename: string, content: string, type = 'text/csv') {
  const blob = new Blob([type === 'text/csv' ? '\ufeff' + content : content], { type: `${type};charset=utf-8` });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- Almacenamiento local ----------

const KEY = 'rcp-ia.sessions.v1';

export function loadSessions(): SessionRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function saveSession(rec: SessionRecord) {
  const all = loadSessions().filter((r) => r.id !== rec.id);
  all.push(rec);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function deleteAllSessions() {
  localStorage.removeItem(KEY);
}

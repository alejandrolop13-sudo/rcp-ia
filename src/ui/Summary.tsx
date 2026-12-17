import { useState } from 'react';
import { CORRECTION_LABEL, type CorrectionKey } from '../cpr/blsEngine';
import {
  compressionsCsv, deleteAllSessions, download, eventsCsv, loadSessions, summaryCsv, type SessionRecord, type SessionSummary,
} from '../log/sessionLog';

const fmt = (v: number | null | boolean, unit = '') => (v == null ? '–' : typeof v === 'boolean' ? (v ? 'Sí' : 'No') : `${v}${unit}`);

const ROWS: [keyof SessionSummary, string, string][] = [
  ['timeToResponsivenessCheckS', 'Tiempo hasta valorar consciencia', ' s'],
  ['timeToCallS', 'Tiempo hasta reconocer la parada y llamar', ' s'],
  ['timeToFirstCompressionS', 'Tiempo hasta la primera compresión', ' s'],
  ['compressionCount', 'Compresiones', ''],
  ['meanRate', 'Frecuencia media', ' /min'],
  ['pctRateInRange', 'Compresiones con frecuencia 100–120', ' %'],
  ['meanDepthCm', 'Profundidad media estimada', ' cm'],
  ['pctDepthInRange', 'Compresiones con profundidad 5–6 cm', ' %'],
  ['pctHandsOk', 'Posición de manos correcta', ' %'],
  ['pctRecoilOk', 'Descompresión completa', ' %'],
  ['pctArmsOk', 'Brazos rectos', ' %'],
  ['compressionFraction', 'Fracción de compresión', ' %'],
  ['pauses', 'Pausas > 2 s', ''],
  ['longestPauseS', 'Pausa más larga', ' s'],
  ['responsivenessObserved', 'Valoración de consciencia vista por la IA', ''],
  ['breathingCheckObserved', 'Valoración de respiración vista por la IA', ''],
  ['earlyCompressions', 'Empezó a comprimir antes de terminar la valoración', ''],
  ['durationS', 'Duración de la llamada', ' s'],
];

export function Summary({ rec, onNew }: { rec: SessionRecord; onNew: () => void }) {
  const s = rec.summary!;
  const base = rec.id;
  return (
    <div className="summary">
      <h1>Resumen de la sesión</h1>
      <p className="sub">{rec.meta.participantId} · {rec.meta.group} · {new Date(rec.startedAt).toLocaleString('es-ES')}</p>
      <table>
        <tbody>
          {ROWS.map(([k, label, unit]) => (
            <tr key={k}><td>{label}</td><td>{fmt(s[k] as number | boolean | null, unit)}</td></tr>
          ))}
          <tr><td>Correcciones dadas</td><td>{Object.entries(s.correctionsByType).map(([k, n]) => `${CORRECTION_LABEL[k as CorrectionKey] ?? k}: ${n}`).join(', ') || '–'}</td></tr>
        </tbody>
      </table>
      <div className="exports">
        <button onClick={() => download(`${base}_compresiones.csv`, compressionsCsv(rec))}>Compresiones (CSV)</button>
        <button onClick={() => download(`${base}_eventos.csv`, eventsCsv(rec))}>Eventos (CSV)</button>
        <button onClick={() => download(`${base}.json`, JSON.stringify(rec, null, 2), 'application/json')}>Sesión completa (JSON)</button>
      </div>
      <button className="primary big" onClick={onNew}>Nueva sesión</button>
    </div>
  );
}

export function History({ onBack, onOpen }: { onBack: () => void; onOpen: (r: SessionRecord) => void }) {
  const [recs, setRecs] = useState(loadSessions());
  return (
    <div className="summary">
      <h1>Sesiones guardadas</h1>
      <p className="sub">Se guardan en este navegador. Exporta los datos con regularidad.</p>
      <table>
        <thead><tr><th>Participante</th><th>Grupo</th><th>Fecha</th><th>Compresiones</th><th></th></tr></thead>
        <tbody>
          {recs.slice().reverse().map((r) => (
            <tr key={r.id}>
              <td>{r.meta.participantId}</td><td>{r.meta.group}</td>
              <td>{new Date(r.startedAt).toLocaleString('es-ES')}</td>
              <td>{r.summary?.compressionCount ?? '–'}</td>
              <td>{r.summary && <button className="link" onClick={() => onOpen(r)}>Ver</button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="exports">
        <button disabled={!recs.length} onClick={() => download(`rcp-ia_resumen_${new Date().toISOString().slice(0, 10)}.csv`, summaryCsv(recs))}>Resumen de todas (CSV)</button>
        <button disabled={!recs.length} onClick={() => download(`rcp-ia_todas_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(recs, null, 2), 'application/json')}>Todas (JSON)</button>
        <button className="danger" disabled={!recs.length} onClick={() => {
          if (confirm('¿Borrar todas las sesiones de este navegador? No se puede deshacer.')) { deleteAllSessions(); setRecs([]); }
        }}>Borrar todas</button>
      </div>
      <button className="link" onClick={onBack}>Volver</button>
    </div>
  );
}

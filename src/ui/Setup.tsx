import { useEffect, useState } from 'react';
import { loadClips } from '../audio/clips';
import { PHRASES } from '../cpr/blsEngine';
import { Listener } from '../audio/listener';
import type { Settings } from '../settings';
import { loadSessions } from '../log/sessionLog';

export function Setup({ initial, onStart, onHistory, onRecorder }: { initial: Settings; onStart: (s: Settings) => void; onHistory: () => void; onRecorder: () => void }) {
  const [recorded, setRecorded] = useState(0);
  useEffect(() => void loadClips().then((c) => setRecorded(c.size)), []);
  const [s, setS] = useState(initial);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((p) => ({ ...p, [k]: v }));
  const nSessions = loadSessions().length;
  const secure = window.isSecureContext;

  return (
    <div className="setup">
      <header>
        <h1>Teleasistencia RCP con IA</h1>
        <p className="sub">Prototipo para simulación con maniquí. No usar con pacientes reales.</p>
      </header>

      {!secure && <p className="warn">La cámara solo funciona en HTTPS o en localhost. Abre la app con la dirección https://.</p>}

      <label>
        Código del participante
        <input value={s.participantId} onChange={(e) => set('participantId', e.target.value)} placeholder="p. ej. P017" />
      </label>
      <label>
        Grupo del estudio
        <input value={s.group} onChange={(e) => set('group', e.target.value)} />
      </label>
      <label>
        Perfil del reanimador
        <select value={s.mode} onChange={(e) => set('mode', e.target.value as Settings['mode'])}>
          <option value="compression_only">Lego: solo compresiones</option>
          <option value="cpr_30_2">Formado: 30 compresiones y 2 ventilaciones</option>
        </select>
      </label>
      <div className="row2">
        <label>
          Altura del torso del maniquí, suelo a esternón (cm)
          <input type="number" step="0.5" min="0" value={s.manikinRefCm || ''} placeholder="QCPR: 19,5"
            onChange={(e) => set('manikinRefCm', Number(e.target.value))} />
        </label>
        <label>
          Longitud del maniquí, cabeza a base del torso (cm)
          <input type="number" step="0.5" min="0" value={s.manikinLengthCm || ''} placeholder="74" onChange={(e) => set('manikinLengthCm', Number(e.target.value))} />
        </label>
        <label>
          Lateral del tórax (axila) a esternón (cm)
          <input type="number" step="0.5" min="0" value={s.manikinHalfWidthCm || ''} placeholder="20" onChange={(e) => set('manikinHalfWidthCm', Number(e.target.value))} />
        </label>
        <label>
          Antebrazo de reserva (cm)
          <input type="number" step="0.5" min="15" max="40" value={s.forearmCm} onChange={(e) => set('forearmCm', Number(e.target.value))} />
        </label>
      </div>
      <label>
        Cámara
        <select value={s.facing} onChange={(e) => set('facing', e.target.value as Settings['facing'])}>
          <option value="environment">Trasera (móvil en el suelo)</option>
          <option value="user">Frontal / webcam</option>
        </select>
      </label>
      <fieldset>
        <legend>Asistente</legend>
        <label className="chk"><input type="checkbox" checked={s.voice} onChange={(e) => set('voice', e.target.checked)} /> Voz de la operadora</label>
        <label>
          Tipo de voz
          <select value={s.voiceSource} onChange={(e) => set('voiceSource', e.target.value as Settings['voiceSource'])}>
            <option value="natural">Natural (incluida en la app)</option>
            <option value="device">Sintética del dispositivo</option>
          </select>
        </label>
        <label className="chk"><input type="checkbox" checked={s.metronome} onChange={(e) => set('metronome', e.target.checked)} /> Metrónomo a 110/min</label>
        {!Listener.supported && <p className="warn">Este navegador no entiende la voz. Usa Chrome (Android u ordenador) o Safari con Siri activado.</p>}
        <label className="chk">
          <input type="checkbox" checked={s.listen} disabled={!Listener.supported} onChange={(e) => set('listen', e.target.checked)} /> Entender respuestas habladas
          {!Listener.supported && <small> (este navegador no lo permite; usa los botones)</small>}
        </label>
        <label className="chk"><input type="checkbox" checked={s.verifier} onChange={(e) => set('verifier', e.target.checked)} /> Verificador visual de la valoración (Claude)</label>
      </fieldset>
      <label>
        Notas de la sesión
        <input value={s.notes} onChange={(e) => set('notes', e.target.value)} />
      </label>

      <button className="primary big" disabled={!s.participantId.trim()} onClick={() => onStart(s)}>
        Iniciar videollamada
      </button>
      <button className="link" onClick={onRecorder}>Voz grabada de la operadora ({recorded} de {PHRASES.length} frases)</button>
      <button className="link" onClick={onHistory}>Sesiones guardadas ({nSessions})</button>
    </div>
  );
}

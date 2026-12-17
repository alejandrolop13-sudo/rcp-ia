import { useEffect, useRef, useState } from 'react';
import { deleteClip, exportClips, importClips, loadClips, saveClip } from '../audio/clips';
import { PHRASES } from '../cpr/blsEngine';
import { download } from '../log/sessionLog';

/**
 * Grabación de la voz de la operadora: una persona lee cada frase y queda guardada en este navegador.
 * Las frases sin grabar se dicen con la voz sintética.
 */
export function Recorder({ onBack }: { onBack: () => void }) {
  const [clips, setClips] = useState<Map<string, Blob>>(new Map());
  const [recording, setRecording] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);

  const reload = () => loadClips().then(setClips);
  useEffect(() => {
    void reload();
    return () => stream.current?.getTracks().forEach((t) => t.stop());
  }, []);

  async function start(id: string) {
    try {
      stream.current ??= await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream.current);
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        await saveClip(id, new Blob(chunks, { type: r.mimeType }));
        setRecording(null);
        await reload();
      };
      rec.current = r;
      r.start();
      setRecording(id);
    } catch (e) {
      setMsg(`No se pudo usar el micrófono: ${e instanceof Error ? e.message : e}`);
    }
  }

  const play = (id: string) => {
    const b = clips.get(id);
    if (b) void new Audio(URL.createObjectURL(b)).play();
  };

  const done = PHRASES.filter((p) => clips.has(p.id)).length;

  return (
    <div className="summary recorder">
      <h1>Voz de la operadora</h1>
      <p className="sub">
        Graba cada frase con una voz real, con naturalidad y en un sitio silencioso. Todas las sesiones usarán estas
        grabaciones, iguales para todos los participantes. Las frases sin grabar se dicen con la voz del dispositivo.
      </p>
      <p><b>{done} de {PHRASES.length}</b> frases grabadas.</p>
      {msg && <p className="warn">{msg}</p>}
      <table>
        <tbody>
          {PHRASES.map((p) => (
            <tr key={p.id} className={clips.has(p.id) ? 'has' : ''}>
              <td>{p.text}</td>
              <td className="rec-actions">
                {recording === p.id ? (
                  <button className="end" onClick={() => rec.current?.stop()}>Parar</button>
                ) : (
                  <button disabled={recording != null} onClick={() => start(p.id)}>{clips.has(p.id) ? 'Regrabar' : 'Grabar'}</button>
                )}
                {clips.has(p.id) && (
                  <>
                    <button className="sec" onClick={() => play(p.id)}>Oír</button>
                    <button className="sec" onClick={async () => { await deleteClip(p.id); await reload(); }}>Borrar</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="exports">
        <button disabled={!done} onClick={async () => download('rcp-ia_voz_operadora.json', await exportClips(), 'application/json')}>
          Exportar grabaciones
        </button>
        <label className="filebtn">
          Importar grabaciones
          <input type="file" accept="application/json" onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              const n = await importClips(await f.text());
              setMsg(`${n} grabaciones importadas.`);
              await reload();
            } catch (err) {
              setMsg(`No se pudo importar: ${err instanceof Error ? err.message : err}`);
            }
          }} />
        </label>
      </div>
      <button className="link" onClick={onBack}>Volver</button>
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { loadBundledVoice, loadClips } from '../audio/clips';
import { isEcho, Listener, type ListenerState } from '../audio/listener';
import { Metronome } from '../audio/metronome';
import { Voice } from '../audio/voice';
import { CPR_TARGETS, GUIDANCE } from '../config';
import { BlsEngine, PHASE_LABEL, PHRASES, parseSpeech, type Answer, type Mood, type Phase, type Utterance } from '../cpr/blsEngine';
import { CompressionAnalyzer, LM, type CprSnapshot, type Pt } from '../cpr/compressionAnalyzer';
import { saveSession, summarize, type SessionRecord } from '../log/sessionLog';
import type { Settings } from '../settings';
import { DRAW_CONNECTIONS, PoseTracker } from '../vision/poseTracker';
import { VisualVerifier } from '../vision/visualVerifier';
import { Avatar } from './Avatar';

type Tool = 'none' | 'chest' | 'cal_floor' | 'cal_top' | 'len_a' | 'len_b' | 'wid_a' | 'wid_b';

const STEPS: Phase[] = ['framing', 'responsiveness', 'airway_breathing', 'compressions'];

export function Session({ settings, onEnd }: { settings: Settings; onEnd: (rec: SessionRecord) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // Motores (no provocan renders)
  const engine = useRef(new BlsEngine(settings.mode));
  const analyzer = useRef(new CompressionAnalyzer(settings.forearmCm));
  const voice = useRef(new Voice());
  const metro = useRef(new Metronome(GUIDANCE.metronomeBpm));
  const listener = useRef(new Listener());
  const tracker = useRef(new PoseTracker());
  const verifier = useRef(new VisualVerifier());
  const t0 = useRef(0);
  const record = useRef<SessionRecord | null>(null);
  const lastPts = useRef<Pt[] | null>(null);
  const trackingSince = useRef<number | null>(null);
  const calFloor = useRef<{ x: number; y: number } | null>(null);
  const calLine = useRef<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const ended = useRef(false);

  // Estado visible
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [phase, setPhase] = useState<Phase>('framing');
  const [caption, setCaption] = useState('');
  const [mood, setMood] = useState<Mood>('neutral');
  const [speaking, setSpeaking] = useState(false);
  const [snap, setSnap] = useState<CprSnapshot | null>(null);
  const [tool, setTool] = useState<Tool>('none');
  const [calibrated, setCalibrated] = useState(false);
  const [chestSet, setChestSet] = useState(false);
  const [heard, setHeard] = useState('');
  const [verifierState, setVerifierState] = useState<'off' | 'on' | 'unavailable'>(settings.verifier ? 'unavailable' : 'off');
  const [observed, setObserved] = useState(engine.current.observations);
  const [elapsed, setElapsed] = useState(0);
  const [showBackup, setShowBackup] = useState(false);
  const [micState, setMicState] = useState<ListenerState>('off');
  const [micError, setMicError] = useState('');
  const [partial, setPartial] = useState('');
  const lastOperatorText = useRef('');
  const toolRef = useRef<Tool>('none');
  toolRef.current = tool;

  const now = () => performance.now() - t0.current;

  const say = useCallback((list: Utterance[]) => {
    if (!list.length) return;
    voice.current.say(list);
  }, []);

  const finish = useCallback(() => {
    if (ended.current || !record.current) return;
    ended.current = true;
    const t = now();
    const rec = record.current;
    rec.events = engine.current.events;
    rec.compressions = [...analyzer.current.compressions];
    rec.endedAt = new Date().toISOString();
    rec.summary = summarize(rec, t);
    saveSession(rec);
    metro.current.stop();
    listener.current.stop();
    setTimeout(() => {
      voice.current.stop();
      onEnd(rec);
    }, 2500);
  }, [onEnd]);

  const answer = useCallback(
    (a: Answer, source: 'voice' | 'button' = 'button') => {
      const u = engine.current.answer(a, now(), source);
      say(u);
      setPhase(engine.current.phase);
      if (a === 'end') finish();
    },
    [say, finish],
  );

  // Arranque: cámara, modelo, voz
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let cancelled = false;
    let lastUi = 0;
    const v = voice.current;
    v.enabled = settings.voice;
    v.onSpeakStart = (u) => {
      lastOperatorText.current = u.text;
      listener.current.pause();
      setCaption(u.text);
      setMood(u.mood);
      setSpeaking(true);
    };
    v.onSpeakEnd = () => {
      setSpeaking(false);
      // Pequeña espera para que el altavoz termine antes de abrir el micrófono
      setTimeout(() => !v.isSpeaking && listener.current.resume(), 80);
    };

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: settings.facing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        const clips = new Map<string, Blob | string>(settings.voiceSource === 'natural' ? await loadBundledVoice(PHRASES) : []);
        for (const [id, b] of await loadClips()) clips.set(id, b); // las grabaciones propias mandan
        v.setClips(clips);
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play();
        await tracker.current.init();
        if (settings.verifier) {
          const ok = await verifier.current.checkAvailable();
          setVerifierState(ok ? 'on' : 'unavailable');
        }
        if (cancelled) return;

        t0.current = performance.now();
        record.current = {
          id: `${settings.participantId}-${new Date().toISOString().replace(/[:.]/g, '-')}`,
          startedAt: new Date().toISOString(),
          startEpochMs: Date.now(),
          endedAt: null,
          meta: {
            participantId: settings.participantId,
            group: settings.group,
            mode: settings.mode,
            forearmCm: settings.forearmCm,
            notes: settings.notes,
            appVersion: __APP_VERSION__,
            userAgent: navigator.userAgent,
          },
          events: [],
          compressions: [],
          summary: null,
        };
        engine.current.onEvent = (e) => {
          if (e.type === 'phase') setPhase(e.data?.to as Phase);
        };
        say(engine.current.start(0));
        if (settings.listen && Listener.supported) {
          const L = listener.current;
          L.onState = (st, err) => {
            setMicState(st);
            if (st === 'error') setMicError(err ?? '');
            else if (st === 'listening') setMicError('');
          };
          L.onText = (text, isFinal) => {
            if (isEcho(text, lastOperatorText.current)) return; // eco de la propia operadora
            setPartial(text);
            const a = parseSpeech(text, engine.current.phase);
            if (!a && !isFinal) return; // esperar a que termine la frase
            // Las respuestas tranquilizadoras se confirman con la frase completa:
            // "respira…" puede acabar en "…mal", y "responde…" no debe adelantarse
            if (!isFinal && (a === 'responds' || a === 'breathing_normal')) return;
            setHeard(text);
            engine.current.events.push({ t: now(), type: 'heard', data: { text, parsed: a, final: isFinal } });
            if (a) {
              L.flush(); // descarta el resto para que la misma palabra no conteste a la siguiente pregunta
              answer(a, 'voice');
            }
          };
        }
        setStatus('ready');
        raf = requestAnimationFrame(loop);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus('error');
      }
    })();

    function loop() {
      raf = requestAnimationFrame(loop);
      const video = videoRef.current;
      if (!video || ended.current) return;
      const t = now();
      const pts = tracker.current.detect(video, performance.now());
      lastPts.current = pts;
      const an = analyzer.current;
      an.update(t, pts);
      const s = an.snapshot(t);
      if (s.tracking) trackingSince.current ??= t;
      else trackingSince.current = null;

      const eng = engine.current;
      const framingReady =
        trackingSince.current != null && t - trackingSince.current > 1500 && an.pxPerCm != null && an.chestMarker != null;
      say(eng.tick(t, s, framingReady, verifier.current.available === true, voice.current.isSpeaking));

      // Metrónomo solo durante las compresiones
      if (settings.metronome) {
        if (eng.phase === 'compressions' && !metro.current.running) metro.current.start();
        if (eng.phase !== 'compressions' && metro.current.running) metro.current.stop();
      }

      // Verificador visual (asíncrono)
      void verifier.current.maybeCheck(video, eng.phase, t).then((o) => {
        if (o) {
          eng.observe(o, now());
          setObserved({ ...eng.observations });
        }
      });

      draw(t);
      if (t - lastUi > 100) {
        lastUi = t;
        setSnap(s);
        setElapsed(t);
        if (verifier.current.available === false) setVerifierState((v) => (v === 'on' ? 'unavailable' : v));
      }
    }

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
      tracker.current.close();
      listener.current.stop();
      metro.current.stop();
      voice.current.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Dibuja esqueleto, marcador del pecho y regla de calibración sobre el vídeo. */
  function draw(t: number) {
    const video = videoRef.current!, canvas = canvasRef.current!;
    if (!video.videoWidth) return;
    if (canvas.width !== video.videoWidth) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
    }
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const lw = Math.max(2, canvas.width / 320);
    const pts = lastPts.current;
    const issue = engine.current.currentIssue;
    if (pts) {
      ctx.lineWidth = lw * 1.5;
      ctx.strokeStyle = issue === 'arms' || issue === 'shoulders' ? '#f59e0b' : 'rgba(56,189,248,0.9)';
      for (const [a, b] of DRAW_CONNECTIONS) {
        if (pts[a].v < 0.5 || pts[b].v < 0.5) continue;
        ctx.beginPath();
        ctx.moveTo(pts[a].x, pts[a].y);
        ctx.lineTo(pts[b].x, pts[b].y);
        ctx.stroke();
      }
      for (const i of [LM.lWrist, LM.rWrist]) {
        if (pts[i].v < 0.5) continue;
        ctx.fillStyle = issue === 'hands' ? '#f59e0b' : '#22c55e';
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, lw * 3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const m = analyzer.current.chestMarker;
    if (m) {
      const pulse = 1 + 0.15 * Math.sin(t / 150);
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.arc(m.x, m.y, lw * 6 * pulse, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(m.x - lw * 9, m.y);
      ctx.lineTo(m.x + lw * 9, m.y);
      ctx.moveTo(m.x, m.y - lw * 9);
      ctx.lineTo(m.x, m.y + lw * 9);
      ctx.stroke();
    }
    const cl = calLine.current ?? (calFloor.current ? { a: calFloor.current, b: calFloor.current } : null);
    if (cl) {
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = lw;
      ctx.setLineDash([lw * 3, lw * 2]);
      ctx.beginPath();
      ctx.moveTo(cl.a.x, cl.a.y);
      ctx.lineTo(cl.b.x, cl.b.y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const p of [cl.a, cl.b]) {
        ctx.fillStyle = '#eab308';
        ctx.beginPath();
        ctx.arc(p.x, p.y, lw * 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Toque sobre el vídeo → coordenadas en píxeles del vídeo (object-fit: contain). */
  function onTap(e: React.PointerEvent) {
    const tl = toolRef.current;
    if (tl === 'none') return;
    const video = videoRef.current!;
    const r = video.getBoundingClientRect();
    const scale = Math.min(r.width / video.videoWidth, r.height / video.videoHeight);
    const ox = (r.width - video.videoWidth * scale) / 2, oy = (r.height - video.videoHeight * scale) / 2;
    const p = { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale };
    if (p.x < 0 || p.y < 0 || p.x > video.videoWidth || p.y > video.videoHeight) return;
    const t = now();
    const ev = engine.current.events;
    if (tl === 'chest') {
      analyzer.current.chestMarker = p;
      setChestSet(true);
      ev.push({ t, type: 'chest_marker', data: { x: Math.round(p.x), y: Math.round(p.y) } });
      setTool('none');
    } else if (tl === 'cal_floor' || tl === 'len_a' || tl === 'wid_a') {
      calFloor.current = p;
      calLine.current = null;
      setTool(tl === 'len_a' ? 'len_b' : tl === 'wid_a' ? 'wid_b' : 'cal_top');
    } else if ((tl === 'cal_top' || tl === 'len_b' || tl === 'wid_b') && calFloor.current) {
      const px = Math.hypot(p.x - calFloor.current.x, p.y - calFloor.current.y);
      const ref = tl === 'cal_top' ? 'altura_torso' : tl === 'wid_b' ? 'axila_esternon' : 'longitud_maniqui';
      const cm = tl === 'cal_top' ? settings.manikinRefCm : tl === 'wid_b' ? settings.manikinHalfWidthCm : settings.manikinLengthCm;
      if (cm > 0 && px > 10) {
        analyzer.current.pxPerCm = px / cm;
        calLine.current = { a: calFloor.current, b: p };
        setCalibrated(true);
        ev.push({ t, type: 'calibration', data: { ref, px: Math.round(px), cm, pxPerCm: Math.round((px / cm) * 100) / 100 } });
      }
      setTool('none');
    }
  }

  const s = snap;
  const rateOk = s?.rate != null ? s.rate >= CPR_TARGETS.rateMin && s.rate <= CPR_TARGETS.rateMax : null;
  const depthOk =
    s?.depthCm != null
      ? s.depthCm >= CPR_TARGETS.depthMinCm - CPR_TARGETS.depthToleranceCm && s.depthCm <= CPR_TARGETS.depthMaxCm + CPR_TARGETS.depthToleranceCm
      : null;
  const cls = (ok: boolean | null | undefined) => (ok == null ? 'tile' : ok ? 'tile ok' : 'tile bad');
  const mmss = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}`;
  const stepIdx = STEPS.indexOf(phase === 'ventilations' || phase === 'aed' ? 'compressions' : phase);
  const toolHint: Record<Tool, string> = {
    none: '',
    chest: 'Toca el centro del pecho del maniquí (mitad inferior del esternón).',
    cal_floor: 'Calibración 1/2: toca el suelo justo debajo del pecho del maniquí.',
    cal_top: `Calibración 2/2: toca la parte más alta del pecho, en vertical (${settings.manikinRefCm || '?'} cm).`,
    len_a: 'Calibración 1/2: toca la parte alta de la cabeza del maniquí.',
    len_b: `Calibración 2/2: toca la base del torso del maniquí (${settings.manikinLengthCm || '?'} cm).`,
    wid_a: 'Calibración 1/2: toca el lateral del tórax, a la altura de la axila.',
    wid_b: `Calibración 2/2: toca el centro del pecho, sobre el esternón (${settings.manikinHalfWidthCm || '?'} cm).`,
  };

  return (
    <div className="session">
      <div className="stage" onPointerDown={onTap} data-tool={tool}>
        <video ref={videoRef} playsInline muted />
        <canvas ref={canvasRef} />
        {status === 'loading' && <div className="overlay">Conectando la videollamada y cargando el modelo…</div>}
        {status === 'error' && (
          <div className="overlay err">
            No se pudo iniciar la cámara: {error}
            <button onClick={() => location.reload()}>Reintentar</button>
          </div>
        )}
        {tool !== 'none' && <div className="tool-hint">{toolHint[tool]}</div>}
        <div className="callbar">
          <span className="live">{phase === 'framing' ? '○ PREPARACIÓN' : '● EN LLAMADA'}</span>
          <span>{mmss(elapsed)}</span>
          <span>{settings.participantId}</span>
        </div>
      </div>

      <aside className="panel">
        <div className="operator">
          <Avatar speaking={speaking} mood={mood} size={96} />
          <div className="bubble" data-mood={mood}>
            <div className="who">Operadora virtual</div>
            <div className="caption">{caption || '…'}</div>
          </div>
        </div>

        <ol className="steps">
          {STEPS.map((p, i) => (
            <li key={p} className={i < stepIdx ? 'done' : i === stepIdx ? 'now' : ''}>{PHASE_LABEL[p]}</li>
          ))}
        </ol>

        {phase === 'framing' && (
          <div className="framing">
            <p>Preparación (la hace el investigador antes de la llamada):</p>
            <ul className="checks">
              <li className={s?.tracking ? 'ok' : ''}><span>Reanimador visible de lado, con brazos y hombros</span></li>
              <li className={calibrated ? 'ok' : ''}>
                Escala calibrada con el maniquí
                <button onClick={() => setTool('cal_floor')} disabled={!settings.manikinRefCm}>Por altura</button>
                <button className="sec" onClick={() => setTool('len_a')} disabled={!settings.manikinLengthCm}>Por longitud</button>
                <button className="sec" onClick={() => setTool('wid_a')} disabled={!settings.manikinHalfWidthCm}>Por ancho</button>
                {!settings.manikinRefCm && <small> (falta la altura del torso en la configuración)</small>}
              </li>
              <li className={chestSet ? 'ok' : ''}>
                Centro del pecho marcado <button onClick={() => setTool('chest')}>Marcar</button>
              </li>
            </ul>
          </div>
        )}

        {(phase === 'responsiveness' || phase === 'airway_breathing') && verifierState === 'on' && (
          <div className="verifier">
            <div className="who">Verificador visual</div>
            {phase === 'responsiveness' ? (
              <span className={observed.stimulating ? 'ok' : ''}>Estimula los hombros</span>
            ) : (
              <>
                <span className={observed.headTilt ? 'ok' : ''}>Frente-mentón</span>
                <span className={observed.lookListenFeel ? 'ok' : ''}>Ver-oír-sentir</span>
              </>
            )}
          </div>
        )}

        <div className="metrics">
          <div className={cls(rateOk)}>
            <b>{s?.rate != null ? Math.round(s.rate) : '–'}</b>
            <span>por min</span>
            <small>Frecuencia 100–120</small>
          </div>
          <div className={cls(depthOk)}>
            <b>{s?.depthCm != null ? s.depthCm.toFixed(1) : '–'}</b>
            <span>cm</span>
            <small>Profundidad 5–6 {analyzer.current.scaleSource === 'forearm' && '(aprox.)'}</small>
            {calibrated && s?.depthCm != null && (
              <small>Pecho comprimido ≈ {(settings.manikinRefCm - s.depthCm).toFixed(1)} cm del suelo</small>
            )}
          </div>
          <div className={cls(s?.handsOk)}>
            <b>{s?.handsOk == null ? '–' : s.handsOk ? 'Bien' : 'Mal'}</b>
            <small>Manos en el centro</small>
          </div>
          <div className={cls(s?.armsOk)}>
            <b>{s?.elbowAngle != null ? `${Math.round(s.elbowAngle)}°` : '–'}</b>
            <small>Brazos rectos</small>
          </div>
          <div className={cls(s?.recoilOk)}>
            <b>{s?.recoilOk == null ? '–' : s.recoilOk ? 'Bien' : 'Incompleta'}</b>
            <small>Descompresión</small>
          </div>
          <div className={cls(phase === 'compressions' ? !!s?.compressing : null)}>
            <b>{s?.compressionCount ?? 0}</b>
            <small>{phase === 'compressions' && !s?.compressing && s?.msSinceLastCompression ? `Pausa ${(s.msSinceLastCompression / 1000).toFixed(0)} s` : 'Compresiones'}</small>
          </div>
        </div>

        {phase !== 'framing' && settings.listen && (
          <div className={`mic ${micState === 'listening' ? 'on' : micState === 'error' ? 'err' : ''}`}>
            {!Listener.supported
              ? 'Este navegador no reconoce la voz'
              : micState === 'error'
                ? micError
                : speaking
                  ? 'La operadora habla…'
                  : micState === 'listening'
                    ? 'Escuchando: responde en voz alta'
                    : 'Abriendo el micrófono…'}
            {partial && <div className="partial">Te he entendido: «{partial}»</div>}
            {micState === 'error' && (
              <button className="sec" onClick={() => listener.current.start()}>Reintentar micrófono</button>
            )}
          </div>
        )}

        <div className="answers">
          {phase === 'framing' && (
            <button
              onClick={() => {
                // El micrófono se abre dentro del toque (necesario en Safari/iPhone)
                voice.current.unlock();
                metro.current.unlock();
                if (settings.listen && Listener.supported) listener.current.start();
                answer('framing_ok');
              }}
            >
              Empezar llamada
            </button>
          )}
          {showBackup && phase === 'responsiveness' && (
            <>
              <button onClick={() => answer('no_response')}>No responde</button>
              <button className="sec" onClick={() => answer('responds')}>Responde</button>
            </>
          )}
          {showBackup && phase === 'airway_breathing' && (
            <>
              <button onClick={() => answer('not_breathing')}>No respira / no sé</button>
              <button className="sec" onClick={() => answer('breathing_normal')}>Respira normal</button>
            </>
          )}
          {showBackup && phase === 'breathing_end' && <button onClick={() => answer('not_breathing')}>Ha dejado de respirar</button>}
          {showBackup && (phase === 'compressions' || phase === 'ventilations') && <button className="sec" onClick={() => answer('aed_arrived')}>Ha llegado el DEA</button>}
          {showBackup && phase === 'ventilations' && <button onClick={() => answer('ventilations_done')}>Ventilaciones hechas</button>}
          {showBackup && phase === 'aed' && <button onClick={() => answer('aed_done')}>Seguir con compresiones</button>}
          <button className="end" onClick={() => answer('end')}>Terminar</button>
        </div>

        <footer className="status">
          <span>Reanimador detectado: {s?.tracking ? 'sí' : 'no'}</span>
          <span>Escala: {analyzer.current.scaleSource === 'manikin' ? 'maniquí' : 'antebrazo'}</span>
          <span>Verificador: {verifierState === 'on' ? 'activo' : verifierState === 'off' ? 'apagado' : 'no disponible'}</span>
          {heard && <span>Oído: “{heard}”</span>}
          <span>Voz: {voice.current.recordedCount ? `audios (${voice.current.recordedCount} frases)` : voice.current.voiceName ?? 'del dispositivo'}</span>
          <button className="link small" onClick={() => setShowBackup((x) => !x)}>
            {showBackup ? 'Ocultar botones de respaldo' : 'Botones de respaldo (investigador)'}
          </button>
        </footer>
      </aside>
    </div>
  );
}
